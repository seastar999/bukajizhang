import Foundation
import ActivityKit
import JavaScriptCore
import UserNotifications
import WidgetKit

private struct NativeAutoSettings: Codable {
  let autoNotifyStyle: String?
  let autoNotifySound: Bool?
}

struct PendingAutoEntry: Codable {
  let id: String
  let text: String
  let amount: Double
  let merchant: String
  let direction: String
  let categoryId: String?
  let categoryName: String
  // 新增字段全部可选：旧版本已经写在 pending-auto.json 里的记录
  // 没有这些键，不能因为升级就整批解码失败。
  let categoryPath: String?
  let categoryRootName: String?
  let categorySymbol: String?
  let categoryRootSymbol: String?
  let categoryColor: String
  let accountId: String?
  let accountName: String
  let accountTail: String?
  let accountSymbol: String?
  let matchedRuleId: String?
  let matchedParseRuleIds: [String]?
  let createdAt: Double
  let date: Double?
  let status: String?
  let transferFromId: String?
  let transferFromName: String?
  let transferToId: String?
  let transferToName: String?
}

struct NativeAutoResult: Sendable {
  let ok: Bool
  let amount: Double
  let amountText: String
  let merchant: String
  let direction: String
  let categoryId: String?
  let categoryName: String
  let categoryPath: String
  let categoryRootName: String
  let categorySymbol: String
  let categoryRootSymbol: String
  let categoryColor: String
  let accountId: String?
  let accountName: String
  let accountTail: String
  let accountSymbol: String
  let matchedRuleId: String?
  let matchedParseRuleIds: [String]?
  let date: Double
  let status: String
  let transferFromId: String?
  let transferFromName: String?
  let transferToId: String?
  let transferToName: String?
}

private struct HeadlessTransfer: Codable {
  let fromId: String
  let fromName: String
  let toId: String
  let toName: String
}

private struct HeadlessResult: Codable {
  let ok: Bool
  let reason: String?
  let message: String?
  let amount: Double?
  let merchant: String?
  let direction: String?
  let date: Double?
  let categoryId: String?
  let categoryName: String?
  let categoryPath: String?
  let categoryRootName: String?
  let categorySymbol: String?
  let categoryRootSymbol: String?
  let categoryColor: String?
  let accountId: String?
  let accountName: String?
  let accountTail: String?
  let accountSymbol: String?
  let matchedRuleId: String?
  let matchedParseRuleIds: [String]?
  let status: String?
  let transfer: HeadlessTransfer?
}

@available(iOS 16.2, *)
private actor ActivityCoordinator {
  static let shared = ActivityCoordinator()
  private var generation: Int = 0

  func showAndScheduleEnd(result: NativeAutoResult) async {
    guard ActivityAuthorizationInfo().areActivitiesEnabled else {
      return
    }

    generation += 1
    let currentGen = generation

    let state = AutoEntryAttributes.ContentState(
      amountText: result.amountText,
      categoryName: result.categoryName,
      categoryPath: result.categoryPath,
      categoryRootName: result.categoryRootName,
      categorySymbol: result.categorySymbol,
      categoryRootSymbol: result.categoryRootSymbol,
      accountName: result.accountName,
      accountTail: result.accountTail,
      accountSymbol: result.accountSymbol,
      merchant: result.merchant,
      direction: result.direction,
      colorHex: result.categoryColor
    )
    let attributes = AutoEntryAttributes(receivedAt: Date())
    let content = ActivityContent(
      state: state,
      staleDate: Date().addingTimeInterval(600)
    )

    var activity: Activity<AutoEntryAttributes>?
    let activeList = Activity<AutoEntryAttributes>.activities.filter { $0.activityState == .active }
    if let firstActive = activeList.first {
      await firstActive.update(content)
      activity = firstActive
      for extra in activeList.dropFirst() {
        await extra.end(nil, dismissalPolicy: .immediate)
      }
    } else {
      for old in Activity<AutoEntryAttributes>.activities {
        await old.end(nil, dismissalPolicy: .immediate)
      }
      do {
        activity = try Activity.request(attributes: attributes, content: content, pushType: nil)
      } catch {
        NSLog("[native-auto] Activity.request failed: %@", String(describing: error))
      }
    }

    guard let activity else { return }

    // 只让最后一次触发的 5 秒计时器负责关闭，避免提前关掉新触发的活动。
    try? await Task.sleep(nanoseconds: 5_000_000_000)
    if generation == currentGen {
      await activity.end(nil, dismissalPolicy: .immediate)
    }
  }

  func cleanupStale() async {
    let now = Date()
    for item in Activity<AutoEntryAttributes>.activities {
      if item.activityState != .active || now.timeIntervalSince(item.attributes.receivedAt) > 120 {
        await item.end(nil, dismissalPolicy: .immediate)
      }
    }
  }
}

