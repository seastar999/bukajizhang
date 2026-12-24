import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import { useStore } from '../store';
import { useTheme } from '../theme';
import { GlassCard, Hairline, IconBadge } from '../components/Glass';
import {
  RollingMoney,
  SpringPressable,
  SpringSegmentBar,
  ThinkingDots,
  TodayPulseDot,
} from '../components/Motion';
import { AutoNotifyStyle, PrivacyLockTimeout, ThemeMode } from '../types';
import { DonateSheet } from './DonateSheet';
import { WhatsNewModal } from '../components/WhatsNewModal';
import { APP_VERSION } from '../version';
import { persistPickedImage, resolveLocalImageUri } from '../localImages';
import {
  getLlmDownloadProgress,
  getLocalLlmStatus,
  ModelDownloadProgress,
  subscribeLlmDownloadProgress,
} from '../ai/localLlm';
import {
  APP_ICON_OPTIONS,
  AppIconId,
  AppIconOption,
  getCurrentAppIconId,
  getOrderedAppIconOptions,
  switchAppIcon,
} from '../appIcons';
import { RecurringSheet } from './RecurringSheet';
import {
  biometryDisplayName,
  BiometryKind,
  getBiometryType,
} from '../nativeSystem';
import {
  AutoSetupSheet,
  DataSheetMode,
  DataTransferSheet,
  LearnedRulesSheet,
  ModelManagerSheet,
  NameEditModal,
  NotifyStyleSheet,
  PrivacyLockSheet,
  PrivacyResetSheet,
  TrashModal,
} from './MineSheets';

// ------------------------------------------------------------
// 模块级静态常量与纯函数
// ------------------------------------------------------------

const THEME_MODE_ITEMS: ReadonlyArray<{ key: ThemeMode; label: string }> = [
  { key: 'system', label: '跟随系统' },
  { key: 'light', label: '浅色' },
  { key: 'dark', label: '深色' },
];

const formatInteger = (v: number) => String(Math.round(v));

// ------------------------------------------------------------
// 独立订阅下载进度的轻量状态行（避免下载期间整页重渲染）
// ------------------------------------------------------------

type LlmStatusData = Awaited<ReturnType<typeof getLocalLlmStatus>> | null;

const LlmStatusBadge = React.memo(function LlmStatusBadge({
  llmStatus,
  isEvolving,
  onDownloadSettled,
}: {
  llmStatus: LlmStatusData;
  isEvolving: boolean;
  onDownloadSettled: () => void;
}) {
  const t = useTheme();
  const [downloadProg, setDownloadProg] = useState<ModelDownloadProgress | null>(() =>
    getLlmDownloadProgress()
  );
  const prevHadProgRef = useRef(Boolean(getLlmDownloadProgress()));

  useEffect(() => {
    const initProg = getLlmDownloadProgress();
    prevHadProgRef.current = Boolean(initProg);
    setDownloadProg(initProg);
    return subscribeLlmDownloadProgress((p) => {
      const hadProg = prevHadProgRef.current;
      prevHadProgRef.current = Boolean(p);
      setDownloadProg(p);
      if (hadProg && !p) {
        onDownloadSettled();
      }
    });
  }, [onDownloadSettled]);

  const showPulse =
    !downloadProg && !isEvolving && Boolean(llmStatus?.loaded || llmStatus?.modelBundled);
  const showThinking = isEvolving && !downloadProg;
  const isReady = !downloadProg && !isEvolving && Boolean(llmStatus?.loaded);

  const label = downloadProg
    ? `下载中 ${Math.round(downloadProg.progress * 100)}%`
    : isEvolving
      ? '思考中'
      : llmStatus?.loaded
        ? '已就绪'
        : llmStatus?.modelBundled
          ? '静默待命'
          : '未下载';

  return (
    <View
      style={[
        styles.llmStatusPill,
        {
          backgroundColor: isReady
            ? 'rgba(52,199,89,0.14)'
            : showThinking
              ? t.accent + '16'
              : t.fill,
        },
      ]}
    >
      {showPulse ? <TodayPulseDot color="#34C759" /> : null}
      {showThinking ? <ThinkingDots color={t.accent} size={3.5} gap={2.5} /> : null}
      <Text
        numberOfLines={1}
        style={[
          styles.llmStatusText,
          { color: isReady ? '#34C759' : showThinking ? t.accent : t.text2 },
        ]}
      >
        {label}
      </Text>
    </View>
  );
});

// ------------------------------------------------------------
// 主页面
// ------------------------------------------------------------

