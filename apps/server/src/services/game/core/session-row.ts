// The `game_presences` row of the session an event names, read in the event's
// transaction. `counters.delta` reads it for its credit window, and the XP
// boosts of the same report ask for it again (#4610): they get the row that
// was read, because nothing in that event changes the fields they use.
import { GamePresenceModel } from "@hype/db";

import type { EventCtx } from "./registry";

export interface SessionRow {
	_id: unknown;
	/** Play time of the sessions before it without a longer break (#319). */
	carriedSeconds?: number | null;
	credited?: Record<string, number> | null;
	creditedTo?: number | null;
	startedAt: Date;
}

/** By the context of one run of the transaction: a new run reads it again. */
const found = new WeakMap<EventCtx, SessionRow>();

async function read(ctx: EventCtx): Promise<SessionRow | null> {
	if (!ctx.sessionId) {
		return null;
	}
	return await GamePresenceModel.findOne(
		{ installId: ctx.install.installId, sessionId: ctx.sessionId },
		{ carriedSeconds: 1, credited: 1, creditedTo: 1, startedAt: 1 },
		{ session: ctx.session }
	).lean<SessionRow>();
}

/** Read the session of the event, and keep it for the rest of the event. */
export async function loadSessionRow(
	ctx: EventCtx
): Promise<SessionRow | null> {
	const row = await read(ctx);
	if (row) {
		found.set(ctx, row);
	}
	return row;
}

/** The session of the event: the row that was kept, else read now. */
export const sessionRowOf = async (ctx: EventCtx): Promise<SessionRow | null> =>
	found.get(ctx) ?? (await read(ctx));
