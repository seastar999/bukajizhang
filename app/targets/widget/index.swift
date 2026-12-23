import Foundation
import SwiftUI
import UIKit
import WidgetKit
import ActivityKit

@main
struct BukajizhangWidgetBundle: WidgetBundle {
  @WidgetBundleBuilder
  var body: some Widget {
    AutoEntryLiveActivity()
    LedgerSummaryWidget()
    NetWorthWidget()
    QuickEntryWidget()
    LedgerOverviewWidget()
  }
}

struct AutoEntryLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: AutoEntryAttributes.self) { context in
      LockScreenView(state: context.state)
        .widgetURL(URL(string: "bukajizhang://home"))
        .activityBackgroundTint(Color(hex: context.state.colorHex).opacity(0.10))
        .activitySystemActionForegroundColor(Color(hex: context.state.colorHex))
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          HStack(spacing: 7) {
            BrandMark(size: 24)
            Text(directionLabel(context.state.direction))
              .font(.system(size: 14, weight: .semibold))
              .foregroundStyle(.white.opacity(0.82))
          }
          .padding(.leading, 4)
        }

        DynamicIslandExpandedRegion(.trailing) {
          HStack(alignment: .firstTextBaseline, spacing: 2) {
            Text("¥")
              .font(.caption.weight(.semibold))
              .foregroundStyle(.white.opacity(0.65))
            Text(context.state.amountText)
              .font(.system(size: 21, weight: .bold, design: .rounded))
              .foregroundStyle(.white)
              .minimumScaleFactor(0.55)
              .lineLimit(1)
          }
          .padding(.trailing, 4)
        }

        DynamicIslandExpandedRegion(.bottom) {
          // 灵动岛底部单行居中显示，并按真实可用宽度逐档自动降级，绝不折行或溢出：
          // 1) 放得下：商户名 · [图标]大类 · [图标]小类 · [图标]账户 全部完整居中展示
          // 2) 超出宽度：自动隐藏小类，保留 商户名 · [图标]大类 · [图标]账户 完整居中展示
          // 3) 仍超出宽度：大类(优先级3)完整锁定，商户名与账户(同优先级1)按较短优先分配并尾部优雅省略
          ViewThatFits(in: .horizontal) {
            IslandBottomSingleRow(
              state: context.state,
              showSubcategory: true,
              allowTruncate: false
            )
            IslandBottomSingleRow(
              state: context.state,
              showSubcategory: false,
              allowTruncate: false
            )
            IslandBottomSingleRow(
              state: context.state,
              showSubcategory: false,
              allowTruncate: true
            )
          }
          .frame(maxWidth: .infinity, alignment: .center)
          .padding(.horizontal, 10)
          .padding(.vertical, 2)
        }
      } compactLeading: {
        BrandMark(size: 22)
      } compactTrailing: {
        Text("¥" + context.state.amountText)
          .font(.caption2.weight(.bold))
          .foregroundStyle(.white)
          .minimumScaleFactor(0.5)
          .lineLimit(1)
      } minimal: {
        BrandMark(size: 20)
      }
      .keylineTint(Color(hex: context.state.colorHex))
      .widgetURL(URL(string: "bukajizhang://home"))
    }
  }
}

private struct LockScreenView: View {
  let state: AutoEntryAttributes.ContentState

