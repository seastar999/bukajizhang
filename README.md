<div align="center">

<img src="docs/preview/app-icon.png" width="96" height="96" alt="咘咔记账" />

<h1>咘咔记账（Bukajizhang）</h1>

<p><strong>本地离线、支持截屏自动记账与端侧 AI 的 iOS 记账应用</strong></p>

<p>
  <a href="https://github.com/seastar999/bukajizhang/stargazers"><img src="https://img.shields.io/github/stars/seastar999/bukajizhang?style=social" alt="GitHub stars"/></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-BSL%201.1-orange.svg" alt="License"/></a>
  <a href="https://github.com/seastar999/bukajizhang/releases/latest"><img src="https://img.shields.io/github/v/release/seastar999/bukajizhang?label=release&color=4D96FF" alt="Release"/></a>
  <img src="https://img.shields.io/badge/iOS-16%2B%20%7C%20Liquid%20Glass-000000?logo=apple&logoColor=white" alt="iOS"/>
  <img src="https://img.shields.io/badge/Local%20AI-Qwen3%20%2F%20DeepSeek%20%2F%20Hunyuan-AF52DE" alt="Local AI"/>
</p>

<p>
  <a href="#界面预览">界面预览</a> ·
  <a href="#功能概览">功能概览</a> ·
  <a href="#本地开发与构建">本地构建</a> ·
  <a href="#常见问题">常见问题</a> ·
  <a href="#捐赠支持">捐赠支持</a> ·
  <a href="#合作与开源协议">合作与协议</a>
</p>

<sub>纯本地存储 · 全功能免费开放 · 无需账号或 API Key</sub>

</div>

<br/>

> **核心思路**：所有账目、规则和语言模型都留在 iPhone 本地。截屏由 Apple Vision OCR 与本地解析管线在后台直接入账，平时改一次分类，系统会自动提炼规则供后续复用；需要查账、复盘或处理复杂账单时，再由本机离线模型接手。

## 界面预览

涵盖日常收支、月度预算、周月年统计、多账户资产、端侧 AI 查账与一句话记账等核心页面。

<div align="center">
  <img src="docs/preview/01-home.png" alt="首页 · 收支与按日流水" width="210" />
  <img src="docs/preview/02-budget.png" alt="首页 · 预算与今日刻线" width="210" />
  <img src="docs/preview/03-stats.png" alt="统计 · 周月年报表" width="210" />
</div>

<div align="center">
  <img src="docs/preview/04-assets.png" alt="我的资产 · 账户与负债" width="210" />
  <img src="docs/preview/05-ai-chat.png" alt="咘咔 AI · 本地查账" width="210" />
  <img src="docs/preview/06-add.png" alt="记一笔 · 一句话与语音" width="210" />
</div>

<details>
<summary>查看更多页面（AI 快捷指令 / 规则库 / 已学习规则 / 自动记账与模型设置）</summary>

<br/>

<div align="center">
  <img src="docs/preview/07-ai-home.png" alt="咘咔 AI · 快捷指令" width="200" />
  <img src="docs/preview/08-rules.png" alt="规则 · 分类与账户规则" width="200" />
  <img src="docs/preview/09-learned.png" alt="已学习规则" width="200" />
  <img src="docs/preview/10-mine.png" alt="我的 · 自动记账与模型" width="200" />
</div>

</details>

## 功能概览

### 1. 记账方式与 iOS 原生集成

- **截屏后台自动记账**：配合 iOS 快捷指令（如轻点背面），由原生 Swift `BillOcrEngine` 调用 Apple Vision 保留二维坐标与字号结构，经 5 步解析管线静默提取微信、支付宝、云闪付、主流银行卡及微众银行（含活期+昨日收益）账单，不弹出应用界面。
- **四种入账通知样式**：支持**灵动岛（Live Activity，单行按宽度逐级降级）**、**顶部横幅**、**灵动岛 + 横幅**与**静默入账**。
- **一句话与语音速记**：支持手动输入自然语言或设备端原生语音识别，自动解析金额、时间、账户、分类与互转方向。
- **4 款 iOS 桌面小组件**：收支速览、净资产总览、快速记一笔、综合仪表盘，自动同步主题色与隐私隐藏状态。

### 2. 本地规则与端侧离线 AI

