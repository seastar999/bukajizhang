import Foundation
import ActivityKit

/// 灵动岛 / 锁屏 Live Activity 的数据结构。
/// 这个文件会同时编译进主 App 和 Widget Extension。
struct AutoEntryAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    /// 金额，已经格式化好，比如 "25.00"
    var amountText: String
    /// 分类名，比如 "AI"
    var categoryName: String
    /// 大类 · 小类，比如 "教育 · AI"
    var categoryPath: String
    /// 大类名字，比如 "教育"
    var categoryRootName: String
    /// 小类 SF Symbol
    var categorySymbol: String
    /// 大类 SF Symbol
    var categoryRootSymbol: String
    /// 账户名，比如 "微信零钱"
    var accountName: String
    /// 银行卡后四位；没有就空字符串
    var accountTail: String
    /// 账户 SF Symbol
    var accountSymbol: String
    /// 商户 / 一句话原文
    var merchant: String
    /// "expense" / "income"
    var direction: String
    /// 分类颜色，如 "#FF9500"
    var colorHex: String
  }

  /// 收到这笔记录的时间
  var receivedAt: Date
}
