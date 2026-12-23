# 银行 Logo 图片

这个目录里的 PNG 是**占位图**（品牌色圆 + 一个字），不是银行官方 logo。

## 怎么换成真实 logo

1. 准备 16 张正方形 PNG（建议 96×96 或 192×192，透明背景）
2. 用**同样的文件名**覆盖这里对应的文件
3. 重新启动 Metro（`npx expo start -c`）

代码不用改——`src/bankLogos.ts` 是按文件名静态引用的。

## 文件对照表

| 文件名 | 银行 |
|---|---|
| `icbc.png` | 工商银行 |
| `abc.png` | 农业银行 |
| `boc.png` | 中国银行 |
| `ccb.png` | 建设银行 |
| `bocom.png` | 交通银行 |
| `cmb.png` | 招商银行 |
| `psbc.png` | 邮政储蓄银行 |
| `citic.png` | 中信银行 |
| `spdb.png` | 浦发银行 |
| `cmbc.png` | 民生银行 |
| `cib.png` | 兴业银行 |
| `ceb.png` | 光大银行 |
| `pab.png` | 平安银行 |
| `hxb.png` | 华夏银行 |
| `gdb.png` | 广发银行 |
| `bob.png` | 北京银行 |

## 注意

银行 logo 是注册商标，**商业分发前请取得授权**。个人自用通常没问题。

想加一家新银行：在 `src/screens/HomeSheets.tsx` 的 `BANKS` 数组里加一行，放一张同名 PNG，再在 `src/bankLogos.ts` 里加一条 `require`。