- **开箱规则与纠偏学习**：内置 4,000+ 分类与账户关键词规则。修正单笔账单的分类或账户时，系统自动提炼候选关键词并在历史流水中回放冲突，确认后立即生效，后续同类账单自动归类。
- **解析规则沙盒进化**：遇到生僻账单格式识别偏差（噪声行、收支方向、商户名清洗、账户别名、时间字段），离线模型自动诊断原文并生成声明式解析规则，经历史账单沙盒零误伤校验后下发至原生引擎。
- **端侧离线大模型（`llama.rn`）**：支持在 iPhone 本地下载并切换 Qwen3 / DeepSeek / 混元等量化模型（GGUF），无需 API Key：
  - **查账与复盘**：本地统计引擎精确算账，模型生成摘要点评，支持多轮上下文追问。
  - **账本体检**：扫描待分类记录、疑似重复记账与按月连续扣费的固定订阅。
  - **双轨对比记账**：规则引擎与离线模型独立解析同一段文本并标出差异，一键入账或建规则。
  - **自然语言建规则与联动互转**：支持直接用中文创建分类/解析规则，或配置**账户入账自动联动互转**（例如收入记入「支付宝余额」后，自动补记一笔同金额互转至「余额宝」）。

### 3. 资产、预算、报表与隐私

- **资产与负债**：独立管理储蓄卡、电子钱包、理财与信用账户，支持卡号尾号匹配与**信用卡还款日提醒**。
- **预算与周期**：月总预算与分大类预算，首页进度条附带「今日时间刻线」与节奏评估；支持日/周/月/年周期固定账单与待报销一键核销。
- **统计与检索**：周 / 月 / 年报表、大类与小类构成环图、收支日历、多维搜索筛选，以及保留 7 天的回收站。
- **隐私与备份**：支持 **Face ID / 面容 ID 隐私锁**（启动自动验证，切后台自动模糊）；支持 JSON 完整账本备份/恢复，以及 CSV 账目与规则库导入/导出。
- **外观与系统适配**：适配 iOS 26 液态玻璃（Liquid Glass）导航与按钮（低版本自动降级），提供跟随系统/浅色/深色、14 款主题色、7 款背景色与 8 款可切换桌面图标。

## 本地开发与构建

<details>
<summary>技术栈、目录结构与构建命令</summary>

### 技术栈

- **应用层**：Expo 58 · React Native 0.88 · React 19 · TypeScript 6 · Expo Router
- **iOS 原生模块**：Swift / SwiftUI（`AppIntents` 后台入账、`Vision` OCR、`ActivityKit` 灵动岛、`WidgetKit` 小组件、`Speech` 语音、`LocalAuthentication` 面容锁）
- **端侧推理**：`llama.rn`（llama.cpp Metal 加速）
- **本地存储**：`AsyncStorage` + 本地快照备份 + App Group 共享数据桥接

### 目录结构

```text
bukajizhang/
├─ app/
│  ├─ src/
│  │  ├─ screens/          # 首页、AI 助手、记一笔、规则、我的、捐赠页
│  │  ├─ ai/               # 离线模型运行时、账本助手、解析诊断与拓词
│  │  ├─ domain/           # 余额计算、周期账单、小组件快照
│  │  ├─ parser.ts         # 5 步账单解析引擎
│  │  ├─ parseRules.ts     # 声明式解析规则与沙盒校验
│  │  ├─ learn.ts          # 纠偏自动学习
│  │  └─ store.tsx         # 状态持久化与联动互转执行
│  ├─ native/ios/          # Apple Vision OCR、语音、相册与面容锁原生桥接
│  ├─ targets/widget/      # 灵动岛与 4 款桌面小组件
│  ├─ plugins/             # Expo Config Plugins
│  └─ scripts/             # 自动记账 JS 引擎构建与核心回归测试
└─ _regress.js             # 真实账单解析与账户规则回归套件
```

### 快速开始

```bash
cd app
npm install

# 构建供原生快捷指令调用的纯 JS 解析引擎
npm run build:engine

# 类型检查与核心回归测试
npm run typecheck
npm test

# 生成 iOS 工程并运行
npx expo prebuild --platform ios
npx expo run:ios
```

</details>

<details>
<summary>参与贡献（Issues / PR）</summary>