  var body: some View {
    HStack(alignment: .center, spacing: 12) {
      ZStack(alignment: .bottomTrailing) {
        BrandMark(size: 42)
        Image(systemName: directionSymbol(state.direction))
          .font(.system(size: 8, weight: .bold))
          .foregroundStyle(.white)
          .frame(width: 17, height: 17)
          .background(
            Circle().fill(Color(hex: state.colorHex))
          )
          .overlay(
            Circle().stroke(.white.opacity(0.9), lineWidth: 1)
          )
          .offset(x: 2, y: 2)
      }

      VStack(alignment: .leading, spacing: 4) {
        Text(state.merchant)
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(.primary)
          .lineLimit(1)
          .minimumScaleFactor(0.75)

        ViewThatFits(in: .horizontal) {
          LockMetaRow(state: state, showSubcategory: true, allowAccountTruncate: false)
          LockMetaRow(state: state, showSubcategory: false, allowAccountTruncate: false)
          LockMetaRow(state: state, showSubcategory: false, allowAccountTruncate: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }

      Spacer(minLength: 4)

      HStack(alignment: .firstTextBaseline, spacing: 2) {
        Text("¥")
          .font(.caption.weight(.semibold))
          .foregroundStyle(.secondary)
        Text(state.amountText)
          .font(.system(size: 23, weight: .bold, design: .rounded))
          .foregroundStyle(.primary)
          .minimumScaleFactor(0.65)
          .lineLimit(1)
      }
      .layoutPriority(1)
    }
    .padding(15)
  }
}

private struct IslandBottomSingleRow: View {
  let state: AutoEntryAttributes.ContentState
  let showSubcategory: Bool
  let allowTruncate: Bool

  var body: some View {
    let merchantText = state.merchant.trimmingCharacters(in: .whitespacesAndNewlines)
    let hasRoot = !state.categoryRootName.isEmpty
    let hasSub = showSubcategory && hasRoot && state.categoryRootName != state.categoryName && !state.categoryName.isEmpty
    let rootTitle = hasRoot ? state.categoryRootName : state.categoryName
    let rootSymbol = hasRoot ? state.categoryRootSymbol : state.categorySymbol
    let accRaw = accountLabel(state)
    let acc = accRaw == merchantText ? "" : accRaw

    HStack(spacing: 5) {
      if !merchantText.isEmpty {
        Text(merchantText)
          .font(.system(size: 13.5, weight: .semibold))
          .foregroundStyle(.white)
          .lineLimit(1)
          .truncationMode(.tail)
          .fixedSize(horizontal: !allowTruncate, vertical: false)
          .layoutPriority(1)
      }

      if !rootTitle.isEmpty {
        if !merchantText.isEmpty {
          Text("·")
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(.white.opacity(0.35))
            .fixedSize(horizontal: true, vertical: false)
        }

        HStack(spacing: 3) {
          Image(systemName: rootSymbol)
            .font(.system(size: 9.5, weight: .semibold))
            .foregroundStyle(Color(hex: state.colorHex))
          Text(rootTitle)
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(.white.opacity(0.86))
            .lineLimit(1)
          if hasSub {
            Text("·")
              .font(.system(size: 11.5, weight: .medium))
              .foregroundStyle(.white.opacity(0.35))
            Image(systemName: state.categorySymbol)
              .font(.system(size: 9.5, weight: .semibold))
              .foregroundStyle(Color(hex: state.colorHex))
            Text(state.categoryName)
              .font(.system(size: 12, weight: .semibold))
              .foregroundStyle(.white.opacity(0.86))
              .lineLimit(1)
          }
        }
        .fixedSize(horizontal: true, vertical: false)
        .layoutPriority(3)
      }

      if !acc.isEmpty {
        if !merchantText.isEmpty || !rootTitle.isEmpty {
          Text("·")
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(.white.opacity(0.35))
            .fixedSize(horizontal: true, vertical: false)
        }

        HStack(spacing: 3) {
          Image(systemName: state.accountSymbol)
            .font(.system(size: 9.5, weight: .semibold))
            .foregroundStyle(.white.opacity(0.45))
          Text(acc)
            .font(.system(size: 11.5, weight: .medium))
            .foregroundStyle(.white.opacity(0.62))
            .lineLimit(1)
            .truncationMode(.tail)
        }
        .fixedSize(horizontal: !allowTruncate, vertical: false)
        .layoutPriority(1)
      }
    }
    .lineLimit(1)
  }
}

private struct LockMetaRow: View {
  let state: AutoEntryAttributes.ContentState
  let showSubcategory: Bool
  let allowAccountTruncate: Bool

  var body: some View {
    let hasRoot = !state.categoryRootName.isEmpty
    let hasSub = showSubcategory && hasRoot && state.categoryRootName != state.categoryName && !state.categoryName.isEmpty
    let rootTitle = hasRoot ? state.categoryRootName : state.categoryName
    let rootSymbol = hasRoot ? state.categoryRootSymbol : state.categorySymbol
    let acc = accountLabel(state)

    HStack(spacing: 6) {
      HStack(spacing: 3) {
        Image(systemName: rootSymbol)
          .font(.system(size: 8.5, weight: .semibold))
          .foregroundStyle(Color(hex: state.colorHex))
        Text(rootTitle)
          .font(.caption2.weight(.semibold))
          .foregroundStyle(.secondary)
          .lineLimit(1)
        if hasSub {
          Text("·")
            .font(.caption2.weight(.medium))
            .foregroundStyle(.tertiary)
          Image(systemName: state.categorySymbol)
            .font(.system(size: 8.5, weight: .semibold))
            .foregroundStyle(Color(hex: state.colorHex))
          Text(state.categoryName)
            .font(.caption2.weight(.semibold))
            .foregroundStyle(.secondary)
            .lineLimit(1)
        }
      }
      .fixedSize(horizontal: true, vertical: false)
      .layoutPriority(2)

      if !acc.isEmpty {
        HStack(spacing: 2) {
          Image(systemName: state.accountSymbol)
            .font(.system(size: 8, weight: .semibold))
            .foregroundStyle(.secondary)
          Text(acc)
            .font(.caption2.weight(.medium))
            .foregroundStyle(.secondary)
            .lineLimit(1)
            .truncationMode(.tail)
        }
        .fixedSize(horizontal: !allowAccountTruncate, vertical: false)
        .layoutPriority(1)
      }
    }
    .lineLimit(1)
  }
}

private struct BrandMark: View {
  let size: CGFloat

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: size * 0.26, style: .continuous)
    Image("BrandMark")
      .resizable()
      .interpolation(.high)
      .scaledToFill()
      .frame(width: size, height: size)
      .clipShape(shape)
      .overlay(
        shape.stroke(.white.opacity(0.28), lineWidth: 0.6)
      )
  }
}

private func accountLabel(_ state: AutoEntryAttributes.ContentState) -> String {
  if !state.accountName.isEmpty {
    if !state.accountTail.isEmpty {
      return "\(state.accountName) \(state.accountTail)"
    }
    return state.accountName
  }
  if !state.accountTail.isEmpty {
    return "尾号 \(state.accountTail)"
  }
  return ""
}

private func directionLabel(_ direction: String) -> String {
  switch direction {
  case "income": return "收入"
  case "transfer": return "互转"
  default: return "支出"
  }
}

private func directionSymbol(_ direction: String) -> String {
  switch direction {
  case "income": return "arrow.down.left"
  case "transfer": return "arrow.left.arrow.right"
  default: return "arrow.up.right"
  }
}

private extension Color {
  init(hex: String) {
    let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
    var value: UInt64 = 0
    Scanner(string: cleaned).scanHexInt64(&value)
    let r, g, b, a: Double
    switch cleaned.count {
    case 3:
      let r4 = (value >> 8) & 0xF
      let g4 = (value >> 4) & 0xF
      let b4 = value & 0xF
      r = Double((r4 << 4) | r4) / 255
      g = Double((g4 << 4) | g4) / 255
      b = Double((b4 << 4) | b4) / 255
      a = 1
    case 6:
      r = Double((value >> 16) & 0xFF) / 255
      g = Double((value >> 8) & 0xFF) / 255
      b = Double(value & 0xFF) / 255
      a = 1
    case 8:
      r = Double((value >> 24) & 0xFF) / 255
      g = Double((value >> 16) & 0xFF) / 255
      b = Double((value >> 8) & 0xFF) / 255
      a = Double(value & 0xFF) / 255
    default:
      r = 0.5
      g = 0.5
      b = 0.5
      a = 1
    }
    self.init(red: r, green: g, blue: b, opacity: a)
  }
}

