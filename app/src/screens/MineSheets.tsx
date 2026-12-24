import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  AppState,
  Easing,
  FlatList,
  Keyboard,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { RuleResetScope, useStore } from '../store';
import {
  escapeCsvCell,
  parseCsv,
  parseRuleBundle,
  remapRuleBundle,
  toTxns,
} from '../importers';
import { useTheme } from '../theme';
import { GlassCard, Hairline, IconBadge, PrimaryButton } from '../components/Glass';
import { BottomSheet } from '../components/Sheet';
import {
  AnimatedFillBar,
  ShimmerLine,
  SlideFadeView,
  SpringPressable,
  SpringSegmentBar,
  ThinkingDots,
  TodayPulseDot,
} from '../components/Motion';
import { AccountAvatar } from '../components/AccountAvatar';
import { CategoryGridPicker } from '../components/CategoryPicker';
import { GROUP_META, normalizeBankKey } from '../accountGroups';
import { ACCOUNT_ICON_FIX, applyAccountIconFix } from '../accountIcons';
import {
  Account,
  AutoNotifyStyle,
  Category,
  PrivacyLockTimeout,
  Rule,
  TrashItem,
} from '../types';
import {
  cancelLlmModelDownload,
  cleanupStaleModelParts,
  deleteLlmModel,
  downloadLlmModel,
  getLlmDownloadProgress,
  importLlmModelFromUri,
  InstalledLlmModel,
  listInstalledLlmModels,
  LLM_MODELS,
  LlmModelFamily,
  ModelDownloadProgress,
  setActiveLlmModel,
  subscribeLlmDownloadProgress,
} from '../ai/localLlm';
import { AiKeywordCandidate, suggestKeywordsWithAi } from '../ai/keywordAdvisor';
import { findRuleConflicts } from '../ai/smartClassify';
import { replay, replayAccount } from '../engine';
import { exportFullBackupJson, parseFullBackupJson } from '../domain/backup';
import {
  authenticatePrivacyLock,
  biometryDisplayName,
  BiometryKind,
  getNotificationPermission,
  NotificationPermStatus,
  openSystemSettings,
  requestNotificationPermission,
  sendTestAutoBanner,
} from '../nativeSystem';

// ------------------------------------------------------------
// 模块级静态常量与纯函数（避免在 render 期间反复创建对象/数组）
// ------------------------------------------------------------

const GROUP_META_MAP = new Map(GROUP_META.map((g) => [g.key, g]));

const LEARNED_CAT_KIND_ITEMS: ReadonlyArray<{ key: 'expense' | 'income'; label: string }> = [
  { key: 'expense', label: '支出分类' },
  { key: 'income', label: '收入分类' },
];

const DOWNLOAD_REGION_ITEMS: ReadonlyArray<{ key: 'cn' | 'global'; label: string }> = [
  { key: 'cn', label: '国内镜像优先' },
  { key: 'global', label: '国际源直连' },
];

const PRIVACY_TIMEOUT_ITEMS: ReadonlyArray<{ key: '0' | '60' | '300'; label: string }> = [
  { key: '0', label: '立即锁定' },
  { key: '60', label: '1 分钟后' },
  { key: '300', label: '5 分钟后' },
];

const AUTO_SETUP_STEPS = [
  {
    step: '1',
    title: '添加「截屏」动作',
    desc: '在系统「快捷指令」新建指令，先搜索并添加「截屏」。',
  },
  {
    step: '2',
    title: '添加「咘咔记账 → 自动记账」',
    desc: '在动作参数中，将截屏图片选择为上一步的「截屏」。',
  },
  {
    step: '3',
    title: '关闭「运行时显示」',
    desc: '展开动作详情并关闭「运行时显示」，以后截屏记账不会切出当前页面。',
  },
] as const;

const RESET_SCOPE_ROWS = [
  { scope: 'expense' as RuleResetScope, label: '重置支出规则' },
  { scope: 'income' as RuleResetScope, label: '重置收入规则' },
  { scope: 'account' as RuleResetScope, label: '重置账户规则' },
  { scope: 'parse' as RuleResetScope, label: '重置解析规则' },
] as const;

const RESET_SCOPE_META: Record<
  RuleResetScope,
  { title: string; message: string; okText: string; doneText: string }
> = {
  expense: {
    title: '重置支出规则？',
    message:
      '会恢复系统默认支出规则，清空自定义和学到的支出规则。收入、账户、解析规则与账目不受影响。',
    okText: '重置支出规则',
    doneText: '支出规则已恢复默认',
  },
  income: {
    title: '重置收入规则？',
    message:
      '会恢复系统默认收入规则，清空自定义和学到的收入规则。支出、账户、解析规则与账目不受影响。',
    okText: '重置收入规则',
    doneText: '收入规则已恢复默认',
  },
  account: {
    title: '重置账户规则？',
    message:
      '会按当前账户恢复默认账户识别规则，清空自定义账户规则。收支、解析规则与账目不受影响。',
    okText: '重置账户规则',
    doneText: '账户规则已恢复默认',
  },
  parse: {
    title: '重置解析规则？',
    message:
      '会清空全部 AI 自主进化的解析规则与待确认建议，保留内置 5 步基础解析管线。其他规则与账目不受影响。',
    okText: '重置解析规则',
    doneText: 'AI 解析规则已清空',
  },
};

const NOTIFY_STYLE_OPTIONS: ReadonlyArray<{
  key: AutoNotifyStyle;
  icon: string;
  title: string;
  desc: string;
}> = [
  {
    key: 'banner',
    icon: 'notifications-outline',
    title: '顶部横幅（推荐）',
    desc: '像微信消息一样在通知栏下方滑出单条记账信息',
  },
  {
    key: 'island',
    icon: 'radio-button-on-outline',
    title: '灵动岛',
    desc: '在顶部灵动岛与锁屏实时活动轻量展示，不打断操作',
  },
  {
    key: 'both',
    icon: 'layers-outline',
    title: '灵动岛 + 顶部横幅',
    desc: '顶部横幅提醒明细，同时在灵动岛保留几秒便于回看',
  },
  {
    key: 'silent',
    icon: 'volume-mute-outline',
    title: '静默入账',
    desc: '仅后台写入账本并同步桌面小组件，不发任何通知',
  },
];

const MODEL_FAMILY_BASE: ReadonlyArray<{ id: 'all' | LlmModelFamily; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'qwen', label: '千问' },
  { id: 'deepseek', label: 'DeepSeek' },
  { id: 'hunyuan', label: '混元' },
];

const MODEL_FAMILY_WITH_CUSTOM: ReadonlyArray<{ id: 'all' | LlmModelFamily; label: string }> = [
  ...MODEL_FAMILY_BASE,
  { id: 'custom', label: '本地导入' },
];

function stampNow(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

async function shareTextFallback(text: string, title: string): Promise<void> {
  console.log('[export]', title, 'len=', text.length);
  try {
    const r = await Share.share({ message: text, title });
    console.log('[export] share result', r?.action);
  } catch (e: any) {
    Alert.alert('导出失败', String(e?.message ?? e ?? '未知原因'));
  }
}

async function shareFileContent(
  content: string,
  filename: string,
  mimeType: string,
  title: string
): Promise<void> {
  const safe = filename.replace(/[/\\?%*:|"<>]/g, '-');

  let uri: string | undefined;
  try {
    const Legacy = (() => {
      try {
        return require('expo-file-system/legacy');
      } catch {
        return null;
      }
    })();
    const FS = require('expo-file-system');

    const rawDir =
      Legacy?.cacheDirectory ??
      FS.cacheDirectory ??
      FS.Paths?.cache?.uri ??
      Legacy?.documentDirectory ??
      FS.documentDirectory ??
      FS.Paths?.document?.uri;
    if (!rawDir) throw new Error('no cacheDirectory');

    const dir = String(rawDir).endsWith('/') ? String(rawDir) : `${String(rawDir)}/`;
    const isAsciiSafe = /^[\x20-\x7E]+$/.test(safe);
    const targetUri = `${dir}${isAsciiSafe ? safe : encodeURIComponent(safe)}`;

    // 优先使用 legacy 写入；若不可用则降级到 Expo 58 新版 File API
    let wrote = false;
    if (typeof Legacy?.writeAsStringAsync === 'function') {
      const enc = Legacy?.EncodingType?.UTF8 ?? 'utf8';
      await Legacy.writeAsStringAsync(targetUri, content, { encoding: enc });
      wrote = true;
    } else if (typeof FS?.File === 'function') {
      const f = new FS.File(targetUri);
      if (typeof f.write === 'function') {
        await f.write(content);
        wrote = true;
      }
    } else if (typeof FS?.writeAsStringAsync === 'function') {
      const enc = FS?.EncodingType?.UTF8 ?? 'utf8';
      await FS.writeAsStringAsync(targetUri, content, { encoding: enc });
      wrote = true;
    }
    if (!wrote) throw new Error('no writable file-system API');
    uri = targetUri;
    console.log('[export] 写入', uri);
  } catch (e) {
    console.log('[export] 写文件失败', String(e));
  }

  if (uri) {
    try {
      const Sharing = require('expo-sharing');
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType,
          dialogTitle: title,
          UTI:
            mimeType === 'text/csv'
              ? 'public.comma-separated-values-text'
              : 'public.json',
        });
        return;
      }
    } catch (e) {
      console.log('[export] expo-sharing 不可用', String(e));
    }

    try {
      await Share.share({ url: uri, title });
      return;
    } catch (e) {
      console.log('[export] Share(url) 失败', String(e));
    }
  }

  // 避免把数百 KB 完整 JSON 当作纯文本灌入 iOS Share Sheet 引起卡顿
  if (content.length > 80_000) {
    Alert.alert('导出失败', '无法生成临时备份文件，请检查设备剩余存储空间后重试。');
    return;
  }
  await shareTextFallback(content, title);
}

