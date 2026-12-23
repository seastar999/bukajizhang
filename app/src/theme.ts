import React, { createContext, useContext, useLayoutEffect, useMemo } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import type { ThemeMode, ThemeSettings } from './types';

// ============================================================
// 可变主题：ThemeContext + 模块级实时值兼容导出
// ============================================================

export const DEFAULT_ACCENT = '#4D96FF';
export const DEFAULT_BG = '#F5F6F6';
export const DEFAULT_MODE: ThemeMode = 'system';

export let accent = DEFAULT_ACCENT;
export let pageBg = DEFAULT_BG;
export let themeMode: ThemeMode = DEFAULT_MODE;

export function setAccent(v: string) {
  accent = v || DEFAULT_ACCENT;
}

export function setPageBg(v: string) {
  pageBg = v || DEFAULT_BG;
}

export function setThemeMode(v?: ThemeMode) {
  themeMode = v === 'light' || v === 'dark' || v === 'system' ? v : DEFAULT_MODE;
}

export const accentSoft = '#8A96FF';
export const income = '#2FBF71';
export const expense = '#FF5A5F';

export type Palette = {
  isDark: boolean;
  bg: string;
  accent: string;
  /** 普通卡片底色（非玻璃）*/
  surface: string;
  /** 普通卡片描边 */
  cardBorder: string;
  glass: string;
  glassStrong: string;
  glassBorder: string;
  text: string;
  text2: string;
  text3: string;
  hair: string;
  fill: string;
  tabbar: string;
  blurTint: 'light' | 'dark';
};

const lightPalette: Palette = {
  isDark: false,
  bg: DEFAULT_BG,
  accent: DEFAULT_ACCENT,
  surface: '#FAFBFA',
  cardBorder: 'rgba(0,0,0,0.05)',
  glass: 'rgba(246,246,249,0.34)',
  glassStrong: 'rgba(246,246,249,0.52)',
  glassBorder: 'rgba(255,255,255,0.42)',
  text: '#16161A',
  text2: '#85858C',
  text3: '#AEAEB5',
  hair: 'rgba(0,0,0,0.06)',
  fill: 'rgba(0,0,0,0.05)',
  tabbar: 'rgba(246,246,249,0.68)',
  blurTint: 'light',
};

const darkPalette: Palette = {
  isDark: true,
  bg: '#000000',
  accent: DEFAULT_ACCENT,
  surface: '#1C1C1E',
  cardBorder: 'rgba(255,255,255,0.08)',
  glass: 'rgba(38,38,44,0.45)',
  glassStrong: 'rgba(48,48,56,0.62)',
  glassBorder: 'rgba(255,255,255,0.08)',
  text: '#F5F5F7',
  text2: '#9A9AA2',
  text3: '#6E6E76',
  hair: 'rgba(255,255,255,0.07)',
  fill: 'rgba(255,255,255,0.07)',
  tabbar: 'rgba(28,28,32,0.72)',
  blurTint: 'dark',
};

const ThemeContext = createContext<Required<ThemeSettings> | null>(null);

export function ThemeProvider({
  value,
  children,
}: {
  value: ThemeSettings;
  children: React.ReactNode;
}) {
  const normalizedMode: ThemeMode =
    value.mode === 'light' || value.mode === 'dark' || value.mode === 'system'
      ? value.mode
      : DEFAULT_MODE;

  setAccent(value.accent);
  setPageBg(value.background);
  setThemeMode(normalizedMode);

  // 在绘制前同步通知 iOS / RN 原生外观（使原生液态玻璃底栏、Alert、键盘、状态栏零闪烁切换深浅色）
  useLayoutEffect(() => {
    try {
      const target = normalizedMode === 'system' ? 'auto' : normalizedMode;
      (Appearance as unknown as { setColorScheme?: (v: string) => void }).setColorScheme?.(target);
    } catch {
      // 非支持平台静默降级
    }
  }, [normalizedMode]);

  const memoValue = useMemo<Required<ThemeSettings>>(
    () => ({
      accent: value.accent || DEFAULT_ACCENT,
      background: value.background || DEFAULT_BG,
      mode: normalizedMode,
    }),
    [value.accent, value.background, normalizedMode]
  );
  return React.createElement(ThemeContext.Provider, { value: memoValue }, children);
}

/** 按用户选择的「跟随系统 / 浅色 / 深色」解析色板；浅色下使用用户自选背景色 */
export function useTheme(): Palette {
  const scheme = useColorScheme();
  const ctx = useContext(ThemeContext);
  const curAccent = ctx?.accent ?? accent;
  const curBg = ctx?.background ?? pageBg;
  const curMode = ctx?.mode ?? themeMode;

  return useMemo(() => {
    const isDark =
      curMode === 'dark' ? true : curMode === 'light' ? false : scheme === 'dark';
    if (isDark) {
      return curAccent === DEFAULT_ACCENT ? darkPalette : { ...darkPalette, accent: curAccent };
    }
    if (curBg === DEFAULT_BG && curAccent === DEFAULT_ACCENT) return lightPalette;
    return { ...lightPalette, bg: curBg, accent: curAccent };
  }, [scheme, curAccent, curBg, curMode]);
}

// ============================================================
// 金额
// ============================================================

/** 1234.5 → "1,234.50" */
export function money(v: number): string {
  const fixed = Math.abs(v).toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const withComma = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${withComma}.${decPart}`;
}

export function moneySymbol(v: number): string {
  return `¥${money(v)}`;
}

/** 余额/净资产这类有正负的数：先按分四舍五入，避免 -0.001 显示成 "-¥0.00" */
export function moneySymbolSigned(v: number): string {
  if (!Number.isFinite(v)) return '¥0.00';
  const rounded = Math.sign(v) * Math.round(Math.abs(v) * 100) / 100;
  const normalized = rounded === 0 ? 0 : rounded;
  return `${normalized < 0 ? '-' : ''}¥${money(normalized)}`;
}

export function splitMoney(v: number): { int: string; dec: string } {
  const [intPart, decPart] = money(v).split('.');
  return { int: intPart, dec: decPart };
}

// ============================================================
// 日期
// ============================================================

export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function dayTitle(ts: number): string {
  const today = startOfDay(Date.now());
  const that = startOfDay(ts);
  const diff = Math.round((today - that) / 86400000);
  const d = new Date(ts);
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  const dateStr = `${d.getMonth() + 1}月${d.getDate()}日 ${week}`;
  if (diff === 0) return `今天 ${dateStr}`;
  return dateStr;
}

export function shortTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function monthTitle(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}年${d.getMonth() + 1}月`;
}

// ---- 月份工具 ----

/** "2026-12" */
export function monthKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** "2026年12月" */
export function monthLabel(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}年${d.getMonth() + 1}月`;
}

export function shiftMonth(ts: number, delta: number): number {
  const d = new Date(ts);
  d.setDate(1);
  d.setMonth(d.getMonth() + delta);
  return d.getTime();
}

export function isSameMonth(a: number, b: number): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth();
}

export function monthRange(ts: number): { start: number; end: number } {
  const d = new Date(ts);
  const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
  return { start, end };
}