// MARK: - iOS 桌面小组件共享数据模型 & TimelineProvider

private struct WidgetRecentTxn: Codable, Identifiable {
  let id: String
  let merchant: String
  let amount: Double
  let direction: String
  let categoryName: String
  let colorHex: String
  let timeLabel: String
}

private struct WidgetTopCategory: Codable {
  let name: String
  let amount: Double
  let ratio: Double
  let colorHex: String
}

private struct WidgetAccountItem: Codable {
  let name: String
  let balance: Double
  let kind: String
  let repayLabel: String?
}

private struct WidgetRepayItem: Codable {
  let name: String
  let amount: Double
  let daysLeft: Int
  let label: String
  let urgent: Bool
}

private struct WidgetSummarySnapshot: Codable {
  let version: Int?
  let monthKey: String
  let monthLabel: String
  let monthExpense: Double
  let monthIncome: Double
  let monthBalance: Double
  let todayExpense: Double
  let todayIncome: Double
  let todayCount: Int
  let monthlyBudget: Double
  let budgetRemaining: Double
  let budgetRatio: Double
  let netWorth: Double
  let totalAssets: Double
  let totalLiabilities: Double
  let accentHex: String
  let privacyHidden: Bool
  let topCategories: [WidgetTopCategory]
  let recentTxns: [WidgetRecentTxn]
  let topAccounts: [WidgetAccountItem]
  let upcomingRepays: [WidgetRepayItem]
  let updatedAt: Double

  static var placeholder: WidgetSummarySnapshot {
    let cal = Calendar.current
    let month = cal.component(.month, from: Date())
    return WidgetSummarySnapshot(
      version: 1,
      monthKey: "",
      monthLabel: "\(month)月",
      monthExpense: 1976.45,
      monthIncome: 3280.00,
      monthBalance: 1303.55,
      todayExpense: 28.50,
      todayIncome: 0,
      todayCount: 2,
      monthlyBudget: 3000,
      budgetRemaining: 1023.55,
      budgetRatio: 0.659,
      netWorth: 12896.30,
      totalAssets: 13651.40,
      totalLiabilities: 755.10,
      accentHex: "#3B82F6",
      privacyHidden: false,
      topCategories: [
        WidgetTopCategory(name: "餐饮", amount: 890.20, ratio: 0.45, colorHex: "#F59E0B"),
        WidgetTopCategory(name: "购物", amount: 540.00, ratio: 0.27, colorHex: "#FF2D55"),
        WidgetTopCategory(name: "交通", amount: 245.50, ratio: 0.12, colorHex: "#3B82F6"),
      ],
      recentTxns: [
        WidgetRecentTxn(id: "p1", merchant: "瑞幸咖啡", amount: 18.50, direction: "expense", categoryName: "咖啡", colorHex: "#F59E0B", timeLabel: "09:15"),
        WidgetRecentTxn(id: "p2", merchant: "地铁通勤", amount: 6.00, direction: "expense", categoryName: "交通", colorHex: "#3B82F6", timeLabel: "08:30"),
        WidgetRecentTxn(id: "p3", merchant: "超市采购", amount: 42.80, direction: "expense", categoryName: "日用", colorHex: "#10B981", timeLabel: "昨天"),
      ],
      topAccounts: [
        WidgetAccountItem(name: "微众银行", balance: 12840.00, kind: "asset", repayLabel: nil),
        WidgetAccountItem(name: "招商信用卡", balance: 755.10, kind: "liability", repayLabel: "3天后还款"),
        WidgetAccountItem(name: "余额宝", balance: 811.40, kind: "asset", repayLabel: nil),
      ],
      upcomingRepays: [
        WidgetRepayItem(name: "招商信用卡", amount: 755.10, daysLeft: 3, label: "3天后还款", urgent: false),
      ],
      updatedAt: Date().timeIntervalSince1970 * 1000
    )
  }

  static var emptyLive: WidgetSummarySnapshot {
    let cal = Calendar.current
    let now = Date()
    let month = cal.component(.month, from: now)
    let year = cal.component(.year, from: now)
    return WidgetSummarySnapshot(
      version: 1,
      monthKey: String(format: "%04d-%02d", year, month),
      monthLabel: "\(month)月",
      monthExpense: 0,
      monthIncome: 0,
      monthBalance: 0,
      todayExpense: 0,
      todayIncome: 0,
      todayCount: 0,
      monthlyBudget: 0,
      budgetRemaining: 0,
      budgetRatio: 0,
      netWorth: 0,
      totalAssets: 0,
      totalLiabilities: 0,
      accentHex: "#3B82F6",
      privacyHidden: false,
      topCategories: [],
      recentTxns: [],
      topAccounts: [],
      upcomingRepays: [],
      updatedAt: now.timeIntervalSince1970 * 1000
    )
  }

  /// 跨日 / 跨月自动校准：零点过后即使用户尚未打开 App，今日开销与新月份统计也不会残留昨日/上月旧数。
  func normalizedForDate(_ now: Date) -> WidgetSummarySnapshot {
    let cal = Calendar.current
    let curYear = cal.component(.year, from: now)
    let curMonth = cal.component(.month, from: now)
    let curMonthKey = String(format: "%04d-%02d", curYear, curMonth)
    let isNewMonth = !monthKey.isEmpty && monthKey != curMonthKey
    let updatedDate = Date(timeIntervalSince1970: updatedAt / 1000.0)
    let isNewDay = updatedAt > 0 && !cal.isDate(updatedDate, inSameDayAs: now)
    if !isNewMonth && !isNewDay { return self }

    return WidgetSummarySnapshot(
      version: version,
      monthKey: isNewMonth ? curMonthKey : monthKey,
      monthLabel: isNewMonth ? "\(curMonth)月" : monthLabel,
      monthExpense: isNewMonth ? 0 : monthExpense,
      monthIncome: isNewMonth ? 0 : monthIncome,
      monthBalance: isNewMonth ? 0 : monthBalance,
      todayExpense: 0,
      todayIncome: 0,
      todayCount: 0,
      monthlyBudget: isNewMonth ? 0 : monthlyBudget,
      budgetRemaining: isNewMonth ? 0 : budgetRemaining,
      budgetRatio: isNewMonth ? 0 : budgetRatio,
      netWorth: netWorth,
      totalAssets: totalAssets,
      totalLiabilities: totalLiabilities,
      accentHex: accentHex,
      privacyHidden: privacyHidden,
      topCategories: isNewMonth ? [] : topCategories,
      recentTxns: recentTxns,
      topAccounts: topAccounts,
      upcomingRepays: upcomingRepays,
      updatedAt: updatedAt
    )
  }

