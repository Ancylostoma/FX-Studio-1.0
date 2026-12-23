import { enqueueMission } from '../../queue.ts';

/** Something changed for a mission (an approval, news from the browser): the worker looks at it now. */
let waker: (missionId: string) => Promise<unknown> = enqueueMission;

export async function wakeMission(missionId: string) {
  // If the queue does not answer, the worker finds the mission by itself within a minute.
  await waker(missionId).catch(() => undefined);
}

export function setMissionWaker(fn: typeof waker | null) {
  waker = fn ?? enqueueMission;
}
