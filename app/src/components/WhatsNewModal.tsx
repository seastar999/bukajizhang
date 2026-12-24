import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { IconBadge, PrimaryButton } from './Glass';
import { APP_VERSION, CURRENT_RELEASE_NOTES } from '../version';

const WHATS_NEW_SEEN_KEY = 'buka.whatsnew.seenVersion.v1';

/**
 * 升级说明弹窗：
 * - 启动自动检测模式（传入 blocked，不传 visible）：每个版本号仅在解锁进入首页后自动弹出一次。
 * - 手动查看模式（传入 visible + onClose）：可供「我的」页版本号入口随时重看。
 */
export const WhatsNewModal = React.memo(function WhatsNewModal({
  blocked = false,
  visible: controlledVisible,
  onClose: controlledOnClose,
}: {
  blocked?: boolean;
  visible?: boolean;
  onClose?: () => void;
}) {
  const isControlled = typeof controlledVisible === 'boolean';
  const [autoVisible, setAutoVisible] = useState(false);
  const checkedRef = useRef(false);

  useEffect(() => {
    if (isControlled || blocked || checkedRef.current) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    void (async () => {
      try {
        const seen = await AsyncStorage.getItem(WHATS_NEW_SEEN_KEY);
        if (!alive) return;
        if (seen === APP_VERSION) {
          checkedRef.current = true;
          return;
        }
        timer = setTimeout(() => {
          if (!alive) return;
          checkedRef.current = true;
          // 真正弹出那一刻再落盘，避免 280ms 内切后台或触发隐私锁导致漏弹
          void AsyncStorage.setItem(WHATS_NEW_SEEN_KEY, APP_VERSION).catch(() => {});
          setAutoVisible(true);
        }, 280);
      } catch {
        // 读取异常时静默跳过，不打断正常启动
      }
    })();

    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [isControlled, blocked]);

  const visible = isControlled ? Boolean(controlledVisible) : autoVisible && !blocked;
  const handleClose = useCallback(() => {
    if (isControlled) {
      controlledOnClose?.();
    } else {
      setAutoVisible(false);
    }
  }, [isControlled, controlledOnClose]);

  if (!visible) return null;

  return <WhatsNewDialog onClose={handleClose} />;
});

function WhatsNewDialog({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    return () => anim.stopAnimation();
  }, [anim]);

  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] });
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Animated.View
        style={[
          styles.backdrop,
          {
            opacity: anim,
            backgroundColor: t.isDark ? 'rgba(0,0,0,0.56)' : 'rgba(0,0,0,0.28)',
          },
        ]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: t.surface,
              borderColor: t.cardBorder,
              transform: [{ translateY }, { scale }],
            },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={[styles.verPill, { backgroundColor: t.accent + '18' }]}>
                <Text style={[styles.verPillText, { color: t.accent }]}>
                  v{CURRENT_RELEASE_NOTES.version}
                </Text>
              </View>
              <Text style={[styles.title, { color: t.text }]}>版本更新说明</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={[styles.closeBtn, { backgroundColor: t.fill }]}>
              <Ionicons name="close" size={16} color={t.text3} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.listScroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
          >
            {CURRENT_RELEASE_NOTES.items.map((item) => (
              <View key={item.title} style={styles.row}>
                <IconBadge name={item.icon} color={item.color} size={34} />
                <View style={styles.rowBody}>
                  <Text style={[styles.rowTitle, { color: t.text }]}>{item.title}</Text>
                  <Text style={[styles.rowDesc, { color: t.text2 }]}>{item.desc}</Text>
                </View>
              </View>
            ))}
          </ScrollView>

          <View style={styles.footer}>
            <PrimaryButton label="开始使用" onPress={onClose} flat />
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '78%',
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.16,
    shadowRadius: 28,
    elevation: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  verPill: {
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 99,
  },
  verPillText: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  title: {
    fontSize: 17.5,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listScroll: {
    flexGrow: 0,
  },
  listContent: {
    gap: 14,
    paddingBottom: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  rowDesc: {
    fontSize: 12.5,
    lineHeight: 18.5,
    marginTop: 2.5,
  },
  footer: {
    marginTop: 18,
  },
});
