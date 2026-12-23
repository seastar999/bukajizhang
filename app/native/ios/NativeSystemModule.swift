import Foundation
import UIKit
import LocalAuthentication
import UserNotifications
import WidgetKit
import Photos

/// 轻量前台通知横幅代理：确保 App 在前台（如点「发送测试横幅」或在记账页触发）
/// 与在后台截屏一样都能正常弹出微信式顶部横幅。
private final class ForegroundBannerDelegate: NSObject, UNUserNotificationCenterDelegate {
  static let shared = ForegroundBannerDelegate()

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    if #available(iOS 14.0, *) {
      completionHandler([.banner, .list, .sound])
    } else {
      completionHandler([.alert, .sound])
    }
  }
}

/// 统一原生系统能力模块：
/// 1) Face ID / 触控 ID / 系统密码隐私锁（LocalAuthentication）
/// 2) 系统本地通知横幅权限、测试推送与前台横幅代理（UserNotifications）
/// 3) iOS 桌面小组件 App Group 数据同步与即时刷新（WidgetKit）
@objc(NativeSystemModule)
final class NativeSystemModule: NSObject {
  static let appGroupId = "group.com.bukajizhang.ledger"
  static let widgetFileName = "widget-summary.json"

  override init() {
    super.init()
    let center = UNUserNotificationCenter.current()
    if center.delegate == nil {
      center.delegate = ForegroundBannerDelegate.shared
    }
  }

  @objc
  static func requiresMainQueueSetup() -> Bool {
    return true
  }

  // MARK: - 1) Biometrics (Face ID / Touch ID / Passcode)