export function MineScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const {
    state,
    parseEvolutionJob,
    setTheme,
    setProfile,
    setAiSettings,
  } = useStore();

  // 仅计算已学习条数给 StatCard，所有重计算（冲突体检/命中统计/筛选）均延迟至 LearnedRulesSheet 打开时执行
  const learnedCount = useMemo(
    () => state.rules.reduce((n, r) => n + (r.provenance === 'synthesized' ? 1 : 0), 0),
    [state.rules]
  );

  const [dataSheetMode, setDataSheetMode] = useState<DataSheetMode | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [showRecurring, setShowRecurring] = useState(false);
  const [showDonate, setShowDonate] = useState(false);
  const [showAutoSetupSheet, setShowAutoSetupSheet] = useState(false);
  const [showPrivacySheet, setShowPrivacySheet] = useState(false);
  const [showNotifyStyleSheet, setShowNotifyStyleSheet] = useState(false);
  const [showPrivacyLockSheet, setShowPrivacyLockSheet] = useState(false);
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  const [showNameModal, setShowNameModal] = useState(false);
  const [showLearned, setShowLearned] = useState(false);
  const [showModelSheet, setShowModelSheet] = useState(false);

  const [biometryKind, setBiometryKind] = useState<BiometryKind>('faceid');
  const avatarSrc = resolveLocalImageUri(state.profile.avatarUri);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [activeAppIcon, setActiveAppIcon] = useState<AppIconId>('classic');
  const [switchingAppIcon, setSwitchingAppIcon] = useState<AppIconId | null>(null);
  const accentScrollRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);
  const bgScrollRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);
  const appIconScrollRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);
  const [llmStatus, setLlmStatus] = useState<LlmStatusData>(null);

  const openDataSheet = useCallback((mode: DataSheetMode) => setDataSheetMode(mode), []);
  const closeDataSheet = useCallback(() => setDataSheetMode(null), []);
  const openTrash = useCallback(() => setShowTrash(true), []);
  const closeTrash = useCallback(() => setShowTrash(false), []);
  const openRecurring = useCallback(() => setShowRecurring(true), []);
  const closeRecurring = useCallback(() => setShowRecurring(false), []);
  const openDonate = useCallback(() => setShowDonate(true), []);
  const closeDonate = useCallback(() => setShowDonate(false), []);
  const openAutoSetup = useCallback(() => setShowAutoSetupSheet(true), []);
  const closeAutoSetup = useCallback(() => setShowAutoSetupSheet(false), []);
  const openPrivacy = useCallback(() => setShowPrivacySheet(true), []);
  const closePrivacy = useCallback(() => setShowPrivacySheet(false), []);
  const openNotifyStyle = useCallback(() => setShowNotifyStyleSheet(true), []);
  const closeNotifyStyle = useCallback(() => setShowNotifyStyleSheet(false), []);
  const openPrivacyLock = useCallback(() => setShowPrivacyLockSheet(true), []);
  const closePrivacyLock = useCallback(() => setShowPrivacyLockSheet(false), []);
  const openWhatsNew = useCallback(() => setShowWhatsNew(true), []);
  const closeWhatsNew = useCallback(() => setShowWhatsNew(false), []);
  const openNameEditor = useCallback(() => setShowNameModal(true), []);
  const closeNameModal = useCallback(() => setShowNameModal(false), []);
  const openLearned = useCallback(() => setShowLearned(true), []);
  const closeLearned = useCallback(() => setShowLearned(false), []);
  const closeModelSheet = useCallback(() => setShowModelSheet(false), []);

  const openModelSheet = useCallback(() => {
    setShowModelSheet(true);
  }, []);

  const handleThemeModeChange = useCallback(
    (mode: ThemeMode) => setTheme({ mode }),
    [setTheme]
  );
  const handleSelectAccent = useCallback(
    (accent: string) => {
      if (accent === state.theme.accent) return;
      setTheme({ accent });
      requestAnimationFrame(() => {
        accentScrollRef.current?.scrollTo({ x: 0, animated: true });
      });
    },
    [setTheme, state.theme.accent]
  );
  const handleSelectBackground = useCallback(
    (background: string) => {
      if (background === state.theme.background && state.theme.mode !== 'dark') return;
      if (state.theme.mode === 'dark') {
        setTheme({ background, mode: 'light' });
      } else {
        setTheme({ background });
      }
      requestAnimationFrame(() => {
        bgScrollRef.current?.scrollTo({ x: 0, animated: true });
      });
    },
    [setTheme, state.theme.background, state.theme.mode]
  );

  const railFadeColors = useMemo<[string, string]>(
    () => [t.surface + '00', t.surface],
    [t.surface]
  );

  const orderedAccents = useMemo(() => {
    const cur = state.theme.accent;
    if (!ACCENTS.includes(cur as (typeof ACCENTS)[number])) return [...ACCENTS];
    return [cur, ...ACCENTS.filter((c) => c !== cur)];
  }, [state.theme.accent]);

  const orderedBackgrounds = useMemo(() => {
    const cur = state.theme.background;
    if (!BACKGROUNDS.includes(cur as (typeof BACKGROUNDS)[number])) return [...BACKGROUNDS];
    return [cur, ...BACKGROUNDS.filter((c) => c !== cur)];
  }, [state.theme.background]);

  useEffect(() => {
    let alive = true;
    getCurrentAppIconId().then((id) => {
      if (alive) setActiveAppIcon(id);
    });
    getBiometryType().then((kind) => {
      if (alive && kind !== 'none') setBiometryKind(kind);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarSrc]);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshLlmStatus = useCallback(async () => {
    try {
      const st = await getLocalLlmStatus();
      if (mountedRef.current) setLlmStatus(st);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void refreshLlmStatus();
  }, [refreshLlmStatus, state.aiSettings?.selectedModelId, state.aiSettings?.customModelFilename]);

  const handleSelectAppIcon = useCallback(
    async (id: AppIconId) => {
      if (switchingAppIcon || id === activeAppIcon) return;
      setSwitchingAppIcon(id);
      try {
        const res = await switchAppIcon(id);
        if (res.ok) {
          setActiveAppIcon(id);
          requestAnimationFrame(() => {
            appIconScrollRef.current?.scrollTo({ x: 0, animated: true });
          });
        } else {
          Alert.alert('无法切换应用图标', res.error ?? '请稍后重试');
        }
      } finally {
        setSwitchingAppIcon(null);
      }
    },
    [activeAppIcon, switchingAppIcon]
  );

  const orderedAppIcons = useMemo(
    () => getOrderedAppIconOptions(activeAppIcon),
    [activeAppIcon]
  );

  const activeAppIconOption = useMemo(
    () => APP_ICON_OPTIONS.find((item) => item.id === activeAppIcon) ?? APP_ICON_OPTIONS[0],
    [activeAppIcon]
  );

  const pickAvatar = useCallback(async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('需要相册权限', '请在设置里允许访问相册');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (!res.canceled && res.assets?.[0]?.uri) {
        const saved = await persistPickedImage(res.assets[0].uri, 'avatar');
        setProfile({ avatarUri: saved });
      }
    } catch {
      /* 忽略 */
    }
  }, [setProfile]);

  const handleToggleAutoEnrich = useCallback(
    (v: boolean) => {
      setAiSettings({ autoEnrichKeywords: v });
    },
    [setAiSettings]
  );

  const currentThemeMode: ThemeMode = state.theme.mode ?? 'system';
  const themeModeLabel =
    currentThemeMode === 'light'
      ? '浅色'
      : currentThemeMode === 'dark'
        ? '深色'
        : '跟随系统';

  const currentAutoNotifyStyle: AutoNotifyStyle = state.autoNotify?.style ?? 'island';
  const currentPrivacyLockEnabled: boolean = Boolean(state.privacyLock?.enabled);
  const currentPrivacyLockTimeout: PrivacyLockTimeout = state.privacyLock?.timeoutSec ?? 60;
  const biometryLabel = biometryDisplayName(biometryKind);

  const autoNotifyStyleLabel =
    currentAutoNotifyStyle === 'banner'
      ? '顶部横幅'
      : currentAutoNotifyStyle === 'both'
        ? '灵动岛 + 横幅'
        : currentAutoNotifyStyle === 'silent'
          ? '静默入账'
          : '灵动岛';

  const privacyTimeoutLabel =
    currentPrivacyLockTimeout === 0
      ? '立即锁定'
      : currentPrivacyLockTimeout === 300
        ? '离开 5 分钟后'
        : '离开 1 分钟后';

  const autoEnrich = state.aiSettings?.autoEnrichKeywords ?? false;

  // 今天自动识别了几次
  const autoToday = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    const start = d.getTime();
    return state.txns.reduce(
      (n, x) => (x.auto && (x.createdAt ?? x.date) >= start ? n + 1 : n),
      0
    );
  }, [state.txns]);

  const activeRecurringCount = useMemo(
    () => (state.recurringBills ?? []).reduce((n, b) => n + (b.enabled ? 1 : 0), 0),
    [state.recurringBills]
  );

  const openFullBackup = useCallback(() => openDataSheet('full'), [openDataSheet]);
  const openTxnData = useCallback(() => openDataSheet('txn'), [openDataSheet]);
  const openRuleData = useCallback(() => openDataSheet('rule'), [openDataSheet]);

  const settings = useMemo<
    Array<{
      icon: string;
      color: string;
      title: string;
      subtitle: string;
      badge?: string;
      badgeColor?: string;
      onPress: () => void;
    }>
  >(
    () => [
      {
        icon: 'repeat-outline',
        color: t.accent,
        title: '周期 / 固定账单',
        subtitle:
          activeRecurringCount > 0
            ? `${activeRecurringCount} 条已启用 · 到期自动入账`
            : '房租、工资、会员定时自动入账',
        badge: activeRecurringCount > 0 ? `${activeRecurringCount} 项` : undefined,
        badgeColor: t.accent,
        onPress: openRecurring,
      },
      {
        icon: 'archive-outline',
        color: '#00B8A9',
        title: '备份 / 恢复完整账本',
        subtitle: '账目、账户、规则与预算一键备份 · JSON',
        onPress: openFullBackup,
      },
      {
        icon: 'swap-vertical-outline',
        color: '#34C759',
        title: '导入 / 导出账目',
        subtitle: `${state.txns.length} 笔 · CSV`,
        onPress: openTxnData,
      },
      {
        icon: 'cloud-outline',
        color: '#7C5CFF',
        title: '备份 / 恢复规则',
        subtitle: `${state.rules.length} 条规则 · JSON`,
        onPress: openRuleData,
      },
      {
        icon: 'trash-outline',
        color: '#FF9500',
        title: '回收站',
        subtitle:
          state.trash.length > 0
            ? `${state.trash.length} 条待清理 · 保留 7 天`
            : '空的 · 删除的账目保留 7 天',
        badge: state.trash.length > 0 ? String(state.trash.length) : undefined,
        badgeColor: '#FF9500',
        onPress: openTrash,
      },
      {
        icon:
          biometryKind === 'touchid'
            ? 'finger-print-outline'
            : biometryKind === 'passcode'
              ? 'lock-closed-outline'
              : 'scan-outline',
        color: '#5B6CFF',
        title: `${biometryLabel}隐私锁`,
        subtitle: currentPrivacyLockEnabled
          ? `启动自动解锁 · ${privacyTimeoutLabel}`
          : '启动自动验证，切后台自动模糊遮罩',
        badge: currentPrivacyLockEnabled ? '已开启' : undefined,
        badgeColor: '#34C759',
        onPress: openPrivacyLock,
      },
      {
        icon: 'shield-checkmark-outline',
        color: '#FF3B30',
        title: '隐私与重置',
        subtitle: '本地离线存储 · 按范围重置',
        onPress: openPrivacy,
      },
      {
        icon: 'mci:coffee-outline',
        color: '#18A96B',
        title: '支持 咘咔记账',
        subtitle: '全部功能免费 · 随心请作者喝杯咖啡',
        onPress: openDonate,
      },
    ],
    [
      t.accent,
      activeRecurringCount,
      state.txns.length,
      state.rules.length,
      state.trash.length,
      biometryKind,
      biometryLabel,
      currentPrivacyLockEnabled,
      privacyTimeoutLabel,
      openRecurring,
      openFullBackup,
      openTxnData,
      openRuleData,
      openTrash,
      openPrivacyLock,
      openPrivacy,
      openDonate,
    ]
  );

  const scrollContentStyle = useMemo(
    () => ({
      paddingHorizontal: 20,
      paddingTop: insets.top + 8,
      paddingBottom: 112,
    }),
    [insets.top]
  );

  return (
    <ScrollView
      contentContainerStyle={scrollContentStyle}
      showsVerticalScrollIndicator={false}
    >
      {/* 头像：点一下可以换 */}
      <View style={styles.profileRow}>
        <SpringPressable onPress={pickAvatar} scaleTo={0.93}>
          <View>
            {avatarSrc && !avatarFailed ? (
              <Image
                source={{ uri: avatarSrc }}
                onError={() => setAvatarFailed(true)}
                style={styles.avatarImg}
              />
            ) : (
              <LinearGradient
                colors={[t.accent, '#8A96FF']}
                style={styles.avatarPlaceholder}
              >
                <Text style={styles.avatarChar}>记</Text>
              </LinearGradient>
            )}
            <View
              style={[
                styles.avatarCamBadge,
                { backgroundColor: t.accent, borderColor: t.bg },
              ]}
            >
              <Ionicons name="camera" size={10} color="#fff" />
            </View>
          </View>
        </SpringPressable>

        <View style={{ flex: 1, minWidth: 0 }}>
          <SpringPressable
            onPress={openNameEditor}
            hitSlop={6}
            scaleTo={0.97}
            style={{ alignSelf: 'flex-start', maxWidth: '100%' }}
          >
            <View style={styles.nameRow}>
              <Text
                numberOfLines={1}
                style={[styles.profileName, { color: t.text }]}
              >
                {state.profile.name}
              </Text>
              <Ionicons name="create-outline" size={15} color={t.text3} />
            </View>
          </SpringPressable>
          <Text style={[styles.profileStats, { color: t.text2 }]}>
            已记录 {state.txns.length} 笔 · {state.rules.length} 条规则
          </Text>
        </View>

        <SpringPressable onPress={openDonate} hitSlop={10} scaleTo={0.92}>
          <View
            style={[
              styles.donateIconBtn,
              {
                backgroundColor: t.isDark
                  ? 'rgba(24,169,107,0.16)'
                  : '#ECF9F3',
                borderColor: t.isDark
                  ? 'rgba(52,211,140,0.28)'
                  : 'rgba(24,169,107,0.20)',
              },
            ]}
          >
            <MaterialCommunityIcons
              name="coffee-outline"
              size={19}
              color={t.isDark ? '#34D38C' : '#18A96B'}
            />
          </View>
        </SpringPressable>
      </View>

      {/* 统计 */}
      <View style={styles.statRow}>
        <StatCard icon="list" count={state.txns.length} label="账目" />
        <StatCard icon="options" count={state.rules.length} label="规则" />
        <StatCard
          icon="sparkles"
          count={learnedCount}
          label="已学习"
          onPress={openLearned}
        />
      </View>

      {/* 外观（统一卡片内抬头，去除孤立外置标题） */}
      <GlassCard radius={22} padding={14} style={{ marginTop: 20 }}>
        <View style={styles.cardHeaderRow}>
          <View style={[styles.cardIconBox, { backgroundColor: t.accent + '18' }]}>
            <Ionicons name="color-palette-outline" size={17} color={t.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: t.text }]}>外观</Text>
            <Text style={[styles.cardSub, { color: t.text3 }]}>
              显示模式、主题配色与桌面图标
            </Text>
          </View>
          <View style={[styles.modePill, { backgroundColor: t.fill }]}>
            <Text style={{ fontSize: 11, fontWeight: '500', color: t.text2 }}>
              {themeModeLabel}
            </Text>
          </View>
        </View>

        <Hairline style={{ marginVertical: 12 }} />

        {/* 1. 显示模式：左标签 + 右紧凑三段滑块 */}
        <View style={styles.appearRow}>
          <Text style={[styles.appearLabel, { color: t.text }]}>显示模式</Text>
          <SpringSegmentBar<ThemeMode>
            items={THEME_MODE_ITEMS}
            value={currentThemeMode}
            onChange={handleThemeModeChange}
            trackColor={t.fill}
            thumbColor={t.surface}
            activeTextColor={t.accent}
            inactiveTextColor={t.text2}
            thumbShadow
            isDark={t.isDark}
            radius={11}
            paddingVertical={6.5}
            fontSize={12}
            style={styles.appearModeSeg}
          />
        </View>

        <Hairline style={{ marginVertical: 11 }} />

        {/* 2. 主题色：左标签 + 右单行横向滑动（选中自动置顶） */}
        <View style={styles.appearRow}>
          <Text style={[styles.appearLabel, { color: t.text }]}>主题色</Text>
          <View style={styles.appearRailWrap}>
            <ScrollView
              ref={accentScrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.appearSwatchRail}
            >
              {orderedAccents.map((c) => (
                <Swatch
                  key={c}
                  color={c}
                  active={state.theme.accent === c}
                  onSelect={handleSelectAccent}
                />
              ))}
            </ScrollView>
            <LinearGradient
              colors={railFadeColors}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.railFade}
              pointerEvents="none"
            />
          </View>
        </View>

        <Hairline style={{ marginVertical: 11 }} />

        {/* 3. 背景色：左标签（去除浅色模式提示）+ 右单行横向滑动（选中自动置顶） */}
        <View style={styles.appearRow}>
          <Text style={[styles.appearLabel, { color: t.text }]}>背景色</Text>
          <View style={styles.appearRailWrap}>
            <ScrollView
              ref={bgScrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ opacity: t.isDark ? 0.42 : 1 }}
              contentContainerStyle={styles.appearSwatchRail}
            >
              {orderedBackgrounds.map((c) => (
                <Swatch
                  key={c}
                  color={c}
                  active={state.theme.background === c}
                  onSelect={handleSelectBackground}
                  bordered
                />
              ))}
            </ScrollView>
            <LinearGradient
              colors={railFadeColors}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.railFade}
              pointerEvents="none"
            />
          </View>
        </View>

        <Hairline style={{ marginVertical: 11 }} />

        {/* 4. 应用图标：左双行标签 + 右单行横向滑动（选中自动置顶） */}
        <View style={styles.appearRow}>
          <View style={styles.appearLabelStack}>
            <Text style={[styles.appearLabel, { width: undefined, color: t.text }]}>应用图标</Text>
            <Text numberOfLines={1} style={[styles.appearLabelSub, { color: t.text3 }]}>
              {activeAppIconOption.name}
            </Text>
          </View>
          <View style={styles.appearRailWrap}>
            <ScrollView
              ref={appIconScrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.appIconScrollContent}
            >
              {orderedAppIcons.map((item) => (
                <AppIconItem
                  key={item.id}
                  item={item}
                  selected={item.id === activeAppIcon}
                  busy={item.id === switchingAppIcon}
                  disabled={switchingAppIcon !== null}
                  onSelect={handleSelectAppIcon}
                />
              ))}
            </ScrollView>
            <LinearGradient
              colors={railFadeColors}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.railFade}
              pointerEvents="none"
            />
          </View>
        </View>
      </GlassCard>

      {/* 自动记账 */}
      <GlassCard radius={22} padding={14} style={{ marginTop: 18 }}>
        <View style={styles.cardHeaderRow}>
          <View style={[styles.cardIconBox, { backgroundColor: t.accent + '18' }]}>
            <Ionicons name="flash" size={17} color={t.accent} />
          </View>

          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 14.5, fontWeight: '700', color: t.text }}>自动记账</Text>
              <View style={[styles.autoCountPill, { backgroundColor: t.fill }]}>
                <Text style={[styles.autoCountText, { color: t.text2 }]}>
                  今日 {autoToday} 次
                </Text>
              </View>
            </View>
            <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 2 }}>
              截屏触发快捷指令，后台静默入账
            </Text>
          </View>

          <SpringPressable onPress={openAutoSetup} hitSlop={6} scaleTo={0.94}>
            <View style={[styles.pillAction, { backgroundColor: t.accent + '16' }]}>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.accent }}>
                快捷指令步骤
              </Text>
            </View>
          </SpringPressable>
        </View>

        <Hairline style={{ marginVertical: 12 }} />

        <SpringPressable onPress={openNotifyStyle} scaleTo={0.985}>
          <View style={styles.notifyTriggerRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text }}>通知样式</Text>
              <Text style={{ fontSize: 11, color: t.text3, marginTop: 2 }} numberOfLines={1}>
                支持灵动岛、微信式顶部横幅或静默入账
              </Text>
            </View>
            <View style={[styles.notifyBadge, { backgroundColor: t.fill }]}>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.text2 }}>
                {autoNotifyStyleLabel}
              </Text>
              <Ionicons name="chevron-forward" size={12} color={t.text3} />
            </View>
          </View>
        </SpringPressable>

        <Hairline style={{ marginVertical: 12 }} />

        <Text style={{ fontSize: 11.5, color: t.text2, lineHeight: 17.5 }}>
          截屏后用快捷指令提取文字，直接交给 App 后台记账，不打开界面。
          识别原文只在本机保存 30 天，用于改分类时的上下文学习。
        </Text>
      </GlassCard>

      {/* 离线大模型（全部免费开放，完全本机推理） */}
      <GlassCard radius={22} padding={14} style={{ marginTop: 14 }}>
        <View style={styles.cardHeaderRow}>
          <View style={[styles.cardIconBox, { backgroundColor: t.accent + '18' }]}>
            <Ionicons name="sparkles-outline" size={17} color={t.accent} />
          </View>
          <View style={styles.llmHeaderRight}>
            <View style={styles.llmTitleGroup}>
              <Text style={{ fontSize: 14.5, fontWeight: '700', color: t.text }}>离线大模型</Text>
              <LlmStatusBadge
                llmStatus={llmStatus}
                isEvolving={parseEvolutionJob?.status === 'running'}
                onDownloadSettled={refreshLlmStatus}
              />
            </View>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              style={[styles.parseRuleCount, { color: t.text3 }]}
            >
              AI 解析规则 {state.parseRules?.length ?? 0} 条
            </Text>
          </View>
        </View>

        <Hairline style={{ marginVertical: 12 }} />

        <View style={styles.llmCurrentRow}>
          <Text style={{ fontSize: 11.5, color: t.text3, flex: 1 }} numberOfLines={1}>
            当前模型：
            {llmStatus?.modelBundled ? llmStatus.modelName : '尚未下载（支持按机型选择）'}
          </Text>
          <SpringPressable onPress={openModelSheet} hitSlop={6} scaleTo={0.94}>
            <View style={[styles.pillAction, { backgroundColor: t.accent + '16' }]}>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.accent }}>
                {llmStatus?.modelBundled ? '下载 / 切换' : '下载模型'}
              </Text>
            </View>
          </SpringPressable>
        </View>

        <View style={styles.enrichRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={{ fontSize: 13, fontWeight: '500', color: t.text }}>
              纠正后自动用 AI 拓词
            </Text>
            <Text style={{ fontSize: 11, color: t.text3, marginTop: 2 }}>
              仅补充候选关键词，所有规则均需你确认才生效
            </Text>
          </View>
          <Switch
            value={autoEnrich}
            onValueChange={handleToggleAutoEnrich}
            trackColor={{ false: t.fill, true: t.accent }}
          />
        </View>
      </GlassCard>

      {/* 设置 */}
      <GlassCard radius={24} padding={4} style={{ marginTop: 18 }}>
        {settings.map((s, i) => (
          <View key={s.title}>
            {i > 0 ? <Hairline style={{ marginLeft: 56, marginRight: 10 }} /> : null}
            <SettingRow
              icon={s.icon}
              color={s.color}
              title={s.title}
              subtitle={s.subtitle}
              badge={s.badge}
              badgeColor={s.badgeColor}
              onPress={s.onPress}
            />
          </View>
        ))}
      </GlassCard>

      <View style={{ alignItems: 'center', marginTop: 24 }}>
        <SpringPressable onPress={openWhatsNew} hitSlop={10} scaleTo={0.96}>
          <Text style={{ fontSize: 11, color: t.text3, lineHeight: 18 }}>
            咘咔记账 v{APP_VERSION}
          </Text>
        </SpringPressable>
      </View>

      {/* 独立懒挂载弹窗与抽屉 */}
      <WhatsNewModal visible={showWhatsNew} onClose={closeWhatsNew} />
      <DonateSheet visible={showDonate} onClose={closeDonate} />
      <RecurringSheet visible={showRecurring} onClose={closeRecurring} />
      <DataTransferSheet mode={dataSheetMode} onClose={closeDataSheet} />
      <TrashModal visible={showTrash} onClose={closeTrash} />
      <NameEditModal
        visible={showNameModal}
        initialName={state.profile.name}
        onClose={closeNameModal}
      />
      <LearnedRulesSheet
        visible={showLearned}
        onClose={closeLearned}
      />
      <ModelManagerSheet
        visible={showModelSheet}
        onClose={closeModelSheet}
        onModelsChanged={refreshLlmStatus}
      />
      <AutoSetupSheet visible={showAutoSetupSheet} onClose={closeAutoSetup} />
      <PrivacyResetSheet visible={showPrivacySheet} onClose={closePrivacy} />
      <NotifyStyleSheet visible={showNotifyStyleSheet} onClose={closeNotifyStyle} />
      <PrivacyLockSheet
        visible={showPrivacyLockSheet}
        biometryKind={biometryKind}
        onClose={closePrivacyLock}
      />
    </ScrollView>
  );
}

