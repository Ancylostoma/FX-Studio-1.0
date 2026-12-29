import type { Mission, MissionStep } from '../../generated/prisma/client.ts';
import type { MissionStatus } from '@marla/shared';

/** One thing found: a product, a group, a pending matter. */
export interface Item {
  title: string;
  url?: string;
  note?: string;
}

export interface StepOutput {
  text: string;
  items?: Item[];
  next?: string[];
  /** Pages that were really opened, with the time. */
  visited?: { url: string; title: string; at: string }[];
  /** Data in the text that did not come from anywhere: the person should check it. */
  unchecked?: string[];
  /** One mark for each line that was read, to know what is new the next time (news.ts). */
  marks?: string[];
  /** It was read with her window covered, so something may be missing. */
  partial?: boolean;
  /** The person did it and told us. */
  byPerson?: boolean;
}

export type WaitReason = 'approval' | 'choose' | 'site' | 'browser' | 'manual' | 'job' | 'budget' | 'retry';

export type StepResult =
  | { is: 'done'; output: StepOutput; verified: boolean | null }
  | { is: 'wait'; reason: WaitReason; detail: string; until?: Date }
  | { is: 'again' }
  | { is: 'failed'; error: string };

/** The status shown while waiting for each thing. */
export const WAITING: Record<WaitReason, MissionStatus> = {
  approval: 'waiting_approval',
  manual: 'waiting_approval',
  choose: 'waiting_approval',
  site: 'waiting_authorization',
  browser: 'waiting_browser',
  job: 'running',
  budget: 'paused',
  retry: 'ready',
};

export type MissionWithSteps = Mission & { steps: MissionStep[] };

/** What each kind of step needs in order to work. */
export interface StepContext {
  mission: MissionWithSteps;
  step: MissionStep;
  /** Saves where the step has got to. Fails if the person paused or cancelled meanwhile. */
  save(state: object): Promise<void>;
}

export class Interrupted extends Error {}
