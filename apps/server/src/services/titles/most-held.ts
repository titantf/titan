// Who has held each title the most (#1432), over every period that has
// started, today's included. A period that rested or that staff took away
// does not count. On equal counts the player who got there first is named,
// like a tie in the races.
import { DailyTitleModel } from "@hype/db";

import { cached } from "../stats/cache";

import { BOARD_TTL_MS } from "./board";
import { TITLES_CACHE } from "./race";

export interface MostHeld {
	times: number;
	userId: string;
}

interface Grouped {
	_id: { titleId: string; userId: unknown };
	lastAt: Date;
	times: number;
}

/** More often first, then who reached that count first, then a fixed order. */
const compareHeld = (a: Grouped, b: Grouped): number =>
	b.times - a.times ||
	a.lastAt.getTime() - b.lastAt.getTime() ||
	String(a._id.userId).localeCompare(String(b._id.userId));

/** Title id to the player who has held it the most; nobody yet: no entry. */
export function mostHeldByTitle(now: Date): Promise<Map<string, MostHeld>> {
	return cached(`${TITLES_CACHE}most-held`, BOARD_TTL_MS, async () => {
		const groups = await DailyTitleModel.aggregate<Grouped>([
			{
				$match: {
					revokedAt: null,
					startsAt: { $lte: now },
					userId: { $ne: null },
				},
			},
			{
				$group: {
					_id: { titleId: "$titleId", userId: "$userId" },
					lastAt: { $max: "$startsAt" },
					times: { $sum: 1 },
				},
			},
		]);
		const most = new Map<string, MostHeld>();
		for (const { _id, times } of groups.sort(compareHeld)) {
			if (!most.has(_id.titleId)) {
				most.set(_id.titleId, { times, userId: String(_id.userId) });
			}
		}
		return most;
	});
}
