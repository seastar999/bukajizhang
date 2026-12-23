import Foundation
import ImageIO
import UIKit
import Vision

/// 基于 Apple Vision 二维坐标的账单截图排版识别引擎：
/// - 剔除顶部状态栏与底部 Home 条
/// - 按 Y 中心坐标聚类成视觉行，行内按 X 从左到右还原
/// - 自动把左右分栏对齐成「标签：值」，避免快捷指令默认“先列后行”打乱字段对应关系
/// - 根据字号与位置标出 [主标题] 与 [主金额]
enum BillOcrEngine {
  private struct OcrBox {
    let text: String
    let minX: CGFloat
    let maxX: CGFloat
    let midY: CGFloat
    let height: CGFloat
  }

  private struct OcrRow {
    var items: [OcrBox]
    var avgY: CGFloat
    var avgH: CGFloat
    var maxH: CGFloat
  }

  private static let genericTitles: Set<String> = [
    "账单详情", "交易详情", "收支详情", "动账详情", "还款详情", "银联交易详情",
    "详情", "付款成功", "支付成功", "极速支付成功", "先用后付自动扣款成功",
    "收款成功", "转账成功", "交易成功", "还款成功", "提现成功", "已完成",
    "返回", "关闭", "全部账单", "账单", "交易记录", "电子回单", "收支明细", "支付凭证",
    "支出", "收入", "赎回", "申购", "转入", "转出", "消费", "还款",
    "服务 交易详情", "服务：交易详情", "删除", "退款详情",
  ]