// ------------------------------------------------------------
// 细粒度 Memo 子组件
// ------------------------------------------------------------

const StatCard = React.memo(function StatCard({
  icon,
  count,
  label,
  onPress,
}: {
  icon: string;
  count: number;
  label: string;
  onPress?: () => void;
}) {
  const t = useTheme();
  const content = (
    <GlassCard radius={20} padding={13} style={{ flex: 1 }}>
      <View style={[styles.statIconBox, { backgroundColor: t.accent + '14' }]}>
        <Ionicons name={icon as any} size={13.5} color={t.accent} />
      </View>
      <RollingMoney
        value={count}
        format={formatInteger}
        durationMs={260}
        style={[
          styles.statNum,
          { color: onPress ? t.accent : t.text },
        ]}
      />
      <View style={styles.statLabelRow}>
        <Text
          style={{
            fontSize: 11,
            color: onPress ? t.accent : t.text3,
            fontWeight: onPress ? '600' : '400',
          }}
        >
          {label}
        </Text>
        {onPress ? <Ionicons name="chevron-forward" size={10.5} color={t.accent} /> : null}
      </View>
    </GlassCard>
  );
  if (!onPress) return <View style={{ flex: 1 }}>{content}</View>;
  return (
    <SpringPressable onPress={onPress} scaleTo={0.96} style={{ flex: 1 }}>
      {content}
    </SpringPressable>
  );
});

