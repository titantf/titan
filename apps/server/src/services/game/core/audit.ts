// `GameEvent` is the audit log (ARCHITECTURE.md §9.7): compaction of old
// payloads and the admin read views.
import type { GameEvent } from "@hype/db";
import {
	GameAlertModel,
	GameEventModel,
	GameInstallModel,
	GamePresenceModel,
	GameServerModel,
	mongoose,
} from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { currentUsage } from "./budgets";
import { toServerCtx } from "./trust";

/**
 * Job `game-event-compact` (hourly): drop `payload`, `touched` and `notices`
 * of rows past their `payloadUntil` (non-value classes after 24 h). The
 * idempotency part (`installId, seq, payloadHash, status, code, result`) stays.
 */
export async function compactEvents(now = new Date()): Promise<number> {
	const res = await GameEventModel.updateMany(
		// `$gt: epoch` matches the partial index's filter, so only due rows are
		// read (a bare `$lte` does not imply it and scans game_events).
		{ payloadUntil: { $gt: new Date(0), $lte: now } },
		{
			$set: { payloadUntil: null },
			$unset: { notices: 1, payload: 1, touched: 1 },
		}
	);
	return res.modifiedCount;
}

export interface EventQuery {
	cursor?: string;
	/** Only clamped / gap-skipped / INTERNAL rows. */
	flagged?: boolean;
	limit: number;
	serverId?: string;
	status?: "applied" | "rejected" | "expired";
	steamId?: string;
	type?: string;
}

export async function listEvents(q: EventQuery) {
	const filter: Record<string, unknown> = {};
	if (q.serverId) {
		filter.serverId = new mongoose.Types.ObjectId(q.serverId);
	}
	if (q.steamId) {
		filter.steamId = q.steamId;
	}
	if (q.type) {
		filter.type = q.type;
	}
	if (q.status) {
		filter.status = q.status;
	}
	if (q.flagged) {
		filter.$or = [
			{ clamped: true },
			{ gapSkipped: true },
			{ code: "INTERNAL" },
		];
	}
	Object.assign(filter, cursorFilter(q.cursor, "_id", -1));
	const docs = await GameEventModel.find(filter)
		.sort({ _id: -1 })
		.limit(q.limit + 1)
		.lean<GameEventLean[]>();
	const page = cursorPage(docs, q.limit, (d) => ({
		id: String(d._id),
		v: String(d._id),
	}));
	return { items: page.items.map(toEventView), nextCursor: page.nextCursor };
}

type GameEventLean = GameEvent & {
	_id: mongoose.Types.ObjectId;
};

const idOrNull = (v: unknown) =>
	v === null || v === undefined ? null : String(v);

/** Admin DTO of one audit row (string ids, no `_id`). */
export function toEventView(d: GameEventLean) {
	return {
		appliedAt: d.appliedAt ?? null,
		class: d.class,
		clamped: Boolean(d.clamped),
		code: d.code ?? null,
		durationMs: d.durationMs ?? 0,
		eventId: d.eventId,
		extra: d.extra ?? null,
		gapSkipped: Boolean(d.gapSkipped),
		id: String(d._id),
		installId: d.installId,
		message: d.message ?? null,
		notices: d.notices ?? [],
		occurredAt: d.occurredAt,
		payload: d.payload ?? null,
		prevSeq: d.prevSeq ?? null,
		receivedAt: d.receivedAt,
		result: d.result ?? null,
		seq: d.seq,
		serverId: String(d.serverId),
		sessionId: d.sessionId ?? null,
		status: d.status,
		steamId: d.steamId ?? null,
		type: d.type,
		userId: idOrNull(d.userId),
		v: d.v ?? 1,
	};
}

/** Admin sync view of one server: installs, lag, errors, budgets, alerts. */
export async function serverSync(serverId: string, now = new Date()) {
	const server = await GameServerModel.findById(serverId).lean();
	if (!server) {
		return null;
	}
	const ctx = toServerCtx(server);
	const since = new Date(now.getTime() - 3_600_000);
	const [installs, statusCounts, openSessions, usage, alerts] =
		await Promise.all([
			GameInstallModel.find({ serverId: server._id }).lean(),
			GameEventModel.aggregate<{ _id: string; n: number }>([
				{ $match: { receivedAt: { $gte: since }, serverId: server._id } },
				{ $group: { _id: { $ifNull: ["$code", "$status"] }, n: { $sum: 1 } } },
			]),
			GamePresenceModel.countDocuments({ endedAt: null, serverId: server._id }),
			currentUsage(server._id, now),
			GameAlertModel.find({ resolvedAt: null, serverId: server._id })
				.sort({ createdAt: -1 })
				.limit(20)
				.lean(),
		]);
	const lastSeqs = await Promise.all(
		installs.map((i) =>
			GameEventModel.findOne({ installId: i.installId })
				.sort({ seq: -1 })
				.select("seq occurredAt receivedAt")
				.lean()
		)
	);
	return {
		alerts: alerts.map((a) => ({
			createdAt: a.createdAt,
			data: a.data ?? null,
			id: String(a._id),
			installId: a.installId ?? null,
			kind: a.kind,
			message: a.message,
			steamId: a.steamId ?? null,
		})),
		budgets: { limits: ctx.budgets, usedThisHour: usage },
		capabilities: ctx.capabilities,
		installs: installs.map((i, idx) => {
			const last = lastSeqs[idx];
			return {
				bootHistory: i.bootHistory,
				firstSeenAt: i.firstSeenAt,
				installId: i.installId,
				lagSeconds: last
					? Math.max(
							0,
							Math.round(
								(last.receivedAt.getTime() - last.occurredAt.getTime()) / 1000
							)
						)
					: null,
				lastBatchAt: i.lastBatchAt,
				lastSeq: last?.seq ?? null,
				outbox: i.outbox
					? {
							at: i.outbox.at ?? null,
							breaker: i.outbox.breaker ?? "online",
							deadLetter24h: i.outbox.deadLetter24h ?? 0,
							depth: i.outbox.depth ?? 0,
							oldestAgeS: i.outbox.oldestAgeS ?? 0,
						}
					: null,
				pluginVersion: i.pluginVersion,
				supersededAt: i.supersededAt,
			};
		}),
		lastHour: Object.fromEntries(statusCounts.map((s) => [s._id, s.n])),
		openSessions,
		suspendReason: server.suspendReason,
		suspendedAt: server.suspendedAt,
		trust: ctx.trust,
	};
}
