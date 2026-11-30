import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

afterEach(() => cleanup());

// jsdom does not implement modal dialogs or popovers; model the parts the app uses.
const proto = HTMLDialogElement.prototype as HTMLDialogElement & Record<string, unknown>;
proto.showModal = function (this: HTMLDialogElement) {
  this.setAttribute('open', '');
};
proto.close = function (this: HTMLDialogElement) {
  if (!this.hasAttribute('open')) return;
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
};
HTMLElement.prototype.hidePopover ??= function () {};

let prefersDark = false;
export function setSystemDark(v: boolean) {
  prefersDark = v;
}
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: query.includes('prefers-color-scheme: dark') ? prefersDark : query.includes('min-width') ? true : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }),
});

URL.createObjectURL = vi.fn(() => 'blob:test');
URL.revokeObjectURL = vi.fn();
