import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UpdateBanner } from '../src/components/UpdateBanner';
import type { DesktopBridge, UpdateState } from '../src/lib/desktop';

/** Stands in for the desktop app's preload; `push` plays the main process sending a new state. */
function fakeBridge(initial: UpdateState) {
  let listener: ((s: UpdateState) => void) | null = null;
  const bridge: DesktopBridge = {
    getUpdate: vi.fn(async () => initial),
    installUpdate: vi.fn(async () => {}),
    openProject: vi.fn(async () => {}),
    onUpdate: (cb) => {
      listener = cb;
      return () => {
        listener = null;
      };
    },
  };
  (window as { keelsonDesktop?: DesktopBridge }).keelsonDesktop = bridge;
  return { bridge, push: (s: UpdateState) => act(() => listener?.(s)) };
}

afterEach(() => {
  delete (window as { keelsonDesktop?: DesktopBridge }).keelsonDesktop;
});

describe('update banner', () => {
  it('shows nothing in a browser, or when there is no update', async () => {
    const { container } = render(<UpdateBanner />);
    expect(container).toBeEmptyDOMElement();
    fakeBridge({ status: 'idle' });
    const again = render(<UpdateBanner />);
    await act(async () => {});
    expect(again.container).toBeEmptyDOMElement();
  });

  it('offers a new version, installs it on click, and shows the download', async () => {
    const { bridge, push } = fakeBridge({ status: 'available', version: '0.2.0' });
    render(<UpdateBanner />);
    expect(await screen.findByText('Keelson 0.2.0 is available.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Install update' }));
    expect(bridge.installUpdate).toHaveBeenCalledOnce();

    push({ status: 'downloading', version: '0.2.0', percent: 40 });
    expect(screen.getByRole('progressbar', { name: 'Download progress' })).toHaveAttribute('value', '40');
    expect(screen.queryByRole('button', { name: 'Install update' })).toBeNull();

    push({ status: 'ready', version: '0.2.0' });
    expect(screen.getByText('Keelson 0.2.0 is ready.')).toBeInTheDocument();
  });

  it('can be put off with Later, and offers Try again after a failed install', async () => {
    const { bridge, push } = fakeBridge({ status: 'available', version: '0.2.0' });
    render(<UpdateBanner />);
    await userEvent.click(await screen.findByRole('button', { name: 'Later' }));
    expect(screen.queryByRole('region', { name: 'App update' })).toBeNull();

    push({ status: 'error', version: '0.2.0', message: 'Network down.' });
    expect(screen.getByText('The update could not be installed.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(bridge.installUpdate).toHaveBeenCalledOnce();
  });
});
