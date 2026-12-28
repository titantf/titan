// Team mission goal check (`MISSION_SCALE`): the plugin scales every goal with
// the humans on RED/BLU and only ever raises it; `missions.complete` reports
// the final goals and the peak humans they are based on. The server recomputes
// the minimum goals from the pool entries and the larger of the reported peak
// and its own session peak during the run, and rejects a run below them.
import {
	MISSION_SCALE,
	type MissionCompletePayload,
	missionObjectiveGoal,
	missionPlayingTo,
} from "@hype/game-contract";

import { peakSessionsBetween } from "../core/presence-peak";
import type { EventCtx } from "../core/registry";

const MS = 1000;

/** The pool tag of the Slender Fortress goals (./slender-goals). */
export const SLENDER_TAG = "Slender";

export interface MissionGoalDef {
	gamemode?: string | null;
	key: string;
	points?: number | null;
}

/** Staff also write the tag as "Slender Fortress"; the pool takes both. */
const isSlenderGoal = ({ gamemode }: MissionGoalDef): boolean =>
	gamemode?.startsWith(SLENDER_TAG) ?? false;

/**
 * Humans the minimum goals are based on: the plugin's reported peak or the
 * server's own session peak minus `sessionSlack` (spectators have sessions but
 * are not on RED/BLU), whichever is larger. A session counts `joinSeconds`
 * after it started (the session starts at authorisation, before the player
 * loaded in and picked a team) and the window stops `raiseIntervalSeconds`
 * before completion: the plugin could not have raised the goal for players
 * who reached a team later than that. `afkHumans`, the most AFK players at one
 * time, come off the sessions: the plugin's goals do not count them (#1957).
 */
export async function missionGoalHumans(
	ctx: EventCtx,
	startedAt: number,
	peakHumans: number,
	afkHumans = 0
): Promise<{ humans: number; sessions: number }> {
	const occurred = Math.floor(ctx.occurredAt.getTime() / MS);
	const until = Math.max(
		startedAt,
		occurred - MISSION_SCALE.raiseIntervalSeconds
	);
	const sessions = await peakSessionsBetween(
		ctx.server._id,
		new Date(startedAt * MS),
		new Date(until * MS),
		{ session: ctx.session, settleSeconds: MISSION_SCALE.joinSeconds }
	);
	return {
		humans: Math.max(
			peakHumans,
			sessions - MISSION_SCALE.sessionSlack - afkHumans
		),
		sessions,
	};
}

/** Minimum goals in payload order: one per objective (single) or the playing-to (scoring). */
export function minimumMissionGoals(
	mode: MissionCompletePayload["mode"],
	objectives: string[],
	defs: MissionGoalDef[],
	humans: number
): number[] {
	if (mode === "scoring") {
		return [missionPlayingTo(humans)];
	}
	const points = new Map(defs.map((d) => [d.key, d.points ?? 1]));
	return objectives.map((key) =>
		missionObjectiveGoal(points.get(key) ?? 1, humans)
	);
}

/**
 * Reject `GOAL_TOO_LOW` when a reported goal is below the minimum. A payload
 * without `goals` and `peakHumans` comes from a plugin before goal scaling:
 * accepted with the fixed pool goals during the rollout, audited as `legacy`
 * so the servers still on the old plugin can be found.
 */
export async function checkMissionGoals(
	ctx: EventCtx,
	p: Pick<
		MissionCompletePayload,
		"goals" | "mode" | "objectives" | "peakHumans" | "startedAt"
	> & { afkHumans?: number },
	defs: MissionGoalDef[]
): Promise<void> {
	const { afkHumans, goals, peakHumans } = p;
	if (goals === undefined || peakHumans === undefined) {
		ctx.audit({ missionGoals: "legacy" });
		return;
	}
	const seen = await missionGoalHumans(ctx, p.startedAt, peakHumans, afkHumans);
	const { sessions } = seen;
	// Slender: most players wait on BLU and play no part in the goal, so the
	// sessions say nothing about the players in the round (titantf/titan#1732).
	const humans = defs.every(isSlenderGoal) ? peakHumans : seen.humans;
	const required = minimumMissionGoals(p.mode, p.objectives, defs, humans);
	ctx.audit({
		missionGoals: {
			afkHumans: afkHumans ?? 0,
			goals,
			humans,
			peakHumans,
			required,
			sessions,
		},
	});
	const low = required.findIndex((min, i) => (goals[i] ?? 0) < min);
	if (low !== -1) {
		ctx.reject(
			"GOAL_TOO_LOW",
			`Goal ${goals[low] ?? 0} is below ${required[low]} for ${humans} players`
		);
	}
}
