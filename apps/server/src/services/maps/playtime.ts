// Plausibility of `maps.playtime`: a session can never be credited more map
// seconds than wall-clock time passed. The cursor per game session records
// up to when it was credited; a flush gets at most the time since then (or
// since the session started), plus a little slack for the plugin's timer.
import { GamePresenceModel, MapPlayCursorModel } from "@hype/db";
import type { ClientSession } from "mongoose";

import { DAY_MS, opts } from "./keys";

/** Seconds a flush may exceed the elapsed wall-clock time (timer jitter). */
export const PLAYTIME_SLACK_SECONDS = 15;
const CURSOR_TTL_MS = 30 * DAY_MS;

/**
 * Seconds of `requested` that fit since the session's last credited flush,
 * and moves the cursor to `at`. Runs inside the event transaction.
 */
export async function creditWindow(
	input: { at: Date; requested: number; sessionId: string },
	session: ClientSession | null
): Promise<number> {
	const cursor = await MapPlayCursorModel.findOne(
		{ sessionId: input.sessionId },
		{ creditedTo: 1 },
		opts(session)
	).lean<{ creditedTo: Date }>();
	let from = cursor?.creditedTo ?? null;
	if (!from) {
		const presence = await GamePresenceModel.findOne(
			{ sessionId: input.sessionId },
			{ startedAt: 1 },
			opts(session)
		).lean<{ startedAt: Date }>();
		from = presence?.startedAt ?? input.at;
	}
	const elapsed = Math.max(
		0,
		Math.floor((input.at.getTime() - from.getTime()) / 1000)
	);
	const allowed = Math.min(input.requested, elapsed + PLAYTIME_SLACK_SECONDS);
	// The cursor only moves forward (a late, older flush cannot reopen time).
	if (!cursor || input.at > cursor.creditedTo) {
		await MapPlayCursorModel.updateOne(
			{ sessionId: input.sessionId },
			{
				$set: {
					creditedTo: input.at,
					expiresAt: new Date(input.at.getTime() + CURSOR_TTL_MS),
				},
			},
			{ ...opts(session), upsert: true }
		);
	}
	return Math.max(0, allowed);
}

/**
 * Scale slices down so they sum to at most `allowed` (whole seconds,
 * proportional, never above the original slice).
 */
export function clampSlices<T extends { seconds: number }>(
	slices: readonly T[],
	allowed: number
): T[] {
	const total = slices.reduce((sum, s) => sum + s.seconds, 0);
	if (total <= allowed) {
		return [...slices];
	}
	const ratio = allowed / total;
	return slices
		.map((s) => ({ ...s, seconds: Math.floor(s.seconds * ratio) }))
		.filter((s) => s.seconds > 0);
}
