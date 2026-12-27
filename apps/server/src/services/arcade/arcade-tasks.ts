// Arcade tasks (titantf/titan#989): a validated skill-game play advances the
// player's contract tasks and Campaign challenges whose Titan Law module is an
// arcade code (@hype/contracts/arcade-tasks), in the play's own transaction
// (../challenges/site-tasks.ts).
//
// Anti-abuse: only plays the game's own server-side rule accepted get here
// (play-reward.ts), luck and gambling games add nothing, and what plays add
// per code is capped per UTC day.
import {
	ARCADE_TASK_RULES,
	type ArcadeTaskCode,
	type ArcadeTaskPlay,
	arcadeTaskEvents,
} from "@hype/contracts/arcade-tasks";

import { countSiteTasks } from "../challenges/site-tasks";
import type { EventCtx } from "../game/core/registry";

const keyOf = (code: ArcadeTaskCode) => `arcade:task:${code}`;

/**
 * Count one validated arcade play toward the player's contract and Campaign
 * arcade tasks, with the play's context (website or in-game farm event).
 * `countsAt`: `ArcadePlayOptions`.
 */
export const countArcadeTasks = (
	ctx: EventCtx,
	play: ArcadeTaskPlay,
	countsAt?: Date
): Promise<void> =>
	countSiteTasks(ctx, {
		countsAt,
		events: arcadeTaskEvents(play),
		keyOf,
		rules: ARCADE_TASK_RULES,
	});
