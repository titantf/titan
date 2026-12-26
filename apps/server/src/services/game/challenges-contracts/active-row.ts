// One active challenge of a player, as ./challenges.ts reads it for the
// snapshot and the counters: their row, the challenge and its set.
import type { mongoose } from "@hype/db";

import { stepOpensAt } from "../../challenges/rules";
import { OBJECTIVE_FIELDS, type WithObjectives } from "./challenge-objectives";

type Id = mongoose.Types.ObjectId;

/** The fields of a row, a challenge and a set below, as projections. */
export const ROW_FIELDS = {
	challengeId: 1,
	fixedRewards: 1,
	objectiveProgress: 1,
	pinned: 1,
	progress: 1,
	receivedAt: 1,
	setId: 1,
} as const;
export const CHALLENGE_FIELDS = {
	...OBJECTIVE_FIELDS,
	description: 1,
	filter: 1,
	lawModuleId: 1,
	map: 1,
	name: 1,
	opensAfterHours: 1,
	parameters: 1,
	points: 1,
	position: 1,
	stepKey: 1,
	unlockAt: 1,
} as const;
export const SET_FIELDS = {
	categoryId: 1,
	code: 1,
	enabled: 1,
	eventId: 1,
	expiresAt: 1,
	name: 1,
	newPlayersOnly: 1,
	rewardsFrom: 1,
	serverId: 1,
	tournamentId: 1,
	unlockAt: 1,
} as const;

/** When the step opens for this player, in epoch ms; 0: it counts at once. */
export const opensAtOf = ({
	challenge,
	row,
}: Pick<ActiveRow, "challenge" | "row">): number =>
	stepOpensAt(challenge.opensAfterHours, row.receivedAt);

export interface ActiveRow {
	challenge: WithObjectives & {
		_id: Id;
		description?: string | null;
		filter?: unknown;
		lawModuleId?: Id | null;
		map?: string | null;
		name: string;
		/** Counts from this many hours after `row.receivedAt` (#2089). */
		opensAfterHours?: number | null;
		parameters?: string | null;
		points: number;
		position?: number | null;
		/** Names the goal of a pack the server made: "mode/dodgeball/deflect". */
		stepKey?: string | null;
		unlockAt?: Date | null;
	};
	row: {
		_id: Id;
		/** Unlocked with gems: it pays no random item (#1770). */
		fixedRewards?: boolean | null;
		/** Points per objective of a challenge with several (#248). */
		objectiveProgress?: number[] | null;
		pinned: boolean;
		progress: number;
		receivedAt?: Date | null;
		setId: Id;
	};
	set: {
		_id: Id;
		categoryId: Id;
		code?: string | null;
		enabled: boolean;
		eventId?: Id | null;
		expiresAt?: Date | null;
		name: string;
		/** For new players only (#2089, ./first-steps.ts). */
		newPlayersOnly?: boolean | null;
		/** The host who gives their own items as the rewards (#1496). */
		rewardsFrom?: Id | null;
		tournamentId?: Id | null;
		unlockAt?: Date | null;
	};
}
