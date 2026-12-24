import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StoreProvider, useStore } from '../store';
import { ThemeProvider, useTheme } from '../theme';
import { PageBackground, StatusBarFade } from '../components/Glass';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { AddSheetProvider, useAddSheet } from '../components/AddSheetHost';
import { AppLockGate } from '../components/AppLockGate';
import { WhatsNewModal } from '../components/WhatsNewModal';
import { RuleDraftProvider } from '../ruleDraft';
import { useAutoEntry } from '../autoEntry';
import { useNativeAutoBridge } from '../nativeAuto';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StoreProvider>
        <ErrorBoundary>
          <ThemedRoot />
        </ErrorBoundary>
      </StoreProvider>
    </SafeAreaProvider>
  );
}

function ThemedRoot() {
  const { state } = useStore();
  return (
    <ThemeProvider value={state.theme}>
      <RootShell />
    </ThemeProvider>
  );
}

function WidgetDeepLinkBridge({ locked, lockSynced }: { locked: boolean; lockSynced: boolean }) {
  const { ready } = useStore();
  const { openAdd } = useAddSheet();
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const pendingUrlRef = useRef<string | null>(null);
  const initialCheckedRef = useRef(false);
  const lastHandledRef = useRef<{ url: string; at: number }>({ url: '', at: 0 });
  const openAddTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blocked = !ready || !lockSynced || locked;
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;

  useEffect(() => {
    return () => {
      if (openAddTimerRef.current) {
        clearTimeout(openAddTimerRef.current);
        openAddTimerRef.current = null;
      }
    };
  }, []);

  const dispatchUrl = useCallback(
    (rawUrl: string) => {
      const url = (rawUrl ?? '').trim();
      if (!url) return;

      const withoutScheme = url
        .replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/(?:[^/?#]*\/--\/|--\/)?/, '')
        .replace(/^\/+/, '')
        .replace(/^(?:\(tabs\)\/)+/i, '');
      const segment = withoutScheme.split(/[/?#]/)[0]?.toLowerCase() ?? '';

      // 忽略自动记账 URL（交由 useAutoEntry 专责处理）
      if (segment === 'auto') return;

      if (blockedRef.current) {
        pendingUrlRef.current = url;
        return;
      }

      // 防止冷启动 getInitialURL 与 url 事件短时间重复触发
      const now = Date.now();
      if (lastHandledRef.current.url === url && now - lastHandledRef.current.at < 1200) {
        return;
      }
      lastHandledRef.current = { url, at: now };

      if (segment === 'home' || segment === 'index') {
        if (pathnameRef.current !== '/' && pathnameRef.current !== '/(tabs)') {
          router.navigate('/');
        }
        return;
      }
      if (segment === 'add') {
        const dirM = url.match(/[?&]dir=(expense|income|transfer)/i);
        const dir = dirM ? (dirM[1].toLowerCase() as 'expense' | 'income' | 'transfer') : undefined;
        if (openAddTimerRef.current) clearTimeout(openAddTimerRef.current);
        openAddTimerRef.current = setTimeout(() => {
          openAddTimerRef.current = null;
          openAdd(dir ? { initialDirection: dir } : undefined);
        }, 120);
        return;
      }
      if (segment === 'ai') {
        if (pathnameRef.current !== '/ai') router.navigate('/(tabs)/ai');
        return;
      }
      if (segment === 'rules') {
        if (pathnameRef.current !== '/rules') router.navigate('/(tabs)/rules');
        return;
      }
      if (segment === 'mine') {
        if (pathnameRef.current !== '/mine') router.navigate('/(tabs)/mine');
      }
    },
    [openAdd, router]
  );

  useEffect(() => {
    const sub = Linking.addEventListener('url', ({ url }) => dispatchUrl(url));
    return () => sub.remove();
  }, [dispatchUrl]);

  useEffect(() => {
    if (!ready || initialCheckedRef.current) return;
    initialCheckedRef.current = true;
    void Linking.getInitialURL().then((u) => {
      if (u) dispatchUrl(u);
    });
  }, [ready, dispatchUrl]);

  useEffect(() => {
    if (!blocked && pendingUrlRef.current) {
      const next = pendingUrlRef.current;
      pendingUrlRef.current = null;
      dispatchUrl(next);
    }
  }, [blocked, dispatchUrl]);

  return null;
}

function RootShell() {
  const t = useTheme();
  const { ready } = useStore();
  const [locked, setLocked] = useState(false);
  const [lockSynced, setLockSynced] = useState(Platform.OS !== 'ios');
  const handleLockStateChange = useCallback((isLocked: boolean) => {
    setLocked(isLocked);
    setLockSynced(true);
  }, []);
  useAutoEntry();
  useNativeAutoBridge();

  return (
    <AddSheetProvider>
      <RuleDraftProvider>
        <WidgetDeepLinkBridge locked={locked} lockSynced={lockSynced} />
        <View style={{ flex: 1, backgroundColor: t.bg }}>
          <PageBackground />
          <StatusBar style={t.isDark ? 'light' : 'dark'} />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: 'transparent' },
            }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="+not-found" options={{ animation: 'none' }} />
          </Stack>
          <StatusBarFade />
          <WhatsNewModal blocked={!ready || !lockSynced || locked} />
          <AppLockGate onLockStateChange={handleLockStateChange} />
        </View>
      </RuleDraftProvider>
    </AddSheetProvider>
  );
}
