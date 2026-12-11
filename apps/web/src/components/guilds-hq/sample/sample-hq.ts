// The sample guild HQ in each sample state. Clearly made up; the numbers
// on the cards are still computed by @hype/contracts/guilds-rules.

import {
	NEW_MEMBER_WAIT_MS,
	PICK_WINDOW_MS,
	weekScore,
} from "@hype/contracts/guilds-rules";
import {
	DAY_MS,
	HOUR_MS,
	weekEnd,
	weekNumber,
	weekStart,
} from "@hype/contracts/guilds-week";
import type { FullGuildHq, GuildRank, Trophy, WeekMember } from "../types";
import { sampleActivity } from "./sample-activity";
import type { TemplateKey } from "./sample-contracts";
import {
	buildContract,
	GOLD_RAWS,
	SAMPLE_RAWS,
	sampleOptions,
	terms,
} from "./sample-contracts";
import {
	flagByTag,
	MEMBER_POINTS,
	MY_TAG,
	MY_XP,
	RIVAL_TAG,
	sampleBoard,
	samplePlayer,
	sampleSeats,
	seeded,
} from "./sample-guilds";

export const HQ_STATES = ["member", "officer", "gold", "bad", "new"] as const;
export type HqState = (typeof HQ_STATES)[number];

/** The sample keeps what each member did next to the page data. */
export interface SampleHq {
	hq: FullGuildHq;
	raws: Record<string, number[]>;
}

const iso = (ms: number): string => new Date(ms).toISOString();

/**
 * The sample's own clock: Wednesday 14:00 UTC of the current week (Saturday
 * 20:00 for the week that goes badly), so every load draws the same page.
 */
export const sampleClock = (now: number, state: HqState): number =>
	weekStart(now) +
	(state === "bad" ? 5 * DAY_MS + 20 * HOUR_MS : 2 * DAY_MS + 14 * HOUR_MS);

const RANKS: Record<number, GuildRank> = {
	1: "officer",
	2: "owner",
	3: "officer",
};

function pointsFor(base: number, index: number, state: HqState): number {
	if (state === "new") {
		return 0;
	}
	if (state === "bad") {
		return index % 3 === 1 || index > 13 ? 0 : Math.round(base * 0.6);
	}
	return state === "gold" ? Math.round(base * 1.12) : base;
}

function rankFor(index: number, state: HqState): GuildRank {
	if (state === "new") {
		return index === 0 ? "owner" : "member";
	}
	if (index === 0) {
		return state === "officer" ? "officer" : "member";
	}
	return RANKS[index] ?? "member";
}

function sampleMembers(now: number, state: HqState): WeekMember[] {
	const rand = seeded(23);
	const fresh = state === "new";
	const today = Math.floor((now - weekStart(now)) / DAY_MS);
	const count = fresh ? 3 : MEMBER_POINTS.length;
	return MEMBER_POINTS.slice(0, count).map((base, index) => {
		const points = pointsFor(base, index, state);
		// The newest member (and a new guild's first recruits) still wait.
		const waiting = fresh ? index > 0 : index === count - 1;
		const played = points > 0 || waiting;
		const daysPlayed = Array.from({ length: 7 }, (_, day) => {
			const roll = rand();
			return played && day <= today && (day === today - 1 || roll < 0.6);
		});
		const idle = (4 + Math.floor(rand() * 16)) * DAY_MS;
		const recent = Math.floor(rand() * 20 + 1) * 17 * 60_000;
		let joinedAt = now - (30 + index * 9) * DAY_MS;
		if (fresh) {
			joinedAt = now - (3 - index) * HOUR_MS;
		} else if (waiting) {
			joinedAt = now - 9 * HOUR_MS;
		}
		return {
			joinedAt: iso(joinedAt),
			player: samplePlayer(index),
			rank: rankFor(index, state),
			week: {
				countsFrom: waiting ? iso(joinedAt + NEW_MEMBER_WAIT_MS) : null,
				daysPlayed,
				lastPlayedAt: played ? iso(now - recent) : iso(now - idle),
				points,
				streakWeeks: points > 0 ? 1 + Math.floor(rand() * 9) : 0,
			},
		};
	});
}

