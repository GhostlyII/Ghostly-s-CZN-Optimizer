// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PortraitPicker } from '@/ui/components/PortraitPicker';
import { useApp } from '@/state/store';

afterEach(() => {
  cleanup();
  delete (window as { czno?: unknown }).czno;
  useApp.setState({ portraits: {} });
});

describe('PortraitPicker (your own picture for a character)', () => {
  it('shows nothing extra outside the desktop app', () => {
    render(<PortraitPicker characterId="olga"><span>face</span></PortraitPicker>);
    expect(screen.queryByTestId('portrait-pick')).toBeNull();
  });

  it('picks an image for the character, and the x goes back to the game art', async () => {
    const stored: Record<string, string> = {};
    const czno = {
      files: { openImages: vi.fn(async () => ({ canceled: false, files: [{ name: 'me.png', dataUrl: 'data:image/png;base64,AAAA' }] })) },
      portraits: {
        set: vi.fn(async (id: string, url: string) => ((stored[id] = url), { ok: true })),
        remove: vi.fn(async (id: string) => void delete stored[id]),
        list: vi.fn(async () => ({ ...stored })),
      },
    };
    (window as { czno?: unknown }).czno = czno;
    render(<PortraitPicker characterId="olga"><span>face</span></PortraitPicker>);
    expect(screen.queryByTestId('portrait-reset')).toBeNull();
    await act(async () => fireEvent.click(screen.getByTestId('portrait-pick')));
    expect(czno.portraits.set).toHaveBeenCalledWith('olga', 'data:image/png;base64,AAAA');
    await waitFor(() => expect(useApp.getState().portraits.olga).toBe('data:image/png;base64,AAAA'));
    await act(async () => fireEvent.click(screen.getByTestId('portrait-reset')));
    expect(czno.portraits.remove).toHaveBeenCalledWith('olga');
    await waitFor(() => expect(useApp.getState().portraits.olga).toBeUndefined());
  });
});
