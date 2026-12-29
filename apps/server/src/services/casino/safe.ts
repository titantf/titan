// Break the Safe game logic (legacy try_key.php, increment_breakthesafe.php,
// safe_report.php). Read models live in safe-reads.ts.
import { createHash } from "node:crypto";

import {
	ProfileModel,
	SAFE_RULES,
	type Safe,
	SafeAttemptModel,
	SafeModel,
} from "@hype/db";
import { randomHex, randomInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { applyDeltas, credit, InsufficientFunds } from "@hype/db/lib/wallet";

import { discordText } from "../discord-feeds/text";
import {
	ACTIVITY_TYPES,
	announce,
	nextRoundNumber,
	nextSequence,
	ordinal,
	recordActivity,
	recordDailyReport,
	siteUrl,
} from "./common";
import { CasinoError, isDuplicateKey } from "./errors";
import { bonusOf, safeLoot } from "./safe-bonus";
import type { ObjectId, Session } from "./types";

export type SafeDoc = Safe & { _id: ObjectId };

/** sha256(`${serverSeed}-${publicSeed}-${round}-${code}`) — legacy formula, code NOT padded. */
export const safeHash = (
	serverSeed: string,
	publicSeed: string,
	round: number,
	code: number
): string =>
	createHash("sha256")
		.update(`${serverSeed}-${publicSeed}-${round}-${code}`)
		.digest("hex");

/** Five 2-digit numbers 01..99 concatenated (crypto RNG instead of rand()). */
export function generatePublicSeed(): string {
	let seed = "";
	for (let i = 0; i < 5; i += 1) {
		seed += String(randomInt(1, 100)).padStart(2, "0");
	}
	return seed;
}

/** Spawn a new safe (inside the caller's transaction). */
export async function spawnSafe(session: Session): Promise<SafeDoc> {
	const number = await nextRoundNumber("seq:safe", session);
	const serverSeed = randomHex(16);
	const publicSeed = generatePublicSeed();
	const code = randomInt(0, SAFE_RULES.codeSpace);
	const [doc] = await SafeModel.create(
		[
			{
				code,
				hash: safeHash(serverSeed, publicSeed, number, code),
				number,
				pot: SAFE_RULES.basePot,
				publicSeed,
				serverSeed,
				startedAt: new Date(),
				status: "active",
			},
		],
		{ session }
	);
	if (!doc) {
		throw new Error("spawnSafe: insert failed");
	}
	await recordActivity(
		{
			payload: { number },
			refId: doc._id,
			refType: "Safe",
			type: ACTIVITY_TYPES.safeSpawned,
		},
		session
	);
	return doc.toObject() as SafeDoc;
}

/** The active safe; spawns the first one if none exists (idempotent under the unique index). */
export async function ensureActiveSafe(): Promise<SafeDoc> {
	const existing = await SafeModel.findOne({
		status: "active",
	}).lean<SafeDoc>();
	if (existing) {
		return existing;
	}
	try {
		return await withTransaction((session) => spawnSafe(session));
	} catch (error) {
		if (isDuplicateKey(error)) {
			const again = await SafeModel.findOne({
				status: "active",
			}).lean<SafeDoc>();
			if (again) {
				return again;
			}
		}
		throw error;
	}
}

/** Explode a safe (pot reached the cap) and spawn the next one. */
export async function explodeSafe(safeId: ObjectId, session: Session) {
	const exploded = await SafeModel.findOneAndUpdate(
		{ _id: safeId, status: "active" },
		{ $set: { endedAt: new Date(), status: "exploded" } },
		{ returnDocument: "after", session }
	).lean<SafeDoc>();
	if (!exploded) {
		return null;
	}
	await recordActivity(
		{
			payload: { number: exploded.number, pot: exploded.pot },
			refId: exploded._id,
			refType: "Safe",
			type: ACTIVITY_TYPES.safeExploded,
		},
		session
	);
	const next = await spawnSafe(session);
	return { exploded, next };
}

export function announceExplosion(exploded: SafeDoc, next: SafeDoc) {
	announce({
		color: 0xde_1f_56,
		description:
			"The safe could not be unlocked in time by anyone. It has been blown into pieces. Maybe we could retrieve the loot next time.",
		title: `Safe #${exploded.number} Exploded`,
		url: siteUrl("/arcade/breakthesafe"),
	});
	announce({
		color: 0x1f_de_a7,
		description:
			"A new safe has spawned. Earn lucky coins by playing on the servers and attempt as many number codes as you can to unlock the safe and retrieve the loot before it explodes!",
		title: `Safe #${next.number} Spawned`,
		url: siteUrl("/arcade/breakthesafe"),
	});
}

export type TryCodeResult =
	| { result: "failed"; pot: number; exploded: boolean; luckycoins: number }
	| {
			result: "unlocked";
			pot: number;
			safeNumber: number;
			luckycoins: number;
			message: string;
	  };

export interface Actor {
	id: string;
	steamId?: string | null;
}

/** Debit 5 coins, record the attempt (unique per safe+code), bump bts_tried. */
export async function chargeAttempt(
	user: Actor,
	safe: SafeDoc,
	code: number,
	session: Session
): Promise<number> {
	let balances: Awaited<ReturnType<typeof applyDeltas>>;
	try {
		balances = await applyDeltas(
			user.id,
			{ luckycoins: -SAFE_RULES.attemptCost },
			{
				reason: "casino.safe.attempt",
				ref: { id: safe._id, type: "Safe" },
				session,
			}
		);
	} catch (error) {
		if (error instanceof InsufficientFunds) {
			throw CasinoError.wrap(
				error,
				400,
				"INSUFFICIENT",
				"You need 5 lucky coins to attempt a code."
			);
		}
		throw error;
	}
	try {
		await SafeAttemptModel.create(
			[{ code, safeId: safe._id, steamId: user.steamId, userId: user.id }],
			{ session }
		);
	} catch (error) {
		if (isDuplicateKey(error)) {
			throw CasinoError.wrap(
				error,
				409,
				"CODE_TRIED",
				"This code has already been tried on this safe."
			);
		}
		throw error;
	}
	await nextSequence("bts_tried", session);
	return balances.luckycoins;
}

const MAX_NAME = 100;

/** The Discord line about a cracked safe. The name shows as it is written. */
export const unlockedText = (
	name: string,
	won: Pick<SafeDoc, "bonus" | "number" | "pot">
): string =>
	`${discordText(name, MAX_NAME)} has unlocked the ${ordinal(won.number)} safe containing ${safeLoot(won)}!`;

/**
 * Correct code: close the safe (status CAS → single winner), pay the pot and
 * the bonus staff put on it, spawn the next. The bonus is read from the closed
 * safe, so one set a moment before is paid as well (./safe-bonus.ts).
 */
export async function unlockSafe(user: Actor, safe: SafeDoc, session: Session) {
	const won = await SafeModel.findOneAndUpdate(
		{ _id: safe._id, status: "active" },
		{
			$inc: { attemptCount: 1 },
			$set: {
				endedAt: new Date(),
				status: "unlocked",
				winnerId: user.id,
				winnerSteamId: user.steamId ?? undefined,
			},
		},
		{ returnDocument: "after", session }
	).lean<SafeDoc>();
	if (!won) {
		throw new CasinoError(409, "SAFE_CHANGED", "This safe already ended.");
	}
	await credit(user.id, "credits", won.pot, {
		meta: { safe: won.number },
		reason: "casino.safe.unlocked",
		ref: { id: won._id, type: "Safe" },
		session,
	});
	const bonus = bonusOf(won);
	if (bonus > 0) {
		await credit(user.id, "credits", bonus, {
			meta: { safe: won.number },
			reason: "casino.safe.bonus",
			ref: { id: won._id, type: "Safe" },
			session,
		});
	}
	await recordActivity(
		{
			actorId: user.id,
			payload: { bonus, number: won.number, pot: won.pot },
			refId: won._id,
			refType: "Safe",
			type: ACTIVITY_TYPES.safeUnlocked,
		},
		session
	);
	await spawnSafe(session);
	const profile = await ProfileModel.findOne(
		{ userId: user.id },
		{ name: 1 },
		{ session }
	).lean();
	const name = profile?.name ?? "Someone";
	return {
		announce: () =>
			announce({
				color: 0x1f_de_a7,
				description: unlockedText(name, won),
				title: `Safe #${won.number} Unlocked`,
				url: siteUrl("/arcade/breakthesafe"),
			}),
		won,
	};
}

/** Wrong code: pot += $3; legacy explodes when pot_before + $5 >= $50,000. */
async function failAttempt(safe: SafeDoc, session: Session) {
	const updated = await SafeModel.findOneAndUpdate(
		{ _id: safe._id, status: "active" },
		{ $inc: { attemptCount: 1, pot: SAFE_RULES.failIncrement } },
		{ returnDocument: "after", session }
	).lean<SafeDoc>();
	if (!updated) {
		throw new CasinoError(409, "SAFE_CHANGED", "This safe already ended.");
	}
	if (safe.pot + SAFE_RULES.failExplodeMargin < SAFE_RULES.explodeAt) {
		return { announce: null, exploded: false, pot: updated.pot };
	}
	const boom = await explodeSafe(safe._id, session);
	return {
		announce: boom ? () => announceExplosion(boom.exploded, boom.next) : null,
		exploded: Boolean(boom),
		pot: updated.pot,
	};
}

/**
 * Spend 5 lucky coins to try a 4-digit code on the active safe.
 * Atomic: coin debit, attempt row (unique per safe+code), pot change and the
 * win (status guard `active` → only one winner) commit together. Discord
 * announcements are sent only after the commit.
 */
export async function tryCode(
	user: Actor,
	code: number,
	expectedSafeId?: string
): Promise<TryCodeResult> {
	if (!Number.isInteger(code) || code < 0 || code >= SAFE_RULES.codeSpace) {
		throw new CasinoError(400, "INVALID_CODE", "Codes are 0000-9999.");
	}
	await ensureActiveSafe();
	const { after, result } = await withTransaction(async (session) => {
		const safe = await SafeModel.findOne({ status: "active" })
			.select("+code")
			.session(session)
			.lean<SafeDoc>();
		if (!safe) {
			throw new CasinoError(409, "NO_ACTIVE_SAFE", "No active safe.");
		}
		if (expectedSafeId && String(safe._id) !== expectedSafeId) {
			throw new CasinoError(
				409,
				"SAFE_CHANGED",
				"This safe has already ended. A new safe has spawned."
			);
		}
		const luckycoins = await chargeAttempt(user, safe, code, session);
		if (code === safe.code) {
			const { won, announce: post } = await unlockSafe(user, safe, session);
			return {
				after: post,
				result: {
					luckycoins,
					message: `You have unlocked the ${ordinal(won.number)} safe. You earned ${safeLoot(won)}`,
					pot: won.pot,
					result: "unlocked" as const,
					safeNumber: won.number,
				},
			};
		}
		const failed = await failAttempt(safe, session);
		return {
			after: failed.announce,
			result: {
				exploded: failed.exploded,
				luckycoins,
				pot: failed.pot,
				result: "failed" as const,
			},
		};
	});
	after?.();
	return result;
}

/** Cron tick (increment_breakthesafe.php): pot += rand($50, $100); explode at $50,000. */
export async function tickSafe(): Promise<{
	pot: number;
	exploded: boolean;
} | null> {
	await ensureActiveSafe();
	let after: (() => void) | null = null;
	const result = await withTransaction(async (session) => {
		after = null;
		const safe = await SafeModel.findOne({ status: "active" })
			.session(session)
			.lean<SafeDoc>();
		if (!safe) {
			return null;
		}
		const increment =
			randomInt(SAFE_RULES.tickMin / 100, SAFE_RULES.tickMax / 100 + 1) * 100;
		await SafeModel.updateOne(
			{ _id: safe._id, status: "active" },
			{ $inc: { pot: increment } },
			{ session }
		);
		if (safe.pot + increment >= SAFE_RULES.explodeAt) {
			const boom = await explodeSafe(safe._id, session);
			if (boom) {
				after = () => announceExplosion(boom.exploded, boom.next);
				return { exploded: true, pot: safe.pot + increment };
			}
		}
		return { exploded: false, pot: safe.pot + increment };
	});
	(after as (() => void) | null)?.();
	return result;
}

/** safe_report.php: activity post + Discord status of the active safe, once per UTC day. */
export async function safeReport(now = new Date()) {
	const safe = await ensureActiveSafe();
	const key = await recordDailyReport(now, {
		payload: {
			attempts: safe.attemptCount,
			bonus: bonusOf(safe),
			number: safe.number,
			pot: safe.pot,
		},
		refId: safe._id,
		refType: "Safe",
		type: ACTIVITY_TYPES.safeReport,
	});
	const embed = {
		color: 0x4b_de_ff,
		description: `The ${ordinal(safe.number)} safe currently has ${safeLoot(safe)} with a total of ${safe.attemptCount.toLocaleString("en-US")} unlock attempts.`,
		title: "Safe Report",
		url: siteUrl("/arcade/breakthesafe"),
	};
	announce(embed, key);
	return safe;
}