const TROPHY_LIST: Pick<Trophy, "kind" | "label" | "note">[] = [
	{ kind: "rival-cup", label: "Week 48", note: "beat [STUB]" },
	{ kind: "gold-contract", label: "Week 48", note: "Heavy Hitters" },
	{ kind: "week-3", label: "Week 46", note: "3rd of 24" },
	{ kind: "gold-contract", label: "Week 45", note: "Long Haul" },
	{ kind: "season", label: "Autumn Season", note: "6th of 22" },
];

export const SAMPLE_TROPHIES: Trophy[] = TROPHY_LIST.map((t, index) => ({
	...t,
	id: `sample-trophy-${index}`,
	wonAt: iso(Date.UTC(2026, 10, 30 - index * 7)),
}));

const WEEKLY: TemplateKey[] = ["wins", "damage", "hours"];

function rawsFor(key: TemplateKey, id: string, state: HqState): number[] {
	const base = SAMPLE_RAWS[id] ?? [];
	if (state === "new") {
		return [];
	}
	if (state === "gold" && key === "wins") {
		return [...GOLD_RAWS];
	}
	if (state === "bad" && key !== "season") {
		// Only the members who played this week (see pointsFor) added anything.
		return base.map((raw, index) =>
			pointsFor(1, index, state) > 0 ? Math.floor(raw * 0.45) : 0
		);
	}
	return [...base];
}

/** Places the guild stood higher (+) or lower (-) yesterday. */
const YESTERDAY: Record<HqState, number> = {
	bad: -4,
	gold: 3,
	member: 2,
	new: 0,
	officer: 2,
};

export function sampleHq(realNow: number, state: HqState): SampleHq {
	const now = sampleClock(realNow, state);
	const fresh = state === "new";
	const members = sampleMembers(now, state);
	const size = members.length;
	const endsAt = iso(weekEnd(now));
	const seasonEnd = iso(Date.UTC(new Date(now).getUTCFullYear() + 1, 0, 15));
	const raws: Record<string, number[]> = {};
	const picked = state !== "officer" && !fresh;
	const keys: TemplateKey[] = [...WEEKLY.slice(0, picked ? 3 : 2), "season"];
	const contracts = keys.map((key) => {
		const t = terms(key, size);
		const mine = rawsFor(key, t.id, state);
		raws[t.id] = mine;
		return buildContract(t, mine, {
			endsAt: key === "season" ? seasonEnd : endsAt,
			pickedBy: key === "hours" ? samplePlayer(3) : null,
			pinned: key === "wins" && !fresh,
			slot: key === "season" ? "season" : "weekly",
			viewer: true,
		});
	});
	const { score } = weekScore(members.map((m) => m.week.points));
	const board = sampleBoard("week", { inGuild: true, myScore: score });
	const position = board.mine?.position ?? board.rows.length;
	const rivalRow = board.rows.find((r) => r.guild.tag === RIVAL_TAG);
	return {
		hq: {
			activity: sampleActivity(now, state),
			contracts,
			guild: {
				...flagByTag(MY_TAG),
				// A guild in its first week was created this week.
				createdAt: fresh ? iso(weekStart(now)) : board.mine?.createdAt,
				joinMode: "request",
				memberCount: size,
				seats: sampleSeats(size),
				pattern: fresh ? null : "chevron",
				xp: fresh ? 0 : MY_XP,
			},
			members,
			now: iso(now),
			offer: picked
				? null
				: {
						closesAt: iso(weekStart(now) + PICK_WINDOW_MS),
						options: sampleOptions(size, fresh),
					},
			rival: fresh
				? null
				: {
						guild: flagByTag(RIVAL_TAG),
						level: 6,
						matchedOn: {
							ourActive: 18,
							ourAverage: 58_400,
							theirActive: 19,
							theirAverage: 61_050,
						},
						memberCount: 27,
						ourScore: score,
						prizeGuildXp: 500,
						theirScore: rivalRow?.score ?? 0,
					},
			season: { endsAt: seasonEnd, name: "Winter Season" },
			standing: fresh
				? null
				: {
						of: board.rows.length,
						position,
						positionYesterday: position + YESTERDAY[state],
						score,
					},
			trophies: fresh ? [] : SAMPLE_TROPHIES,
			viewer: {
				rank: members[0]?.rank ?? "member",
				userId: samplePlayer(0).userId,
			},
			week: {
				endsAt,
				number: weekNumber(now),
				startsAt: iso(weekStart(now)),
			},
		},
		raws,
	};
}