enum NativeAutoEngine {
  private static func documentsURL() -> URL {
    FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
  }

  private static func snapshotDirectory() -> URL {
    documentsURL().appendingPathComponent("native", isDirectory: true)
  }

  private static func pendingDirectory() -> URL {
    documentsURL().appendingPathComponent("pending-auto", isDirectory: true)
  }

  private static func readString(_ url: URL) -> String? {
    try? String(contentsOf: url, encoding: .utf8)
  }

  /// 统一调用 JS 引擎（auto-engine.js）。
  /// 即使快照缺失也传回 "[]"，保证至少能识别出金额与时间。
  static func classify(_ text: String) -> NativeAutoResult {
    let fallback = NativeAutoResult(
      ok: false,
      amount: 0,
      amountText: "0.00",
      merchant: "一笔记录",
      direction: "expense",
      categoryId: nil,
      categoryName: "待分类",
      categoryPath: "待分类",
      categoryRootName: "待分类",
      categorySymbol: "tag.fill",
      categoryRootSymbol: "tag.fill",
      categoryColor: "#8E8E93",
      accountId: nil,
      accountName: "",
      accountTail: "",
      accountSymbol: "creditcard.fill",
      matchedRuleId: nil,
      matchedParseRuleIds: nil,
      date: Date().timeIntervalSince1970 * 1000,
      status: "pending",
      transferFromId: nil,
      transferFromName: nil,
      transferToId: nil,
      transferToName: nil
    )

    guard
      let scriptURL = Bundle.main.url(forResource: "auto-engine", withExtension: "js"),
      let script = readString(scriptURL)
    else {
      return fallback
    }

    let rules = readString(snapshotDirectory().appendingPathComponent("rules.json")) ?? "[]"
    let categories = readString(snapshotDirectory().appendingPathComponent("categories.json")) ?? "[]"
    let accounts = readString(snapshotDirectory().appendingPathComponent("accounts.json")) ?? "[]"
    let parseRules = readString(snapshotDirectory().appendingPathComponent("parse-rules.json")) ?? "[]"
    let clippedText = String(text.prefix(20_000))

    let context = JSContext()
    context?.exceptionHandler = { _, exception in
      NSLog("[native-auto] JS error: %@", exception?.toString() ?? "unknown")
    }
    context?.evaluateScript(script)

    guard
      let function = context?.objectForKeyedSubscript("classifyAutoText"),
      let value = function.call(withArguments: [
        clippedText,
        rules,
        categories,
        accounts,
        NSNumber(value: Date().timeIntervalSince1970 * 1000),
        parseRules,
      ]),
      let json = value.toString(),
      let data = json.data(using: .utf8),
      let parsed = try? JSONDecoder().decode(HeadlessResult.self, from: data),
      parsed.ok,
      let amount = parsed.amount,
      amount > 0
    else {
      return fallback
    }

    let direction = parsed.direction ?? "expense"
    let date = parsed.date ?? Date().timeIntervalSince1970 * 1000
    return NativeAutoResult(
      ok: true,
      amount: amount,
      amountText: String(format: "%.2f", amount),
      merchant: parsed.merchant ?? "一笔记录",
      direction: direction,
      categoryId: parsed.categoryId,
      categoryName: parsed.categoryName ?? "待分类",
      categoryPath: parsed.categoryPath ?? parsed.categoryName ?? "待分类",
      categoryRootName: parsed.categoryRootName ?? parsed.categoryName ?? "待分类",
      categorySymbol: parsed.categorySymbol ?? "tag.fill",
      categoryRootSymbol: parsed.categoryRootSymbol ?? "tag.fill",
      categoryColor: parsed.categoryColor ?? "#8E8E93",
      accountId: parsed.accountId,
      accountName: parsed.accountName ?? "",
      accountTail: parsed.accountTail ?? "",
      accountSymbol: parsed.accountSymbol ?? "creditcard.fill",
      matchedRuleId: parsed.matchedRuleId,
      matchedParseRuleIds: parsed.matchedParseRuleIds,
      date: date,
      status: parsed.status ?? (parsed.categoryId == nil ? "pending" : "auto"),
      transferFromId: parsed.transfer?.fromId,
      transferFromName: parsed.transfer?.fromName,
      transferToId: parsed.transfer?.toId,
      transferToName: parsed.transfer?.toName
    )
  }

