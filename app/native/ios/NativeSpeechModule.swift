import AVFoundation
import Foundation
#if canImport(React)
import React
#endif
import Speech

@objc(NativeSpeechModule)
final class NativeSpeechModule: RCTEventEmitter {
  private let audioEngine = AVAudioEngine()
  private var recognizer: SFSpeechRecognizer? = SFSpeechRecognizer(locale: Locale(identifier: "zh-CN"))
  private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
  private var recognitionTask: SFSpeechRecognitionTask?
  private var hasListeners = false
  private var isRunning = false
  private var isStopping = false
  private var lastTranscript = ""
  private var lastVolumeAt: TimeInterval = 0
  private var stopFallbackWork: DispatchWorkItem?

  override func supportedEvents() -> [String]! {
    ["onSpeechPartial", "onSpeechFinal", "onSpeechError", "onSpeechVolume", "onSpeechEnd"]
  }

  override func startObserving() {
    hasListeners = true
  }

  override func stopObserving() {
    hasListeners = false
  }

  override func invalidate() {
    DispatchQueue.main.async { [weak self] in
      self?.cleanupSession(notifyEnd: false)
    }
    super.invalidate()
  }

  deinit {
    cleanupSession(notifyEnd: false)
  }

  @objc
  func isAvailable(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let rec = recognizer ?? SFSpeechRecognizer(locale: Locale(identifier: "zh-CN"))
    let available = rec?.isAvailable ?? false
    var onDevice = false
    if #available(iOS 13.0, *) {
      onDevice = rec?.supportsOnDeviceRecognition ?? false
    }
    resolve([
      "available": available,
      "onDeviceSupported": onDevice,
    ])
  }

  @objc
  func start(
    _ localeId: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    requestPermissions { [weak self] granted, deniedReason in
      guard let self else { return }
      if !granted {
        reject("PERMISSION_DENIED", deniedReason ?? "请开启麦克风与语音识别权限", nil)
        return
      }

      DispatchQueue.main.async {
        self.beginRecognition(localeId: localeId, resolve: resolve, reject: reject)
      }
    }
  }

  @objc
  func stop(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        resolve(false)
        return
      }
      if !self.isRunning {
        resolve(true)
        return
      }
      self.isStopping = true
      if self.audioEngine.isRunning {
        self.audioEngine.stop()
      }
      self.audioEngine.inputNode.removeTap(onBus: 0)
      self.recognitionRequest?.endAudio()

      self.stopFallbackWork?.cancel()
      let work = DispatchWorkItem { [weak self] in
        guard let self else { return }
        if !self.lastTranscript.isEmpty {
          self.emitEvent("onSpeechFinal", body: ["text": self.lastTranscript])
        }
        self.cleanupSession(notifyEnd: true)
      }
      self.stopFallbackWork = work
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.65, execute: work)
      resolve(true)
    }
  }

  @objc
  func cancel() {
    DispatchQueue.main.async { [weak self] in
      self?.cleanupSession(notifyEnd: true)
    }
  }

  private func beginRecognition(
    localeId: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    cleanupSession(notifyEnd: false)

    let chosenLocale = localeId.trimmingCharacters(in: .whitespacesAndNewlines)
    let rec = SFSpeechRecognizer(locale: Locale(identifier: chosenLocale.isEmpty ? "zh-CN" : chosenLocale))
    recognizer = rec

    guard let rec, rec.isAvailable else {
      reject("UNAVAILABLE", "当前系统语音识别服务暂不可用", nil)
      return
    }

    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.record, mode: .measurement, options: [.duckOthers])
      try session.setActive(true, options: [.notifyOthersOnDeactivation])
    } catch {
      reject("AUDIO_SESSION_ERROR", "无法启动麦克风录音会话", error)
      return
    }

    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    if #available(iOS 13.0, *) {
      request.requiresOnDeviceRecognition = false
    }
    recognitionRequest = request

    let inputNode = audioEngine.inputNode
    let format = inputNode.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      cleanupSession(notifyEnd: false)
      reject("AUDIO_FORMAT_ERROR", "无法读取麦克风音频格式", nil)
      return
    }

    lastTranscript = ""
    isStopping = false
    isRunning = true

    inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self, weak request] buffer, _ in
      request?.append(buffer)
      self?.emitRmsLevel(from: buffer)
    }

    audioEngine.prepare()
    do {
      try audioEngine.start()
    } catch {
      cleanupSession(notifyEnd: false)
      reject("AUDIO_START_ERROR", "无法开启录音引擎", error)
      return
    }

    recognitionTask = rec.recognitionTask(with: request) { [weak self] result, error in
      DispatchQueue.main.async {
        guard let self else { return }
        if let result {
          let text = result.bestTranscription.formattedString
          self.lastTranscript = text
          if result.isFinal {
            self.emitEvent("onSpeechFinal", body: ["text": text])
            self.cleanupSession(notifyEnd: true)
            return
          } else {
            self.emitEvent("onSpeechPartial", body: ["text": text])
          }
        }

        if let error {
          let nsErr = error as NSError
          let isNormalCancel = self.isStopping || !self.isRunning || nsErr.code == 216 || nsErr.code == 1110
          if self.isStopping && !self.lastTranscript.isEmpty {
            self.emitEvent("onSpeechFinal", body: ["text": self.lastTranscript])
          } else if !isNormalCancel {
            self.emitEvent("onSpeechError", body: [
              "code": "RECOGNITION_ERROR",
              "message": error.localizedDescription,
            ])
          }
          self.cleanupSession(notifyEnd: true)
        }
      }
    }

    resolve(true)
  }

  private func emitRmsLevel(from buffer: AVAudioPCMBuffer) {
    let now = CFAbsoluteTimeGetCurrent()
    if now - lastVolumeAt < 0.1 { return }
    lastVolumeAt = now

    guard let channel = buffer.floatChannelData?[0] else { return }
    let count = Int(buffer.frameLength)
    if count <= 0 { return }
    var sum: Float = 0
    for i in 0..<count {
      let s = channel[i]
      sum += s * s
    }
    let rms = sqrt(sum / Float(count))
    let db = 20 * log10(max(rms, 0.00001))
    let norm = max(0, min(1, (db + 50) / 45))
    DispatchQueue.main.async { [weak self] in
      guard let self, self.isRunning, !self.isStopping else { return }
      self.emitEvent("onSpeechVolume", body: ["level": Double(norm)])
    }
  }

  private func cleanupSession(notifyEnd: Bool) {
    stopFallbackWork?.cancel()
    stopFallbackWork = nil

    if audioEngine.isRunning {
      audioEngine.stop()
    }
    audioEngine.inputNode.removeTap(onBus: 0)

    recognitionRequest?.endAudio()
    recognitionRequest = nil

    recognitionTask?.cancel()
    recognitionTask = nil

    try? AVAudioSession.sharedInstance().setActive(false, options: [.notifyOthersOnDeactivation])

    let wasRunning = isRunning
    isRunning = false
    isStopping = false

    if notifyEnd && wasRunning {
      emitEvent("onSpeechEnd", body: [:])
    }
  }

  private func emitEvent(_ name: String, body: [String: Any]) {
    guard hasListeners else { return }
    sendEvent(withName: name, body: body)
  }

  private func requestPermissions(_ done: @escaping (Bool, String?) -> Void) {
    let requestSpeech = {
      SFSpeechRecognizer.requestAuthorization { auth in
        if auth == .authorized {
          done(true, nil)
        } else {
          done(false, "请在「设置 → 隐私与安全性 → 语音识别」中允许本 App 使用语音识别")
        }
      }
    }

    if #available(iOS 17.0, *) {
      AVAudioApplication.requestRecordPermission { micGranted in
        if !micGranted {
          done(false, "请在「设置 → 隐私与安全性 → 麦克风」中允许本 App 使用麦克风")
          return
        }
        requestSpeech()
      }
    } else {
      AVAudioSession.sharedInstance().requestRecordPermission { micGranted in
        if !micGranted {
          done(false, "请在「设置 → 隐私与安全性 → 麦克风」中允许本 App 使用麦克风")
          return
        }
        requestSpeech()
      }
    }
  }
}
