// Taking part: who may join, signing up with a wish note and likes, leaving,
// and the 24 hour confirmation.
import type {
	SantaEligibility,
	SantaEntryInput,
	SantaLikeInput,
	SantaMissing,
} from "@hype/contracts/secret-santa";
import {
	SANTA_LIKES_MAX,
	SANTA_MIN_LEVEL,
	SANTA_MIN_PLAY_HOURS,
	SANTA_WISH_MAX,
} from "@hype/contracts/secret-santa";
import {
	SecretSantaBanModel,
	SecretSantaEntryModel,
	ServerPlaytimeModel,
	StoreItemModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { isObjectIdString } from "@hype/db/lib/text";

import { cleanText } from "../../lib/sanitize";
import { SHOP_CATEGORIES } from "../commerce/constants";
import { getActiveBan } from "../core/bans";
import { calculateLevel } from "../core/level";
import type { EntryDoc, Id, LikeDoc, SantaActor } from "./common";
import { SANTA_BLOCKED_FUNCTION_RE, SantaError } from "./common";
import { requireEvent, stageOf } from "./schedule";

const BLANK_LINES_RE = /\s*\n\s*/gu;
const SPACES_RE = /[ \t]+/gu;

/** Plain text, trimmed, single line breaks, capped. */
export const cleanNote = (input: string, max: number): string =>
	cleanText(input, max * 2)
		.replace(SPACES_RE, " ")
		.replace(BLANK_LINES_RE, "\n")
		.slice(0, max)
		.trim();

/** End of the player's active Secret Santa ban, or null. */
export async function santaBanUntil(
	userId: Id,
	now: Date
): Promise<Date | null> {
	const ban = await SecretSantaBanModel.findOne(
		{ expiresAt: { $gt: now }, liftedAt: null, userId },
		{ expiresAt: 1 }
	)
		.sort({ expiresAt: -1 })
		.lean<{ expiresAt: Date }>();
	return ban?.expiresAt ?? null;
}

/** Banned from the site, or from Secret Santa (checked again at confirm). */
async function banProblems(
	actor: SantaActor,
	now: Date
): Promise<SantaMissing[]> {
	const [siteBan, until] = await Promise.all([
		getActiveBan(actor.steamId, now),
		santaBanUntil(actor.userId, now),
	]);
	const missing: SantaMissing[] = [];
	if (siteBan) {
		missing.push({ code: "BANNED" });
	}
	if (until) {
		missing.push({ code: "GRINCH_BAN", until: until.toISOString() });
	}
	return missing;
}

/**
 * Who may sign up: not banned (site or Secret Santa), level 10 and 10 hours
 * played, so a throwaway account cannot join only to receive a gift.
 */
export async function checkEligibility(
	actor: SantaActor,
	score: number,
	now: Date
): Promise<SantaEligibility> {
	const [missing, playtime] = await Promise.all([
		banProblems(actor, now),
		ServerPlaytimeModel.findOne({ steamId: actor.steamId }, { total: 1 }).lean<{
			total?: number;
		}>(),
	]);
	const level = calculateLevel(score);
	if (level < SANTA_MIN_LEVEL) {
		missing.push({ code: "LEVEL", have: level, need: SANTA_MIN_LEVEL });
	}
	const hours = Math.floor((playtime?.total ?? 0) / 3600);
	if (hours < SANTA_MIN_PLAY_HOURS) {
		missing.push({ code: "HOURS", have: hours, need: SANTA_MIN_PLAY_HOURS });
	}
	return { eligible: missing.length === 0, missing };
}

const LIKE_CATEGORIES: readonly string[] = SHOP_CATEGORIES.filter(
	(c) => c !== "Any"
);

/** Validate likes: known shop categories and existing, giftable store items. */
async function resolveLikes(input: SantaLikeInput[]): Promise<LikeDoc[]> {
	const seen = new Set<string>();
	const likes: LikeDoc[] = [];
	for (const like of input) {
		const key = `${like.kind}:${like.value}`;
		if (!seen.has(key)) {
			seen.add(key);
			likes.push({ kind: like.kind, value: like.value });
		}
	}
	if (likes.length > SANTA_LIKES_MAX) {
		throw new SantaError(
			400,
			"TOO_MANY_LIKES",
			`Pick at most ${SANTA_LIKES_MAX} kinds or items.`
		);
	}
	const itemIds = likes.filter((l) => l.kind === "item").map((l) => l.value);
	const known =
		itemIds.length > 0 && itemIds.every(isObjectIdString)
			? await StoreItemModel.find(
					{
						_id: { $in: itemIds },
						function: { $not: SANTA_BLOCKED_FUNCTION_RE },
					},
					{ _id: 1 }
				).lean()
			: [];
	const knownIds = new Set(known.map((i) => String(i._id)));
	for (const like of likes) {
		const ok =
			like.kind === "category"
				? LIKE_CATEGORIES.includes(like.value)
				: knownIds.has(like.value);
		if (!ok) {
			throw new SantaError(
				400,
				"UNKNOWN_LIKE",
				"One of the things you picked is not in the catalogue."
			);
		}
	}
	return likes;
}

/** Sign up, or change the wish note and likes, until sign-ups close. */
export async function saveEntry(
	actor: SantaActor,
	score: number,
	input: SantaEntryInput,
	now: Date
): Promise<void> {
	const event = await requireEvent(now);
	if (stageOf(event, now) !== "signup") {
		throw new SantaError(409, "SIGNUP_CLOSED", "Sign-ups are closed.");
	}
	const eligibility = await checkEligibility(actor, score, now);
	if (!eligibility.eligible) {
		throw new SantaError(
			403,
			"NOT_ELIGIBLE",
			"You cannot take part in Secret Santa yet.",
			{ missing: eligibility.missing }
		);
	}
	const fields = {
		likes: await resolveLikes(input.likes),
		wish: cleanNote(input.wish, SANTA_WISH_MAX),
	};
	const filter = { eventId: event._id, userId: actor.userId };
	try {
		await SecretSantaEntryModel.updateOne(
			filter,
			{
				$set: fields,
				$setOnInsert: { state: "joined", steamId: actor.steamId },
			},
			{ upsert: true }
		);
	} catch (error) {
		// Two first saves raced on the unique index: the entry exists now.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		await SecretSantaEntryModel.updateOne(filter, { $set: fields });
	}
}

/** Leave before sign-ups close: the entry is removed. */
export async function leaveEvent(actor: SantaActor, now: Date): Promise<void> {
	const event = await requireEvent(now);
	if (stageOf(event, now) !== "signup") {
		throw new SantaError(
			409,
			"SIGNUP_CLOSED",
			"Sign-ups are closed. You can no longer leave; if you do not confirm, you are simply not matched."
		);
	}
	await SecretSantaEntryModel.deleteOne({
		eventId: event._id,
		state: "joined",
		userId: actor.userId,
	});
}

/** "I'm in": only during the confirmation window, once. */
export async function confirmEntry(
	actor: SantaActor,
	now: Date
): Promise<void> {
	const event = await requireEvent(now);
	if (stageOf(event, now) !== "confirm") {
		throw new SantaError(
			409,
			"CONFIRM_CLOSED",
			"Confirmation is not open right now."
		);
	}
	const filter = { eventId: event._id, userId: actor.userId };
	const entry = await SecretSantaEntryModel.findOne(filter).lean<EntryDoc>();
	if (!entry) {
		throw new SantaError(
			404,
			"NOT_SIGNED_UP",
			"You did not sign up for this event."
		);
	}
	if (entry.state === "confirmed") {
		return;
	}
	const bans = await banProblems(actor, now);
	if (bans.length > 0) {
		throw new SantaError(
			403,
			"NOT_ELIGIBLE",
			"You cannot take part in Secret Santa.",
			{ missing: bans }
		);
	}
	await SecretSantaEntryModel.updateOne(
		{ ...filter, state: "joined" },
		{ $set: { confirmedAt: now, state: "confirmed" } }
	);
}
