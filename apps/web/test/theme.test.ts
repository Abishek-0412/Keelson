import { beforeEach, describe, expect, it } from 'vitest';
import { renderedScheme, storedScheme, toggleScheme } from '../src/lib/theme';
import { setSystemDark } from './setup';

const metaContent = () => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content;

beforeEach(() => {
  localStorage.clear();
  document.head.innerHTML = '<meta name="color-scheme" content="light dark">';
  setSystemDark(false);
});

describe('two-state theme toggle', () => {
  it('follows the system by default', () => {
    expect(storedScheme()).toBeNull();
    expect(renderedScheme()).toBe('light');
  });

  it('stores the opposite of the system, then clears it when toggled back', () => {
    expect(toggleScheme()).toBe('dark');
    expect(storedScheme()).toBe('dark');
    expect(metaContent()).toBe('dark');

    expect(toggleScheme()).toBe('light');
    expect(storedScheme()).toBeNull();
    expect(metaContent()).toBe('light dark');
  });

  it('keeps a stored override when the system later matches it', () => {
    toggleScheme(); // dark stored while system is light
    setSystemDark(true);
    expect(storedScheme()).toBe('dark');
    expect(renderedScheme()).toBe('dark');
    // Toggling now targets light, which differs from the (dark) system: stored literally.
    expect(toggleScheme()).toBe('light');
    expect(storedScheme()).toBe('light');
  });

  it('ignores junk in storage', () => {
    localStorage.setItem('color-scheme', 'purple');
    expect(storedScheme()).toBeNull();
  });
});