  @discardableResult
  static func enqueue(_ result: NativeAutoResult, rawText: String) -> Bool {
    // 识别失败时不要入队，避免队列里出现 amount=0 的坏记录。
    guard result.ok, result.amount > 0 else { return false }

    let entry = PendingAutoEntry(
      id: UUID().uuidString,
      text: String(rawText.prefix(2000)),
      amount: result.amount,
      merchant: result.merchant,
      direction: result.direction,
      categoryId: result.categoryId,
      categoryName: result.categoryName,
      categoryPath: result.categoryPath,
      categoryRootName: result.categoryRootName,
      categorySymbol: result.categorySymbol,
      categoryRootSymbol: result.categoryRootSymbol,
      categoryColor: result.categoryColor,
      accountId: result.accountId,
      accountName: result.accountName,
      accountTail: result.accountTail,
      accountSymbol: result.accountSymbol,
      matchedRuleId: result.matchedRuleId,
      matchedParseRuleIds: result.matchedParseRuleIds,
      createdAt: Date().timeIntervalSince1970 * 1000,
      date: result.date,
      status: result.status,
      transferFromId: result.transferFromId,
      transferFromName: result.transferFromName,
      transferToId: result.transferToId,
      transferToName: result.transferToName
    )

    // 一条记录一个文件，避免并发 Intent 的「读数组 → append → 写回」互相覆盖。
    let dir = pendingDirectory()
    do {
      try FileManager.default.createDirectory(
        at: dir,
        withIntermediateDirectories: true,
        attributes: nil
      )
      let url = dir.appendingPathComponent("\(entry.id).json")
      let data = try JSONEncoder().encode(entry)
      do {
        try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
      } catch {
        try data.write(to: url, options: .atomic)
      }
      return true
    } catch {
      NSLog("[native-auto] enqueue write failed: %@", String(describing: error))
      return false
    }
  }

  @available(iOS 16.2, *)
  static func startActivity(_ result: NativeAutoResult) async {
    guard result.ok, result.amount > 0 else { return }
    await ActivityCoordinator.shared.showAndScheduleEnd(result: result)
  }

  private static func loadAutoSettings() -> (style: String, sound: Bool) {
    let url = snapshotDirectory().appendingPathComponent("settings.json")
    guard
      let data = try? Data(contentsOf: url),
      let decoded = try? JSONDecoder().decode(NativeAutoSettings.self, from: data)
    else {
      return ("island", true)
    }
    let style = decoded.autoNotifyStyle ?? "island"
    let sound = decoded.autoNotifySound ?? true
    return (style, sound)
  }