const SettingRow = React.memo(function SettingRow({
  icon,
  color,
  title,
  subtitle,
  badge,
  badgeColor,
  onPress,
}: {
  icon: string;
  color: string;
  title: string;
  subtitle: string;
  badge?: string;
  badgeColor?: string;
  onPress: () => void;
}) {
  const t = useTheme();
  const resolvedBadgeColor = badgeColor ?? t.accent;
  return (
    <SpringPressable onPress={onPress} scaleTo={0.985}>
      <View style={styles.settingRow}>
        <IconBadge name={icon} color={color} size={34} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>{title}</Text>
          <Text numberOfLines={1} style={{ fontSize: 11.5, color: t.text3, marginTop: 2 }}>
            {subtitle}
          </Text>
        </View>
        {badge ? (
          <View
            style={[
              styles.settingBadge,
              { backgroundColor: resolvedBadgeColor + '18' },
            ]}
          >
            <Text style={[styles.settingBadgeText, { color: resolvedBadgeColor }]}>
              {badge}
            </Text>
          </View>
        ) : null}
        <Ionicons name="chevron-forward" size={14} color={t.text3} />
      </View>
    </SpringPressable>
  );
});

const AppIconItem = React.memo(function AppIconItem({
  item,
  selected,
  busy,
  disabled,
  onSelect,
}: {
  item: AppIconOption;
  selected: boolean;
  busy: boolean;
  disabled: boolean;
  onSelect: (id: AppIconId) => void;
}) {
  const t = useTheme();
  const handlePress = useCallback(() => onSelect(item.id), [onSelect, item.id]);
  return (
    <SpringPressable
      onPress={handlePress}
      disabled={disabled}
      scaleTo={0.93}
      style={styles.appIconPressable}
    >
      <View style={{ alignItems: 'center' }}>
        <View
          style={[
            styles.appIconRing,
            { borderColor: selected ? t.accent : 'transparent' },
          ]}
        >
          <View
            style={[
              styles.appIconFrame,
              {
                borderColor: t.isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.08)',
                backgroundColor: t.fill,
              },
            ]}
          >
            <Image source={item.thumb} resizeMode="cover" style={styles.fullSize} />
            {busy ? (
              <View style={[StyleSheet.absoluteFill, styles.appIconBusyMask]}>
                <ThinkingDots color="#fff" size={4.5} gap={3.5} />
              </View>
            ) : null}
          </View>
          {selected && !busy ? (
            <View
              style={[
                styles.appIconCheck,
                { backgroundColor: t.accent, borderColor: t.surface },
              ]}
            >
              <Ionicons name="checkmark" size={11} color="#fff" />
            </View>
          ) : null}
        </View>
        <Text
          numberOfLines={1}
          style={{
            fontSize: 10,
            fontWeight: selected ? '600' : '500',
            color: selected ? t.accent : t.text3,
            marginTop: 4,
          }}
        >
          {item.name}
        </Text>
      </View>
    </SpringPressable>
  );
});