  static func loadFromSharedGroup() -> WidgetSummarySnapshot? {
    guard let groupURL = FileManager.default.containerURL(
      forSecurityApplicationGroupIdentifier: "group.com.bukajizhang.ledger"
    ) else {
      return nil
    }
    let fileURL = groupURL.appendingPathComponent("widget-summary.json")
    guard let data = try? Data(contentsOf: fileURL) else { return nil }
    return try? JSONDecoder().decode(WidgetSummarySnapshot.self, from: data)
  }
}

private struct LedgerWidgetEntry: TimelineEntry {
  let date: Date
  let snapshot: WidgetSummarySnapshot
  let hasLiveData: Bool
}

private struct LedgerWidgetProvider: TimelineProvider {
  func placeholder(in context: Context) -> LedgerWidgetEntry {
    LedgerWidgetEntry(date: Date(), snapshot: .placeholder, hasLiveData: true)
  }

  func getSnapshot(in context: Context, completion: @escaping (LedgerWidgetEntry) -> Void) {
    if context.isPreview {
      completion(LedgerWidgetEntry(date: Date(), snapshot: .placeholder, hasLiveData: true))
      return
    }
    let now = Date()
    if let live = WidgetSummarySnapshot.loadFromSharedGroup() {
      completion(LedgerWidgetEntry(date: now, snapshot: live.normalizedForDate(now), hasLiveData: true))
    } else {
      completion(LedgerWidgetEntry(date: now, snapshot: .emptyLive, hasLiveData: false))
    }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<LedgerWidgetEntry>) -> Void) {
    let now = Date()
    let cal = Calendar.current
    let entry: LedgerWidgetEntry
    if let live = WidgetSummarySnapshot.loadFromSharedGroup() {
      entry = LedgerWidgetEntry(date: now, snapshot: live.normalizedForDate(now), hasLiveData: true)
    } else {
      entry = LedgerWidgetEntry(date: now, snapshot: .emptyLive, hasLiveData: false)
    }
    let halfHourLater = cal.date(byAdding: .minute, value: 30, to: now) ?? now.addingTimeInterval(1800)
    let nextMidnight = cal.date(byAdding: .day, value: 1, to: cal.startOfDay(for: now)) ?? halfHourLater
    let nextRefresh = min(halfHourLater, nextMidnight)
    completion(Timeline(entries: [entry], policy: .after(nextRefresh)))
  }
}

private func wFmtMoney(_ val: Double, hidden: Bool, compact: Bool = false) -> String {
  if hidden { return "****" }
  let safeVal = val.isFinite ? val : 0
  let absVal = abs(safeVal)
  let sign = safeVal < -0.004 ? "-" : ""
  if compact && absVal >= 10_000 {
    return String(format: "%@¥%.1f万", sign, absVal / 10_000.0)
  }
  let nf = NumberFormatter()
  nf.numberStyle = .decimal
  nf.minimumFractionDigits = absVal >= 1000 && compact ? 0 : 2
  nf.maximumFractionDigits = absVal >= 1000 && compact ? 0 : 2
  let numStr = nf.string(from: NSNumber(value: absVal)) ?? String(format: "%.2f", absVal)
  return "\(sign)¥\(numStr)"
}

private extension View {
  @ViewBuilder
  func bukaWidgetBackground() -> some View {
    if #available(iOS 17.0, *) {
      self.containerBackground(.background, for: .widget)
    } else {
      self
        .padding(14)
        .background(Color(UIColor.systemBackground))
    }
  }
}

private struct WidgetProgressBar: View {
  let ratio: Double
  let tint: Color

  var body: some View {
    GeometryReader { geo in
      let clamped = min(1.0, max(0.0, ratio))
      ZStack(alignment: .leading) {
        Capsule().fill(Color.primary.opacity(0.08))
        Capsule()
          .fill(tint)
          .frame(width: max(clamped > 0 ? 5 : 0, geo.size.width * clamped))
      }
    }
    .frame(height: 6)
  }
}

private struct WidgetEmptyStateView: View {
  let accent: Color

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack {
        BrandMark(size: 20)
        Text("咘咔记账")
          .font(.system(size: 12, weight: .semibold))
          .foregroundStyle(.secondary)
        Spacer()
      }
      Spacer()
      Text("打开 App 同步账本")
        .font(.system(size: 13, weight: .semibold))
      Text("轻点即可快速记一笔")
        .font(.system(size: 11))
        .foregroundStyle(.secondary)
    }
    .widgetURL(URL(string: "bukajizhang://add"))
    .bukaWidgetBackground()
  }
}

// MARK: - 小组件 1：月度支出与预算（2×2、4×2、锁屏矩形条）

struct LedgerSummaryWidget: Widget {
  let kind: String = "LedgerSummaryWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: LedgerWidgetProvider()) { entry in
      LedgerSummaryWidgetView(entry: entry)
    }
    .configurationDisplayName("月度支出与预算")
    .description("一眼掌握本月支出、预算进度与最近流水，点按直达记一笔。")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
  }
}

private struct LedgerSummaryWidgetView: View {
  let entry: LedgerWidgetEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    let s = entry.snapshot
    let accent = Color(hex: s.accentHex)
    let overBudget = s.monthlyBudget > 0 && s.budgetRemaining < 0
    let barColor: Color = overBudget ? .red : (s.budgetRatio >= 0.85 ? .orange : accent)