  @objc(getBiometryType:rejecter:)
  func getBiometryType(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let context = LAContext()
    var error: NSError?
    if context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) {
      switch context.biometryType {
      case .faceID:
        resolve("faceid")
      case .touchID:
        resolve("touchid")
      default:
        resolve("passcode")
      }
      return
    }
    var passErr: NSError?
    if context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &passErr) {
      resolve("passcode")
    } else {
      resolve("none")
    }
  }

  @objc(authenticate:resolver:rejecter:)
  func authenticate(
    _ reason: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let context = LAContext()
    context.localizedFallbackTitle = "使用设备密码"
    let prompt = reason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
      ? "解锁咘咔记账"
      : reason

    var authError: NSError?
    guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &authError) else {
      resolve([
        "ok": false,
        "cancelled": false,
        "error": authError?.localizedDescription ?? "当前设备未开启面容 ID 或锁屏密码",
      ])
      return
    }

    context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: prompt) { success, err in
      DispatchQueue.main.async {
        if success {
          resolve(["ok": true, "cancelled": false])
        } else {
          let nsErr = err as NSError?
          let code = nsErr?.code ?? -1
          let cancelled =
            code == LAError.userCancel.rawValue ||
            code == LAError.systemCancel.rawValue ||
            code == LAError.appCancel.rawValue
          resolve([
            "ok": false,
            "cancelled": cancelled,
            "error": nsErr?.localizedDescription ?? "验证未通过",
          ])
        }
      }
    }
  }

  // MARK: - 2) Local Banner Notifications

  @objc(getNotificationPermission:rejecter:)
  func getNotificationPermission(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    UNUserNotificationCenter.current().getNotificationSettings { settings in
      let status: String
      switch settings.authorizationStatus {
      case .authorized, .ephemeral:
        status = "authorized"
      case .provisional:
        status = "provisional"
      case .denied:
        status = "denied"
      default:
        status = "notDetermined"
      }
      resolve(status)
    }
  }

  @objc(requestNotificationPermission:rejecter:)
  func requestNotificationPermission(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let center = UNUserNotificationCenter.current()
    if center.delegate == nil {
      center.delegate = ForegroundBannerDelegate.shared
    }
    center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
      resolve(granted)
    }
  }

  @objc(openSystemSettings:rejecter:)
  func openSystemSettings(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      guard let url = URL(string: UIApplication.openSettingsURLString) else {
        resolve(false)
        return
      }
      UIApplication.shared.open(url, options: [:]) { ok in
        resolve(ok)
      }
    }
  }

  @objc(sendTestBanner:body:playSound:resolver:rejecter:)
  func sendTestBanner(
    _ title: String,
    body: String,
    playSound: Bool,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let center = UNUserNotificationCenter.current()
    if center.delegate == nil {
      center.delegate = ForegroundBannerDelegate.shared
    }
    center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
      guard granted else {
        resolve(["ok": false, "denied": true])
        return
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
      let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 0.35, repeats: false)
      let req = UNNotificationRequest(
        identifier: "buka.test.banner.\(UUID().uuidString)",
        content: content,
        trigger: trigger
      )
      UNUserNotificationCenter.current().add(req) { err in
        if let err = err {
          resolve(["ok": false, "denied": false, "error": err.localizedDescription])
        } else {
          resolve(["ok": true, "denied": false])
        }
      }
    }
  }

  // MARK: - 3) Home Screen Widget Snapshot Sync (App Group + WidgetKit)

  @objc(syncWidgetSnapshot:resolver:rejecter:)
  func syncWidgetSnapshot(
    _ json: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let data = json.data(using: .utf8) else {
      resolve(false)
      return
    }
    var wrote = false
    if let groupURL = FileManager.default.containerURL(
      forSecurityApplicationGroupIdentifier: Self.appGroupId
    ) {
      let target = groupURL.appendingPathComponent(Self.widgetFileName)
      do {
        try data.write(to: target, options: .atomic)
        wrote = true
      } catch {
        NSLog("[native-system] widget group write failed: %@", String(describing: error))
      }
    }
    // 同时保底写一份到 App Documents/native/widget-summary.json，供快捷指令或同进程读取
    if let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
      let dir = docs.appendingPathComponent("native", isDirectory: true)
      try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      try? data.write(to: dir.appendingPathComponent(Self.widgetFileName), options: .atomic)
    }

    if #available(iOS 14.0, *) {
      WidgetCenter.shared.reloadAllTimelines()
    }
    resolve(wrote)
  }

  // MARK: - 4) Save Image to Photos (Donate QR Code)

  @objc(saveImageToPhotos:resolver:rejecter:)
  func saveImageToPhotos(
    _ uriString: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let trimmed = uriString.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else {
      resolve(["ok": false, "error": "图片地址为空"])
      return
    }

    DispatchQueue.global(qos: .userInitiated).async {
      var loadedImage: UIImage?
      if trimmed.hasPrefix("data:"), let commaIdx = trimmed.firstIndex(of: ",") {
        let b64 = String(trimmed[trimmed.index(after: commaIdx)...])
        if let data = Data(base64Encoded: b64, options: .ignoreUnknownCharacters) {
          loadedImage = UIImage(data: data)
        }
      } else if let url = URL(string: trimmed), url.scheme != nil {
        if let data = try? Data(contentsOf: url) {
          loadedImage = UIImage(data: data)
        }
      }
      // 兼容 iOS Release 构建把静态图片打包进 Assets.car / Bundle 资产名（无 file:// 前缀）
      if loadedImage == nil {
        loadedImage = UIImage(named: trimmed)
      }
      if loadedImage == nil {
        loadedImage = UIImage(contentsOfFile: trimmed)
      }
      if loadedImage == nil, let bundlePath = Bundle.main.path(forResource: trimmed, ofType: "png") {
        loadedImage = UIImage(contentsOfFile: bundlePath)
      }

      guard let image = loadedImage else {
        resolve(["ok": false, "error": "无法读取二维码图片"])
        return
      }

      let doSave = {
        PHPhotoLibrary.shared().performChanges({
          PHAssetChangeRequest.creationRequestForAsset(from: image)
        }) { success, error in
          if success {
            resolve(["ok": true])
          } else {
            resolve([
              "ok": false,
              "error": error?.localizedDescription ?? "保存失败，请检查相册权限",
            ])
          }
        }
      }

      if #available(iOS 14.0, *) {
        let status = PHPhotoLibrary.authorizationStatus(for: .addOnly)
        if status == .authorized || status == .limited {
          doSave()
        } else if status == .notDetermined {
          PHPhotoLibrary.requestAuthorization(for: .addOnly) { next in
            if next == .authorized || next == .limited {
              doSave()
            } else {
              resolve(["ok": false, "denied": true, "error": "未开启相册写入权限"])
            }
          }
        } else {
          resolve(["ok": false, "denied": true, "error": "未开启相册写入权限"])
        }
      } else {
        let status = PHPhotoLibrary.authorizationStatus()
        if status == .authorized {
          doSave()
        } else {
          PHPhotoLibrary.requestAuthorization { next in
            if next == .authorized {
              doSave()
            } else {
              resolve(["ok": false, "denied": true, "error": "未开启相册写入权限"])
            }
          }
        }
      }
    }
  }
}
