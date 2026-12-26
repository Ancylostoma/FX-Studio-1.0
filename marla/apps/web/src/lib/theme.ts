import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { isNative } from './platform.ts';

export const THEMES = ['dark', 'light', 'auto'] as const;
export type Theme = (typeof THEMES)[number];
const KEY = 'marla.theme';

export const savedTheme = (): Theme => THEMES.find((x) => x === localStorage.getItem(KEY)) ?? 'dark';

/** Paints the app dark or light. Dark is how it comes (index.html), so that it never flashes white. */
export function applyTheme(theme = savedTheme()) {
  localStorage.setItem(KEY, theme);
  const dark = theme === 'dark' || (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#01040f' : '#f7f7fd');
  // The clock and the battery of the phone, readable on it.
  if (isNative) void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => undefined);
}
