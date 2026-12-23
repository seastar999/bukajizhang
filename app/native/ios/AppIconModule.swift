import Foundation
import UIKit

@objc(AppIconModule)
final class AppIconModule: NSObject {
  @objc
  static func requiresMainQueueSetup() -> Bool {
    return false
  }

  @objc(isSupported:rejecter:)
  func isSupported(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      resolve(UIApplication.shared.supportsAlternateIcons)
    }
  }

  @objc(getCurrentIcon:rejecter:)
  func getCurrentIcon(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      resolve(UIApplication.shared.alternateIconName ?? "classic")
    }
  }

  @objc(setIcon:resolver:rejecter:)
  func setIcon(
    _ iconName: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      guard UIApplication.shared.supportsAlternateIcons else {
        reject("UNSUPPORTED", "当前设备不支持切换应用图标", nil)
        return
      }

      let trimmed = iconName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
      let target: String? = (trimmed.isEmpty || trimmed == "classic") ? nil : trimmed

      if UIApplication.shared.alternateIconName == target {
        resolve(target ?? "classic")
        return
      }

      UIApplication.shared.setAlternateIconName(target) { error in
        if let error = error {
          reject("SET_ICON_FAILED", error.localizedDescription, error)
        } else {
          resolve(target ?? "classic")
        }
      }
    }
  }
}