    if !entry.hasLiveData && family != .accessoryRectangular {
      WidgetEmptyStateView(accent: accent)
    } else {
      switch family {
      case .accessoryRectangular:
        VStack(alignment: .leading, spacing: 3) {
          HStack(spacing: 4) {
            Image(systemName: "yensign.circle.fill")
              .font(.system(size: 11))
            Text("\(s.monthLabel)支出")
              .font(.system(size: 11, weight: .semibold))
            Spacer()
            if s.monthlyBudget > 0 {
              Text("\(Int(min(999, max(0, (s.budgetRatio.isFinite ? s.budgetRatio : 0) * 100))))%")
                .font(.system(size: 10, weight: .semibold))
            }
          }
          Text(wFmtMoney(s.monthExpense, hidden: s.privacyHidden))
            .font(.system(size: 17, weight: .bold, design: .rounded))
            .minimumScaleFactor(0.7)
            .lineLimit(1)
          if s.monthlyBudget > 0 {
            ProgressView(value: min(1.0, max(0.0, s.budgetRatio)))
          }
        }
        .widgetURL(URL(string: "bukajizhang://add"))
        .bukaWidgetBackground()

      case .systemMedium:
        HStack(spacing: 12) {
          VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 5) {
              BrandMark(size: 16)
              Text("\(s.monthLabel)支出")
                .font(.system(size: 11.5, weight: .semibold))
                .foregroundStyle(.secondary)
            }
            Text(wFmtMoney(s.monthExpense, hidden: s.privacyHidden))
              .font(.system(size: 20, weight: .bold, design: .rounded))
              .minimumScaleFactor(0.65)
              .lineLimit(1)
              .padding(.top, 1)

            if s.monthlyBudget > 0 {
              Text(
                overBudget
                  ? "超支 \(wFmtMoney(abs(s.budgetRemaining), hidden: s.privacyHidden, compact: true))"
                  : "预算剩 \(wFmtMoney(s.budgetRemaining, hidden: s.privacyHidden, compact: true))"
              )
              .font(.system(size: 10.5, weight: .medium))
              .foregroundStyle(overBudget ? .red : .secondary)
              .lineLimit(1)
              WidgetProgressBar(ratio: s.budgetRatio, tint: barColor)
                .padding(.top, 2)
            } else {
              Text("收入 \(wFmtMoney(s.monthIncome, hidden: s.privacyHidden, compact: true))")
                .font(.system(size: 10.5))
                .foregroundStyle(.secondary)
                .lineLimit(1)
            }

            Spacer(minLength: 4)
            Link(destination: URL(string: "bukajizhang://add")!) {
              HStack(spacing: 4) {
                Image(systemName: "plus")
                  .font(.system(size: 10.5, weight: .bold))
                Text("记一笔")
                  .font(.system(size: 11.5, weight: .semibold))
              }
              .foregroundStyle(accent)
              .frame(maxWidth: .infinity)
              .padding(.vertical, 5)
              .background(accent.opacity(0.12), in: Capsule())
            }
          }
          .frame(width: 126)

          Rectangle()
            .fill(Color.primary.opacity(0.08))
            .frame(width: 0.75)

          VStack(alignment: .leading, spacing: 6) {
            Text("最近记录")
              .font(.system(size: 10.5, weight: .semibold))
              .foregroundStyle(.secondary)
            if s.recentTxns.isEmpty {
              Spacer()
              Text("本月还没有流水")
                .font(.system(size: 12))
                .foregroundStyle(.secondary)
              Spacer()
            } else {
              ForEach(s.recentTxns.prefix(3)) { item in
                HStack(spacing: 6) {
                  Circle()
                    .fill(Color(hex: item.colorHex))
                    .frame(width: 7, height: 7)
                  Text(item.merchant)
                    .font(.system(size: 12, weight: .medium))
                    .lineLimit(1)
                  Spacer(minLength: 4)
                  Text(
                    s.privacyHidden
                      ? "****"
                      : "\(item.direction == "income" ? "+" : item.direction == "transfer" ? "" : "-")\(String(format: "%.2f", item.amount))"
                  )
                  .font(.system(size: 12, weight: .semibold, design: .rounded))
                  .foregroundStyle(item.direction == "income" ? Color(hex: "#16A34A") : .primary)
                  .lineLimit(1)
                }
              }
              Spacer(minLength: 0)
            }
          }
        }
        .bukaWidgetBackground()

      default:
        VStack(alignment: .leading, spacing: 4) {
          HStack {
            Text("\(s.monthLabel)支出")
              .font(.system(size: 11.5, weight: .semibold))
              .foregroundStyle(.secondary)
            Spacer()
            Image(systemName: "plus.circle.fill")
              .font(.system(size: 16))
              .foregroundStyle(accent)
          }

          Spacer(minLength: 4)

          Text(wFmtMoney(s.monthExpense, hidden: s.privacyHidden))
            .font(.system(size: 22, weight: .bold, design: .rounded))
            .minimumScaleFactor(0.6)
            .lineLimit(1)
          Text("今日 \(wFmtMoney(s.todayExpense, hidden: s.privacyHidden, compact: true))")
            .font(.system(size: 11))
            .foregroundStyle(.secondary)
            .lineLimit(1)

          Spacer(minLength: 6)

          if s.monthlyBudget > 0 {
            HStack {
              Text("预算 \(Int(min(999, max(0, (s.budgetRatio.isFinite ? s.budgetRatio : 0) * 100))))%")
                .font(.system(size: 10, weight: .medium))
                .foregroundStyle(overBudget ? .red : .secondary)
              Spacer()
              Text(
                overBudget
                  ? "超 \(wFmtMoney(abs(s.budgetRemaining), hidden: s.privacyHidden, compact: true))"
                  : "剩 \(wFmtMoney(s.budgetRemaining, hidden: s.privacyHidden, compact: true))"
              )
              .font(.system(size: 10, weight: .semibold))
              .foregroundStyle(overBudget ? .red : .primary)
              .lineLimit(1)
            }
            WidgetProgressBar(ratio: s.budgetRatio, tint: barColor)
          } else {
            HStack {
              Text("结余")
                .font(.system(size: 10.5))
                .foregroundStyle(.secondary)
              Spacer()
              Text(wFmtMoney(s.monthBalance, hidden: s.privacyHidden, compact: true))
                .font(.system(size: 11, weight: .semibold, design: .rounded))
                .foregroundStyle(s.monthBalance >= 0 ? Color(hex: "#16A34A") : .red)
            }
          }
        }
        .widgetURL(URL(string: "bukajizhang://add"))
        .bukaWidgetBackground()
      }
    }
  }
}