- **反馈问题**：在 [Issues](https://github.com/seastar999/bukajizhang/issues) 附上 iOS 版本与复现步骤；若涉及账单识别偏差，请对卡号与个人信息脱敏后贴出文本。
- **提交代码**：Fork 后新建 `feat/*` 或 `fix/*` 分支，确认 `npm run build:engine`、`npm run typecheck` 和 `npm test` 全部通过后提交 PR。

</details>

## 常见问题

<details>
<summary>展开查看（离线模型 / 换机备份 / 侧载续签）</summary>

**Q：不下载离线大模型能正常使用吗？**
可以。截屏自动记账、Apple Vision OCR、内置规则库、自动学习、AI 页面的统计查账卡片、预算与图表均依赖本地规则引擎运行；下载离线模型后额外开启自由对话点评、双轨对比记账、AI 拓词与解析规则进化。

**Q：换手机或重装如何迁移数据？**
在「我的 → 备份 / 恢复完整账本」导出 JSON 文件（包含账目、账户、规则、预算与周期账单），通过隔空投送或 iCloud 文件保存，在新设备导入即可恢复。

**Q：离线模型怎么选？**
6GB 内存机型建议选择轻量量化版（约 1.1–1.5 GB），8GB 及以上内存机型（如 iPhone 15 Pro / 16 系列）推荐使用 `Qwen3-4B (Q6_K)`。

**Q：侧载安装后为什么需要每 7 天续签？**
这是个人免费 Apple ID 的系统签名限制。使用 SideStore 配合 LocalDevVPN 可在手机端直接刷新；覆盖安装新版 IPA 不会清除原有本地账本数据。

</details>

## 捐赠支持

咘咔记账是个人独立维护的开源项目，全部功能免费开放。如果它对你的日常记账有帮助，欢迎请作者喝杯咖啡 ☕。

<div align="center">

| 微信支付 | 支付宝 |
|:---:|:---:|
| <img src="app/assets/donate/qr_wechat.png" width="176" alt="微信赞赏码" /> | <img src="app/assets/donate/qr_alipay.png" width="176" alt="支付宝赞赏码" /> |

</div>

<details>
<summary>支持者列表</summary>

<br/>

> 公开后持续维护。如果你希望出现在感谢列表中，可在 [Issues](https://github.com/seastar999/bukajizhang/issues) 留言告知昵称或 GitHub ID。

</details>

## 合作与开源协议

### 交流与合作

欢迎功能交流、使用反馈、赞助展示、定制开发与商业授权咨询：

- **Issues / 讨论**：[GitHub Issues](https://github.com/seastar999/bukajizhang/issues) · [Discussions](https://github.com/seastar999/bukajizhang/discussions)
- **联系邮箱**：[2053457729@qq.com](mailto:2053457729@qq.com?subject=Bukajizhang%20Cooperation)

<div align="center">

| 微信用户交流群 |
|:---:|
| <img src="docs/community/wechat-group.png" width="176" alt="咘咔记账微信交流群" /> |
| <sub>群聊：咘咔记账 · 二维码每 7 天更新，如失效可通过 Issues 或邮箱联系获取最新入群码</sub> |

</div>

### 开源协议

本项目采用 **Business Source License 1.1（BSL 1.1）**，完整条款详见 [LICENSE](LICENSE)。

| 使用场景 | 许可说明 |
|---|---|
| ✅ **个人日常使用、学习研究、自行构建、提交 PR** | 免费使用 |
| 🔁 **二次开发与衍生版本分发** | 须保留原版权与 `LICENSE` 文件、显著标注原仓库出处、以相同协议完整公开衍生源码，且仅限非商业用途（禁止闭源二开） |
| ❌ **商业用途与商店上架分发** | 未经书面授权禁止商业使用，包括但不限于：上架 App Store / 公开 TestFlight / 第三方应用商店、收费分发、内置广告/内购/会员变现、嵌入商业产品或付费课程/模板、SaaS 托管及盈利组织内部生产使用 |
| 🛡️ **名称与品牌视觉素材** | 「咘咔记账」「Bukajizhang」名称及原创应用图标、视觉素材归作者所有，未经授权不得用于衍生或竞品分发 |

如需商业授权、定制合作或上架许可，请联系：[2053457729@qq.com](mailto:2053457729@qq.com?subject=Bukajizhang%20Commercial%20License)。

> 第三方开源依赖（Expo、React Native、llama.rn 等）遵循其各自原有开源协议。

---

<div align="center">
  <sub>如果这个项目对你有帮助，欢迎点一颗 ⭐ Star。</sub>
</div>
