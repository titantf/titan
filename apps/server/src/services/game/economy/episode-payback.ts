// The bonus XP of Machine Attacks episodes that were won and not paid (#1789).
// Until 23 Dec 2026 a won episode paid only when its round had run for 25
// minutes. The server logs say who was on RED when a map asked for its next
// episode; that list comes in, and every finish on it pays the flat bonus once.
//
// The records decide first: a session that got no episode XP was not paid. One
// that did has an XP row of the bonus next to the finish that was paid. What
// they cannot settle is paid.
//
// Safe to run twice: each finish leaves one XP row (EPISODE_PAYBACK_REASON)
// with its own key, and every transaction reads that row first. Two runs at the
// same time both write the player's profile, so one of them starts over and
// then finds the row of the other. A level reached this way pays the usual
// credits and chest in the same transaction. No message, no feed post, no
// season XP and nothing for the XP races: this was not earned today.
import { careerMedalReached } from "@hype/contracts/medal-items";
import { rebirthCents, rebirthPerks } from "@hype/contracts/rebirth-perks";
import { isSteamId64 } from "@hype/contracts/tf2-shared/steam-id64";
import {
	GamePresenceModel,
	type mongoose,
	ProfileModel,
	XpEntryModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";
import { ECONOMY_XP_BASE } from "@hype/game-contract";

import { MILLI_XP, raiseCareerXp } from "../../core/career-xp";
import { calculateLevel } from "../../core/level";
import {
	SHOWN_LEVEL_FIELDS,
	type ShownLevelSource,
	shownLevel,
} from "../../core/shown-level";
import { recordXpDay } from "../../core/xp-day";
import { grantItems } from "../../inventory";
import { itemRefs, recordFound } from "../../inventory/found/record";
import { chestCounts, levelsOf, levelUpPays } from "./levelup";
import { averageCents, type ChestIds, chestItems } from "./levelup-payback";

type ObjectId = mongoose.Types.ObjectId;

/** The XP reason of an episode paid late. */
export const EPISODE_PAYBACK_REASON = "mvm.episode.payback";
const REF_TYPE = "EpisodeFinish";
const BONUS_XP = ECONOMY_XP_BASE.episodeCompleted;
const EPISODE_COUNTER = "xp:episodeCompleted";

const SECOND = 1000;
/** A session covers a finish with this much slack at both ends. */
const SESSION_SLACK_MS = 60 * SECOND;
/** The old bonus was sent with the map change, seconds after the finish. */
const PAID_BEFORE_MS = 60 * SECOND;
const PAID_AFTER_MS = 180 * SECOND;

/** One won episode of one player, from the server logs. */
export interface EpisodeFinish {
	at: Date;
	map: string;
	/** Name of the game server, only for the key and the record. */
	server: string;
	steamId: string;
}

export const finishKey = (f: EpisodeFinish): string =>
	`${f.server}:${f.map}:${f.at.toISOString()}:${f.steamId}`;

/** One episode per line: {"at","map","server","players":[SteamID64]}. */
export function parseFinishes(text: string): EpisodeFinish[] {
	const finishes = new Map<string, EpisodeFinish>();
	for (const [index, line] of text.split("\n").entries()) {
		if (!line.trim()) {
			continue;
		}
		const row = JSON.parse(line) as {
			at?: string;
			map?: string;
			players?: string[];
			server?: string;
		};
		const at = new Date(row.at ?? "");
		const { map, players, server } = row;
		if (
			Number.isNaN(at.getTime()) ||
			!(map && server && Array.isArray(players)) ||
			players.some((id) => !isSteamId64(id))
		) {
			throw new Error(`Line ${index + 1} is not a finished episode`);
		}
		for (const steamId of players) {
			const finish = { at, map, server, steamId };
			finishes.set(finishKey(finish), finish);
		}
	}
	return [...finishes.values()];
}

/** What the records say about a finish. */
export type FinishRecord = "notPaid" | "paid" | "unsettled";

async function recordOf(
	finish: EpisodeFinish,
	userId: ObjectId
): Promise<FinishRecord> {
	const at = finish.at.getTime();
	const sessions = await GamePresenceModel.find(
		{
			$or: [
				{ endedAt: null },
				{ endedAt: { $gte: new Date(at - SESSION_SLACK_MS) } },
			],
			startedAt: { $lte: new Date(at + SESSION_SLACK_MS) },
			steamId: finish.steamId,
		},
		{ credited: 1 }
	).lean<{ credited?: Record<string, number> | null }[]>();
	const gotBonus = sessions.some(
		({ credited }) => (credited?.[EPISODE_COUNTER] ?? 0) > 0
	);
	if (sessions.length > 0 && !gotBonus) {
		return "notPaid";
	}
	const row = await XpEntryModel.exists({
		createdAt: {
			$gte: new Date(at - PAID_BEFORE_MS),
			$lte: new Date(at + PAID_AFTER_MS),
		},
		delta: { $gte: BONUS_XP },
		reason: "game:xp",
		userId,
	});
	return row ? "paid" : "unsettled";
}

interface PaidFinish {
	cents: number;
	levels: number;
	medal: boolean;
	xp: number;
}

const NOTHING: PaidFinish = { cents: 0, levels: 0, medal: false, xp: 0 };

/** The usual reward of every level between `from` and `to`; `ref` is what paid the XP. */
export async function payLevels(
	user: { rebirths: number; steamId: string; userId: ObjectId },
	{
		from,
		ref,
		to,
	}: { from: number; ref: { id: string; type: string }; to: number },
	chests: ChestIds,
	session: mongoose.ClientSession
): Promise<number> {
	const { rebirths, steamId, userId } = user;
	const pays = levelUpPays(from, to, rebirthPerks(rebirths));
	let cents = 0;
	for (const pay of pays) {
		const amount = rebirthCents(pay.cents, rebirths, "levelUp");
		// biome-ignore lint/performance/noAwaitInLoops: one wallet row per level, in one transaction
		await credit(userId, "credits", amount, {
			meta: { chest: pay.chest, level: pay.level, rebirths },
			reason: "site:levelUp",
			ref,
			session,
		});
		cents += amount;
	}
	for (const { qty, rarity } of chestCounts(pays)) {
		const itemId = chests.get(rarity);
		if (!itemId) {
			throw new Error(`No item for a ${rarity} chest`);
		}
		const earned = levelsOf(pays, rarity);
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
		const ids = await grantItems({ steamId, userId }, itemId, qty, session, {
			cause: {
				activity: "level-up",
				earned,
				feed: false,
				origin: "reward",
				ref,
			},
		});
		await recordFound(
			{
				earned,
				method: "reward",
				recipients: [{ refs: itemRefs(ids, itemId), steamId, userId }],
				silent: true,
			},
			session
		);
	}
	return cents;
}

/** Pay one finish; nothing when a run paid it before. */
const payFinish = (
	finish: EpisodeFinish,
	userId: ObjectId,
	chests: ChestIds
): Promise<PaidFinish> =>
	withTransaction(async (session) => {
		const key = finishKey(finish);
		const before = await XpEntryModel.exists({
			reason: EPISODE_PAYBACK_REASON,
			refId: key,
			userId,
		}).session(session);
		if (before) {
			return NOTHING;
		}
		const profile = await ProfileModel.findOne(
			{ userId },
			{ "rebirth.count": 1 },
			{ session }
		).lean<{ rebirth?: { count?: number } }>();
		const career = await raiseCareerXp({
			late: true,
			line: {
				meta: { at: finish.at, map: finish.map, server: finish.server },
				reason: EPISODE_PAYBACK_REASON,
				ref: { id: key, type: REF_TYPE },
			},
			milliXp: BONUS_XP * MILLI_XP,
			session,
			userId,
		});
		if (!career) {
			throw new Error("the profile is gone");
		}
		await recordXpDay(finish.steamId, career.xp, "other", session);
		const cents = await payLevels(
			{
				rebirths: profile?.rebirth?.count ?? 0,
				steamId: finish.steamId,
				userId,
			},
			{
				from: career.from,
				ref: { id: key, type: REF_TYPE },
				to: career.level,
			},
			chests,
			session
		);
		return {
			cents,
			levels: career.level - career.from,
			medal: careerMedalReached(
				calculateLevel(career.score - career.xp),
				calculateLevel(career.score)
			),
			xp: career.xp,
		};
	});

export interface EpisodePaybackResult {
	/** Finishes that already have the bonus, by the records. */
	alreadyPaid: number;
	/** Level-up credits (cents): paid, or the average a run would pay. */
	cents: number;
	failed: number;
	finishes: number;
	/** Level-ups, each with its usual credits and one chest. */
	levels: number;
	/** Level-ups that also reach a career medal. */
	medals: number;
	/** Finishes of players without a profile. */
	noProfile: number;
	/** Finishes a run paid before. */
	paidBefore: number;
	players: number;
	/** Part of `finishes`: the records could not settle them. */
	unsettled: number;
	xp: number;
}

type LeftOut = Pick<
	EpisodePaybackResult,
	"alreadyPaid" | "noProfile" | "paidBefore" | "unsettled"
>;

interface Player extends ShownLevelSource {
	steamId: string;
	userId: ObjectId;
}

interface Due {
	finishes: EpisodeFinish[];
	player: Player;
}

/** Who still gets the bonus for what, and how many are left out. */
async function dueFinishes(
	finishes: readonly EpisodeFinish[]
): Promise<{ due: Due[]; leftOut: LeftOut }> {
	const profiles = await ProfileModel.find(
		{ steamId: { $in: [...new Set(finishes.map((f) => f.steamId))] } },
		{ ...SHOWN_LEVEL_FIELDS, steamId: 1, userId: 1 }
	).lean<Player[]>();
	const paidKeys = await XpEntryModel.distinct("refId", {
		reason: EPISODE_PAYBACK_REASON,
		userId: { $in: profiles.map((p) => p.userId) },
	});
	const before = new Set<unknown>(paidKeys);
	const playerOf = new Map(profiles.map((p) => [p.steamId, p]));
	const due = new Map<string, Due>();
	const leftOut: LeftOut = {
		alreadyPaid: 0,
		noProfile: 0,
		paidBefore: 0,
		unsettled: 0,
	};
	for (const finish of finishes) {
		const player = playerOf.get(finish.steamId);
		if (!player?.userId) {
			leftOut.noProfile += 1;
			continue;
		}
		if (before.has(finishKey(finish))) {
			leftOut.paidBefore += 1;
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one small read at a time keeps the load on the database small
		const record = await recordOf(finish, player.userId);
		if (record === "paid") {
			leftOut.alreadyPaid += 1;
			continue;
		}
		leftOut.unsettled += record === "unsettled" ? 1 : 0;
		const one = due.get(finish.steamId) ?? { finishes: [], player };
		one.finishes.push(finish);
		due.set(finish.steamId, one);
	}
	return { due: [...due.values()], leftOut };
}

/** What a run would do to one player's level. */
function planOf({ finishes, player }: Due) {
	const rebirths = player.rebirth?.count ?? 0;
	const before = player.score ?? 0;
	const after = before + finishes.length * BONUS_XP;
	const levels =
		shownLevel({ ...player, score: after }).level - shownLevel(player).level;
	return {
		cents: averageCents(Array.from({ length: levels }, () => ({ rebirths }))),
		levels,
		medals: careerMedalReached(calculateLevel(before), calculateLevel(after))
			? 1
			: 0,
	};
}

type Totals = Omit<EpisodePaybackResult, keyof LeftOut>;

const noTotals = (): Totals => ({
	cents: 0,
	failed: 0,
	finishes: 0,
	levels: 0,
	medals: 0,
	players: 0,
	xp: 0,
});

/** What a run would pay. */
function planAll(due: readonly Due[], count: number): Totals {
	const total = noTotals();
	for (const plan of due.map(planOf)) {
		total.cents += plan.cents;
		total.levels += plan.levels;
		total.medals += plan.medals;
	}
	return {
		...total,
		finishes: count,
		players: due.length,
		xp: count * BONUS_XP,
	};
}

/** Pays the finishes of one player and adds them to `total`. */
async function payPlayer(
	{ finishes, player }: Due,
	chests: ChestIds,
	total: Totals
): Promise<void> {
	let paidAny = false;
	for (const finish of finishes) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one small transaction at a time keeps the load on the database small
			const paid = await payFinish(finish, player.userId, chests);
			total.cents += paid.cents;
			total.finishes += paid.xp > 0 ? 1 : 0;
			total.levels += paid.levels;
			total.medals += paid.medal ? 1 : 0;
			total.xp += paid.xp;
			paidAny ||= paid.xp > 0;
		} catch (error) {
			total.failed += 1;
			console.error(
				`  one finish failed: ${error instanceof Error ? error.message : "unknown error"}`
			);
		}
	}
	total.players += paidAny ? 1 : 0;
}

/**
 * Count (`write: false`) or pay the bonus of `finishes`. A write stops before
 * the first payment when the total is above `maxXp`.
 */
export async function payEpisodeBonus({
	finishes,
	maxXp,
	write,
}: {
	finishes: readonly EpisodeFinish[];
	maxXp: number;
	write: boolean;
}): Promise<EpisodePaybackResult> {
	const { due, leftOut } = await dueFinishes(finishes);
	const plan = planAll(
		due,
		due.reduce((sum, one) => sum + one.finishes.length, 0)
	);
	if (!write) {
		return { ...leftOut, ...plan };
	}
	if (plan.xp > maxXp) {
		throw new Error(
			`The total is ${plan.xp} XP, above the limit of ${maxXp} XP: nothing was paid`
		);
	}
	const chests = await chestItems();
	const total = noTotals();
	for (const one of due) {
		// biome-ignore lint/performance/noAwaitInLoops: one player at a time keeps the load on the database small
		await payPlayer(one, chests, total);
	}
	return { ...leftOut, ...total };
}
