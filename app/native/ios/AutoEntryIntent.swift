import AppIntents
import ActivityKit
import Foundation

@available(iOS 17.0, *)
struct AutoEntryIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "自动记账"
  static var description: IntentDescription? = IntentDescription(
    "从快捷指令直接识别截屏记一笔，不打开 App，并在灵动岛显示结果。"
  )
  static var openAppWhenRun: Bool = false

  @Parameter(
    title: "截屏图片",
    supportedTypeIdentifiers: ["public.image"],
    inputConnectionBehavior: .connectToPreviousIntentResult
  )
  var image: IntentFile?

  static var parameterSummary: some ParameterSummary {
    Summary("识别并记账 \(\.$image)")
  }

  init() {}

  func perform() async throws -> some IntentResult {
    guard let file = image else {
      await NativeAutoEngine.cleanupStaleActivities()
      return .result()
    }
    let raw = BillOcrEngine.recognizeLayout(from: file.data)
    guard !raw.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
      await NativeAutoEngine.cleanupStaleActivities()
      return .result()
    }

    let result = NativeAutoEngine.classify(raw)
    guard result.ok, result.amount > 0 else {
      await NativeAutoEngine.cleanupStaleActivities()
      return .result()
    }

    NativeAutoEngine.enqueue(result, rawText: raw)
    NativeAutoEngine.bumpWidgetSnapshotWithEntry(result)
    await NativeAutoEngine.deliverNotification(result)
    return .result()
  }
}

@available(iOS 17.0, *)
struct BukajizhangShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: AutoEntryIntent(),
      phrases: [
        "用\(.applicationName)记一笔",
        "\(.applicationName)自动记账",
      ],
      shortTitle: "自动记账",
      systemImageName: "plus.circle"
    )
  }
}
