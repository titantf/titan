// Sample guild contracts. Goals, caps and minimums come from @hype/contracts/guilds-rules, so
// the sample shows the real maths; only the names and amounts are made up.

import {
	capFor,
	contractProgress,
	countedPart,
	MEDALS,
	minimumFor,
	qualifies,
	scaledGoal,
} from "@hype/contracts/guilds-rules";
import type {
	ContractMetric,
	ContractOption,
	ContractReward,
	ContractTerms,
	GuildContract,
	HqPlayer,
	Medal,
} from "../types";
import { samplePlayer } from "./sample-guilds";

/** What each medal adds, for a standard weekly contract. */
const WEEKLY: Record<Medal, ContractReward> = {
	bronze: { battlepassXp: 100, credits: 500, guildXp: 200 },
	gold: { battlepassXp: 300, credits: 1500, guildXp: 500 },
	silver: { battlepassXp: 200, credits: 1000, guildXp: 300 },
};

const scaled = (factor: number): Record<Medal, ContractReward> => {
	const out = {} as Record<Medal, ContractReward>;
	for (const medal of MEDALS) {
		const r = WEEKLY[medal];
		out[medal] = {
			battlepassXp: Math.round((r.battlepassXp * factor) / 50) * 50,
			credits: Math.round((r.credits * factor) / 100) * 100,
			guildXp: Math.round((r.guildXp * factor) / 50) * 50,
		};
	}
	return out;
};

interface Template {
	factor: number;
	id: string;
	metric: ContractMetric;
	perPlayer: number;
	title: string;
	unit: string;
}

const TEMPLATES = {
	damage: {
		factor: 1,
		id: "heavy-hitters",
		metric: "damage",
		perPlayer: 200_000,
		title: "Heavy Hitters",
		unit: "damage",
	},
	dodgeball: {
		factor: 1.5,
		id: "dodge-this",
		metric: "dodgeball",
		perPlayer: 16,
		title: "Dodge This",
		unit: "dodgeball rounds won",
	},
	hours: {
		factor: 1,
		id: "squad-hours",
		metric: "hours-together",
		perPlayer: 4,
		title: "Squad Hours",
		unit: "hours with a guild mate",
	},
	payload: {
		factor: 0.8,
		id: "long-haul",
		metric: "payload",
		perPlayer: 3000,
		title: "Long Haul",
		unit: "cart units pushed",
	},
	season: {
		factor: 8,
		id: "winter-offensive",
		metric: "rounds-played",
		perPlayer: 800,
		title: "Winter Offensive",
		unit: "rounds played",
	},
	wins: {
		factor: 1,
		id: "hold-the-line",
		metric: "rounds-won",
		perPlayer: 20,
		title: "Hold the Line",
		unit: "rounds won",
	},
} satisfies Record<string, Template>;

export type TemplateKey = keyof typeof TEMPLATES;

export function terms(key: TemplateKey, members: number): ContractTerms {
	const t: Template = TEMPLATES[key];
	const goal = scaledGoal(t.perPlayer, members);
	return {
		cap: capFor(goal),
		goal,
		id: t.id,
		metric: t.metric,
		minimum: minimumFor(goal),
		rewards: scaled(t.factor),
		title: t.title,
		unit: t.unit,
	};
}

/** The three choices of the week, with what the guild did last week. */
export function sampleOptions(
	members: number,
	fresh: boolean
): ContractOption[] {
	const option = (
		key: TemplateKey,
		risk: ContractOption["risk"],
		lastShare: number
	): ContractOption => {
		const t = terms(key, members);
		return {
			...t,
			lastWeek: fresh ? null : Math.round(t.goal * lastShare),
			risk,
		};
	};
	return [
		option("payload", "safe", 1.16),
		option("hours", "standard", 0.68),
		option("dodgeball", "hard", 0.38),
	];
}

/**
 * A contract from what each member did (`raws`, by player index). Everything
 * on the card is computed here the way the server would.
 */
export function buildContract(
	t: ContractTerms,
	raws: readonly number[],
	extra: {
		endsAt: string;
		pickedBy?: HqPlayer | null;
		pinned?: boolean;
		slot: GuildContract["slot"];
		/** False for a visitor: no "your share". */
		viewer: boolean;
	}
): GuildContract {
	const counted = raws.map((raw) => countedPart(raw, t.goal));
	const top = counted
		.map((amount, index) => ({ amount, index }))
		.filter((c) => c.amount > 0)
		.sort((a, b) => b.amount - a.amount || a.index - b.index)
		.slice(0, 3)
		.map((c) => ({ amount: c.amount, player: samplePlayer(c.index) }));
	return {
		...t,
		contributors: counted.filter((c) => c > 0).length,
		endsAt: extra.endsAt,
		mine: extra.viewer
			? { counted: counted[0] ?? 0, raw: Math.floor(raws[0] ?? 0) }
			: null,
		pickedBy: extra.pickedBy ?? null,
		pinned: extra.pinned ?? false,
		progress: contractProgress(raws, t.goal),
		qualified: counted.filter((c) => qualifies(c, t.goal)).length,
		slot: extra.slot,
		top,
	};
}

/** What each sample member did, by player index (0: the viewer). */
export const SAMPLE_RAWS: Record<string, number[]> = {
	"heavy-hitters": [
		96_400, 310_000, 255_000, 201_500, 148_000, 99_000, 81_000, 52_100, 30_000,
		17_000,
	],
	"hold-the-line": [22, 74, 41, 33, 18, 12, 9, 7, 5, 4, 3],
	"squad-hours": [5, 14, 11, 9, 8, 7, 6, 4, 3, 2, 1],
	"winter-offensive": [
		310, 720, 640, 560, 480, 410, 350, 290, 240, 180, 130, 90, 60,
	],
};

/** The week one contract reaches gold: fifteen members put work in. */
export const GOLD_RAWS = [
	48, 96, 71, 64, 40, 26, 20, 15, 11, 9, 7, 30, 28, 22, 16,
];