  /// 按主页单条账目的排版推送微信式系统顶部横幅通知
  static func postBannerNotification(_ result: NativeAutoResult, playSound: Bool) async {
    guard result.ok, result.amount > 0 else { return }
    let center = UNUserNotificationCenter.current()
    let settings = await center.notificationSettings()
    guard
      settings.authorizationStatus == .authorized ||
      settings.authorizationStatus == .provisional ||
      settings.authorizationStatus == .ephemeral
    else {
      return
    }

    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "HH:mm"
    let timeStr = formatter.string(from: Date(timeIntervalSince1970: result.date / 1000.0))

    let title: String
    let body: String

    if result.direction == "transfer" {
      let fromName = result.transferFromName ?? ""
      let toName = result.transferToName ?? ""
      let pairTitle = (!fromName.isEmpty && !toName.isEmpty) ? "\(fromName) → \(toName)" : result.merchant
      title = "\(pairTitle)  ¥\(result.amountText)"
      body = "\(timeStr) · 账户互转"
    } else {
      // 紧凑 2 行版，直接对齐首页单条账目排版：
      // 第 1 行：北京快手科技  +0.50（支出为 −26.00）
      // 第 2 行：18:04 · 招商银行 8842 · 待分类
      let sign = result.direction == "income" ? "+" : "−"
      title = "\(result.merchant)  \(sign)\(result.amountText)"

      let catLabel = result.categoryId == nil ? "待分类" : result.categoryPath
      var accPart = ""
      if !result.accountName.isEmpty {
        accPart = result.accountTail.isEmpty
          ? result.accountName
          : "\(result.accountName) \(result.accountTail)"
      } else if !result.accountTail.isEmpty {
        accPart = "尾号 \(result.accountTail)"
      }

      var metaParts = [timeStr]
      if !accPart.isEmpty {
        metaParts.append(accPart)
      }
      if !catLabel.isEmpty {
        metaParts.append(catLabel)
      }
      body = metaParts.joined(separator: " · ")
    }

    let content = UNMutableNotificationContent()
    content.title = title
    content.body = body
    if playSound {
      content.sound = .default
    }
    if #available(iOS 15.0, *) {
      content.interruptionLevel = .active
    }

