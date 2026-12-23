import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MarlaEvent } from '@marla/shared';
import { afterEach, expect, it, vi } from 'vitest';

let send: (e: MarlaEvent) => void;
vi.mock('../lib/events.ts', () => ({
  subscribeEvents: (fn: typeof send) => {
    send = fn;
    return () => undefined;
  },
}));

afterEach(() => vi.useRealTimers());

it('a mission at work sends many events, and each thing is asked for once a second at most', async () => {
  const { RealtimeProvider } = await import('../lib/realtime.tsx');
  vi.useFakeTimers();
  const qc = new QueryClient();
  const asked = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();
  const times = () => asked.mock.calls.filter(([f]) => f?.queryKey?.[0] === 'control').length;
  render(
    <QueryClientProvider client={qc}>
      <RealtimeProvider enabled>x</RealtimeProvider>
    </QueryClientProvider>,
  );
  const burst = () => act(() => Array.from({ length: 10 }).forEach(() => send({ type: 'mission', missionId: 'm', status: 'running' } as MarlaEvent)));
  await burst();
  expect(times()).toBe(1); // at once
  await act(() => vi.advanceTimersByTime(1000));
  expect(times()).toBe(2); // and what came meanwhile, together
  await act(() => vi.advanceTimersByTime(5000));
  expect(times()).toBe(2);
});
