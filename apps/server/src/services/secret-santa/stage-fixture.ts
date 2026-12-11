// A schedule that puts an event in a chosen stage right now. Used by the demo
// seed (`SEED_SANTA_STAGE`, so every stage view can be opened in the real
// app) and by the HTTP tests, which run on the real clock.
import type {
	SantaScheduleKey,
	SantaStage,
} from "@hype/contracts/secret-santa";
import { SANTA_SCHEDULE_KEYS } from "@hype/contracts/secret-santa";

import type { ScheduleDates } from "./schedule";

/** Stages a schedule alone can produce, in order. */
export const FIXTURE_STAGES = [
	"upcoming",
	"signup",
	"confirm",
	"wrap",
	"final",
	"waiting",
	"open",
	"done",
] as const satisfies readonly SantaStage[];
export type FixtureStage = (typeof FIXTURE_STAGES)[number];

export const isFixtureStage = (value: unknown): value is FixtureStage =>
	(FIXTURE_STAGES as readonly unknown[]).includes(value);

const DAY_MS = 24 * 3_600_000;
/** Distance between two neighbouring stage times. */
const STEP_MS = 2 * DAY_MS;

/**
 * Stage times around `now`: the boundaries before `stage` lie in the past,
 * the others ahead, two days apart, with `now` one day into the stage.
 */
export function scheduleForStage(
	stage: FixtureStage,
	now: Date
): ScheduleDates {
	const index = FIXTURE_STAGES.indexOf(stage);
	const out = {} as ScheduleDates;
	SANTA_SCHEDULE_KEYS.forEach((key: SantaScheduleKey, i: number) => {
		out[key] = new Date(now.getTime() + (i - index) * STEP_MS + DAY_MS);
	});
	return out;
}
