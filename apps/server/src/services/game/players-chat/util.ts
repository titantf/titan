// Small helpers shared by the players-chat game services.
import { GamePlayerSocialModel } from "@hype/db";
import { cutText } from "@hype/game-contract";

import type { ClientSession, ObjectId } from "../core/types";

export const DAY_MS = 86_400_000;

/** UTC day `YYYY-MM-DD`. */
export const utcDay = (d: Date): string => d.toISOString().slice(0, 10);

/** UTC day `n` days before `d`. */
export const daysBefore = (d: Date, n: number): string =>
	utcDay(new Date(d.getTime() - n * DAY_MS));

/** Start (00:00 UTC) of a `YYYY-MM-DD` day. */
export const dayStart = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/** Days a `GamePlaytimeDay` bucket is kept. */
const BUCKET_TTL_DAYS = 40;

/** When the bucket of a `YYYY-MM-DD` day expires. */
export const bucketExpiresAt = (day: string): Date =>
	new Date(dayStart(day).getTime() + BUCKET_TTL_DAYS * DAY_MS);

/** Hours with one decimal, rounded down (never shows a tier as reached too early). */
export const hoursOf = (seconds: number): number =>
	Math.floor(Math.max(0, seconds) / 360) / 10;

/** Make sure the player's GamePlayerSocial document exists (inside the event transaction). */
export async function ensureSocial(
	steamId: string,
	userId: ObjectId | null,
	session: ClientSession
): Promise<void> {
	await GamePlayerSocialModel.updateOne(
		{ steamId },
		{ $setOnInsert: { steamId, userId } },
		{ session, upsert: true }
	);
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: strips control bytes on purpose
const CONTROL_RE = /[\u0000-\u001F\u007F]/g;
const COLOR_TAG_RE = /\{[^{}]{0,32}\}/g;

/**
 * Text that will be printed in game: `{color}` markup and control bytes
 * (SayText2 colour escapes \x01-\x08) removed (§9.6). The plugin still runs
 * TitanAPI_SanitizeRemoteText and prints it as "%s".
 */
export const stripGameMarkup = (text: string, max = 255): string =>
	cutText(text.replace(COLOR_TAG_RE, "").replace(CONTROL_RE, "").trim(), max);
