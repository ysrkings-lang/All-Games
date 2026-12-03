import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ping = vi.fn(); const toastSuccess = vi.fn();
vi.mock('@tanstack/react-start', () => ({ useServerFn: (f: unknown) => f }));
vi.mock('./heartbeat.functions', () => ({ gameHeartbeat: (...a: unknown[]) => ping(...a) }));
vi.mock('sonner', () => ({ toast: { success: (...a: unknown[]) => toastSuccess(...a) } }));
const { useGameHeartbeat } = await import('./useGameHeartbeat');

let qc: QueryClient; let invalidate: ReturnType<typeof vi.spyOn>;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
const flush = (ms: number) => vi.advanceTimersByTimeAsync(ms);
beforeEach(() => { vi.useFakeTimers(); ping.mockReset(); toastSuccess.mockReset(); ping.mockResolvedValue({ ok: true }); qc = new QueryClient(); invalidate = vi.spyOn(qc, 'invalidateQueries'); });
afterEach(() => { vi.useRealTimers(); });

describe('useGameHeartbeat', () => {
  it('pings at once and then every 5 seconds, telling the server the game and the table', async () => {
    renderHook(() => useGameHeartbeat('rummy', 'room-1'), { wrapper });
    await flush(0); expect(ping).toHaveBeenCalledTimes(1); expect(ping).toHaveBeenLastCalledWith({ data: { game: 'rummy', ref: 'room-1' } });
    await flush(4_999); expect(ping).toHaveBeenCalledTimes(1);
    await flush(1); expect(ping).toHaveBeenCalledTimes(2);
    await flush(10_000); expect(ping).toHaveBeenCalledTimes(4);
    expect(toastSuccess).not.toHaveBeenCalled();
  });
  it('does nothing when it is switched off, and stops when the page is left', async () => {
    renderHook(() => useGameHeartbeat('aviator', null, false), { wrapper }); await flush(20_000); expect(ping).not.toHaveBeenCalled();
    const { unmount } = renderHook(() => useGameHeartbeat('teenpatti', 't-1'), { wrapper });
    await flush(0); const n = ping.mock.calls.length; unmount(); await flush(30_000); expect(ping.mock.calls.length).toBe(n);
  });
  it('network cut: it retries every 2 seconds; when the network is back it shows "Reconnected" once and refetches the game state', async () => {
    renderHook(() => useGameHeartbeat('rummy', 'room-1'), { wrapper });
    await flush(0); expect(ping).toHaveBeenCalledTimes(1);
    ping.mockRejectedValue(new TypeError('Failed to fetch'));
    await flush(5_000); expect(ping).toHaveBeenCalledTimes(2);          // the failed ping
    await flush(2_000); expect(ping).toHaveBeenCalledTimes(3);          // retry after 2 s, not 5
    await flush(2_000); expect(ping).toHaveBeenCalledTimes(4);
    expect(toastSuccess).not.toHaveBeenCalled(); expect(invalidate).not.toHaveBeenCalled();
    ping.mockResolvedValue({ ok: true });
    await flush(2_000);                                                  // back within one retry = inside the 3 seconds
    expect(toastSuccess).toHaveBeenCalledTimes(1); expect(toastSuccess).toHaveBeenCalledWith('Reconnected');
    expect(invalidate).toHaveBeenCalledTimes(1);
    await flush(15_000); expect(toastSuccess).toHaveBeenCalledTimes(1);  // normal pings again, no second toast
  });
  it('the browser "online" event pings immediately instead of waiting for the next retry', async () => {
    renderHook(() => useGameHeartbeat('rummy', 'room-1'), { wrapper });
    await flush(0);
    window.dispatchEvent(new Event('offline'));
    ping.mockClear(); window.dispatchEvent(new Event('online')); await flush(0);
    expect(ping).toHaveBeenCalledTimes(1); expect(toastSuccess).toHaveBeenCalledWith('Reconnected'); expect(invalidate).toHaveBeenCalled();
  });
  it('a server answer of "not ok" (for example migration 0041 missing) is not a lost connection: no toast', async () => {
    ping.mockResolvedValue({ ok: false });
    renderHook(() => useGameHeartbeat('rummy', 'room-1'), { wrapper }); await flush(20_000);
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});