// MARK: - 小组件 2：净资产与负债概览（2×2、4×2，含临近还款微提示）

struct NetWorthWidget: Widget {
  let kind: String = "NetWorthWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: LedgerWidgetProvider()) { entry in
      NetWorthWidgetView(entry: entry)
    }
    .configurationDisplayName("净资产与负债")
    .description("随时查看净资产、重点账户余额与临近负债还款提醒。")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

private struct NetWorthWidgetView: View {
  let entry: LedgerWidgetEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    let s = entry.snapshot
    let accent = Color(hex: s.accentHex)

    if !entry.hasLiveData {
      WidgetEmptyStateView(accent: accent)
    } else if family == .systemMedium {
      HStack(spacing: 12) {
        VStack(alignment: .leading, spacing: 4) {
          HStack(spacing: 5) {
            Image(systemName: "wallet.pass.fill")
              .font(.system(size: 11.5))
              .foregroundStyle(accent)
            Text("净资产")
              .font(.system(size: 11.5, weight: .semibold))
              .foregroundStyle(.secondary)
          }
          Text(wFmtMoney(s.netWorth, hidden: s.privacyHidden))
            .font(.system(size: 20, weight: .bold, design: .rounded))
            .minimumScaleFactor(0.6)
            .lineLimit(1)
            .padding(.top, 2)

          Spacer(minLength: 4)

          HStack {
            Text("资产")
              .font(.system(size: 10.5))
              .foregroundStyle(.secondary)
            Spacer()
            Text(wFmtMoney(s.totalAssets, hidden: s.privacyHidden, compact: true))
              .font(.system(size: 11, weight: .semibold, design: .rounded))
          }
          HStack {
            Text("负债")
              .font(.system(size: 10.5))
              .foregroundStyle(.secondary)
            Spacer()
            Text(wFmtMoney(s.totalLiabilities, hidden: s.privacyHidden, compact: true))
              .font(.system(size: 11, weight: .semibold, design: .rounded))
              .foregroundStyle(s.totalLiabilities > 0 ? .red : .secondary)
          }
        }
        .frame(width: 126)

        Rectangle()
          .fill(Color.primary.opacity(0.08))
          .frame(width: 0.75)

        VStack(alignment: .leading, spacing: 6) {
          HStack {
            Text(s.upcomingRepays.isEmpty ? "重点账户" : "账户与还款")
              .font(.system(size: 10.5, weight: .semibold))
              .foregroundStyle(.secondary)
            Spacer()
            if !s.upcomingRepays.isEmpty {
              Text("\(s.upcomingRepays.count)笔临近")
                .font(.system(size: 9.5, weight: .bold))
                .foregroundStyle(.orange)
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .background(Color.orange.opacity(0.14), in: Capsule())
            }
          }
          if s.topAccounts.isEmpty {
            Spacer()
            Text("在资产页添加账户后显示")
              .font(.system(size: 11.5))
              .foregroundStyle(.secondary)
            Spacer()
          } else {
            ForEach(Array(s.topAccounts.prefix(3).enumerated()), id: \.offset) { _, acc in
              HStack(spacing: 5) {
                Text(acc.name)
                  .font(.system(size: 12, weight: .medium))
                  .lineLimit(1)
                if let rep = acc.repayLabel, !rep.isEmpty {
                  Text(rep)
                    .font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(.orange)
                    .padding(.horizontal, 4)
                    .padding(.vertical, 1)
                    .background(Color.orange.opacity(0.14), in: Capsule())
                    .lineLimit(1)
                }
                Spacer(minLength: 4)
                Text(wFmtMoney(acc.balance, hidden: s.privacyHidden, compact: true))
                  .font(.system(size: 11.5, weight: .semibold, design: .rounded))
                  .foregroundStyle(acc.kind == "liability" && acc.balance > 0 ? .red : .primary)
                  .lineLimit(1)
              }
            }
            Spacer(minLength: 0)
          }
        }
      }
      .widgetURL(URL(string: "bukajizhang://home"))
      .bukaWidgetBackground()
    } else {
      VStack(alignment: .leading, spacing: 4) {
        HStack {
          Text("净资产")
            .font(.system(size: 11.5, weight: .semibold))
            .foregroundStyle(.secondary)
          Spacer()
          if let firstRep = s.upcomingRepays.first {
            Text(firstRep.label)
              .font(.system(size: 9.5, weight: .bold))
              .foregroundStyle(firstRep.urgent ? .red : .orange)
              .padding(.horizontal, 5)
              .padding(.vertical, 2)
              .background((firstRep.urgent ? Color.red : Color.orange).opacity(0.14), in: Capsule())
          } else {
            Image(systemName: "wallet.pass.fill")
              .font(.system(size: 12))
              .foregroundStyle(accent)
          }
        }

        Spacer(minLength: 4)

        Text(wFmtMoney(s.netWorth, hidden: s.privacyHidden))
          .font(.system(size: 21, weight: .bold, design: .rounded))
          .minimumScaleFactor(0.55)
          .lineLimit(1)

        Spacer(minLength: 6)

        VStack(spacing: 3) {
          HStack {
            Text("总资产")
              .font(.system(size: 10.5))
              .foregroundStyle(.secondary)
            Spacer()
            Text(wFmtMoney(s.totalAssets, hidden: s.privacyHidden, compact: true))
              .font(.system(size: 10.5, weight: .semibold, design: .rounded))
          }
          HStack {
            Text("总负债")
              .font(.system(size: 10.5))
              .foregroundStyle(.secondary)
            Spacer()
            Text(wFmtMoney(s.totalLiabilities, hidden: s.privacyHidden, compact: true))
              .font(.system(size: 10.5, weight: .semibold, design: .rounded))
              .foregroundStyle(s.totalLiabilities > 0 ? .red : .secondary)
          }
        }
      }
      .widgetURL(URL(string: "bukajizhang://home"))
      .bukaWidgetBackground()
    }
  }
}

