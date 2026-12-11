// What the server would do, done to the sample: an hour of play, an officer's
// pick, a pin. Pure: each returns a new sample.

import { medalFor, weekScore } from "@hype/contracts/guilds-rules";
import { HOUR_MS } from "@hype/contracts/guilds-week";
import type { ActivityEntry, GuildContract, Medal } from "../types";
import { buildContract } from "./sample-contracts";
import { sampleBoard, samplePlayer, VIEWER } from "./sample-guilds";
import type { SampleHq } from "./sample-hq";

/** One hour of play: [player index, amount] per contract. */
const HOUR_OF_PLAY: Record<string, [number, number][]> = {
	"dodge-this": [
		[0, 2],
		[3, 3],
	],
	"heavy-hitters": [
		[0, 28_000],
		[5, 40_000],
	],
	"hold-the-line": [
		[0, 3],
		[1, 2],
		[5, 3],
		[6, 4],
	],
	"long-haul": [
		[0, 800],
		[2, 1200],
		[5, 900],
	],
	"squad-hours": [
		[0, 1],
		[7, 1],
	],
	"winter-offensive": [
		[0, 9],
		[6, 12],
	],
};
const HOUR_OF_POINTS: [number, number][] = [
	[0, 260],
	[4, 180],
];

const rebuild = (c: GuildContract, raws: readonly number[]) =>
	buildContract(c, raws, {
		endsAt: c.endsAt,
		pickedBy: c.pickedBy,
		pinned: c.pinned,
		slot: c.slot,
		viewer: true,
	});

export interface MedalEvent {
	contract: string;
	medal: Medal;
}

/** Everyone plays for an hour. Returns the medals that were reached. */
export function play(sample: SampleHq): {
	medals: MedalEvent[];
	next: SampleHq;
} {
	const { hq } = sample;
	const now = new Date(hq.now).getTime() + HOUR_MS;
	const at = new Date(now).toISOString();
	const raws = { ...sample.raws };
	const medals: MedalEvent[] = [];
	const activity: ActivityEntry[] = [];
	const contracts = hq.contracts.map((c) => {
		const next = [...(raws[c.id] ?? [])];
		for (const [index, amount] of HOUR_OF_PLAY[c.id] ?? []) {
			if (index < hq.members.length) {
				next[index] = (next[index] ?? 0) + amount;
			}
		}
		for (let i = 0; i < next.length; i += 1) {
			next[i] ??= 0;
		}
		raws[c.id] = next;
		const built = rebuild(c, next);
		const medal = medalFor(built.progress, built.goal);
		if (medal && medal !== medalFor(c.progress, c.goal)) {
			medals.push({ contract: c.title, medal });
			activity.push({
				at,
				contract: c.title,
				id: `m-${c.id}-${medal}-${now}`,
				kind: "medal",
				medal,
			});
		}
		return built;
	});
	const first = contracts.find((c) => c.pinned) ?? contracts[0];
	const mine = HOUR_OF_PLAY[first?.id ?? ""]?.[0]?.[1];
	if (first && mine) {
		activity.push({
			amount: mine,
			at,
			contract: first.title,
			id: `p-${now}`,
			kind: "added",
			player: VIEWER,
			unit: first.unit,
		});
	}
	const members = hq.members.map((m, index) => {
		const add = HOUR_OF_POINTS.find(([i]) => i === index)?.[1] ?? 0;
		return add > 0 && !m.week.countsFrom
			? {
					...m,
					week: { ...m.week, lastPlayedAt: at, points: m.week.points + add },
				}
			: m;
	});
	const { score } = weekScore(members.map((m) => m.week.points));
	const board = sampleBoard("week", { inGuild: true, myScore: score });
	return {
		medals,
		next: {
			hq: {
				...hq,
				activity: [...activity, ...hq.activity].slice(0, 8),
				contracts,
				members,
				now: at,
				rival: hq.rival ? { ...hq.rival, ourScore: score } : null,
				standing: hq.standing
					? {
							...hq.standing,
							position: board.mine?.position ?? hq.standing.position,
							score,
						}
					: null,
			},
			raws,
		},
	};
}

/** An officer takes one of the three choices: it becomes the third contract. */
export function pick(sample: SampleHq, optionId: string): SampleHq {
	const { hq } = sample;
	const option = hq.offer?.options.find((o) => o.id === optionId);
	if (!option) {
		return sample;
	}
	const { lastWeek: _lastWeek, risk: _risk, ...picked } = option;
	const contract = buildContract(picked, [], {
		endsAt: hq.week.endsAt,
		pickedBy: VIEWER,
		slot: "weekly",
		viewer: true,
	});
	const season = hq.contracts.filter((c) => c.slot === "season");
	const weekly = hq.contracts.filter((c) => c.slot === "weekly");
	return {
		hq: {
			...hq,
			activity: [
				{
					at: hq.now,
					contract: option.title,
					id: `pick-${option.id}`,
					kind: "picked" as const,
					player: VIEWER,
				},
				...hq.activity,
			].slice(0, 8),
			contracts: [...weekly, contract, ...season],
			offer: null,
		},
		raws: { ...sample.raws, [option.id]: [] },
	};
}

/** One contract is pinned at a time: it shows first for every member. */
export function pin(
	sample: SampleHq,
	contractId: string,
	pinned: boolean
): SampleHq {
	const target = sample.hq.contracts.find((c) => c.id === contractId);
	const log: ActivityEntry[] =
		pinned && target
			? [
					{
						at: sample.hq.now,
						contract: target.title,
						id: `pin-${contractId}`,
						kind: "pinned",
						player: samplePlayer(0),
					},
				]
			: [];
	return {
		...sample,
		hq: {
			...sample.hq,
			activity: [
				...log,
				...sample.hq.activity.filter((e) => e.id !== log[0]?.id),
			].slice(0, 8),
			contracts: sample.hq.contracts.map((c) => ({
				...c,
				pinned: c.id === contractId ? pinned : false,
			})),
		},
	};
}