    let request = UNNotificationRequest(
      identifier: "buka.auto.\(UUID().uuidString)",
      content: content,
      trigger: nil
    )
    do {
      try await center.add(request)
    } catch {
      NSLog("[native-auto] banner notification failed: %@", String(describing: error))
    }
  }

  /// 按用户在「我的 → 通知样式」选择的模式派发提醒（灵动岛 / 顶部横幅 / 同时 / 静默）
  @available(iOS 16.2, *)
  static func deliverNotification(_ result: NativeAutoResult) async {
    guard result.ok, result.amount > 0 else { return }
    let pref = loadAutoSettings()
    switch pref.style {
    case "silent":
      return
    case "banner":
      await postBannerNotification(result, playSound: pref.sound)
    case "both":
      await postBannerNotification(result, playSound: pref.sound)
      await startActivity(result)
    default:
      await startActivity(result)
    }
  }

  /// 快捷指令后台自动入账后，同步把这笔累加进桌面小组件共享快照并即时刷新桌面
  static func bumpWidgetSnapshotWithEntry(_ result: NativeAutoResult) {
    guard result.ok, result.amount > 0 else { return }
    guard let groupURL = FileManager.default.containerURL(
      forSecurityApplicationGroupIdentifier: "group.com.bukajizhang.ledger"
    ) else {
      return
    }
    let fileURL = groupURL.appendingPathComponent("widget-summary.json")
    guard
      let data = try? Data(contentsOf: fileURL),
      var dict = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    else {
      if #available(iOS 14.0, *) {
        WidgetCenter.shared.reloadAllTimelines()
      }
      return
    }

    let now = Date()
    let cal = Calendar.current
    let curYear = cal.component(.year, from: now)
    let curMonth = cal.component(.month, from: now)
    let curMonthKey = String(format: "%04d-%02d", curYear, curMonth)
    let entryDate = Date(timeIntervalSince1970: result.date / 1000.0)
    let entryInCurMonth =
      cal.component(.year, from: entryDate) == curYear &&
      cal.component(.month, from: entryDate) == curMonth
    let entryInToday = cal.isDate(entryDate, inSameDayAs: now)

    // 跨月自动清零月度累计，避免新月份 1 号仍把消费累加进上月
    let prevMonthKey = dict["monthKey"] as? String ?? ""
    if !prevMonthKey.isEmpty && prevMonthKey != curMonthKey {
      dict["monthKey"] = curMonthKey
      dict["monthLabel"] = "\(curMonth)月"
      dict["monthExpense"] = 0.0
      dict["monthIncome"] = 0.0
      dict["monthBalance"] = 0.0
      dict["monthlyBudget"] = 0.0
      dict["budgetRemaining"] = 0.0
      dict["budgetRatio"] = 0.0
      dict["topCategories"] = [[String: Any]]()
    }

    // 跨日自动清零今日统计，避免昨天的数据被并入今天
    if let prevUpdatedMs = dict["updatedAt"] as? Double, prevUpdatedMs > 0 {
      let prevUpdated = Date(timeIntervalSince1970: prevUpdatedMs / 1000.0)
      if !cal.isDate(prevUpdated, inSameDayAs: now) {
        dict["todayExpense"] = 0.0
        dict["todayIncome"] = 0.0
        dict["todayCount"] = 0
      }
    }

    let round2: (Double) -> Double = { ($0 * 100).rounded() / 100 }
    if result.direction == "expense" {
      if entryInCurMonth {
        let mExp = round2((dict["monthExpense"] as? Double ?? 0) + result.amount)
        dict["monthExpense"] = mExp
        let mInc = dict["monthIncome"] as? Double ?? 0
        dict["monthBalance"] = round2(mInc - mExp)
        let budget = dict["monthlyBudget"] as? Double ?? 0
        if budget > 0 {
          dict["budgetRemaining"] = round2(budget - mExp)
          dict["budgetRatio"] = ((mExp / budget) * 1000).rounded() / 1000
        }
        // 同步更新消费大类排行（如有同名大类则直接累加并重算占比）
        if var cats = dict["topCategories"] as? [[String: Any]], mExp > 0 {
          let rootName = result.categoryRootName.isEmpty ? result.categoryName : result.categoryRootName
          if let idx = cats.firstIndex(where: { ($0["name"] as? String) == rootName }) {
            let nextAmt = round2((cats[idx]["amount"] as? Double ?? 0) + result.amount)
            cats[idx]["amount"] = nextAmt
          } else if cats.count < 3 {
            cats.append([
              "name": rootName,
              "amount": round2(result.amount),
              "ratio": 0.0,
              "colorHex": result.categoryColor,
            ])
          }
          cats.sort { ($0["amount"] as? Double ?? 0) > ($1["amount"] as? Double ?? 0) }
          cats = cats.map { item in
            var copy = item
            let amt = copy["amount"] as? Double ?? 0
            copy["ratio"] = min(1.0, ((amt / mExp) * 1000).rounded() / 1000)
            return copy
          }
          dict["topCategories"] = Array(cats.prefix(3))
        }
      }
      if entryInToday {
        dict["todayExpense"] = round2((dict["todayExpense"] as? Double ?? 0) + result.amount)
        dict["todayCount"] = (dict["todayCount"] as? Int ?? 0) + 1
      }
      if let net = dict["netWorth"] as? Double {
        dict["netWorth"] = round2(net - result.amount)
      }
    } else if result.direction == "income" {
      if entryInCurMonth {
        let mInc = round2((dict["monthIncome"] as? Double ?? 0) + result.amount)
        dict["monthIncome"] = mInc
        let mExp = dict["monthExpense"] as? Double ?? 0
        dict["monthBalance"] = round2(mInc - mExp)
      }
      if entryInToday {
        dict["todayIncome"] = round2((dict["todayIncome"] as? Double ?? 0) + result.amount)
        dict["todayCount"] = (dict["todayCount"] as? Int ?? 0) + 1
      }
      if let net = dict["netWorth"] as? Double {
        dict["netWorth"] = round2(net + result.amount)
      }
    } else if entryInToday {
      dict["todayCount"] = (dict["todayCount"] as? Int ?? 0) + 1
    }

    dict["updatedAt"] = now.timeIntervalSince1970 * 1000

    let df = DateFormatter()
    df.dateFormat = entryInToday ? "HH:mm" : "M/d"
    let newRecent: [String: Any] = [
      "id": UUID().uuidString,
      "merchant": String(result.merchant.prefix(18)),
      "amount": round2(result.amount),
      "direction": result.direction,
      "categoryName": result.categoryName,
      "colorHex": result.categoryColor,
      "timeLabel": df.string(from: entryDate),
    ]
    var recents = (dict["recentTxns"] as? [[String: Any]]) ?? []
    recents.insert(newRecent, at: 0)
    dict["recentTxns"] = Array(recents.prefix(4))

    if let updated = try? JSONSerialization.data(withJSONObject: dict) {
      try? updated.write(to: fileURL, options: .atomic)
    }
    if #available(iOS 14.0, *) {
      WidgetCenter.shared.reloadAllTimelines()
    }
  }

  @available(iOS 16.2, *)
  static func cleanupStaleActivities() async {
    await ActivityCoordinator.shared.cleanupStale()
  }
}