// MARK: - 小组件 3：今日收支与快捷记账（2×2、4×2，多深链入口）

struct QuickEntryWidget: Widget {
  let kind: String = "QuickEntryWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: LedgerWidgetProvider()) { entry in
      QuickEntryWidgetView(entry: entry)
    }
    .configurationDisplayName("今日收支与速记")
    .description("聚焦今日开销与笔数，桌面一键直达记支出、记收入或问咘咔 AI。")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

private struct QuickEntryWidgetView: View {
  let entry: LedgerWidgetEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    let s = entry.snapshot
    let accent = Color(hex: s.accentHex)

    if family == .systemMedium {
      VStack(alignment: .leading, spacing: 10) {
        HStack(alignment: .firstTextBaseline) {
          VStack(alignment: .leading, spacing: 2) {
            Text("今日支出")
              .font(.system(size: 11, weight: .semibold))
              .foregroundStyle(.secondary)
            Text(wFmtMoney(s.todayExpense, hidden: s.privacyHidden))
              .font(.system(size: 24, weight: .bold, design: .rounded))
              .minimumScaleFactor(0.7)
              .lineLimit(1)
          }
          Spacer()
          VStack(alignment: .trailing, spacing: 2) {
            Text("今日共 \(s.todayCount) 笔")
              .font(.system(size: 11, weight: .semibold))
              .foregroundStyle(.secondary)
            if s.todayIncome > 0 {
              Text("收入 +\(wFmtMoney(s.todayIncome, hidden: s.privacyHidden, compact: true))")
                .font(.system(size: 11, weight: .semibold, design: .rounded))
                .foregroundStyle(Color(hex: "#16A34A"))
            } else {
              Text("\(s.monthLabel)已花 \(wFmtMoney(s.monthExpense, hidden: s.privacyHidden, compact: true))")
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
            }
          }
        }

        Spacer(minLength: 2)

        HStack(spacing: 8) {
          Link(destination: URL(string: "bukajizhang://add?dir=expense")!) {
            HStack(spacing: 4) {
              Image(systemName: "minus.circle.fill")
                .font(.system(size: 12))
              Text("记支出")
                .font(.system(size: 12, weight: .semibold))
            }
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 8)
            .background(accent, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
          }

          Link(destination: URL(string: "bukajizhang://add?dir=income")!) {
            HStack(spacing: 4) {
              Image(systemName: "plus.circle.fill")
                .font(.system(size: 12))
              Text("记收入")
                .font(.system(size: 12, weight: .semibold))
            }
            .foregroundStyle(Color(hex: "#16A34A"))
            .frame(maxWidth: .infinity)
            .padding(.vertical, 8)
            .background(Color(hex: "#16A34A").opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
          }

          Link(destination: URL(string: "bukajizhang://ai")!) {
            HStack(spacing: 4) {
              Image(systemName: "sparkles")
                .font(.system(size: 12))
              Text("问 AI")
                .font(.system(size: 12, weight: .semibold))
            }
            .foregroundStyle(accent)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 8)
            .background(accent.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
          }
        }
      }
      .bukaWidgetBackground()
    } else {
      VStack(alignment: .leading, spacing: 4) {
        HStack {
          Text("今日支出")
            .font(.system(size: 11.5, weight: .semibold))
            .foregroundStyle(.secondary)
          Spacer()
          Text("\(s.todayCount)笔")
            .font(.system(size: 10.5, weight: .semibold))
            .foregroundStyle(.secondary)
        }

        Spacer(minLength: 2)

        Text(wFmtMoney(s.todayExpense, hidden: s.privacyHidden))
          .font(.system(size: 23, weight: .bold, design: .rounded))
          .minimumScaleFactor(0.6)
          .lineLimit(1)

        if s.todayIncome > 0 {
          Text("今日收入 \(wFmtMoney(s.todayIncome, hidden: s.privacyHidden, compact: true))")
            .font(.system(size: 10.5))
            .foregroundStyle(Color(hex: "#16A34A"))
            .lineLimit(1)
        } else {
          Text("\(s.monthLabel)累计 \(wFmtMoney(s.monthExpense, hidden: s.privacyHidden, compact: true))")
            .font(.system(size: 10.5))
            .foregroundStyle(.secondary)
            .lineLimit(1)
        }

        Spacer(minLength: 6)

        HStack(spacing: 4) {
          Image(systemName: "plus")
            .font(.system(size: 11, weight: .bold))
          Text("记一笔")
            .font(.system(size: 12, weight: .semibold))
        }
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 7)
        .background(accent, in: Capsule())
      }
      .widgetURL(URL(string: "bukajizhang://add"))
      .bukaWidgetBackground()
    }
  }
}

// MARK: - 小组件 4：月度账本全景（4×4 大号组件）

struct LedgerOverviewWidget: Widget {
  let kind: String = "LedgerOverviewWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: LedgerWidgetProvider()) { entry in
      LedgerOverviewWidgetView(entry: entry)
    }
    .configurationDisplayName("月度账本全景")
    .description("一屏总览本月收支结余、预算进度、支出 Top 3 分类与最近 4 笔账单。")
    .supportedFamilies([.systemLarge])
  }
}

private struct LedgerOverviewWidgetView: View {
  let entry: LedgerWidgetEntry