// ------------------------------------------------------------
// 外观色板
// ------------------------------------------------------------

const ACCENTS = [
  '#4D96FF',
  '#5B6CFF',
  '#34C759',
  '#FF9500',
  '#FF3B30',
  '#AF52DE',
  '#FF2D55',
  '#00C7BE',
  '#8E8E93',
  '#1C1C1E',
  '#FF7A45',
  '#52C41A',
  '#36CFC9',
  '#9254DE',
] as const;

const BACKGROUNDS = [
  '#F5F5F7',
  '#FAFBFA',
  '#F7F3EC',
  '#EEF4FF',
  '#EFFAF2',
  '#FDF1F4',
  '#F4F6F0',
] as const;

const Swatch = React.memo(function Swatch({
  color,
  active,
  onSelect,
  bordered,
}: {
  color: string;
  active: boolean;
  onSelect: (color: string) => void;
  bordered?: boolean;
}) {
  const t = useTheme();
  const checkColor = bordered ? t.accent : '#fff';
  const handlePress = useCallback(() => onSelect(color), [onSelect, color]);
  return (
    <SpringPressable onPress={handlePress} scaleTo={0.88}>
      <View
        style={[
          styles.swatchRing,
          {
            borderColor: active ? t.accent : 'transparent',
          },
        ]}
      >
        <View
          style={[
            styles.swatchCircle,
            {
              backgroundColor: color,
              borderWidth: bordered || t.isDark ? StyleSheet.hairlineWidth : 0,
              borderColor: bordered
                ? t.cardBorder
                : t.isDark
                  ? 'rgba(255,255,255,0.18)'
                  : 'transparent',
            },
          ]}
        >
          {active ? <Ionicons name="checkmark" size={13} color={checkColor} /> : null}
        </View>
      </View>
    </SpringPressable>
  );
});