async function readFileUtf8(uri: string): Promise<string | undefined> {
  // Expo 58 的 expo-file-system 主入口里 readAsStringAsync 是会抛错的弃用桩，必须优先使用 legacy 或 File 类 API
  try {
    const Legacy = require('expo-file-system/legacy');
    if (typeof Legacy?.readAsStringAsync === 'function') {
      return await Legacy.readAsStringAsync(uri, {
        encoding: Legacy.EncodingType?.UTF8 ?? 'utf8',
      });
    }
  } catch {
    // 继续尝试新 File API
  }
  try {
    const FS = require('expo-file-system');
    if (typeof FS?.File === 'function') {
      const f = new FS.File(uri);
      if (typeof f.text === 'function') {
        return await f.text();
      }
    }
    if (typeof FS?.readAsStringAsync === 'function') {
      return await FS.readAsStringAsync(uri, {
        encoding: FS.EncodingType?.UTF8 ?? 'utf8',
      });
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function readFileBase64(uri: string): Promise<string | undefined> {
  try {
    const Legacy = require('expo-file-system/legacy');
    if (typeof Legacy?.readAsStringAsync === 'function') {
      return await Legacy.readAsStringAsync(uri, {
        encoding: Legacy.EncodingType?.Base64 ?? 'base64',
      });
    }
  } catch {
    // 继续尝试新 File API
  }
  try {
    const FS = require('expo-file-system');
    if (typeof FS?.File === 'function') {
      const f = new FS.File(uri);
      if (typeof f.base64 === 'function') {
        return await f.base64();
      }
    }
    if (typeof FS?.readAsStringAsync === 'function') {
      return await FS.readAsStringAsync(uri, {
        encoding: FS.EncodingType?.Base64 ?? 'base64',
      });
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function openShortcutsApp(): Promise<void> {
  try {
    const can = await Linking.canOpenURL('shortcuts://');
    if (can) {
      await Linking.openURL('shortcuts://');
    } else {
      Alert.alert('未检测到快捷指令 App', '请在 iPhone 系统「快捷指令」中按以上 3 步添加。');
    }
  } catch {
    Alert.alert('无法打开快捷指令', '请手动打开系统「快捷指令」App 进行配置。');
  }
}

// ============================================================
// 1. 导入 / 导出抽屉（完整账本 / 账目 CSV / 规则库 JSON）
// ============================================================

export type DataSheetMode = 'txn' | 'rule' | 'full';

export const DataTransferSheet = React.memo(function DataTransferSheet({
  mode,
  onClose,
}: {
  mode: DataSheetMode | null;
  onClose: () => void;
}) {
  const lastModeRef = useRef<DataSheetMode>('full');
  if (mode !== null) {
    lastModeRef.current = mode;
  }
  const visible = mode !== null;
  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeightRatio={0.86}>
      <DataTransferContent visible={visible} mode={lastModeRef.current} onClose={onClose} />
    </BottomSheet>
  );
});

function DataTransferContent({
  visible,
  mode,
  onClose,
}: {
  visible: boolean;
  mode: DataSheetMode;
  onClose: () => void;
}) {
  const t = useTheme();
  const { state, importTxns, importRules, restoreFullBackup } = useStore();
  const [importText, setImportText] = useState('');
  const [pickedFile, setPickedFile] = useState<{
    name: string;
    content: string;
    sizeKb: number;
  } | null>(null);
  const [importFocused, setImportFocused] = useState(false);
  const exportingRef = useRef(false);
  const restoringRef = useRef(false);

  // 每次打开或切换模式时重置输入草稿（避免 220ms 退场内快速重开残留旧内容）
  useEffect(() => {
    if (visible) {
      setImportText('');
      setPickedFile(null);
      setImportFocused(false);
      exportingRef.current = false;
      restoringRef.current = false;
    }
  }, [visible, mode]);

  const handleClose = useCallback(() => {
    setImportFocused(false);
    onClose();
  }, [onClose]);

  const handleExport = useCallback(async () => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    try {
      if (mode === 'txn') {
        if (state.txns.length === 0) {
          Alert.alert('还没有账目', '记几笔之后再导出');
          return;
        }
        const catNameById = new Map(state.categories.map((c) => [c.id, c.name]));
        const accNameById = new Map(state.accounts.map((a) => [a.id, a.name]));
        const header = '日期,商户,金额,类型,分类,账户,转入账户,备注,状态';
        const pad = (n: number) => String(n).padStart(2, '0');
        const rows = state.txns
          .slice()
          .sort((a, b) => b.date - a.date)
          .map((item) => {
            const d = new Date(item.date);
            const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
            return [
              escapeCsvCell(dateStr),
              escapeCsvCell(item.merchant),
              item.amount.toFixed(2),
              item.direction === 'expense' ? '支出' : item.direction === 'income' ? '收入' : '转账',
              escapeCsvCell(item.categoryId ? (catNameById.get(item.categoryId) ?? '') : ''),
              escapeCsvCell(item.accountId ? (accNameById.get(item.accountId) ?? '') : ''),
              escapeCsvCell(item.toAccountId ? (accNameById.get(item.toAccountId) ?? '') : ''),
              escapeCsvCell(item.note ?? ''),
              escapeCsvCell(item.status),
            ].join(',');
          });
        const csv = '\ufeff' + [header, ...rows].join('\n');
        // iOS 上从 RN Modal 内部直接拉起系统分享再点「存储到文件」会发生控制器冲突闪退，先收起弹窗再分享
        setImportFocused(false);
        onClose();
        await new Promise((r) => setTimeout(r, 360));
        await shareFileContent(csv, `bukajizhang-txns-${stampNow()}.csv`, 'text/csv', '账目导出');
      } else if (mode === 'full') {
        const json = exportFullBackupJson(state);
        setImportFocused(false);
        onClose();
        await new Promise((r) => setTimeout(r, 360));
        await shareFileContent(
          json,
          `bukajizhang-backup-${stampNow()}.json`,
          'application/json',
          '完整账本备份'
        );
      } else {
        const payload = JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            version: state.seedVersion,
            rules: state.rules,
            categories: state.categories,
          }
        );
        setImportFocused(false);
        onClose();
        await new Promise((r) => setTimeout(r, 360));
        await shareFileContent(
          payload,
          `bukajizhang-rules-${stampNow()}.json`,
          'application/json',
          '规则备份'
        );
      }
    } catch (e: any) {
      Alert.alert('导出出错', String(e?.message ?? e ?? '请稍后重试'));
    } finally {
      exportingRef.current = false;
    }
  }, [mode, state, onClose]);

  const pickFile = useCallback(async () => {
    try {
      const DocumentPicker = require('expo-document-picker');
      const res = await DocumentPicker.getDocumentAsync({
        type:
          mode === 'txn'
            ? [
                'text/csv',
                'text/comma-separated-values',
                'text/plain',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'application/vnd.ms-excel',
                '*/*',
              ]
            : ['application/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled) return;
      const asset = res.assets?.[0];
      if (!asset?.uri) return;

      const fileName = String(asset.name ?? asset.uri).toLowerCase();
      const isExcel = /\.(xlsx|xls)$/.test(fileName);

      if (isExcel) {
        if (mode !== 'txn') {
          Alert.alert(
            '格式不对',
            mode === 'full' ? '完整账本备份只能导入 JSON 文件' : '规则库只能导入 JSON 文件'
          );
          return;
        }
        const base64 = await readFileBase64(asset.uri);
        if (!base64) {
          Alert.alert('读不到文件', '换一个文件，或者先另存为 CSV 再导入');
          return;
        }
        try {
          const XLSX = require('xlsx');
          const wb = XLSX.read(base64, { type: 'base64', cellDates: true });
          const first = wb.SheetNames?.[0];
          if (!first) {
            Alert.alert('表格是空的', '这个 Excel 里没有工作表');
            return;
          }
          const ws = wb.Sheets[first];
          const csv = XLSX.utils.sheet_to_csv(ws, { dateNF: 'yyyy-mm-dd hh:mm:ss' });
          setPickedFile({
            name: String(asset.name ?? `${first}.csv`),
            content: csv,
            sizeKb: Math.max(1, Math.round(csv.length / 1024)),
          });
          setImportText('');
          Alert.alert('已读取表格', `工作表「${first}」已准备就绪，点「开始导入」即可导入`);
          return;
        } catch (err: any) {
          Alert.alert(
            '无法解析 Excel',
            `请检查文件是否损坏或加密，或者先另存为 CSV 再导入。\n\n${String(err?.message ?? '')}`.trim()
          );
          return;
        }
      }

      let text = await readFileUtf8(asset.uri);

      // 若 UTF-8 解码出现大量替换符（常见于支付宝 GBK 导出 CSV），尝试按 GB18030 解码
      if ((!text || text.includes('\uFFFD')) && typeof (globalThis as any).TextDecoder === 'function') {
        try {
          const b64 = await readFileBase64(asset.uri);
          if (b64) {
            const bin = typeof atob === 'function' ? atob(b64) : '';
            if (bin) {
              const bytes = new Uint8Array(bin.length);
              for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
              const decoded = new (globalThis as any).TextDecoder('gb18030').decode(bytes);
              if (decoded && !decoded.includes('\uFFFD')) text = decoded;
            }
          }
        } catch {
          // 当前 JS 运行时不支持 gb18030 时保持原文本
        }
      }

      if (!text) {
        Alert.alert('读不到内容', '这个文件可能是二进制格式，换一个再试');
        return;
      }
      // 大体积备份文件不直接灌入多行 TextInput（避免 iOS UITextView 渲染数万行 JSON 卡顿）
      const displayName = String(asset.name ?? '已选文件');
      setPickedFile({
        name: displayName,
        content: text,
        sizeKb: Math.max(1, Math.round(text.length / 1024)),
      });
      setImportText('');
    } catch {
      Alert.alert(
        '无法选择文件',
        '需要先安装文件选择能力：\n\nnpx expo install expo-document-picker expo-file-system\n\n装好后重启 App 即可。'
      );
    }
  }, [mode]);

  const doImport = useCallback(() => {
    const rawPayload = pickedFile ? pickedFile.content : importText;
    if (!rawPayload.trim()) {
      Alert.alert('还没有内容', '请先点「选择文件」或粘贴备份内容后再导入');
      return;
    }
    if (mode === 'txn') {
      const rows = parseCsv(rawPayload);
      if (rows.length === 0) {
        Alert.alert('没解析到账目', '请确认是 CSV，且表头包含「日期 / 金额 / 商户」之类的列');
        return;
      }
      const n = importTxns(toTxns(rows, state.categories, state.accounts, state.rules));
      setImportFocused(false);
      onClose();
      if (n === 0) {
        Alert.alert('没有新增', '这些记录都已经在账本里，已按日期 / 金额 / 商户 / 账户去重。');
      } else {
        Alert.alert('导入完成', `新增 ${n} 笔账目，对应账户余额已同步`);
      }
    } else if (mode === 'full') {
      const parsed = parseFullBackupJson(rawPayload);
      if (!parsed.ok) {
        Alert.alert('无法恢复备份', parsed.error);
        return;
      }
      const s = parsed.summary;
      const d = new Date(parsed.exportedAt);
      const timeLabel = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(
        d.getMinutes()
      ).padStart(2, '0')}`;
      Alert.alert(
        '确认恢复完整账本？',
        `备份时间：${timeLabel}\n包含：${s.txnCount} 笔账目 · ${s.accountCount} 个账户 · ${s.ruleCount} 条规则 · ${s.parseRuleCount} 条解析规则 · ${s.recurringCount} 条周期账单${s.autoSweepCount > 0 ? ` · ${s.autoSweepCount} 条联动互转` : ''}。\n\n恢复前会自动把当前数据留存到本地安全备份点。`,
        [
          { text: '取消', style: 'cancel' },
          {
            text: '确认恢复',
            style: 'destructive',
            onPress: async () => {
              if (restoringRef.current) return;
              restoringRef.current = true;
              try {
                await restoreFullBackup(parsed.state);
                setImportFocused(false);
                onClose();
                Alert.alert('恢复成功', `已恢复 ${s.txnCount} 笔账目与全部账户、预算和规则配置。`);
              } catch (e: any) {
                Alert.alert('恢复失败', String(e?.message ?? e ?? '请稍后重试'));
              } finally {
                restoringRef.current = false;
              }
            },
          },
        ]
      );
    } else {
      const bundle = parseRuleBundle(rawPayload);
      if (!bundle) {
        Alert.alert('格式不对', '需要本 App「备份规则库」导出的 JSON');
        return;
      }
      const remapped = remapRuleBundle(bundle, state.categories, state.accounts);
      const n = importRules(remapped);
      setImportFocused(false);
      onClose();
      Alert.alert('导入完成', `规则库已新增 ${n} 条（重复或无目标分类的规则已跳过）`);
    }
  }, [mode, pickedFile, importText, state.categories, state.accounts, state.rules, importTxns, importRules, restoreFullBackup, onClose]);

  return (
    <ScrollView
      bounces={false}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={sheetStyles.dataScrollContent}
    >
      <View style={sheetStyles.headerRow}>
        <Text style={[sheetStyles.sheetTitle, { color: t.text }]}>
          {mode === 'txn'
            ? '导入 / 导出账目'
            : mode === 'full'
              ? '备份 / 恢复完整账本'
              : '备份 / 恢复规则'}
        </Text>
        <View style={{ flex: 1 }} />
        <SpringPressable onPress={handleClose} hitSlop={10} scaleTo={0.93}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: t.accent }}>取消</Text>
        </SpringPressable>
      </View>

      {/* 导出分区卡 */}
      <SpringPressable onPress={() => void handleExport()} scaleTo={0.98}>
        <View style={[sheetStyles.exportCard, { backgroundColor: t.fill }]}>
          <IconBadge name="share-outline" color={t.accent} size={34} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '600', color: t.text }}>导出文件</Text>
            <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 2 }}>
              {mode === 'txn'
                ? `${state.txns.length} 笔账目导出为 CSV`
                : mode === 'full'
                  ? `打包 ${state.txns.length} 笔账目、${state.accounts.length} 个账户与全部规则/预算`
                  : `${state.rules.length} 条规则导出为 JSON`}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={14} color={t.text3} />
        </View>
      </SpringPressable>

      {/* 导入 / 恢复分区卡 */}
      <View style={[sheetStyles.importBox, { backgroundColor: t.fill }]}>
        <View style={sheetStyles.rowCenterGap12}>
          <IconBadge name="download-outline" color={t.accent} size={34} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '600', color: t.text }}>导入 / 恢复</Text>
            <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 2 }}>
              {mode === 'txn'
                ? '选择或粘贴微信 / 支付宝 / 随手记导出的 CSV'
                : mode === 'full'
                  ? '选择或粘贴本 App 导出的「完整账本备份」JSON（换机/重装一键还原）'
                  : '选择或粘贴本 App 导出的规则库 JSON'}
            </Text>
          </View>
        </View>

        {pickedFile ? (
          <View
            style={{
              marginTop: 12,
              paddingHorizontal: 12,
              paddingVertical: 11,
              borderRadius: 12,
              backgroundColor: t.surface,
              borderWidth: 1,
              borderColor: t.accent + '66',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <Ionicons name="document-text-outline" size={18} color={t.accent} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: t.text }}>
                {pickedFile.name}
              </Text>
              <Text style={{ fontSize: 11, color: t.text3, marginTop: 2 }}>
                已就绪 · 约 {pickedFile.sizeKb} KB，点击下方「开始导入」
              </Text>
            </View>
            <SpringPressable onPress={() => setPickedFile(null)} hitSlop={8} scaleTo={0.9}>
              <Ionicons name="close-circle" size={18} color={t.text3} />
            </SpringPressable>
          </View>
        ) : (
          <TextInput
            value={importText}
            onChangeText={setImportText}
            onFocus={() => setImportFocused(true)}
            onBlur={() => setImportFocused(false)}
            multiline
            placeholder={
              mode === 'txn'
                ? '日期,商户,金额\n2026-12-01 12:30,便利店,25.00'
                : mode === 'full'
                  ? '{"format": "bukajizhang.full_backup.v1", ...}'
                  : '{"rules": [ ... ]}'
            }
            placeholderTextColor={t.text3}
            style={[
              sheetStyles.importInput,
              {
                backgroundColor: t.surface,
                borderColor: importFocused ? t.accent : t.cardBorder,
                color: t.text,
              },
            ]}
          />
        )}

        <View style={sheetStyles.importBtnRow}>
          <SpringPressable onPress={pickFile} style={{ flex: 1 }} scaleTo={0.965}>
            <View
              style={[
                sheetStyles.pickFileBtn,
                { backgroundColor: t.surface, borderColor: t.accent + '88' },
              ]}
            >
              <Ionicons name="folder-open-outline" size={14} color={t.accent} />
              <Text style={{ fontSize: 13, fontWeight: '600', color: t.accent }}>选择文件</Text>
            </View>
          </SpringPressable>

          <SpringPressable onPress={doImport} style={{ flex: 1 }} scaleTo={0.965}>
            <View style={[sheetStyles.doImportBtn, { backgroundColor: t.accent }]}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#fff' }}>开始导入</Text>
            </View>
          </SpringPressable>
        </View>

        <Text style={{ fontSize: 10.5, color: t.text3, marginTop: 8, textAlign: 'center' }}>
          支持 .csv / .json / .txt，也可以直接粘贴
        </Text>
      </View>
    </ScrollView>
  );
}

// ============================================================
// 2. 回收站 Modal（懒挂载 + FlatList 虚拟化）
// ============================================================

export const TrashModal = React.memo(function TrashModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {visible ? <TrashModalContent onClose={onClose} /> : null}
    </Modal>
  );
});

const TrashItemCard = React.memo(function TrashItemCard({
  item,
  nowMs,
  onRestore,
  onPurge,
}: {
  item: TrashItem;
  nowMs: number;
  onRestore: (id: string) => void;
  onPurge: (id: string, merchant: string) => void;
}) {
  const t = useTheme();
  const days = Math.max(0, 7 - Math.floor((nowMs - item.deletedAt) / 86400000));
  const expiringSoon = days <= 2;
  const dateLabel = useMemo(
    () => new Date(item.txn.date).toLocaleDateString('zh-CN'),
    [item.txn.date]
  );

  return (
    <GlassCard radius={18} style={sheetStyles.trashCard}>
      <View style={sheetStyles.trashCardPad}>
        <View style={sheetStyles.trashTopRow}>
          <Text numberOfLines={1} style={[sheetStyles.trashMerchant, { color: t.text }]}>
            {item.txn.merchant}
          </Text>
          <Text
            style={[
              sheetStyles.trashAmount,
              { color: item.txn.direction === 'income' ? '#34C759' : t.text },
            ]}
          >
            {item.txn.direction === 'income' ? '+' : '−'}
            {item.txn.amount.toFixed(2)}
          </Text>
        </View>
        <View style={sheetStyles.trashMetaRow}>
          <Text style={[sheetStyles.trashDate, { color: t.text3 }]}>{dateLabel}</Text>
          <View
            style={[
              sheetStyles.trashExpireBadge,
              { backgroundColor: expiringSoon ? '#FF95001A' : t.fill },
            ]}
          >
            <Text
              style={[
                sheetStyles.trashExpireText,
                { color: expiringSoon ? '#FF9500' : t.text2 },
              ]}
            >
              {days === 0 ? '今日过期' : `还剩 ${days} 天`}
            </Text>
          </View>
        </View>

        <View style={sheetStyles.trashBtnRow}>
          <SpringPressable
            onPress={() => onRestore(item.txn.id)}
            style={{ flex: 1 }}
            scaleTo={0.96}
          >
            <View style={[sheetStyles.trashActionBtn, { backgroundColor: t.accent + '18' }]}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: t.accent }}>恢复账目</Text>
            </View>
          </SpringPressable>
          <SpringPressable
            onPress={() => onPurge(item.txn.id, item.txn.merchant)}
            style={{ flex: 1 }}
            scaleTo={0.96}
          >
            <View style={[sheetStyles.trashActionBtn, { backgroundColor: '#FF3B3014' }]}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: '#FF3B30' }}>彻底删除</Text>
            </View>
          </SpringPressable>
        </View>
      </View>
    </GlassCard>
  );
});

function TrashModalContent({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { state, restoreTxn, purgeTxn, emptyTrash } = useStore();
  const nowMs = useMemo(() => Date.now(), [state.trash.length]);

  const handleEmptyTrash = useCallback(() => {
    Alert.alert('清空回收站？', '清空后无法恢复。', [
      { text: '取消', style: 'cancel' },
      { text: '清空', style: 'destructive', onPress: () => emptyTrash() },
    ]);
  }, [emptyTrash]);

  const handlePurge = useCallback(
    (id: string, merchant: string) => {
      Alert.alert('彻底删除？', `将永久删除「${merchant}」，无法找回。`, [
        { text: '取消', style: 'cancel' },
        { text: '彻底删除', style: 'destructive', onPress: () => purgeTxn(id) },
      ]);
    },
    [purgeTxn]
  );

  const renderItem = useCallback(
    ({ item }: { item: TrashItem }) => (
      <TrashItemCard item={item} nowMs={nowMs} onRestore={restoreTxn} onPurge={handlePurge} />
    ),
    [nowMs, restoreTxn, handlePurge]
  );

  const keyExtractor = useCallback((item: TrashItem) => item.txn.id, []);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={sheetStyles.trashHeader}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: t.text }}>回收站</Text>
        <View style={{ flex: 1 }} />
        {state.trash.length > 0 ? (
          <SpringPressable onPress={handleEmptyTrash} hitSlop={8} scaleTo={0.93}>
            <View style={sheetStyles.trashEmptyPill}>
              <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#FF3B30' }}>清空</Text>
            </View>
          </SpringPressable>
        ) : null}
        <SpringPressable onPress={onClose} hitSlop={8} scaleTo={0.93} style={{ marginLeft: 14 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: t.accent }}>完成</Text>
        </SpringPressable>
      </View>

      {state.trash.length === 0 ? (
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 30 }}
          showsVerticalScrollIndicator={false}
        >
          <GlassCard radius={22} padding={28} style={{ marginTop: 10 }}>
            <View style={{ alignItems: 'center' }}>
              <View style={sheetStyles.trashEmptyIcon}>
                <Ionicons name="trash-outline" size={25} color="#FF9500" />
              </View>
              <Text style={{ fontSize: 15, fontWeight: '600', color: t.text, marginTop: 12 }}>
                回收站是空的
              </Text>
              <Text style={{ fontSize: 12, color: t.text3, marginTop: 4 }}>
                删除的账目会在这里保留 7 天，到期自动清理
              </Text>
            </View>
          </GlassCard>
        </ScrollView>
      ) : (
        <FlatList
          data={state.trash}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          showsVerticalScrollIndicator={false}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={7}
          removeClippedSubviews={Platform.OS === 'android'}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 30 }}
          ListHeaderComponent={
            <Text style={[sheetStyles.trashListHint, { color: t.text3 }]}>
              共 {state.trash.length} 条 · 删除满 7 天自动清理
            </Text>
          }
        />
      )}
    </View>
  );
}

// ============================================================
// 3. 昵称自定义 Modal（懒挂载 + 局部草稿状态）
// ============================================================

export const NameEditModal = React.memo(function NameEditModal({
  visible,
  initialName,
  onClose,
}: {
  visible: boolean;
  initialName: string;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {visible ? <NameEditContent initialName={initialName} onClose={onClose} /> : null}
    </Modal>
  );
});

function NameEditContent({
  initialName,
  onClose,
}: {
  initialName: string;
  onClose: () => void;
}) {
  const t = useTheme();
  const { setProfile } = useStore();
  const [nameDraft, setNameDraft] = useState(() => initialName || '我的账本');
  const [nameFocused, setNameFocused] = useState(true);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const cardShiftY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const subShow = Keyboard.addListener(showEvent, (e) => {
      const kbH = e.endCoordinates?.height ?? 0;
      const targetY = -Math.round(kbH * 0.45);
      Animated.timing(cardShiftY, {
        toValue: targetY,
        duration: typeof e.duration === 'number' && e.duration > 0 ? e.duration : 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    });
    const subHide = Keyboard.addListener(hideEvent, (e) => {
      Animated.timing(cardShiftY, {
        toValue: 0,
        duration: typeof e.duration === 'number' && e.duration > 0 ? e.duration : 200,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    });

    const focusTimer = setTimeout(() => {
      inputRef.current?.focus();
    }, 60);

    return () => {
      clearTimeout(focusTimer);
      subShow.remove();
      subHide.remove();
      cardShiftY.stopAnimation();
    };
  }, [cardShiftY]);

  const handleClose = useCallback(() => {
    Keyboard.dismiss();
    setNameFocused(false);
    onClose();
  }, [onClose]);

  const saveProfileName = useCallback(() => {
    const clean = nameDraft.trim().slice(0, 16);
    if (!clean) {
      Alert.alert('请输入昵称', '账本昵称不能为空，或点击「恢复默认」。');
      return;
    }
    Keyboard.dismiss();
    setProfile({ name: clean });
    setNameFocused(false);
    onClose();
  }, [nameDraft, setProfile, onClose]);

  return (
    <View
      style={[
        sheetStyles.nameModalBackdrop,
        { backgroundColor: t.isDark ? 'rgba(0,0,0,0.52)' : 'rgba(0,0,0,0.28)' },
      ]}
    >
      <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} />
      <Animated.View
        style={[
          sheetStyles.nameModalCard,
          {
            backgroundColor: t.surface,
            borderColor: t.cardBorder,
            transform: [{ translateY: cardShiftY }],
          },
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, fontSize: 16.5, fontWeight: '700', color: t.text }}>
            修改账本昵称
          </Text>
          <SpringPressable onPress={handleClose} hitSlop={10} scaleTo={0.9}>
            <Ionicons name="close" size={20} color={t.text3} />
          </SpringPressable>
        </View>

        <View
          style={[
            sheetStyles.nameInputBox,
            {
              backgroundColor: nameFocused ? t.surface : t.fill,
              borderColor: nameFocused ? t.accent : t.cardBorder,
            },
          ]}
        >
          <TextInput
            ref={inputRef}
            value={nameDraft}
            onChangeText={setNameDraft}
            onFocus={() => setNameFocused(true)}
            onBlur={() => setNameFocused(false)}
            placeholder="输入你的账本昵称"
            placeholderTextColor={t.text3}
            maxLength={16}
            returnKeyType="done"
            onSubmitEditing={saveProfileName}
            style={[sheetStyles.nameInput, { color: t.text }]}
          />
          {nameDraft.length > 0 ? (
            <Pressable onPress={() => setNameDraft('')} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color={t.text3} />
            </Pressable>
          ) : null}
        </View>

        <View style={sheetStyles.nameMetaRow}>
          <Text style={{ fontSize: 11.5, color: t.text3, fontVariant: ['tabular-nums'] }}>
            {nameDraft.trim().length} / 16
          </Text>
          {nameDraft.trim() !== '我的账本' ? (
            <SpringPressable onPress={() => setNameDraft('我的账本')} hitSlop={8} scaleTo={0.93}>
              <Text style={{ fontSize: 12, color: t.accent, fontWeight: '600' }}>恢复默认</Text>
            </SpringPressable>
          ) : null}
        </View>

        <PrimaryButton label="保存昵称" onPress={saveProfileName} flat />
      </Animated.View>
    </View>
  );
}

// ============================================================
// 4. 已学习规则抽屉（所有统计/冲突/重放计算仅在打开时执行 + 防抖 + FlatList）
// ============================================================

export const LearnedRulesSheet = React.memo(function LearnedRulesSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const exitEditRef = useRef<(() => boolean) | null>(null);

  const handleSheetClose = useCallback(() => {
    if (exitEditRef.current?.()) return;
    onClose();
  }, [onClose]);

  return (
    <BottomSheet visible={visible} onClose={handleSheetClose} maxHeightRatio={0.86}>
      <LearnedRulesContent
        visible={visible}
        onClose={onClose}
        exitEditRef={exitEditRef}
      />
    </BottomSheet>
  );
});

const LearnedRuleRow = React.memo(function LearnedRuleRow({
  rule,
  accObj,
  catObj,
  parentObj,
  targetLabel,
  hitCount,
  onEdit,
  onToggle,
}: {
  rule: Rule;
  accObj?: Account;
  catObj?: Category;
  parentObj?: Category;
  targetLabel: string;
  hitCount: number;
  onEdit: (rule: Rule, catKind: 'expense' | 'income') => void;
  onToggle: (id: string, enabled: boolean) => void;
}) {
  const t = useTheme();
  const isAcc = rule.kind === 'account';
  const fallbackAccName = rule.targetName ?? '';
  const fallbackBankBase = fallbackAccName ? normalizeBankKey(fallbackAccName) : '';
  const fallbackAccFix =
    isAcc && !accObj && fallbackAccName
      ? ACCOUNT_ICON_FIX[fallbackAccName] ??
        (fallbackBankBase
          ? ACCOUNT_ICON_FIX[`${fallbackBankBase}银行`] ?? ACCOUNT_ICON_FIX[fallbackBankBase]
          : undefined)
      : undefined;
  const fallbackPreviewAcc =
    isAcc && !accObj && fallbackAccFix
      ? applyAccountIconFix({
          name: fallbackAccName,
          icon: fallbackAccFix.icon ?? 'card-outline',
          iconColor: fallbackAccFix.iconColor,
          bankId: fallbackAccFix.bankId,
          brand: fallbackAccFix.brand,
        })
      : undefined;
  const gMeta = accObj ? GROUP_META_MAP.get(accObj.group) : undefined;
  const badgeColor = isAcc
    ? (gMeta?.color ?? fallbackAccFix?.iconColor ?? t.accent)
    : (catObj?.color ?? parentObj?.color ?? '#8E8E93');

  const handlePress = useCallback(() => {
    onEdit(rule, catObj?.kind === 'income' ? 'income' : 'expense');
  }, [onEdit, rule, catObj?.kind]);

  const handleToggle = useCallback(
    (v: boolean) => onToggle(rule.id, v),
    [onToggle, rule.id]
  );

  return (
    <SpringPressable onPress={handlePress} scaleTo={0.985} style={sheetStyles.learnedRowWrap}>
      <View
        style={[
          sheetStyles.learnedRowCard,
          { backgroundColor: t.fill, opacity: rule.enabled ? 1 : 0.48 },
        ]}
      >
        {isAcc && (accObj || fallbackPreviewAcc) ? (
          <AccountAvatar account={(accObj ?? fallbackPreviewAcc)!} color={badgeColor} size={34} />
        ) : (
          <IconBadge
            name={isAcc ? 'card-outline' : (catObj?.icon ?? parentObj?.icon ?? 'sparkles-outline')}
            color={badgeColor}
            size={34}
          />
        )}

        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={sheetStyles.learnedRowTitleLine}>
            <Text numberOfLines={1} style={[sheetStyles.learnedRowKeyword, { color: t.text }]}>
              {rule.keyword}
            </Text>
            <View style={[sheetStyles.learnedKindTag, { backgroundColor: badgeColor + '1A' }]}>
              <Text style={[sheetStyles.learnedKindTagText, { color: badgeColor }]}>
                {isAcc ? '账户' : '分类'}
              </Text>
            </View>
          </View>

          <View style={sheetStyles.learnedRowSubLine}>
            <Text numberOfLines={1} style={[sheetStyles.learnedTargetText, { color: t.text2 }]}>
              → {targetLabel}
            </Text>
            {hitCount > 0 ? (
              <Text style={[sheetStyles.learnedHitText, { color: t.text3 }]}>
                · 命中 {hitCount} 笔
              </Text>
            ) : null}
          </View>
        </View>

        <View style={sheetStyles.learnedSwitchScale}>
          <Switch
            value={rule.enabled}
            onValueChange={handleToggle}
            trackColor={{ false: t.surface, true: t.accent }}
          />
        </View>
      </View>
    </SpringPressable>
  );
});

function LearnedRulesContent({
  visible,
  onClose,
  exitEditRef,
}: {
  visible: boolean;
  onClose: () => void;
  exitEditRef: React.MutableRefObject<(() => boolean) | null>;
}) {
  const t = useTheme();
  const { height: winH } = useWindowDimensions();
  const stableListH = Math.max(240, Math.min(420, Math.round(winH * 0.46)));
  const { state, updateRule, removeRule } = useStore();

  const [learnedFilter, setLearnedFilter] = useState<'all' | 'category' | 'account'>('all');
  const [learnedQuery, setLearnedQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [learnedSearchFocused, setLearnedSearchFocused] = useState(false);
  const [learnedKwFocused, setLearnedKwFocused] = useState(false);
  const [learnedEditing, setLearnedEditing] = useState<Rule | null>(null);
  const [learnedKeyword, setLearnedKeyword] = useState('');
  const [debouncedKw, setDebouncedKw] = useState('');
  const [learnedTarget, setLearnedTarget] = useState<string | undefined>(undefined);
  const [learnedCatKind, setLearnedCatKind] = useState<'expense' | 'income'>('expense');
  const [learnedAiBusy, setLearnedAiBusy] = useState(false);
  const [learnedAiCands, setLearnedAiCands] = useState<AiKeywordCandidate[]>([]);
  const [learnedAiErr, setLearnedAiErr] = useState('');

  const mountedRef = useRef(true);
  const aiReqSeqRef = useRef(0);
  const prevVisibleRef = useRef(visible);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      aiReqSeqRef.current += 1;
    };
  }, []);

  // 若在退场动画内快速重开抽屉，强制恢复干净初始态
  useEffect(() => {
    if (visible && !prevVisibleRef.current) {
      aiReqSeqRef.current += 1;
      setLearnedEditing(null);
      setLearnedFilter('all');
      setLearnedQuery('');
      setDebouncedQuery('');
      setLearnedSearchFocused(false);
      setLearnedKwFocused(false);
      setLearnedAiBusy(false);
      setLearnedAiCands([]);
      setLearnedAiErr('');
    }
    prevVisibleRef.current = visible;
  }, [visible]);

  // 允许点击遮罩时在编辑态先返回列表而非直接关闭抽屉
  useEffect(() => {
    exitEditRef.current = () => {
      setLearnedSearchFocused(false);
      setLearnedKwFocused(false);
      if (learnedEditing) {
        setLearnedEditing(null);
        return true;
      }
      return false;
    };
    return () => {
      exitEditRef.current = null;
    };
  }, [exitEditRef, learnedEditing]);

  // 搜索词轻防抖（清空立即响应，输入 80ms 防抖）
  useEffect(() => {
    if (!learnedQuery.trim()) {
      setDebouncedQuery('');
      return;
    }
    const timer = setTimeout(() => setDebouncedQuery(learnedQuery), 80);
    return () => clearTimeout(timer);
  }, [learnedQuery]);

  // 编辑关键词历史重放预览 120ms 防抖，避免每打一个字全量扫历史账单
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedKw(learnedKeyword), 120);
    return () => clearTimeout(timer);
  }, [learnedKeyword]);

  useEffect(() => {
    aiReqSeqRef.current += 1;
    setLearnedAiBusy(false);
    setLearnedAiCands([]);
    setLearnedAiErr('');
  }, [learnedEditing?.id]);

  // 同步记录列表 ↔ 编辑态滑移方向
  const prevLearnedEditingRef = useRef<boolean>(false);
  const learnedViewDirRef = useRef<'left' | 'right'>('right');
  const isLearnedEditing = Boolean(learnedEditing);
  if (prevLearnedEditingRef.current !== isLearnedEditing) {
    learnedViewDirRef.current = isLearnedEditing ? 'right' : 'left';
    prevLearnedEditingRef.current = isLearnedEditing;
  }

  const synthesizedRules = useMemo(
    () =>
      state.rules
        .filter((r) => r.provenance === 'synthesized')
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)),
    [state.rules]
  );

  const { learnedEnabledCount, catRuleCount, accRuleCount } = useMemo(() => {
    let enabledCount = 0;
    let catCount = 0;
    let accCount = 0;
    for (const r of synthesizedRules) {
      if (r.enabled) enabledCount++;
      if (r.kind === 'account') accCount++;
      else catCount++;
    }
    return { learnedEnabledCount: enabledCount, catRuleCount: catCount, accRuleCount: accCount };
  }, [synthesizedRules]);

  const learnedFilterItems = useMemo<
    ReadonlyArray<{ key: 'all' | 'category' | 'account'; label: string }>
  >(
    () => [
      { key: 'all', label: `全部 ${synthesizedRules.length}` },
      { key: 'category', label: `分类 ${catRuleCount}` },
      { key: 'account', label: `账户 ${accRuleCount}` },
    ],
    [synthesizedRules.length, catRuleCount, accRuleCount]
  );

  const catById = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );
  const accById = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );

  const getTargetName = useCallback(
    (r: Rule) => {
      if (r.kind === 'account') {
        return accById.get(r.targetId ?? '')?.name ?? r.targetName ?? '已删除账户';
      }
      const cat = r.targetId ? catById.get(r.targetId) : undefined;
      if (!cat) return '未指定分类';
      const parent = cat.parentId ? catById.get(cat.parentId) : undefined;
      return parent ? `${parent.name} · ${cat.name}` : cat.name;
    },
    [accById, catById]
  );

  const learnedHitMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const txn of state.txns) {
      if (txn.matchedRuleId) {
        map.set(txn.matchedRuleId, (map.get(txn.matchedRuleId) ?? 0) + 1);
      }
    }
    return map;
  }, [state.txns]);

  const learningStats = useMemo(() => {
    let classifiableCount = 0;
    let classifiedCount = 0;
    for (const x of state.txns) {
      if (x.direction !== 'transfer') {
        classifiableCount++;
        if (x.categoryId) classifiedCount++;
      }
    }
    const rate =
      classifiableCount > 0 ? Math.round((classifiedCount / classifiableCount) * 100) : 100;
    let learnedHits = 0;
    for (const r of synthesizedRules) {
      learnedHits += learnedHitMap.get(r.id) ?? 0;
    }
    let parseHits = 0;
    for (const r of state.parseRules ?? []) {
      parseHits += r.hitCount ?? 0;
    }
    return { rate, learnedHits, parseHits };
  }, [state.txns, synthesizedRules, learnedHitMap, state.parseRules]);

  const ruleConflicts = useMemo(() => {
    if (synthesizedRules.length === 0) return [];
    const synthIdSet = new Set(synthesizedRules.map((r) => r.id));
    return findRuleConflicts(state.rules, state.categories, state.accounts).filter((c) =>
      c.ruleIds.some((id) => synthIdSet.has(id))
    );
  }, [state.rules, state.categories, state.accounts, synthesizedRules]);

  const filteredLearnedRules = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return synthesizedRules.filter((r) => {
      if (learnedFilter !== 'all' && r.kind !== learnedFilter) return false;
      if (!q) return true;
      return (
        r.keyword.toLowerCase().includes(q) ||
        getTargetName(r).toLowerCase().includes(q)
      );
    });
  }, [synthesizedRules, learnedFilter, debouncedQuery, getTargetName]);

  const previewAffectedCount = useMemo(() => {
    if (!learnedEditing) return 0;
    const tid = learnedTarget ?? learnedEditing.targetId;
    if (!tid) return 0;
    const kw = debouncedKw.trim() || learnedEditing.keyword;
    return learnedEditing.kind === 'account'
      ? replayAccount(kw, tid, state.txns).affected
      : replay(kw, tid, state.txns, learnedCatKind).affected;
  }, [learnedEditing, learnedTarget, debouncedKw, state.txns, learnedCatKind]);

  const handleLearnedTarget = useCallback((c: { id: string }) => {
    setLearnedTarget(c.id);
  }, []);

  const handleEditRule = useCallback((r: Rule, catKind: 'expense' | 'income') => {
    setLearnedSearchFocused(false);
    setLearnedKwFocused(false);
    setLearnedEditing(r);
    setLearnedKeyword(r.keyword);
    setDebouncedKw(r.keyword);
    setLearnedTarget(r.targetId);
    setLearnedCatKind(catKind);
  }, []);

  const handleToggleRule = useCallback(
    (id: string, enabled: boolean) => {
      updateRule(id, { enabled });
    },
    [updateRule]
  );

  const saveLearnedRule = useCallback(() => {
    if (!learnedEditing) return;
    updateRule(learnedEditing.id, {
      keyword: learnedKeyword.trim() || learnedEditing.keyword,
      targetId: learnedTarget ?? learnedEditing.targetId,
    });
    setLearnedKwFocused(false);
    setLearnedEditing(null);
  }, [learnedEditing, learnedKeyword, learnedTarget, updateRule]);

  const runLearnedAiSuggest = useCallback(async () => {
    if (!learnedEditing) return;
    if (learnedAiBusy) return;
    const reqSeq = ++aiReqSeqRef.current;
    setLearnedAiBusy(true);
    setLearnedAiErr('');
    try {
      const targetId = learnedTarget ?? learnedEditing.targetId;
      if (!targetId) {
        if (mountedRef.current && aiReqSeqRef.current === reqSeq) {
          setLearnedAiErr('请先选择一个目标分类或账户');
        }
        return;
      }
      const tName =
        learnedEditing.kind === 'account'
          ? (accById.get(targetId)?.name ?? '账户')
          : (catById.get(targetId)?.name ?? '分类');
      const recentRaw = state.txns.find(
        (x) =>
          x.rawText &&
          ((learnedEditing.kind === 'account' && x.accountId === targetId) ||
            (learnedEditing.kind !== 'account' && x.categoryId === targetId))
      )?.rawText;
      const res = await suggestKeywordsWithAi({
        merchant: learnedKeyword.trim() || learnedEditing.keyword,
        rawText: recentRaw,
        kind: learnedEditing.kind,
        targetId,
        targetName: tName,
        categoryKind: learnedEditing.kind === 'account' ? undefined : learnedCatKind,
        existingKeywords: [learnedEditing.keyword, learnedKeyword.trim()],
        txns: state.txns,
        rules: state.rules,
        categories: state.categories,
      });
      if (!mountedRef.current || aiReqSeqRef.current !== reqSeq) return;
      if (res.ok) {
        setLearnedAiCands(res.candidates);
        if (res.candidates.length === 0) {
          setLearnedAiErr('本地模型未发现更高价值的额外候选词');
        }
      } else {
        setLearnedAiErr(res.error);
      }
    } catch (e: any) {
      if (mountedRef.current && aiReqSeqRef.current === reqSeq) {
        setLearnedAiErr(e?.message ?? String(e));
      }
    } finally {
      if (mountedRef.current && aiReqSeqRef.current === reqSeq) {
        setLearnedAiBusy(false);
      }
    }
  }, [
    learnedEditing,
    state.txns,
    state.rules,
    state.categories,
    learnedAiBusy,
    learnedTarget,
    accById,
    catById,
    learnedKeyword,
    learnedCatKind,
  ]);

  const renderLearnedItem = useCallback(
    ({ item: r }: { item: Rule }) => {
      const isAcc = r.kind === 'account';
      const accObj = isAcc && r.targetId ? accById.get(r.targetId) : undefined;
      const catObj = !isAcc && r.targetId ? catById.get(r.targetId) : undefined;
      const parentObj = catObj?.parentId ? catById.get(catObj.parentId) : undefined;
      return (
        <LearnedRuleRow
          rule={r}
          accObj={accObj}
          catObj={catObj}
          parentObj={parentObj}
          targetLabel={getTargetName(r)}
          hitCount={learnedHitMap.get(r.id) ?? 0}
          onEdit={handleEditRule}
          onToggle={handleToggleRule}
        />
      );
    },
    [accById, catById, getTargetName, learnedHitMap, handleEditRule, handleToggleRule]
  );

  const keyExtractor = useCallback((r: Rule) => r.id, []);

  return (
    <View style={sheetStyles.learnedContainer}>
      {/* 顶部抬头 */}
      <View style={sheetStyles.rowCenterGap10}>
        <View style={[sheetStyles.headerIconBox, { backgroundColor: t.accent + '18' }]}>
          <Ionicons
            name={learnedEditing ? 'create-outline' : 'sparkles'}
            size={17}
            color={t.accent}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[sheetStyles.sheetTitle, { color: t.text }]}>
            {learnedEditing ? '修改学习规则' : '已学习规则'}
          </Text>
          <Text style={[sheetStyles.sheetSubTabular, { color: t.text3 }]}>
            {learnedEditing
              ? `${learnedEditing.kind === 'account' ? '账户规则' : '分类规则'} · 修改后会立即同步历史归类`
              : `共 ${synthesizedRules.length} 条 · 已启用 ${learnedEnabledCount} 条`}
          </Text>
        </View>
        {learnedEditing ? (
          <View style={sheetStyles.editHeaderActions}>
            <SpringPressable
              onPress={() => {
                setLearnedKwFocused(false);
                setLearnedEditing(null);
              }}
              hitSlop={10}
              scaleTo={0.93}
            >
              <Text style={{ fontSize: 14.5, color: t.text2 }}>返回</Text>
            </SpringPressable>
            <SpringPressable onPress={saveLearnedRule} hitSlop={10} scaleTo={0.93}>
              <Text style={{ fontSize: 14.5, fontWeight: '600', color: t.accent }}>保存</Text>
            </SpringPressable>
          </View>
        ) : (
          <SpringPressable
            onPress={() => {
              setLearnedSearchFocused(false);
              onClose();
            }}
            hitSlop={10}
            scaleTo={0.92}
          >
            <View style={[sheetStyles.closeCircle, { backgroundColor: t.fill }]}>
              <Ionicons name="close" size={16} color={t.text2} />
            </View>
          </SpringPressable>
        )}
      </View>

      <SlideFadeView
        triggerKey={isLearnedEditing ? `edit-${learnedEditing?.id ?? ''}` : 'list'}
        direction={learnedViewDirRef.current}
        distance={14}
        durationMs={210}
        style={{ flexShrink: 1 }}
      >
        {learnedEditing ? (
          <ScrollView
            style={{ marginTop: 14, flexShrink: 1 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: t.text2, marginBottom: 6 }}>
              匹配关键词
            </Text>
            <View
              style={[
                sheetStyles.kwInputBox,
                {
                  backgroundColor: learnedKwFocused ? t.surface : t.fill,
                  borderColor: learnedKwFocused ? t.accent : 'transparent',
                },
              ]}
            >
              <TextInput
                value={learnedKeyword}
                onChangeText={setLearnedKeyword}
                onFocus={() => setLearnedKwFocused(true)}
                onBlur={() => setLearnedKwFocused(false)}
                placeholder={learnedEditing.keyword}
                placeholderTextColor={t.text3}
                style={{ fontSize: 15, fontWeight: '500', color: t.text, padding: 0 }}
                autoFocus
              />
            </View>

            <View style={sheetStyles.previewRow}>
              <Text style={{ fontSize: 11.5, color: t.text3, fontVariant: ['tabular-nums'] }}>
                预计命中历史 {previewAffectedCount} 笔
              </Text>
              <SpringPressable onPress={runLearnedAiSuggest} hitSlop={8} scaleTo={0.94}>
                <View
                  style={[
                    sheetStyles.aiSuggestPill,
                    { backgroundColor: t.accent + '14' },
                  ]}
                >
                  {learnedAiBusy ? (
                    <ThinkingDots color={t.accent} size={4} gap={3} />
                  ) : (
                    <Ionicons
                      name="sparkles-outline"
                      size={12}
                      color={t.accent}
                    />
                  )}
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '600',
                      color: t.accent,
                    }}
                  >
                    {learnedAiBusy ? '思考中' : 'AI 推荐词'}
                  </Text>
                </View>
              </SpringPressable>
            </View>

            {learnedAiCands.length > 0 ? (
              <View style={sheetStyles.candWrap}>
                {learnedAiCands.map((c) => {
                  const active = learnedKeyword.trim() === c.keyword;
                  return (
                    <SpringPressable
                      key={c.keyword}
                      onPress={() => setLearnedKeyword(c.keyword)}
                      scaleTo={0.94}
                    >
                      <View
                        style={[
                          sheetStyles.candPill,
                          { backgroundColor: active ? t.accent : t.fill },
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontWeight: '500',
                            color: active ? '#fff' : t.text,
                          }}
                        >
                          {c.keyword}
                          {c.hits > 0 ? ` · ${c.hits}笔` : ''}
                        </Text>
                      </View>
                    </SpringPressable>
                  );
                })}
              </View>
            ) : null}

            {learnedAiErr ? (
              <Text style={{ fontSize: 11, color: '#FF3B30', marginTop: 6 }}>{learnedAiErr}</Text>
            ) : null}

            <Text
              style={{
                fontSize: 12,
                fontWeight: '600',
                color: t.text2,
                marginTop: 16,
                marginBottom: 8,
              }}
            >
              自动归类到
            </Text>

            {learnedEditing.kind === 'account' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {state.accounts.map((a) => {
                  const on = learnedTarget === a.id;
                  const gMeta = GROUP_META_MAP.get(a.group);
                  return (
                    <SpringPressable
                      key={a.id}
                      onPress={() => setLearnedTarget(a.id)}
                      scaleTo={0.95}
                    >
                      <View
                        style={[
                          sheetStyles.accChip,
                          { backgroundColor: on ? t.accent : t.fill },
                        ]}
                      >
                        <AccountAvatar account={a} color={gMeta?.color ?? t.accent} size={20} />
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: on ? '600' : '500',
                            color: on ? '#fff' : t.text,
                          }}
                        >
                          {a.name}
                        </Text>
                      </View>
                    </SpringPressable>
                  );
                })}
              </View>
            ) : (
              <>
                <SpringSegmentBar<'expense' | 'income'>
                  items={LEARNED_CAT_KIND_ITEMS}
                  value={learnedCatKind}
                  onChange={setLearnedCatKind}
                  trackColor={t.fill}
                  thumbColor={t.accent}
                  activeTextColor="#fff"
                  inactiveTextColor={t.text2}
                  radius={11}
                  paddingVertical={7}
                  fontSize={12.5}
                  style={{ marginBottom: 10 }}
                />
                <CategoryGridPicker
                  categories={state.categories}
                  kind={learnedCatKind}
                  selectedId={learnedTarget}
                  onSelect={handleLearnedTarget}
                />
              </>
            )}

            <SpringPressable
              onPress={() => {
                const targetRule = learnedEditing;
                Alert.alert(
                  '删除这条学习规则？',
                  `删除后，「${targetRule.keyword}」将不再按此规则自动归类。`,
                  [
                    { text: '取消', style: 'cancel' },
                    {
                      text: '删除',
                      style: 'destructive',
                      onPress: () => {
                        removeRule(targetRule.id);
                        setLearnedEditing(null);
                      },
                    },
                  ]
                );
              }}
              scaleTo={0.97}
              style={{ marginTop: 20 }}
            >
              <View style={sheetStyles.deleteRuleBtn}>
                <Text style={{ fontSize: 13.5, fontWeight: '600', color: '#FF3B30' }}>
                  删除这条学习规则
                </Text>
              </View>
            </SpringPressable>

            <View style={{ height: 12 }} />
          </ScrollView>
        ) : (
          <>
            {/* 学习效果摘要 + 规则冲突体检 */}
            <View style={{ marginTop: 12, gap: 8 }}>
              <View style={[sheetStyles.statsSummaryBar, { backgroundColor: t.fill }]}>
                <View style={sheetStyles.statsSummaryCol}>
                  <Text style={[sheetStyles.statsSummaryNum, { color: t.accent }]}>
                    {learningStats.rate}%
                  </Text>
                  <Text style={[sheetStyles.statsSummaryLabel, { color: t.text3 }]}>
                    自动归类率
                  </Text>
                </View>
                <View style={[sheetStyles.statsDivider, { backgroundColor: t.hair }]} />
                <View style={sheetStyles.statsSummaryCol}>
                  <Text style={[sheetStyles.statsSummaryNum, { color: t.text }]}>
                    {learningStats.learnedHits} 笔
                  </Text>
                  <Text style={[sheetStyles.statsSummaryLabel, { color: t.text3 }]}>
                    学习规则命中
                  </Text>
                </View>
                <View style={[sheetStyles.statsDivider, { backgroundColor: t.hair }]} />
                <View style={sheetStyles.statsSummaryCol}>
                  <Text style={[sheetStyles.statsSummaryNum, { color: '#AF52DE' }]}>
                    {learningStats.parseHits} 次
                  </Text>
                  <Text style={[sheetStyles.statsSummaryLabel, { color: t.text3 }]}>
                    解析进化命中
                  </Text>
                </View>
              </View>

              {ruleConflicts.length > 0 ? (
                <SpringPressable
                  scaleTo={0.98}
                  onPress={() => {
                    const first = ruleConflicts[0];
                    setLearnedFilter('all');
                    setLearnedQuery(first.keyword);
                    setDebouncedQuery(first.keyword);
                  }}
                >
                  <View style={sheetStyles.conflictBanner}>
                    <View style={sheetStyles.conflictLeft}>
                      <Ionicons name="alert-circle-outline" size={14} color="#FF9500" />
                      <Text numberOfLines={1} style={sheetStyles.conflictText}>
                        检测到 {ruleConflicts.length} 处
                        {ruleConflicts[0].type === 'conflict' ? '冲突' : '重复'}规则（如「
                        {ruleConflicts[0].keyword}」）
                      </Text>
                    </View>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#FF9500' }}>
                      筛选查看 ›
                    </Text>
                  </View>
                </SpringPressable>
              ) : null}
            </View>

            {/* 筛选 + 搜索 */}
            {synthesizedRules.length > 0 ? (
              <View style={{ marginTop: 10, gap: 10 }}>
                <SpringSegmentBar<'all' | 'category' | 'account'>
                  items={learnedFilterItems}
                  value={learnedFilter}
                  onChange={setLearnedFilter}
                  trackColor={t.fill}
                  thumbColor={t.accent}
                  activeTextColor="#fff"
                  inactiveTextColor={t.text2}
                  radius={12}
                  paddingVertical={7}
                  fontSize={12}
                />

                <View
                  style={[
                    sheetStyles.searchBox,
                    {
                      backgroundColor: learnedSearchFocused ? t.surface : t.fill,
                      borderColor: learnedSearchFocused ? t.accent : 'transparent',
                    },
                  ]}
                >
                  <Ionicons
                    name="search"
                    size={14}
                    color={learnedSearchFocused ? t.accent : t.text3}
                  />
                  <TextInput
                    value={learnedQuery}
                    onChangeText={setLearnedQuery}
                    onFocus={() => setLearnedSearchFocused(true)}
                    onBlur={() => setLearnedSearchFocused(false)}
                    placeholder="搜索关键词或映射目标"
                    placeholderTextColor={t.text3}
                    style={{ flex: 1, fontSize: 13.5, color: t.text, padding: 0 }}
                  />
                  {learnedQuery.length > 0 ? (
                    <Pressable onPress={() => setLearnedQuery('')} hitSlop={8}>
                      <Ionicons name="close-circle" size={15} color={t.text3} />
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}

            {synthesizedRules.length === 0 ? (
              <ScrollView
                style={{ marginTop: 12, flexShrink: 1 }}
                showsVerticalScrollIndicator={false}
              >
                <View style={[sheetStyles.learnedEmptyBox, { backgroundColor: t.fill }]}>
                  <View
                    style={[sheetStyles.learnedEmptyIcon, { backgroundColor: t.accent + '18' }]}
                  >
                    <Ionicons name="sparkles-outline" size={24} color={t.accent} />
                  </View>
                  <Text style={{ fontSize: 15, fontWeight: '600', color: t.text }}>
                    还没有系统学到的规则
                  </Text>
                  <Text style={[sheetStyles.learnedEmptyDesc, { color: t.text3 }]}>
                    在首页修改自动识别的分类或账户后，系统会自动记住你的习惯并展示在这里。
                  </Text>
                </View>
                <View style={{ height: 10 }} />
              </ScrollView>
            ) : filteredLearnedRules.length === 0 ? (
              <View
                style={{
                  height: stableListH,
                  marginTop: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  paddingHorizontal: 24,
                }}
              >
                <View
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 14,
                    backgroundColor: t.fill,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name="filter-outline" size={20} color={t.text3} />
                </View>
                <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text2 }}>
                  {debouncedQuery.trim()
                    ? '没有匹配的学习规则'
                    : learnedFilter === 'account'
                      ? '暂无账户类已学习规则'
                      : learnedFilter === 'category'
                        ? '暂无分类已学习规则'
                        : '没有匹配的学习规则'}
                </Text>
                <Text style={{ fontSize: 11.5, color: t.text3, textAlign: 'center' }}>
                  {debouncedQuery.trim()
                    ? '换个关键词试试，或清空搜索框查看全部'
                    : '修改自动识别的账户或分类后，系统会自动沉淀对应规则'}
                </Text>
              </View>
            ) : (
              <FlatList
                data={filteredLearnedRules}
                keyExtractor={keyExtractor}
                renderItem={renderLearnedItem}
                style={{ marginTop: 12, height: stableListH }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                initialNumToRender={20}
                maxToRenderPerBatch={14}
                windowSize={7}
                removeClippedSubviews={Platform.OS === 'android'}
                ListFooterComponent={<View style={{ height: 10 }} />}
              />
            )}
          </>
        )}
      </SlideFadeView>
    </View>
  );
}

// ============================================================
// 5. 离线模型管理抽屉（独立订阅下载进度 + GPU 进度条 + 单卡 Memo）
// ============================================================

export const ModelManagerSheet = React.memo(function ModelManagerSheet({
  visible,
  onClose,
  onModelsChanged,
}: {
  visible: boolean;
  onClose: () => void;
  onModelsChanged: () => void;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeightRatio={0.86}>
      <ModelManagerContent onClose={onClose} onModelsChanged={onModelsChanged} />
    </BottomSheet>
  );
});

const ModelOptionCard = React.memo(function ModelOptionCard({
  model,
  downloadProg,
  busy,
  onSelect,
  onDelete,
  onDownload,
}: {
  model: InstalledLlmModel;
  downloadProg: ModelDownloadProgress | null;
  busy: boolean;
  onSelect: (m: InstalledLlmModel) => void;
  onDelete: (m: InstalledLlmModel) => void;
  onDownload: (modelId: string) => void;
}) {
  const t = useTheme();
  const isDownloading = downloadProg !== null;
  const pct = isDownloading ? Math.round(downloadProg.progress * 100) : 0;
  const writtenMb = isDownloading ? Math.round(downloadProg.writtenBytes / (1024 * 1024)) : 0;
  const totalMb = isDownloading ? Math.round(downloadProg.totalBytes / (1024 * 1024)) : 0;
  const speedBps = isDownloading ? (downloadProg.speedBytesPerSec ?? 0) : 0;
  const speedText =
    speedBps > 0
      ? speedBps >= 1024 * 1024
        ? ` · ${(speedBps / (1024 * 1024)).toFixed(1)} MB/s`
        : ` · ${Math.round(speedBps / 1024)} KB/s`
      : '';
  const installedSizeText =
    model.installed && model.sizeBytes > 0
      ? model.sizeBytes >= 1024 * 1024 * 1024
        ? `${(model.sizeBytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
        : `${Math.round(model.sizeBytes / (1024 * 1024))} MB`
      : model.sizeLabel;

  return (
    <View
      style={[
        sheetStyles.modelCard,
        {
          backgroundColor: model.active ? t.accent + '10' : t.fill,
          borderWidth: model.active ? 1.5 : StyleSheet.hairlineWidth,
          borderColor: model.active ? t.accent : t.cardBorder,
        },
      ]}
    >
      <View style={sheetStyles.modelTopRow}>
        <View style={sheetStyles.modelTitleLeft}>
          <Text numberOfLines={1} style={[sheetStyles.modelName, { color: t.text }]}>
            {model.name}
          </Text>
          <View
            style={[
              sheetStyles.modelTierBadge,
              { backgroundColor: model.recommended ? t.accent + '20' : t.surface },
            ]}
          >
            <Text
              style={{
                fontSize: 10,
                fontWeight: '600',
                color: model.recommended ? t.accent : t.text2,
              }}
            >
              {model.tierLabel}
            </Text>
          </View>
        </View>
        <Text style={[sheetStyles.modelSize, { color: t.text2 }]}>{installedSizeText}</Text>
      </View>

      <View style={sheetStyles.modelDeviceRow}>
        <Ionicons name="phone-portrait-outline" size={12} color={t.accent} />
        <Text style={{ fontSize: 11.5, fontWeight: '500', color: t.text2 }}>
          推荐设备：{model.recommendedDevices}
        </Text>
      </View>

      <Text style={{ fontSize: 11, color: t.text3, marginTop: 3, lineHeight: 16 }}>
        {model.summary}
      </Text>

      {isDownloading ? (
        <View style={{ marginTop: 10 }}>
          <AnimatedFillBar
            ratio={downloadProg.progress}
            minRatio={0}
            color={t.accent}
            trackColor={t.surface}
            height={6}
            animateKey={model.id}
          />
          <ShimmerLine
            color={t.accent}
            trackColor="transparent"
            height={2}
            style={{ marginTop: 3, opacity: 0.7 }}
          />
          <View style={sheetStyles.downloadFootRow}>
            <Text style={[sheetStyles.downloadProgText, { color: t.text2 }]}>
              {downloadProg.sourceLabel} · {pct}%（{writtenMb}/{totalMb} MB）{speedText}
            </Text>
            <SpringPressable onPress={() => void cancelLlmModelDownload()} hitSlop={8} scaleTo={0.93}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: '#FF3B30' }}>取消下载</Text>
            </SpringPressable>
          </View>
        </View>
      ) : (
        <View style={sheetStyles.modelActionsRow}>
          {model.installed ? (
            <>
              {model.active ? (
                <View style={sheetStyles.activeModelPill}>
                  <TodayPulseDot color="#34C759" />
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#34C759' }}>使用中</Text>
                </View>
              ) : (
                <SpringPressable
                  onPress={() => onSelect(model)}
                  disabled={busy}
                  scaleTo={0.94}
                >
                  <View style={[sheetStyles.modelBtnPill, { backgroundColor: t.accent }]}>
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#FFF' }}>切换使用</Text>
                  </View>
                </SpringPressable>
              )}
              {model.source === 'documents' ? (
                <SpringPressable
                  onPress={() => onDelete(model)}
                  disabled={busy}
                  scaleTo={0.94}
                >
                  <View style={sheetStyles.deleteModelPill}>
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#FF3B30' }}>删除</Text>
                  </View>
                </SpringPressable>
              ) : null}
            </>
          ) : (
            <SpringPressable
              onPress={() => onDownload(model.id)}
              disabled={busy}
              scaleTo={0.94}
            >
              <View
                style={[
                  sheetStyles.downloadModelPill,
                  { backgroundColor: busy ? t.surface : t.accent },
                ]}
              >
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: '600',
                    color: busy ? t.text3 : '#FFF',
                  }}
                >
                  下载
                </Text>
              </View>
            </SpringPressable>
          )}
        </View>
      )}
    </View>
  );
});

function ModelManagerContent({
  onClose,
  onModelsChanged,
}: {
  onClose: () => void;
  onModelsChanged: () => void;
}) {
  const t = useTheme();
  const { state, setAiSettings } = useStore();
  const [installedModels, setInstalledModels] = useState<InstalledLlmModel[]>([]);
  const [downloadProg, setDownloadProg] = useState<ModelDownloadProgress | null>(() =>
    getLlmDownloadProgress()
  );
  const [downloadErr, setDownloadErr] = useState('');
  const [importingModel, setImportingModel] = useState(false);
  const [modelFamilyFilter, setModelFamilyFilter] = useState<'all' | LlmModelFamily>('all');

  const downloadRegion: 'cn' | 'global' = state.aiSettings?.downloadRegion ?? 'cn';
  const busyRef = useRef(false);
  busyRef.current = Boolean(downloadProg) || importingModel;
  const mountedRef = useRef(true);
  const prevHadProgRef = useRef(Boolean(getLlmDownloadProgress()));

  const refreshModels = useCallback(async () => {
    try {
      const list = await listInstalledLlmModels();
      if (mountedRef.current) {
        setInstalledModels(list);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const initProg = getLlmDownloadProgress();
    prevHadProgRef.current = Boolean(initProg);
    setDownloadProg(initProg);
    const unsub = subscribeLlmDownloadProgress((p) => {
      const hadProg = prevHadProgRef.current;
      prevHadProgRef.current = Boolean(p);
      setDownloadProg(p);
      // 下载在后台完成或取消（包括关闭后重开弹窗的场景）时自动刷新列表
      if (hadProg && !p) {
        void refreshModels();
      }
    });
    void cleanupStaleModelParts().then(() => {
      if (mountedRef.current) void refreshModels();
    });
    return () => {
      mountedRef.current = false;
      unsub();
    };
  }, [refreshModels]);

  const handleRegionChange = useCallback(
    (id: 'cn' | 'global') => {
      if (!busyRef.current) setAiSettings({ downloadRegion: id });
    },
    [setAiSettings]
  );

  const handleDownloadModel = useCallback(
    async (modelId: string) => {
      if (busyRef.current) return;
      if (mountedRef.current) setDownloadErr('');
      const res = await downloadLlmModel(modelId, undefined, downloadRegion);
      if (!res.ok) {
        if (!res.cancelled && mountedRef.current) {
          setDownloadErr(res.error);
        }
        await refreshModels();
        onModelsChanged();
        return;
      }
      setAiSettings({ selectedModelId: res.modelId });
      await refreshModels();
      onModelsChanged();
    },
    [downloadRegion, refreshModels, setAiSettings, onModelsChanged]
  );

  const handleSelectModel = useCallback(
    async (m: InstalledLlmModel) => {
      if (busyRef.current) return;
      if (mountedRef.current) setDownloadErr('');
      setActiveLlmModel(m.id, m.isCustom ? m.filename : undefined);
      setAiSettings({
        selectedModelId: m.id,
        ...(m.isCustom ? { customModelFilename: m.filename } : {}),
      });
      await refreshModels();
      onModelsChanged();
    },
    [setAiSettings, refreshModels, onModelsChanged]
  );

  const handleDeleteModel = useCallback(
    (m: InstalledLlmModel) => {
      if (busyRef.current) return;
      Alert.alert(
        `删除 ${m.name}`,
        '将从手机本地移除模型权重以释放空间，可随时重新下载。',
        [
          { text: '取消', style: 'cancel' },
          {
            text: '删除',
            style: 'destructive',
            onPress: () => {
              void (async () => {
                await deleteLlmModel(m.id, m.isCustom ? m.filename : undefined);
                if (state.aiSettings?.selectedModelId === m.id) {
                  setAiSettings({
                    selectedModelId: undefined,
                    ...(m.isCustom && state.aiSettings?.customModelFilename === m.filename
                      ? { customModelFilename: undefined }
                      : {}),
                  });
                }
                await refreshModels();
                onModelsChanged();
              })();
            },
          },
        ]
      );
    },
    [state.aiSettings?.selectedModelId, state.aiSettings?.customModelFilename, setAiSettings, refreshModels, onModelsChanged]
  );

  const handleImportModelFile = useCallback(async () => {
    if (busyRef.current) return;
    if (mountedRef.current) setDownloadErr('');
    try {
      const DocumentPicker = require('expo-document-picker');
      const res = await DocumentPicker.getDocumentAsync({
        type: ['*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled) return;
      const asset = res.assets?.[0];
      if (!asset?.uri) return;
      if (mountedRef.current) setImportingModel(true);
      const imported = await importLlmModelFromUri(
        asset.uri,
        asset.name || asset.uri.split('/').pop() || 'model.gguf'
      );
      if (!imported.ok) {
        if (mountedRef.current) setDownloadErr(imported.error);
        return;
      }
      setAiSettings({
        selectedModelId: imported.modelId,
        ...(imported.customFilename ? { customModelFilename: imported.customFilename } : {}),
      });
      await refreshModels();
      onModelsChanged();
      Alert.alert('导入成功', `已导入并切换至 ${imported.filename}`);
    } catch (e: any) {
      if (mountedRef.current) setDownloadErr(`导入失败：${String(e?.message ?? e)}`);
    } finally {
      if (mountedRef.current) setImportingModel(false);
    }
  }, [setAiSettings, refreshModels, onModelsChanged]);

  const hasCustom = useMemo(() => installedModels.some((m) => m.isCustom), [installedModels]);
  const familyOptions = hasCustom ? MODEL_FAMILY_WITH_CUSTOM : MODEL_FAMILY_BASE;
  const downloadingModelId = downloadProg?.modelId ?? null;
  const isBusy = Boolean(downloadProg) || importingModel;

  const downloadingFamily = useMemo<LlmModelFamily | null>(() => {
    if (!downloadingModelId) return null;
    const hit = installedModels.find((m) => m.id === downloadingModelId);
    if (hit) return hit.family;
    return LLM_MODELS.find((m) => m.id === downloadingModelId)?.family ?? null;
  }, [installedModels, downloadingModelId]);

  const showInlineDownloadPill = Boolean(
    downloadProg &&
      downloadingFamily &&
      modelFamilyFilter !== 'all' &&
      modelFamilyFilter !== downloadingFamily
  );

  const filteredModels = useMemo(
    () =>
      installedModels
        .filter((m) => (modelFamilyFilter === 'all' ? true : m.family === modelFamilyFilter))
        .sort((a, b) => {
          const sa = a.expectedBytes || a.sizeBytes || 0;
          const sb = b.expectedBytes || b.sizeBytes || 0;
          return sa - sb;
        }),
    [installedModels, modelFamilyFilter]
  );

  return (
    <View style={sheetStyles.learnedContainer}>
      <View style={sheetStyles.modelHeader}>
        <View>
          <Text style={[sheetStyles.sheetTitle, { color: t.text }]}>离线模型管理</Text>
          <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 2 }}>
            按机型内存选择 · 更新 App 无需重下
          </Text>
        </View>
        <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.92}>
          <View style={[sheetStyles.closeCircle, { backgroundColor: t.fill }]}>
            <Ionicons name="close" size={16} color={t.text2} />
          </View>
        </SpringPressable>
      </View>

      {/* 下载线路偏好：双段弹簧滑块 */}
      <View
        pointerEvents={Boolean(downloadProg) ? 'none' : 'auto'}
        style={{
          marginTop: 12,
          flexShrink: 0,
          opacity: Boolean(downloadProg) ? 0.55 : 1,
        }}
      >
        <SpringSegmentBar<'cn' | 'global'>
          items={DOWNLOAD_REGION_ITEMS}
          value={downloadRegion}
          onChange={handleRegionChange}
          trackColor={t.fill}
          thumbColor={t.surface}
          activeTextColor={t.text}
          inactiveTextColor={t.text3}
          thumbShadow
          isDark={t.isDark}
          radius={12}
          paddingVertical={7}
          fontSize={12}
        />
      </View>

      {/* 模型家族筛选 + 跨标签下载进度胶囊 */}
      <View style={sheetStyles.familyBarRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flex: 1, flexGrow: 1, minWidth: 0 }}
          contentContainerStyle={{ gap: 6, alignItems: 'center', paddingVertical: 2 }}
        >
          {familyOptions.map((fam) => {
            const active = modelFamilyFilter === fam.id;
            return (
              <SpringPressable
                key={fam.id}
                onPress={() => setModelFamilyFilter(fam.id)}
                scaleTo={0.94}
              >
                <View
                  style={[
                    sheetStyles.familyPill,
                    { backgroundColor: active ? t.accent : t.fill },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '600',
                      color: active ? '#FFF' : t.text2,
                    }}
                  >
                    {fam.label}
                  </Text>
                </View>
              </SpringPressable>
            );
          })}
        </ScrollView>

        {showInlineDownloadPill && downloadProg && downloadingFamily ? (
          <SpringPressable
            onPress={() => setModelFamilyFilter(downloadingFamily)}
            scaleTo={0.94}
            style={{ flexShrink: 0 }}
          >
            <View
              style={[
                sheetStyles.familyDownloadPill,
                {
                  backgroundColor: t.accent + '16',
                  borderColor: t.accent + '30',
                },
              ]}
            >
              <TodayPulseDot color={t.accent} />
              <Text
                style={[sheetStyles.familyDownloadText, { color: t.accent }]}
                numberOfLines={1}
              >
                {Math.max(0, Math.min(100, Math.round((downloadProg.progress || 0) * 100)))}%
              </Text>
            </View>
          </SpringPressable>
        ) : null}
      </View>

      {downloadErr ? (
        <View style={sheetStyles.downloadErrBox}>
          <Text style={{ fontSize: 12, color: '#FF3B30' }}>{downloadErr}</Text>
        </View>
      ) : null}

      <ScrollView
        style={{ marginTop: 12, flexShrink: 1 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ gap: 10, paddingBottom: 8 }}
      >
        {filteredModels.map((m) => (
          <ModelOptionCard
            key={`${m.id}-${m.filename}`}
            model={m}
            downloadProg={downloadProg?.modelId === m.id ? downloadProg : null}
            busy={isBusy}
            onSelect={handleSelectModel}
            onDelete={handleDeleteModel}
            onDownload={handleDownloadModel}
          />
        ))}
      </ScrollView>

      <SpringPressable
        onPress={() => void handleImportModelFile()}
        disabled={isBusy}
        scaleTo={0.975}
        style={{ marginTop: 10, flexShrink: 0 }}
      >
        <View
          style={[
            sheetStyles.importModelBtn,
            {
              backgroundColor: t.fill,
              borderColor: t.accent + '66',
              opacity: Boolean(downloadProg) ? 0.55 : 1,
            },
          ]}
        >
          {importingModel ? (
            <ThinkingDots color={t.accent} size={4.5} gap={3.5} />
          ) : (
            <Ionicons name="folder-open-outline" size={16} color={t.accent} />
          )}
          <Text style={{ fontSize: 13, fontWeight: '600', color: t.accent }}>
            {importingModel ? '正在导入模型' : '从「文件」导入本地 .gguf 模型'}
          </Text>
        </View>
      </SpringPressable>
    </View>
  );
}

// ============================================================
// 6. 自动记账 · 快捷指令 3 步引导抽屉
// ============================================================

export const AutoSetupSheet = React.memo(function AutoSetupSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeightRatio={0.76}>
      <AutoSetupContent onClose={onClose} />
    </BottomSheet>
  );
});

function AutoSetupContent({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  return (
    <ScrollView
      bounces={false}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={sheetStyles.simpleSheetScroll}
    >
      <View style={[sheetStyles.rowCenterGap10, { marginBottom: 14 }]}>
        <View style={[sheetStyles.headerIconBox, { backgroundColor: t.accent + '18' }]}>
          <Ionicons name="flash" size={17} color={t.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[sheetStyles.sheetTitle, { color: t.text }]}>
            自动记账 · 快捷指令步骤
          </Text>
          <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 1 }}>
            3 步完成配置，敲击背面即可后台静默入账
          </Text>
        </View>
        <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.92}>
          <View style={[sheetStyles.closeCircle, { backgroundColor: t.fill }]}>
            <Ionicons name="close" size={16} color={t.text2} />
          </View>
        </SpringPressable>
      </View>

      <View style={{ gap: 10 }}>
        {AUTO_SETUP_STEPS.map((item) => (
          <View key={item.step} style={[sheetStyles.setupStepCard, { backgroundColor: t.fill }]}>
            <View style={[sheetStyles.setupStepNum, { backgroundColor: t.accent + '1A' }]}>
              <Text
                style={{
                  fontSize: 12.5,
                  fontWeight: '700',
                  color: t.accent,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {item.step}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>{item.title}</Text>
              <Text style={{ fontSize: 12, color: t.text2, lineHeight: 17.5, marginTop: 3 }}>
                {item.desc}
              </Text>
            </View>
          </View>
        ))}
      </View>

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
        <SpringPressable onPress={() => void openShortcutsApp()} style={{ flex: 1 }} scaleTo={0.97}>
          <View style={[sheetStyles.sheetActionBtn, { backgroundColor: t.fill }]}>
            <Ionicons name="open-outline" size={15} color={t.text} />
            <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text }}>打开快捷指令</Text>
          </View>
        </SpringPressable>
        <SpringPressable onPress={onClose} style={{ flex: 1 }} scaleTo={0.97}>
          <View style={[sheetStyles.sheetActionBtn, { backgroundColor: t.accent }]}>
            <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#fff' }}>知道了</Text>
          </View>
        </SpringPressable>
      </View>
    </ScrollView>
  );
}

// ============================================================
// 7. 隐私与重置抽屉
// ============================================================

export const PrivacyResetSheet = React.memo(function PrivacyResetSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeightRatio={0.82}>
      <PrivacyResetContent onClose={onClose} />
    </BottomSheet>
  );
});

