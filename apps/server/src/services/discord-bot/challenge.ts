// What /challenge shows: this week's community challenge, how far everyone
// got, its top contributors and the asker's own part, or no challenge when
// none runs this week.
import {
	type CommunityOvertime,
	nextOvertimeStage,
} from "@hype/contracts/community-overtime";
import { rankByPoints } from "@hype/contracts/community-rewards";

import { communityPartOf, currentCommunityWeek } from "../challenges/community";
import { findAsker } from "./asker";
import type { ChallengeView } from "./progress-schemas";

const TOP = 5;

const NONE: ChallengeView = { top: [], week: null, you: null };

/** Overtime as the bot shows it: the points, and the next stage they reach. */
const overtimeOf = (overtime: CommunityOvertime) => {
	const next = nextOvertimeStage(overtime);
	return {
		goal: (next ?? overtime.stages.at(-1))?.points ?? 0,
		points: overtime.points,
		stage: next?.stage ?? null,
		stages: overtime.stages.length,
	};
};

export async function challengeView(
	discordId: string | undefined
): Promise<ChallengeView> {
	const [week, asker] = await Promise.all([
		currentCommunityWeek(),
		findAsker(discordId),
	]);
	if (!week) {
		return NONE;
	}
	const part = asker ? await communityPartOf(week.id, asker.steamId) : null;
	return {
		// Places count every contributor, also one whose account is gone.
		top: rankByPoints(week.topContributors)
			.slice(0, TOP)
			.flatMap(({ points, rank, user }) =>
				user ? [{ name: user.name, points, rank }] : []
			),
		week: {
			completedAt: week.completedAt,
			endsAt: week.expiresAt,
			goal: week.goal,
			name: week.challengeName,
			number: week.week,
			overtime: week.overtime ? overtimeOf(week.overtime) : null,
			participants: week.participants,
			progress: week.progress,
			status: week.status,
		},
		you:
			asker && part
				? { points: part.points, private: asker.private, rank: part.rank }
				: null,
	};
}
