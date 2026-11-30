/**
 * Two-state colour-scheme toggle (system ↔ the opposite of system).
 * The override lives in <meta name="color-scheme">; CSS maps it to `color-scheme`.
 * index.html applies the stored value before first paint.
 */
export type Scheme = 'light' | 'dark';
const KEY = 'color-scheme';

function meta(): HTMLMetaElement | null {
  return document.querySelector('meta[name="color-scheme"]');
}

export function systemScheme(): Scheme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function storedScheme(): Scheme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

export function renderedScheme(): Scheme {
  return storedScheme() ?? systemScheme();
}

export function applyScheme(stored: Scheme | null): void {
  const m = meta();
  if (m) m.content = stored ?? 'light dark';
}

/** Flip what the user sees. Matching the system preference clears the override instead of pinning it. */
export function toggleScheme(): Scheme {
  const target: Scheme = renderedScheme() === 'dark' ? 'light' : 'dark';
  const store: Scheme | null = target === systemScheme() ? null : target;
  try {
    if (store) localStorage.setItem(KEY, store);
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: still apply for this page view.
  }
  applyScheme(store);
  return target;
}

/** Keep tabs in sync when another tab changes the override. */
export function watchSchemeAcrossTabs(onChange: () => void): () => void {
  const handler = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    applyScheme(storedScheme());
    onChange();
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}