// ------------------------------------------------------------
// 样式表
// ------------------------------------------------------------

const styles = StyleSheet.create({
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarImg: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  avatarPlaceholder: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarChar: {
    fontSize: 25,
    fontWeight: '700',
    color: '#fff',
  },
  avatarCamBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
  },
  profileName: {
    fontSize: 19,
    fontWeight: '700',
    flexShrink: 1,
  },
  profileStats: {
    fontSize: 12,
    marginTop: 3,
    fontVariant: ['tabular-nums'],
  },
  donateIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  statIconBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statNum: {
    fontSize: 21,
    fontWeight: '700',
    marginTop: 8,
    fontVariant: ['tabular-nums'],
  },
  statLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginTop: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardIconBox: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  cardSub: {
    fontSize: 11.5,
    marginTop: 1,
  },
  modePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
  },
  appearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 36,
  },
  appearLabel: {
    width: 60,
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 0,
  },
  appearLabelStack: {
    width: 60,
    flexShrink: 0,
    gap: 2,
  },
  appearLabelSub: {
    fontSize: 10.5,
  },
  appearModeSeg: {
    flex: 1,
    minWidth: 0,
  },
  appearRailWrap: {
    flex: 1,
    minWidth: 0,
    position: 'relative',
    overflow: 'hidden',
  },
  railFade: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 22,
  },
  appearSwatchRail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
    paddingLeft: 0,
    paddingRight: 22,
  },
  swatchRing: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchCircle: {
    width: 27,
    height: 27,
    borderRadius: 13.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appIconScrollContent: {
    gap: 10,
    paddingVertical: 2,
    paddingLeft: 0,
    paddingRight: 22,
  },
  appIconPressable: {
    width: 48,
    alignItems: 'center',
  },
  appIconRing: {
    padding: 2,
    borderRadius: 13,
    borderWidth: 2,
  },
  appIconFrame: {
    width: 38,
    height: 38,
    borderRadius: 9.5,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  fullSize: {
    width: '100%',
    height: '100%',
  },
  appIconBusyMask: {
    backgroundColor: 'rgba(0,0,0,0.38)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  appIconCheck: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 15,
    height: 15,
    borderRadius: 7.5,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  autoCountPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 99,
  },
  autoCountText: {
    fontSize: 10.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  pillAction: {
    paddingHorizontal: 10,
    paddingVertical: 5.5,
    borderRadius: 99,
  },
  notifyTriggerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
    gap: 10,
  },
  notifyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
  },
  llmHeaderRight: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  llmTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  llmStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
  },
  llmStatusText: {
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  parseRuleCount: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
    textAlign: 'right',
  },
  llmCurrentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 10,
  },
  enrichRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10.5,
    paddingHorizontal: 10,
  },
  settingBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 99,
  },
  settingBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
