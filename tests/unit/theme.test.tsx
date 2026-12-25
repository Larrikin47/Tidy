import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { THEME_STORAGE_KEY, ThemeProvider } from '../../src/context/ThemeContext';
import { ThemeToggle } from '../../src/components/ThemeToggle';

const LIGHT_COLOR = '#f4efe4';
const DARK_COLOR = '#121815';

const originalMatchMedia = window.matchMedia;

function mockSystemDark(dark: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === '(prefers-color-scheme: dark)' && dark,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

function setSystemPreference(dark: boolean) {
  mockSystemDark(dark);
}

function renderToggle() {
  return render(
    <ThemeProvider>
      <ThemeToggle />
    </ThemeProvider>,
  );
}

function themeMeta() {
  return document.querySelector('meta[name="theme-color"]') as HTMLMetaElement;
}

describe('theme preference', () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    document.head.innerHTML = `<meta name="theme-color" content="${LIGHT_COLOR}" />`;
    mockSystemDark(false);
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    document.head.innerHTML = '';
  });

  it('defaults to light when the system has no dark preference', () => {
    renderToggle();

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(themeMeta().getAttribute('content')).toBe(LIGHT_COLOR);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(
      screen.getByRole('button', { name: 'Switch to dark mode' }),
    ).toBeInTheDocument();
  });

  it('follows a system dark preference on first load', () => {
    setSystemPreference(true);
    renderToggle();

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(themeMeta().getAttribute('content')).toBe(DARK_COLOR);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(
      screen.getByRole('button', { name: 'Switch to light mode' }),
    ).toBeInTheDocument();
  });

  it('lets a stored preference override the system preference', () => {
    setSystemPreference(true);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    const first = renderToggle();
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(themeMeta().getAttribute('content')).toBe(LIGHT_COLOR);
    first.unmount();

    setSystemPreference(false);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    renderToggle();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(themeMeta().getAttribute('content')).toBe(DARK_COLOR);
  });

  it('ignores unrecognised stored values and falls back to the system preference', () => {
    setSystemPreference(true);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'sepia');
    renderToggle();

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('still starts in light mode when matchMedia is unavailable or throws', () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia;
    const first = renderToggle();
    expect(document.documentElement.dataset.theme).toBe('light');
    first.unmount();

    window.matchMedia = vi.fn(() => {
      throw new Error('matchMedia blocked');
    }) as unknown as typeof window.matchMedia;
    renderToggle();
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('toggles, updates the meta theme colour, persists, and restores after remount', async () => {
    const user = userEvent.setup();
    const first = renderToggle();

    await user.click(screen.getByRole('button', { name: 'Switch to dark mode' }));

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(themeMeta().getAttribute('content')).toBe(DARK_COLOR);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(
      screen.getByRole('button', { name: 'Switch to light mode' }),
    ).toBeInTheDocument();

    // Simulate a later visit with the opposite system preference: the saved
    // choice still wins.
    first.unmount();
    setSystemPreference(false);
    renderToggle();

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(themeMeta().getAttribute('content')).toBe(DARK_COLOR);

    await user.click(screen.getByRole('button', { name: 'Switch to light mode' }));

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(themeMeta().getAttribute('content')).toBe(LIGHT_COLOR);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(
      screen.getByRole('button', { name: 'Switch to dark mode' }),
    ).toBeInTheDocument();
  });

  it('keeps working when localStorage is unavailable', async () => {
    const getItem = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('storage blocked');
      });
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('storage blocked');
      });
    const user = userEvent.setup();
    renderToggle();

    expect(document.documentElement.dataset.theme).toBe('light');
    await user.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(document.documentElement.dataset.theme).toBe('dark');

    getItem.mockRestore();
    setItem.mockRestore();
  });
});