  var body: some View {
    let s = entry.snapshot
    let accent = Color(hex: s.accentHex)
    let overBudget = s.monthlyBudget > 0 && s.budgetRemaining < 0
    let barColor: Color = overBudget ? .red : (s.budgetRatio >= 0.85 ? .orange : accent)

    if !entry.hasLiveData {
      WidgetEmptyStateView(accent: accent)
    } else {
      VStack(alignment: .leading, spacing: 11) {
        // 顶栏：月份 + 快速记一笔
        HStack {
          HStack(spacing: 6) {
            BrandMark(size: 20)
            Text("\(s.monthLabel)账本概览")
              .font(.system(size: 13.5, weight: .bold))
          }
          Spacer()
          Link(destination: URL(string: "bukajizhang://add")!) {
            HStack(spacing: 3) {
              Image(systemName: "plus")
                .font(.system(size: 10.5, weight: .bold))
              Text("记一笔")
                .font(.system(size: 11.5, weight: .semibold))
            }
            .foregroundStyle(accent)
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(accent.opacity(0.12), in: Capsule())
          }
        }

        // 收支结余三栏
        HStack(spacing: 8) {
          VStack(alignment: .leading, spacing: 2) {
            Text("支出").font(.system(size: 10.5)).foregroundStyle(.secondary)
            Text(wFmtMoney(s.monthExpense, hidden: s.privacyHidden, compact: true))
              .font(.system(size: 16, weight: .bold, design: .rounded))
              .lineLimit(1)
              .minimumScaleFactor(0.7)
          }
          .frame(maxWidth: .infinity, alignment: .leading)

          VStack(alignment: .leading, spacing: 2) {
            Text("收入").font(.system(size: 10.5)).foregroundStyle(.secondary)
            Text(wFmtMoney(s.monthIncome, hidden: s.privacyHidden, compact: true))
              .font(.system(size: 16, weight: .bold, design: .rounded))
              .foregroundStyle(Color(hex: "#16A34A"))
              .lineLimit(1)
              .minimumScaleFactor(0.7)
          }
          .frame(maxWidth: .infinity, alignment: .leading)

          VStack(alignment: .leading, spacing: 2) {
            Text("结余").font(.system(size: 10.5)).foregroundStyle(.secondary)
            Text(wFmtMoney(s.monthBalance, hidden: s.privacyHidden, compact: true))
              .font(.system(size: 16, weight: .bold, design: .rounded))
              .lineLimit(1)
              .minimumScaleFactor(0.7)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, 11)
        .padding(.vertical, 9)
        .background(Color.primary.opacity(0.045), in: RoundedRectangle(cornerRadius: 14, style: .continuous))

        if s.monthlyBudget > 0 {
          VStack(spacing: 4) {
            HStack {
              Text("本月预算 \(Int(min(999, max(0, (s.budgetRatio.isFinite ? s.budgetRatio : 0) * 100))))%")
                .font(.system(size: 10.5, weight: .medium))
                .foregroundStyle(overBudget ? .red : .secondary)
              Spacer()
              Text(
                overBudget
                  ? "已超支 \(wFmtMoney(abs(s.budgetRemaining), hidden: s.privacyHidden, compact: true))"
                  : "剩余 \(wFmtMoney(s.budgetRemaining, hidden: s.privacyHidden, compact: true))"
              )
              .font(.system(size: 10.5, weight: .semibold))
              .foregroundStyle(overBudget ? .red : .primary)
            }
            WidgetProgressBar(ratio: s.budgetRatio, tint: barColor)
          }
        }

        // 本月 Top 3 分类占比
        if !s.topCategories.isEmpty {
          VStack(alignment: .leading, spacing: 5) {
            Text("支出排行")
              .font(.system(size: 10.5, weight: .semibold))
              .foregroundStyle(.secondary)
            HStack(spacing: 8) {
              ForEach(Array(s.topCategories.prefix(3).enumerated()), id: \.offset) { _, cat in
                VStack(alignment: .leading, spacing: 2) {
                  HStack(spacing: 4) {
                    Circle().fill(Color(hex: cat.colorHex)).frame(width: 6, height: 6)
                    Text(cat.name)
                      .font(.system(size: 11, weight: .semibold))
                      .lineLimit(1)
                  }
                  Text("\(Int(min(100, max(0, (cat.ratio.isFinite ? cat.ratio : 0) * 100))))% · \(wFmtMoney(cat.amount, hidden: s.privacyHidden, compact: true))")
                    .font(.system(size: 10))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
                .background(Color.primary.opacity(0.038), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
              }
            }
          }
        }

        // 最近 4 笔流水
        VStack(alignment: .leading, spacing: 5) {
          Text("最近账单")
            .font(.system(size: 10.5, weight: .semibold))
            .foregroundStyle(.secondary)
          if s.recentTxns.isEmpty {
            Text("暂无账单记录")
              .font(.system(size: 12))
              .foregroundStyle(.secondary)
              .padding(.vertical, 8)
          } else {
            ForEach(s.recentTxns.prefix(4)) { item in
              HStack(spacing: 7) {
                Circle().fill(Color(hex: item.colorHex)).frame(width: 7, height: 7)
                Text(item.merchant)
                  .font(.system(size: 12.5, weight: .medium))
                  .lineLimit(1)
                Text(item.categoryName)
                  .font(.system(size: 10.5))
                  .foregroundStyle(.secondary)
                  .lineLimit(1)
                Spacer(minLength: 4)
                Text(
                  s.privacyHidden
                    ? "****"
                    : "\(item.direction == "income" ? "+" : item.direction == "transfer" ? "" : "-")¥\(String(format: "%.2f", item.amount))"
                )
                .font(.system(size: 12.5, weight: .semibold, design: .rounded))
                .foregroundStyle(item.direction == "income" ? Color(hex: "#16A34A") : .primary)
              }
            }
          }
        }
        Spacer(minLength: 0)
      }
      .bukaWidgetBackground()
    }
  }
}
