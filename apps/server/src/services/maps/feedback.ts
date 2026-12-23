// Written map feedback (#421): what players send with `!feedback <text>` in
// game (`maps.feedback`), stored with the map, the server and the player, and
// read by staff on the map's page (GET /api/servers/admin/maps/feedback).
import type { MapFeedbackRow } from "@hype/contracts/maps-admin";
import type { CursorPage } from "@hype/contracts/pagination";
import { MapFeedbackModel } from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import {
	MAP_FEEDBACK_GAP_SECONDS,
	MAP_FEEDBACK_PER_DAY,
	type MapFeedbackOutcome,
} from "@hype/game-contract";
import type { ClientSession, Types } from "mongoose";

import { loadProfileCards } from "../core/user-cards";
import { playerCard } from "./detail-people";
import { DAY_MS, mapKey, opts } from "./keys";

/**
 * Seconds until a player may send again (0: now). `sent` is when they sent
 * their messages of the last day, newest first.
 */
export function feedbackWait(sent: readonly Date[], now: Date): number {
	const left = (at: Date | undefined, ms: number) =>
		at ? at.getTime() + ms - now.getTime() : 0;
	const wait = Math.max(
		left(sent[0], MAP_FEEDBACK_GAP_SECONDS * 1000),
		left(sent[MAP_FEEDBACK_PER_DAY - 1], DAY_MS)
	);
	return Math.max(0, Math.ceil(wait / 1000));
}

/** Store one message, unless the player sent too many (nothing is stored then). */
export async function storeFeedback(
	input: {
		at: Date;
		map: string;
		server: string;
		steamId: string;
		text: string;
		userId?: Types.ObjectId | null;
	},
	session: ClientSession | null = null
): Promise<{ outcome: MapFeedbackOutcome; waitSeconds: number }> {
	const recent = await MapFeedbackModel.find(
		{
			at: { $gt: new Date(input.at.getTime() - DAY_MS) },
			steamId: input.steamId,
		},
		{ at: 1 },
		opts(session)
	)
		.sort({ at: -1 })
		.limit(MAP_FEEDBACK_PER_DAY)
		.lean<{ at: Date }[]>();
	const waitSeconds = feedbackWait(
		recent.map((row) => row.at),
		input.at
	);
	if (waitSeconds > 0) {
		return { outcome: "wait", waitSeconds };
	}
	await MapFeedbackModel.create(
		[
			{
				at: input.at,
				mapName: mapKey(input.map),
				server: input.server,
				steamId: input.steamId,
				text: input.text,
				userId: input.userId ?? null,
			},
		],
		opts(session)
	);
	return { outcome: "stored", waitSeconds: 0 };
}

/** A map's feedback for staff, newest first. */
export async function listFeedback(query: {
	cursor?: string;
	limit: number;
	map: string;
}): Promise<CursorPage<MapFeedbackRow>> {
	const docs = await MapFeedbackModel.find({
		mapName: mapKey(query.map),
		...cursorFilter(query.cursor, "at", -1),
	})
		.sort({ at: -1, _id: -1 })
		.limit(query.limit + 1)
		.lean();
	const page = cursorPage(docs, query.limit, (doc) => ({
		id: doc._id,
		v: doc.at,
	}));
	const cards = await loadProfileCards(
		page.items.map((doc) => doc.steamId),
		{ by: "steamId" }
	);
	return {
		items: page.items.map((doc) => ({
			at: doc.at.toISOString(),
			id: String(doc._id),
			player: playerCard(doc.steamId, cards),
			server: doc.server,
			text: doc.text,
		})),
		nextCursor: page.nextCursor,
	};
}
