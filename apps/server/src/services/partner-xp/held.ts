// The partner XP kept for players without a titan account (#3925). ./report.ts
// saves such a line as `held`; once the player has an account (their first
// Steam sign-in), the job here pays it, hourly.
//
// - one transaction per player and batch: the lines stop being held in the
//   same commit that grants the XP, so each is paid once however often it runs;
// - exactly the XP that was kept: the tier share and the hourly caps were
//   applied when the report came in, and later XP boosts do not raise it;
// - only from servers that are active now: a paused server's XP waits until
//   staff resume it, a revoked server's XP is never paid;
// - a report is kept 180 days, so older XP is gone.
import {
	type mongoose,
	PartnerServerModel,
	PartnerXpReportModel,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { siteCtxIn } from "../game/core/site-ctx";
import { PARTNER_XP_REASON } from "./report";

type Id = mongoose.Types.ObjectId;

/** Reports paid in one transaction. */
const BATCH = 200;

interface HeldReport {
	_id: Id;
	partnerId: Id;
	/** Only the player's own line (positional projection). */
	players: { xp: number }[];
}

export interface HeldXpResult {
	failed: number;
	players: number;
	xp: number;
}

/** The held lines of one player, or of everybody. */
const heldLine = (steamId?: string) => ({
	held: true,
	xp: { $gt: 0 },
	...(steamId ? { steamId } : {}),
});

/** Servers whose kept XP can be paid: not paused, not revoked. */
async function activeServers(session?: mongoose.ClientSession): Promise<Id[]> {
	const rows = await PartnerServerModel.find(
		{ status: "active" },
		{ _id: 1 },
		{ session }
	).lean<{ _id: Id }[]>();
	return rows.map((row) => row._id);
}

/** Players with kept XP who have an account now. */
async function playersToPay(): Promise<{ steamId: string; userId: Id }[]> {
	const waiting = await PartnerXpReportModel.aggregate<{ _id: string }>([
		{
			$match: {
				partnerId: { $in: await activeServers() },
				players: { $elemMatch: heldLine() },
			},
		},
		{ $unwind: "$players" },
		{ $match: { "players.held": true, "players.xp": { $gt: 0 } } },
		{ $group: { _id: "$players.steamId" } },
	]);
	if (waiting.length === 0) {
		return [];
	}
	return await ProfileModel.find(
		{ steamId: { $in: waiting.map((w) => w._id) }, userId: { $ne: null } },
		{ steamId: 1, userId: 1 }
	).lean<{ steamId: string; userId: Id }[]>();
}

/** Pays one batch, oldest reports first. */
async function payBatch(
	{ steamId, userId }: { steamId: string; userId: Id },
	now: Date
): Promise<{ reports: number; xp: number }> {
	return await withTransaction(async (session) => {
		const reports = await PartnerXpReportModel.find(
			{
				partnerId: { $in: await activeServers(session) },
				players: { $elemMatch: heldLine(steamId) },
			},
			{ partnerId: 1, "players.$": 1 },
			{ session }
		)
			.sort({ createdAt: 1 })
			.limit(BATCH)
			.lean<HeldReport[]>();
		const last = reports.at(-1);
		const ctx = last
			? await siteCtxIn(
					{
						ledgerRef: { id: last._id, type: "PartnerXpReport" },
						now,
						type: "site.partner.xp",
						userId,
					},
					session
				)
			: null;
		if (!ctx) {
			return { reports: 0, xp: 0 };
		}
		await PartnerXpReportModel.updateMany(
			{ _id: { $in: reports.map((r) => r._id) } },
			{
				$set: {
					"players.$[line].held": false,
					"players.$[line].userId": userId,
				},
			},
			{
				arrayFilters: [{ "line.held": true, "line.steamId": steamId }],
				session,
			}
		);
		const byServer = new Map<string, { id: Id; xp: number }>();
		let xp = 0;
		for (const { partnerId, players } of reports) {
			const paid = players[0]?.xp ?? 0;
			const server = byServer.get(String(partnerId)) ?? {
				id: partnerId,
				xp: 0,
			};
			server.xp += paid;
			byServer.set(String(partnerId), server);
			xp += paid;
		}
		await ctx.rewards.grant(
			userId,
			[{ baseMilliXp: xp * 1000, exact: true, kind: "xp", reason: "partner" }],
			{ reason: PARTNER_XP_REASON }
		);
		await PartnerServerModel.bulkWrite(
			[...byServer.values()].map((server) => ({
				updateOne: {
					filter: { _id: server.id },
					update: { $inc: { xpPaid: server.xp } },
				},
			})),
			{ session }
		);
		return { reports: reports.length, xp };
	});
}

/** Pays the kept XP of everybody who has an account now. Safe to run again. */
export async function payHeldPartnerXp({
	now = new Date(),
	signal,
}: {
	now?: Date;
	signal?: AbortSignal;
} = {}): Promise<HeldXpResult> {
	const result: HeldXpResult = { failed: 0, players: 0, xp: 0 };
	for (const player of await playersToPay()) {
		signal?.throwIfAborted();
		try {
			let paid = 0;
			let more = true;
			while (more) {
				// biome-ignore lint/performance/noAwaitInLoops: one transaction per batch
				const { reports, xp } = await payBatch(player, now);
				paid += xp;
				more = reports === BATCH;
			}
			result.players += paid > 0 ? 1 : 0;
			result.xp += paid;
		} catch (error) {
			// One player who cannot be paid does not stop the others.
			result.failed += 1;
			logEvent(
				"error",
				{ action: "partner_xp.held_failed", userId: String(player.userId) },
				error
			);
		}
	}
	return result;
}