  static func recognizeLayout(from imageData: Data) -> String {
    let observations: [VNRecognizedTextObservation] = autoreleasepool {
      guard let image = UIImage(data: imageData), let cgImage = image.cgImage else {
        return []
      }

      let orientation = cgOrientation(from: image.imageOrientation)
      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.recognitionLanguages = ["zh-Hans", "en-US"]
      request.usesLanguageCorrection = true

      let handler = VNImageRequestHandler(cgImage: cgImage, orientation: orientation, options: [:])
      do {
        try handler.perform([request])
        return request.results ?? []
      } catch {
        return []
      }
    }

    guard !observations.isEmpty else {
      return ""
    }

    // 1) 提取候选框并过滤顶部状态栏（y > 94.5%）和底部 Home 指示条（y < 3%）
    var boxes: [OcrBox] = []
    boxes.reserveCapacity(observations.count)
    for obs in observations {
      guard let top = obs.topCandidates(1).first else { continue }
      let text = top.string.trimmingCharacters(in: .whitespacesAndNewlines)
      if text.isEmpty { continue }
      let rect = obs.boundingBox
      let midY = rect.midY
      if midY > 0.945 || midY < 0.03 { continue }
      boxes.append(
        OcrBox(
          text: text,
          minX: rect.minX,
          maxX: rect.maxX,
          midY: midY,
          height: rect.height
        )
      )
    }

    if boxes.isEmpty { return "" }

    // 2) 按 Y 从上到下聚类为视觉行（Vision 坐标系 Y=1 在顶部）
    boxes.sort { $0.midY > $1.midY }
    var rows: [OcrRow] = []

    let symbolTokens: Set<String> = ["+", "-", "−", "¥", "￥", "+¥", "-¥", "+ ¥", "- ¥"]
    for box in boxes {
      var bestIdx: Int?
      var bestDist = CGFloat.greatestFiniteMagnitude
      let boxIsSign = symbolTokens.contains(box.text)
      for i in rows.indices {
        let rowHasSign = rows[i].items.count == 1 && symbolTokens.contains(rows[i].items[0].text)
        let threshold =
          (boxIsSign || rowHasSign)
            ? max(0.016, max(box.height, rows[i].maxH) * 0.48)
            : max(0.012, min(box.height, rows[i].avgH) * 0.58)
        let dist = abs(box.midY - rows[i].avgY)
        if dist <= threshold && dist < bestDist {
          bestDist = dist
          bestIdx = i
        }
      }

      if let idx = bestIdx {
        var row = rows[idx]
        row.items.append(box)
        let count = CGFloat(row.items.count)
        row.avgY = (row.avgY * (count - 1) + box.midY) / count
        row.avgH = (row.avgH * (count - 1) + box.height) / count
        row.maxH = max(row.maxH, box.height)
        rows[idx] = row
      } else {
        rows.append(OcrRow(items: [box], avgY: box.midY, avgH: box.height, maxH: box.height))
      }
    }

    // 3) 行内按 X 从左到右排序并还原左右分栏「标签：值」
    rows.sort { $0.avgY > $1.avgY }
    var lines: [String] = []
    lines.reserveCapacity(rows.count + 2)

    struct RenderedRow {
      let text: String
      let avgY: CGFloat
      let maxH: CGFloat
      let minX: CGFloat
      let maxX: CGFloat
      let itemCount: Int
    }
    var rendered: [RenderedRow] = []

    for i in rows.indices {
      let sortedItems = rows[i].items.sorted { $0.minX < $1.minX }
      let lineText = formatRow(sortedItems)
      guard !lineText.isEmpty else { continue }
      let rowMinX = sortedItems.first?.minX ?? 0
      let rowMaxX = sortedItems.last?.maxX ?? 1

      // 处理左侧标签垂直居中于两行右侧值之间的情况（如建行「星河理工大学（无感支」在上一行、
      // 下一行出现「交易对象：付）」或孤立「交易对象：」）：自动把前一行右栏文字拼回到标签值前。
      if let prev = rendered.last,
         prev.itemCount == 1,
         prev.minX >= 0.36,
         !prev.text.contains("："),
         !prev.text.contains(":"),
         abs(prev.avgY - rows[i].avgY) < 0.045,
         rowMinX < 0.35,
         let firstItem = sortedItems.first {
        let labelClean = firstItem.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let labelTrimmed = labelClean.trimmingCharacters(in: CharacterSet(charactersIn: ":："))
        let isLabelLike =
          labelTrimmed.count >= 2 &&
          labelTrimmed.count <= 8 &&
          (labelClean.hasSuffix(":") || labelClean.hasSuffix("：") || sortedItems.count >= 2)
        if isLabelLike && hasUnclosedParen(prev.text) {
          let tailRight = sortedItems.dropFirst().map { $0.text }.joined(separator: " ")
          let merged = "\(labelTrimmed)：\(prev.text)\(tailRight)"
          rendered[rendered.count - 1] = RenderedRow(
            text: merged,
            avgY: rows[i].avgY,
            maxH: max(prev.maxH, rows[i].maxH),
            minX: rowMinX,
            maxX: max(prev.maxX, rowMaxX),
            itemCount: sortedItems.count + 1
          )
          lines[lines.count - 1] = merged
          continue
        }
      }

      // 合并因宽度折行导致的未闭合括号尾片（如「交易对象：星河理工大学（无感支」+「付）」）
      if let prev = rendered.last,
         lineText.count <= 8,
         (lineText.contains("）") || lineText.contains(")")),
         !lineText.contains("："),
         !lineText.contains(":"),
         hasUnclosedParen(prev.text) {
        let merged = prev.text + lineText
        rendered[rendered.count - 1] = RenderedRow(
          text: merged,
          avgY: prev.avgY,
          maxH: prev.maxH,
          minX: prev.minX,
          maxX: max(prev.maxX, rowMaxX),
          itemCount: prev.itemCount + sortedItems.count
        )
        lines[lines.count - 1] = merged
      } else {
        rendered.append(
          RenderedRow(
            text: lineText,
            avgY: rows[i].avgY,
            maxH: rows[i].maxH,
            minX: rowMinX,
            maxX: rowMaxX,
            itemCount: sortedItems.count
          )
        )
        lines.append(lineText)
      }
    }

    // 3.5) 防止连续快速截屏时，上一笔仍处于展开态的灵动岛（位于顶部 y >= 0.845）被 Vision 误识别并污染本笔账单
    let hasTopLiveActivity = rendered.contains { r in
      r.avgY >= 0.87 &&
      r.text.range(of: #"^(?:收入|支出|互转)\s+[¥￥]\s*\d"#, options: .regularExpression) != nil
    }
    if hasTopLiveActivity {
      var filteredRendered: [RenderedRow] = []
      var filteredLines: [String] = []
      for idx in rendered.indices where rendered[idx].avgY < 0.845 {
        filteredRendered.append(rendered[idx])
        filteredLines.append(lines[idx])
      }
      if !filteredRendered.isEmpty {
        rendered = filteredRendered
        lines = filteredLines
      }
    }

    // 4) 识别上半屏主金额与紧邻上方主标题，作为强语义锚点置于顶部
    // 资产/理财总览页（排除标准交易详情页，防底部理财广告误触发）不把大字总资产误标为 [主金额]
    let fullJoined = lines.joined(separator: "\n")
    let looksLikeTxnDetail =
      fullJoined.contains("交易卡号") ||
      fullJoined.contains("交易摘要") ||
      fullJoined.contains("银行交易类型") ||
      fullJoined.contains("商户名称") ||
      fullJoined.contains("商品说明") ||
      fullJoined.contains("付款方式") ||
      fullJoined.contains("支付方式") ||
      fullJoined.contains("交易单号") ||
      fullJoined.contains("流水编号") ||
      fullJoined.contains("支付成功") ||
      fullJoined.contains("交易成功")
    let isWealthOverviewPage =
      !looksLikeTxnDetail && (
        fullJoined.contains("昨日收益") ||
        fullJoined.contains("最新收益") ||
        fullJoined.contains("昨日盈亏") ||
        (fullJoined.contains("总资产") && fullJoined.contains("累计收益"))
      )

    var amountRowIdx: Int?
    var amountMaxH: CGFloat = 0
    if !isWealthOverviewPage {
      for (idx, r) in rendered.enumerated() where r.avgY >= 0.45 {
        let prevText = idx > 0 ? rendered[idx - 1].text : ""
        if prevText.contains("总资产") || prevText.contains("累计收益") || prevText.contains("持有金额") {
          continue
        }
        if looksLikeMainAmountRow(r.text) && r.maxH >= amountMaxH {
          amountMaxH = r.maxH
          amountRowIdx = idx
        }
      }
    }

    var prefixTags: [String] = []
    if let aIdx = amountRowIdx {
      if aIdx > 0 {
        for j in stride(from: aIdx - 1, through: max(0, aIdx - 6), by: -1) {
          let rawCand = rendered[j].text.trimmingCharacters(in: .whitespacesAndNewlines)
          let cand = cleanMainTitleCandidate(rawCand)
          if looksLikeMainTitleRow(cand) {
            prefixTags.append("[主标题] \(cand)")
            break
          }
        }
      }
      prefixTags.append("[主金额] \(normalizeMoneyToken(rendered[aIdx].text))")
    }

    if prefixTags.isEmpty {
      return lines.joined(separator: "\n")
    }
    return (prefixTags + lines).joined(separator: "\n")
  }

  private static func formatRow(_ items: [OcrBox]) -> String {
    guard !items.isEmpty else { return "" }
    if items.count == 1 {
      return items[0].text
    }

    // 过滤品牌名左侧被 Vision 误读成 1~2 个小字乱码的彩色图标（如拼多多红心图标紧贴主标题左侧）
    let knownShortLabels: Set<String> = [
      "分类", "备注", "商品", "商户", "卡号", "状态", "时间", "金额", "余额", "账户",
      "账单", "附言", "方式", "服务", "订单", "收款", "付款", "渠道", "来源", "去向",
      "名称", "类型", "单号", "说明", "摘要", "还款", "提现", "转入", "转出", "原价",
      "实付", "优惠", "立减", "红包", "补贴", "标签", "门店", "账本",
    ]
    var working = items
    if working.count >= 2 {
      let lead = working[0]
      let second = working[1]
      let leadClean = lead.text
        .trimmingCharacters(in: .whitespacesAndNewlines)
        .trimmingCharacters(in: CharacterSet(charactersIn: ":："))
      let leadGap = second.minX - lead.maxX
      let isSignOrNum =
        leadClean.allSatisfy { $0.isNumber || $0 == "." || $0 == "," } ||
        leadClean.contains("+") ||
        leadClean.contains("-") ||
        leadClean.contains("−") ||
        leadClean.contains("¥") ||
        leadClean.contains("￥")
      if !isSignOrNum &&
        !knownShortLabels.contains(leadClean) &&
        leadClean.count <= 2 &&
        lead.height < second.height * 0.78 &&
        leadGap >= -0.01 &&
        leadGap < 0.08 &&
        second.text.count >= 2 {
        working.removeFirst()
        if working.count == 1 {
          return working[0].text
        }
      }
    }

    // 若左侧字段短标签与右侧值之间有明显水平留白，按「标签：值」拼接
    let first = working[0]
    let next = working[1]
    let gap = next.minX - first.maxX
    let firstClean = first.text.trimmingCharacters(in: .whitespacesAndNewlines)
    if first.maxX < 0.48 &&
      gap >= 0.035 &&
      firstClean.count <= 10 &&
      !(firstClean.first?.isNumber ?? false) &&
      !firstClean.contains("+") &&
      !firstClean.contains("-") &&
      !firstClean.contains("−") &&
      !firstClean.contains("¥") &&
      !firstClean.contains("￥") {
      let labelTrimmed = firstClean.trimmingCharacters(in: CharacterSet(charactersIn: ":："))
      let right = working.dropFirst().map { $0.text }.joined(separator: " ")
      if !labelTrimmed.isEmpty {
        return "\(labelTrimmed)：\(right)"
      }
    }

    return working.map { $0.text }.joined(separator: " ")
  }

  private static func looksLikeMainAmountRow(_ s: String) -> Bool {
    if s.contains("余额") ||
      s.contains("卡号") ||
      s.contains("尾号") ||
      s.contains("时间") ||
      s.contains("账号") ||
      s.contains("单号") ||
      s.contains("总资产") ||
      s.contains("累计收益") ||
      s.contains("昨日收益") ||
      s.contains("持有金额") ||
      s.contains("参考市值") {
      return false
    }
    let normalized = normalizeMoneyToken(s)
    return normalized.range(
      of: #"^(?:[+\-−]\s*[¥￥]?|[¥￥]\s*[+\-−]?)?\s*(?:\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?)$"#,
      options: .regularExpression
    ) != nil
  }

  private static func normalizeMoneyToken(_ s: String) -> String {
    var out = s
      .replacingOccurrences(of: "\u{3000}", with: " ")
      .replacingOccurrences(of: "＋", with: "+")
      .replacingOccurrences(of: "－", with: "-")
      .replacingOccurrences(of: "−", with: "-")
      .replacingOccurrences(of: "￥", with: "¥")
      // 剥离招行等金额右侧被 Vision 误读出来的圆圈问号/提示小图标（如 "- ¥ 520.00 ?" / "+ ¥ 0.50 (?)" / "+ ¥ 0.500" / "+ ¥ 0.30O"）
      .replacingOccurrences(
        of: #"(?:\s*(?:\(\s*[?？]\s*\)|\?\)|\(\?|[?？ⓘ①②③○◎©®]))+$"#,
        with: "",
        options: .regularExpression
      )
      .replacingOccurrences(
        of: #"(?<=\d\.\d{2})\s*[0OoQq@]+$"#,
        with: "",
        options: .regularExpression
      )
      .replacingOccurrences(
        of: #"(?<=\d\.\d{1,2})\s+[QoO0@]$"#,
        with: "",
        options: .regularExpression
      )
      // 精准还原数字间 OCR 中圆点小数（0·500 → 0.50，28·50 → 28.50），再清理游离中圆点（保留招行 + ·1.00 兼容）
      .replacingOccurrences(of: #"(\d)[·•](\d{2})0(?!\d)"#, with: "$1.$2", options: .regularExpression)
      .replacingOccurrences(of: #"(\d)[·•](\d{1,2})(?!\d)"#, with: "$1.$2", options: .regularExpression)
      .replacingOccurrences(of: "·", with: "")
      .replacingOccurrences(of: "•", with: "")
      .trimmingCharacters(in: .whitespacesAndNewlines)
    // 兼容招行粗体 ¥ 被 Vision 偶发误读为 Y（如 "+ Y 0.50" → "+¥0.50"）
    out = out.replacingOccurrences(
      of: #"^([+\-])\s*Y\s*(?=[Oo0-9])"#,
      with: "$1¥",
      options: .regularExpression
    )
    // 处理 OCR 偶发把 "1.00" / "0.84" 识别成 "+ ·1.00"、"+O.84"、"¥O.84"、"+ ¥ 1.00" 或 "9,42"
    out = out.replacingOccurrences(
      of: #"(?<=[+\-¥])\s*[Oo](?=[.,]?\d)"#,
      with: "0",
      options: .regularExpression
    )
    out = out.replacingOccurrences(
      of: #"(?<=[+\-¥])\s*[lI](?=[.,]?\d)"#,
      with: "1",
      options: .regularExpression
    )
    out = out.replacingOccurrences(of: #"\bO\."#, with: "0.", options: .regularExpression)
    out = out.replacingOccurrences(
      of: #"^([+\-])\s*([¥￥])\s*"#,
      with: "$1$2",
      options: .regularExpression
    )
    out = out.replacingOccurrences(
      of: #"^([+\-])\s+"#,
      with: "$1",
      options: .regularExpression
    )
    // 兼容 "0,500" / "0,300"（小数点误读成逗号 + 右侧圆圈 ? 误读成 0）→ "0.50" / "0.30"
    out = out.replacingOccurrences(
      of: #"^([+\-]?¥?\s*)0,(\d{2})0?$"#,
      with: "$10.$2",
      options: .regularExpression
    )
    if out.range(of: #"^(?:[+\-]\s*[¥]?|[¥]\s*[+\-]?)?\s*\d{1,7},\d{1,2}$"#, options: .regularExpression) != nil {
      out = out.replacingOccurrences(of: ",", with: ".")
    }
    // 兼容小数点整体漏读（如 "+¥050" / "+¥0500" / "+¥0300" → "+¥0.50" / "+¥0.30"；合法金额绝不会以 0 开头跟多位整数）
    out = out.replacingOccurrences(
      of: #"^([+\-]?¥?\s*)0(\d{2})0?$"#,
      with: "$10.$2",
      options: .regularExpression
    )
    return out
  }

  private static func hasUnclosedParen(_ s: String) -> Bool {
    let open = s.filter { $0 == "(" || $0 == "（" }.count
    let close = s.filter { $0 == ")" || $0 == "）" }.count
    return open > close
  }

  private static func cleanMainTitleCandidate(_ s: String) -> String {
    return s
      // 剥离微信商户主页顶部右侧的「♡ 喜欢 / 已关注 / 去逛逛 >」（兼容 formatRow 因水平留白拼出的「拼多多：♡ 喜欢」）
      .replacingOccurrences(
        of: #"[:：\s]*[♡♥❤🤍🩷○◯]?\s*(?:已?喜欢|已?关注|去逛逛)\s*[>＞›]*\s*$"#,
        with: "",
        options: .regularExpression
      )
      .replacingOccurrences(of: #"\s*[>＞›]\s*$"#, with: "", options: .regularExpression)
      .trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private static func looksLikeMainTitleRow(_ s: String) -> Bool {
    if s.count < 2 || s.count > 28 { return false }
    if genericTitles.contains(s) { return false }
    if s.contains("：") || s.contains(":") { return false }
    if s.contains("交易提醒") ||
      s.contains("人喜欢") ||
      s.contains("特价外卖") ||
      s.contains("小程序") ||
      s.contains("拼着买才便宜") ||
      s.contains("去逛逛") ||
      s.contains("交易详情") ||
      s.contains("查看商家订单") ||
      s.contains("先用后付") {
      return false
    }
    // 跳过脱敏个人姓名（如「张**」「**英」）与脱敏企业全称（如「抖***科***公*」「北***科***公*」）
    if s.range(of: #"^(?:[*＊]+\s*\p{Han}{1,2}|\p{Han}{1,2}\s*[*＊]+)$"#, options: .regularExpression) != nil {
      return false
    }
    let starCount = s.filter { $0 == "*" || $0 == "＊" }.count
    if starCount >= 3 && (s.contains("**") || s.contains("＊＊")) {
      return false
    }
    if s.range(of: #"^\d[\d\s:\-/.]*$"#, options: .regularExpression) != nil { return false }
    return true
  }

  private static func cgOrientation(from uiOrientation: UIImage.Orientation) -> CGImagePropertyOrientation {
    switch uiOrientation {
    case .up: return .up
    case .down: return .down
    case .left: return .left
    case .right: return .right
    case .upMirrored: return .upMirrored
    case .downMirrored: return .downMirrored
    case .leftMirrored: return .leftMirrored
    case .rightMirrored: return .rightMirrored
    @unknown default: return .up
    }
  }
}