function PrivacyResetContent({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const { state, resetTxns, resetRuleScope } = useStore();

  const confirmResetRuleScope = useCallback(
    (scope: RuleResetScope) => {
      const cfg = RESET_SCOPE_META[scope];
      Alert.alert(cfg.title, cfg.message, [
        { text: '取消', style: 'cancel' },
        {
          text: cfg.okText,
          style: 'destructive',
          onPress: () => {
            resetRuleScope(scope);
            Alert.alert('已重置', cfg.doneText);
          },
        },
      ]);
    },
    [resetRuleScope]
  );

  const confirmResetTxns = useCallback(() => {
    Alert.alert(
      '重置账目？',
      `将清空全部 ${state.txns.length} 笔流水和回收站，账户余额回到初始值。分类和规则会保留。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '重置账目',
          style: 'destructive',
          onPress: () => {
            resetTxns();
            Alert.alert('已重置', '账目已清空，余额回到初始值');
          },
        },
      ]
    );
  }, [state.txns.length, resetTxns]);

  return (
    <ScrollView
      bounces={false}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={sheetStyles.simpleSheetScroll}
    >
      <View style={sheetStyles.titleCloseRow}>
        <Text style={[sheetStyles.sheetTitle, { color: t.text }]}>隐私与重置</Text>
        <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.92}>
          <View style={[sheetStyles.closeCircle, { backgroundColor: t.fill }]}>
            <Ionicons name="close" size={16} color={t.text2} />
          </View>
        </SpringPressable>
      </View>

      <View style={sheetStyles.localStorageBanner}>
        <View style={[sheetStyles.headerIconBox, { backgroundColor: t.surface }]}>
          <Ionicons name="shield-checkmark" size={18} color="#34C759" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: '700', color: t.text }}>100% 本地离线存储</Text>
          <Text style={{ fontSize: 12, color: t.text2, marginTop: 2 }}>
            卸载前建议导出完整账本。
          </Text>
        </View>
      </View>

      <Text style={{ fontSize: 12, fontWeight: '600', color: t.text3, marginTop: 16, marginBottom: 8 }}>
        按范围恢复内置规则
      </Text>
      <View style={[sheetStyles.groupListBox, { backgroundColor: t.fill }]}>
        {RESET_SCOPE_ROWS.map((row, idx) => (
          <View key={row.scope}>
            {idx > 0 ? <Hairline style={{ marginLeft: 14, marginRight: 14 }} /> : null}
            <SpringPressable onPress={() => confirmResetRuleScope(row.scope)} scaleTo={0.985}>
              <View style={sheetStyles.resetScopeRow}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>{row.label}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={{ fontSize: 12, color: t.text3 }}>恢复默认</Text>
                  <Ionicons name="chevron-forward" size={14} color={t.text3} />
                </View>
              </View>
            </SpringPressable>
          </View>
        ))}
      </View>

      <Text style={{ fontSize: 12, fontWeight: '600', color: '#FF3B30', marginTop: 16, marginBottom: 8 }}>
        危险操作
      </Text>
      <SpringPressable onPress={confirmResetTxns} scaleTo={0.98}>
        <View style={sheetStyles.dangerResetRow}>
          <View>
            <Text style={{ fontSize: 14, fontWeight: '700', color: '#FF3B30' }}>清空全部账目</Text>
            <Text style={{ fontSize: 11.5, color: '#FF3B30', opacity: 0.8, marginTop: 2 }}>
              需二次确认 · 不可撤销
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={15} color="#FF3B30" />
        </View>
      </SpringPressable>
    </ScrollView>
  );
}

// ============================================================
// 8. 自动记账通知样式抽屉
// ============================================================

export const NotifyStyleSheet = React.memo(function NotifyStyleSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeightRatio={0.86}>
      <NotifyStyleContent onClose={onClose} />
    </BottomSheet>
  );
});

function NotifyStyleContent({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const { state, setAutoNotify } = useStore();
  const [notifPerm, setNotifPerm] = useState<NotificationPermStatus>('notDetermined');
  const [testBannerBusy, setTestBannerBusy] = useState(false);

  const currentAutoNotifyStyle: AutoNotifyStyle = state.autoNotify?.style ?? 'island';
  const currentAutoNotifySound: boolean = state.autoNotify?.sound ?? true;

  useEffect(() => {
    let alive = true;
    const refreshPerm = () => {
      void getNotificationPermission().then((st) => {
        if (alive) setNotifPerm(st);
      });
    };
    refreshPerm();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') refreshPerm();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  const handleSelectNotifyStyle = useCallback(
    async (style: AutoNotifyStyle) => {
      setAutoNotify({ style });
      if (style === 'banner' || style === 'both') {
        const perm = await getNotificationPermission();
        setNotifPerm(perm);
        if (perm === 'notDetermined') {
          const granted = await requestNotificationPermission();
          setNotifPerm(granted ? 'authorized' : 'denied');
        }
      }
    },
    [setAutoNotify]
  );

  const handleSendTestBanner = useCallback(async () => {
    if (testBannerBusy) return;
    setTestBannerBusy(true);
    try {
      const res = await sendTestAutoBanner(
        '瑞幸咖啡  -¥18.50',
        '餐饮 · 咖啡  |  微信零钱  ·  刚刚',
        currentAutoNotifySound
      );
      if (!res.ok) {
        if (res.denied) {
          setNotifPerm('denied');
          Alert.alert('未开启通知权限', '请在系统设置中允许咘咔记账发送横幅通知。', [
            { text: '取消', style: 'cancel' },
            { text: '去系统设置', onPress: () => void openSystemSettings() },
          ]);
        } else {
          Alert.alert('无法发送测试横幅', res.error ?? '请稍后重试');
        }
      } else {
        setNotifPerm('authorized');
      }
    } finally {
      setTestBannerBusy(false);
    }
  }, [testBannerBusy, currentAutoNotifySound]);

  return (
    <ScrollView
      bounces={false}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={sheetStyles.notifyScroll}
    >
      <View style={sheetStyles.titleCloseRow}>
        <Text style={[sheetStyles.sheetTitle, { color: t.text }]}>自动记账通知样式</Text>
        <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.92}>
          <View style={[sheetStyles.closeCircle, { backgroundColor: t.fill }]}>
            <Ionicons name="close" size={16} color={t.text2} />
          </View>
        </SpringPressable>
      </View>

      {/* 实景样式微预览 */}
      <View style={[sheetStyles.notifyPreviewBox, { backgroundColor: t.fill }]}>
        {currentAutoNotifyStyle === 'island' || currentAutoNotifyStyle === 'both' ? (
          <View style={sheetStyles.islandPreview}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={sheetStyles.islandPreviewIcon}>
                <Ionicons name="cafe" size={10} color="#FF9500" />
              </View>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#fff' }}>餐饮 · 咖啡</Text>
            </View>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: '#FF6B6B',
                fontVariant: ['tabular-nums'],
              }}
            >
              -¥18.50
            </Text>
          </View>
        ) : null}

        {currentAutoNotifyStyle === 'banner' || currentAutoNotifyStyle === 'both' ? (
          <View
            style={[
              sheetStyles.bannerPreview,
              {
                backgroundColor: t.surface,
                borderColor: t.cardBorder,
                shadowOpacity: t.isDark ? 0.3 : 0.08,
              },
            ]}
          >
            <View style={[sheetStyles.bannerPreviewIcon, { backgroundColor: t.accent + '1A' }]}>
              <Ionicons name="receipt-outline" size={17} color={t.accent} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={sheetStyles.bannerTopLine}>
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 13.5, fontWeight: '700', color: t.text, flexShrink: 1 }}
                >
                  瑞幸咖啡  -¥18.50
                </Text>
                <Text style={{ fontSize: 10.5, color: t.text3 }}>现在</Text>
              </View>
              <Text numberOfLines={1} style={{ fontSize: 11.5, color: t.text2, marginTop: 2 }}>
                餐饮 · 咖啡  |  微信零钱  ·  刚刚
              </Text>
            </View>
          </View>
        ) : null}

        {currentAutoNotifyStyle === 'silent' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8 }}>
            <Ionicons name="notifications-off-outline" size={16} color={t.text3} />
            <Text style={{ fontSize: 12.5, color: t.text2 }}>
              后台直接入账，不弹横幅也不占灵动岛
            </Text>
          </View>
        ) : null}
      </View>

      {/* 4 档通知样式选择 */}
      <View style={[sheetStyles.groupListBox, { backgroundColor: t.fill }]}>
        {NOTIFY_STYLE_OPTIONS.map((opt, idx) => {
          const selected = currentAutoNotifyStyle === opt.key;
          return (
            <View key={opt.key}>
              {idx > 0 ? <Hairline style={{ marginLeft: 48, marginRight: 14 }} /> : null}
              <SpringPressable
                onPress={() => void handleSelectNotifyStyle(opt.key)}
                scaleTo={0.985}
              >
                <View style={sheetStyles.notifyOptionRow}>
                  <View
                    style={[
                      sheetStyles.notifyOptionIcon,
                      { backgroundColor: selected ? t.accent + '1E' : t.surface },
                    ]}
                  >
                    <Ionicons
                      name={opt.icon as any}
                      size={15}
                      color={selected ? t.accent : t.text2}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={{
                        fontSize: 13.5,
                        fontWeight: '600',
                        color: selected ? t.accent : t.text,
                      }}
                    >
                      {opt.title}
                    </Text>
                    <Text style={{ fontSize: 11, color: t.text3, marginTop: 2 }}>{opt.desc}</Text>
                  </View>
                  <View
                    style={[
                      sheetStyles.radioDot,
                      {
                        borderWidth: selected ? 0 : 1.5,
                        borderColor: t.cardBorder,
                        backgroundColor: selected ? t.accent : 'transparent',
                      },
                    ]}
                  >
                    {selected ? <Ionicons name="checkmark" size={12} color="#fff" /> : null}
                  </View>
                </View>
              </SpringPressable>
            </View>
          );
        })}
      </View>

      {/* 横幅专属选项 */}
      {currentAutoNotifyStyle === 'banner' || currentAutoNotifyStyle === 'both' ? (
        <View style={{ marginTop: 12, gap: 10 }}>
          <View style={[sheetStyles.soundToggleRow, { backgroundColor: t.fill }]}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text }}>横幅提示音</Text>
              <Text style={{ fontSize: 11, color: t.text3, marginTop: 1.5 }}>
                关闭后仅视觉滑出横幅，不发声音
              </Text>
            </View>
            <Switch
              value={currentAutoNotifySound}
              onValueChange={(v) => setAutoNotify({ sound: v })}
              trackColor={{ false: t.cardBorder, true: t.accent }}
            />
          </View>

          {notifPerm === 'denied' ? (
            <SpringPressable onPress={() => void openSystemSettings()} scaleTo={0.98}>
              <View style={sheetStyles.permDeniedBanner}>
                <Ionicons name="alert-circle-outline" size={18} color="#D97706" />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#D97706' }}>
                    系统通知权限未开启
                  </Text>
                  <Text style={{ fontSize: 11, color: t.text2, marginTop: 1.5 }}>
                    点此前往 iPhone 设置 → 通知 → 开启「横幅」
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={14} color="#D97706" />
              </View>
            </SpringPressable>
          ) : null}

          <SpringPressable
            onPress={() => void handleSendTestBanner()}
            disabled={testBannerBusy}
            scaleTo={0.97}
          >
            <View
              style={[
                sheetStyles.sheetActionBtn,
                { backgroundColor: t.accent, opacity: testBannerBusy ? 0.65 : 1 },
              ]}
            >
              <Ionicons name="paper-plane-outline" size={15} color="#fff" />
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#fff' }}>
                {testBannerBusy ? '发送中…' : '发送一条测试横幅'}
              </Text>
            </View>
          </SpringPressable>
        </View>
      ) : null}
    </ScrollView>
  );
}

// ============================================================
// 9. 面容 ID 隐私锁抽屉
// ============================================================

export const PrivacyLockSheet = React.memo(function PrivacyLockSheet({
  visible,
  biometryKind,
  onClose,
}: {
  visible: boolean;
  biometryKind: BiometryKind;
  onClose: () => void;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeightRatio={0.74}>
      <PrivacyLockContent biometryKind={biometryKind} onClose={onClose} />
    </BottomSheet>
  );
});

function PrivacyLockContent({
  biometryKind,
  onClose,
}: {
  biometryKind: BiometryKind;
  onClose: () => void;
}) {
  const t = useTheme();
  const { state, setPrivacyLock } = useStore();
  const [lockAuthBusy, setLockAuthBusy] = useState(false);

  const currentPrivacyLockEnabled = Boolean(state.privacyLock?.enabled);
  const currentPrivacyLockTimeout: PrivacyLockTimeout = state.privacyLock?.timeoutSec ?? 60;
  const biometryLabel = biometryDisplayName(biometryKind);

  const handleTogglePrivacyLock = useCallback(
    async (next: boolean) => {
      if (lockAuthBusy) return;
      setLockAuthBusy(true);
      try {
        const res = await authenticatePrivacyLock(
          next ? `开启${biometryLabel}隐私锁` : `关闭${biometryLabel}隐私锁`
        );
        if (res.ok) {
          setPrivacyLock({ enabled: next });
        } else if (!res.cancelled) {
          Alert.alert(
            '身份验证未通过',
            res.error ?? '请确认当前设备已开启面容 ID 或系统锁屏密码。'
          );
        }
      } finally {
        setLockAuthBusy(false);
      }
    },
    [lockAuthBusy, biometryLabel, setPrivacyLock]
  );

  const handleTimeoutChange = useCallback(
    (val: '0' | '60' | '300') => {
      setPrivacyLock({ timeoutSec: Number(val) as PrivacyLockTimeout });
    },
    [setPrivacyLock]
  );

  return (
    <ScrollView
      bounces={false}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={sheetStyles.notifyScroll}
    >
      <View style={sheetStyles.titleCloseRow}>
        <Text style={[sheetStyles.sheetTitle, { color: t.text }]}>{biometryLabel}隐私锁</Text>
        <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.92}>
          <View style={[sheetStyles.closeCircle, { backgroundColor: t.fill }]}>
            <Ionicons name="close" size={16} color={t.text2} />
          </View>
        </SpringPressable>
      </View>

      <View style={[sheetStyles.lockToggleCard, { backgroundColor: t.fill }]}>
        <View
          style={[
            sheetStyles.lockIconBox,
            { backgroundColor: currentPrivacyLockEnabled ? '#34C7591A' : '#5B6CFF18' },
          ]}
        >
          <Ionicons
            name={
              biometryKind === 'touchid'
                ? 'finger-print-outline'
                : biometryKind === 'passcode'
                  ? 'lock-closed-outline'
                  : 'scan-outline'
            }
            size={20}
            color={currentPrivacyLockEnabled ? '#34C759' : '#5B6CFF'}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14.5, fontWeight: '700', color: t.text }}>
            开启{biometryLabel}隐私锁
          </Text>
          <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 2 }}>
            开启或关闭前均需验证本人身份
          </Text>
        </View>
        <Switch
          value={currentPrivacyLockEnabled}
          disabled={lockAuthBusy}
          onValueChange={(v) => void handleTogglePrivacyLock(v)}
          trackColor={{ false: t.cardBorder, true: '#34C759' }}
        />
      </View>

      <View
        style={{
          marginTop: 14,
          opacity: currentPrivacyLockEnabled ? 1 : 0.45,
        }}
        pointerEvents={currentPrivacyLockEnabled ? 'auto' : 'none'}
      >
        <Text style={{ fontSize: 12, fontWeight: '600', color: t.text3, marginBottom: 8 }}>
          切回后台后重新锁定
        </Text>
        <SpringSegmentBar<'0' | '60' | '300'>
          items={PRIVACY_TIMEOUT_ITEMS}
          value={String(currentPrivacyLockTimeout) as '0' | '60' | '300'}
          onChange={handleTimeoutChange}
          trackColor={t.fill}
          thumbColor={t.surface}
          activeTextColor={t.text}
          inactiveTextColor={t.text2}
          thumbShadow
          isDark={t.isDark}
          radius={13}
          paddingVertical={9}
          fontSize={12.5}
        />
      </View>

      <View style={[sheetStyles.lockHintBox, { backgroundColor: t.fill }]}>
        <Ionicons
          name="shield-checkmark-outline"
          size={15}
          color={t.text3}
          style={{ marginTop: 1 }}
        />
        <Text style={{ flex: 1, fontSize: 11.5, color: t.text2, lineHeight: 17 }}>
          打开 App 时会自动唤起{biometryLabel}
          解锁，识别通过直接进入首页；仅识别失败或取消时显示手动解锁界面。切到多任务后台时界面自动模糊遮罩。
        </Text>
      </View>
    </ScrollView>
  );
}

// ------------------------------------------------------------
// 样式表
// ------------------------------------------------------------

const sheetStyles = StyleSheet.create({
  dataScrollContent: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 4,
  },
  simpleSheetScroll: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 6,
  },
  notifyScroll: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  titleCloseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  sheetSubTabular: {
    fontSize: 11.5,
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  closeCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerIconBox: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCenterGap10: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowCenterGap12: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  exportCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 16,
  },
  importBox: {
    marginTop: 12,
    padding: 13,
    borderRadius: 16,
  },
  importInput: {
    marginTop: 12,
    minHeight: 124,
    maxHeight: 210,
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 12,
    fontSize: 12.5,
    textAlignVertical: 'top',
  },
  importBtnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  pickFileBtn: {
    height: 41,
    borderRadius: 12,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  doImportBtn: {
    height: 41,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trashHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
  },
  trashEmptyPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    backgroundColor: '#FF3B3014',
  },
  trashEmptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#FF950016',
    alignItems: 'center',
    justifyContent: 'center',
  },
  trashListHint: {
    fontSize: 11.5,
    marginBottom: 10,
    fontVariant: ['tabular-nums'],
  },
  trashCard: {
    marginBottom: 10,
  },
  trashCardPad: {
    padding: 14,
  },
  trashTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trashMerchant: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '600',
  },
  trashAmount: {
    fontSize: 15,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  trashMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  trashDate: {
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  trashExpireBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  trashExpireText: {
    fontSize: 10.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  trashBtnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  trashActionBtn: {
    paddingVertical: 8.5,
    borderRadius: 11,
    alignItems: 'center',
  },
  nameModalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  nameModalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 24,
    padding: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  nameInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
    marginTop: 14,
    gap: 8,
  },
  nameInput: {
    flex: 1,
    fontSize: 15.5,
    fontWeight: '500',
    padding: 0,
  },
  nameMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 16,
  },
  learnedContainer: {
    paddingHorizontal: 18,
    paddingTop: 6,
    flexShrink: 1,
  },
  editHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  kwInputBox: {
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  aiSuggestPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
  },
  candWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  candPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
  },
  accChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 8,
    paddingRight: 11,
    paddingVertical: 7,
    borderRadius: 12,
  },
  deleteRuleBtn: {
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255,59,48,0.10)',
    alignItems: 'center',
  },
  statsSummaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 4,
    borderRadius: 14,
  },
  statsSummaryCol: {
    flex: 1,
    alignItems: 'center',
  },
  statsSummaryNum: {
    fontSize: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  statsSummaryLabel: {
    fontSize: 10.5,
    marginTop: 2,
  },
  statsDivider: {
    width: 1,
    height: 22,
  },
  conflictBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#FF950016',
  },
  conflictLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  conflictText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#FF9500',
    flex: 1,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  learnedEmptyBox: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 20,
    borderRadius: 20,
    marginTop: 6,
  },
  learnedEmptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  learnedEmptyDesc: {
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 19,
    marginTop: 6,
  },
  learnedRowWrap: {
    marginBottom: 8,
  },
  learnedRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 16,
  },
  learnedRowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  learnedRowKeyword: {
    fontSize: 14.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  learnedKindTag: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  learnedKindTagText: {
    fontSize: 10,
    fontWeight: '600',
  },
  learnedRowSubLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  learnedTargetText: {
    fontSize: 12,
    flexShrink: 1,
  },
  learnedHitText: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  learnedSwitchScale: {
    transform: [{ scale: 0.86 }],
  },
  modelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexShrink: 0,
  },
  familyBarRow: {
    marginTop: 10,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  familyPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
  },
  familyDownloadPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: StyleSheet.hairlineWidth,
  },
  familyDownloadText: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  downloadErrBox: {
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#FF3B3014',
  },
  modelCard: {
    padding: 12,
    borderRadius: 16,
  },
  modelTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modelTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  modelName: {
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 1,
  },
  modelTierBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    flexShrink: 0,
  },
  modelSize: {
    fontSize: 11.5,
    fontWeight: '600',
    flexShrink: 0,
    fontVariant: ['tabular-nums'],
  },
  modelDeviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 5,
  },
  downloadFootRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  downloadProgText: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  modelActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 10,
  },
  activeModelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    backgroundColor: '#34C7591C',
  },
  modelBtnPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
  },
  deleteModelPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: '#FF3B3014',
  },
  downloadModelPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 99,
  },
  importModelBtn: {
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  setupStepCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    padding: 13,
    borderRadius: 16,
  },
  setupStepNum: {
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  sheetActionBtn: {
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  localStorageBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 13,
    borderRadius: 16,
    backgroundColor: '#34C75916',
  },
  groupListBox: {
    borderRadius: 16,
    overflow: 'hidden',
  },
  resetScopeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  dangerResetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 16,
    backgroundColor: '#FF3B3014',
  },
  notifyPreviewBox: {
    padding: 14,
    borderRadius: 18,
    marginBottom: 14,
    alignItems: 'center',
    gap: 10,
  },
  islandPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '86%',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
    backgroundColor: '#111113',
  },
  islandPreviewIcon: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FF950030',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerPreview: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  bannerPreviewIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  notifyOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  notifyOptionIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  soundToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
  },
  permDeniedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: '#FF950016',
  },
  lockToggleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
  },
  lockIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockHintBox: {
    marginTop: 14,
    padding: 12,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
});
