// One signed XP report of a partner server (titantf/titan#1146): who it is,
// whether the report is new, and what each player gets.
//
// - the request is signed with the server's key (./keys.ts), within 5 minutes
//   of the API clock; a paused server is answered 403 (the plugin keeps the
//   report queued), a revoked or unknown one 401;
// - the report id is the idempotency key: a retry of a paid report gets the
//   stored result with `duplicate: true` and pays nothing;
// - each line is worth titan's own rates (./rules.ts), times the tier share,
//   within the player's and the server's hourly cap (UTC hour of the report,
//   so a backlog sent after an outage is not one big hour, #4090). Going over
//   the server cap pays what is left and pauses the server for staff to look
//   at it, once per hour: after a resume the other reports of that hour pay
//   what is left without a new pause (#6434);
// - players with a titan profile are paid through the reward kernel as a site
//   action (ledger reason `site:partner.xp`, ref the report), so the XP also
//   counts as season XP and raises levels; the others are `held` on the
//   report, and paid once they have an account (./held.ts).
import { DomainError } from "@hype/contracts/errors";
import {
	PARTNER_PLAYER_HOURLY_CAP,
	PARTNER_REPORT_MAX_AGE_S,
	PARTNER_SERVER_HOURLY_CAP,
	PARTNER_SIGNATURE_SKEW_S,
	PARTNER_TIER_XP_PCT,
	PARTNER_WINDOW_MAX_S,
	type PartnerReport,
	type PartnerReportResult,
	type PartnerTier,
	partnerReportSchema,
} from "@hype/contracts/partner-xp";
import {
	mongoose,
	PartnerServerModel,
	PartnerXpHourModel,
	PartnerXpReportModel,
	ProfileModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { siteCtxIn } from "../game/core/site-ctx";
import { partnerIdFromAuth, signatureValid, timestampFresh } from "./keys";
import { baseXpOf, shareOf } from "./rules";

type Session = mongoose.ClientSession;

/** Ledger reason family: written as `site:partner.xp` (@hype/contracts/ledger). */
export const PARTNER_XP_REASON = "partner.xp";
const AUTO_PAUSE_REASON = "Over the hourly XP limit (automatic)";
const HOUR_MS = 3_600_000;

export interface PartnerRequest {
	authorization: string | undefined;
	payload: string;
	signature: string | undefined;
	timestamp: string | undefined;
}

interface PartnerServerRow {
	_id: mongoose.Types.ObjectId;
	keyHash: string;
	overHour?: Date | null;
	status: string;
	tier: PartnerTier;
}

const denied = () =>
	new DomainError(401, "UNAUTHORIZED", "Invalid partner signature");
const paused = () =>
	new DomainError(403, "PARTNER_PAUSED", "Partner server is paused");
const invalid = (message: string, cause?: unknown) =>
	new DomainError(400, "INVALID_REPORT", message, undefined, { cause });

/** Cheap header check, before the body is read (no key or a stale clock). */
export function partnerHeadersUsable(
	authorization: string | undefined,
	timestamp: string | undefined,
	nowS: number
): boolean {
	return (
		partnerIdFromAuth(authorization) !== null && timestampFresh(timestamp, nowS)
	);
}

async function authenticate(
	req: PartnerRequest,
	nowS: number
): Promise<PartnerServerRow> {
	const partnerId = partnerIdFromAuth(req.authorization);
	if (!(partnerId && req.timestamp && timestampFresh(req.timestamp, nowS))) {
		throw denied();
	}
	const server = await PartnerServerModel.findById(partnerId, {
		keyHash: 1,
		status: 1,
		tier: 1,
	}).lean<PartnerServerRow>();
	const input = {
		keyHash: server?.keyHash ?? "",
		partnerId,
		payload: req.payload,
		timestamp: req.timestamp,
	};
	if (
		!server ||
		server.status === "revoked" ||
		!signatureValid(input, req.signature)
	) {
		throw denied();
	}
	if (server.status !== "active") {
		throw paused();
	}
	return server;
}

/**
 * The server as it is now, inside the payment: staff may have paused or revoked
 * it since the request was checked (#6435). The write makes a pause or a revoke
 * of the same moment wait for this report, or this report start again.
 */
async function claimActive(
	server: PartnerServerRow,
	now: Date,
	session: Session
): Promise<PartnerServerRow> {
	const active = await PartnerServerModel.findOneAndUpdate(
		{ _id: server._id, keyHash: server.keyHash, status: "active" },
		{ $set: { lastReportAt: now } },
		{
			projection: { keyHash: 1, overHour: 1, status: 1, tier: 1 },
			returnDocument: "after",
			session,
		}
	).lean<PartnerServerRow>();
	if (active) {
		return active;
	}
	const stopped = await PartnerServerModel.exists({
		_id: server._id,
		keyHash: server.keyHash,
		status: "paused",
	}).session(session);
	throw stopped ? paused() : denied();
}

function parseReport(payload: string, nowS: number): PartnerReport {
	let json: unknown;
	try {
		json = JSON.parse(payload);
	} catch (error) {
		throw invalid("Payload is not JSON", error);
	}
	const parsed = partnerReportSchema.safeParse(json);
	if (!parsed.success) {
		throw invalid("Payload does not match the report schema");
	}
	const report = parsed.data;
	if (report.at > nowS + PARTNER_SIGNATURE_SKEW_S) {
		throw invalid("Report is from the future");
	}
	if (report.at < nowS - PARTNER_REPORT_MAX_AGE_S) {
		throw invalid("Report is too old");
	}
	const window = report.at - report.from;
	if (window < 0 || window > PARTNER_WINDOW_MAX_S + 60) {
		throw invalid("Report window is out of range");
	}
	const ids = new Set(report.players.map((p) => p.steamId));
	if (ids.size !== report.players.length) {
		throw invalid("A player is listed twice");
	}
	return report;
}

const hourOf = (ms: number) => new Date(Math.floor(ms / HOUR_MS) * HOUR_MS);

async function hourTotals(
	keys: string[],
	hour: Date,
	session: Session
): Promise<Map<string, number>> {
	const rows = await PartnerXpHourModel.find(
		{ hour, key: { $in: keys } },
		{ key: 1, xp: 1 },
		{ session }
	).lean<{ key: string; xp: number }[]>();
	return new Map(rows.map((r) => [r.key, r.xp]));
}

interface Line {
	base: number;
	held: boolean;
	steamId: string;
	userId: mongoose.Types.ObjectId | null;
	xp: number;
}

/** Lines after the share and both hourly caps; `over` when the server cap cut. */
async function capLines(
	server: PartnerServerRow,
	report: PartnerReport,
	now: Date,
	session: Session
): Promise<{ hour: Date; lines: Line[]; over: boolean }> {
	const steamIds = report.players.map((p) => p.steamId);
	const profiles = await ProfileModel.find(
		{ steamId: { $in: steamIds } },
		{ steamId: 1, userId: 1 },
		{ session }
	).lean<{ steamId: string; userId: mongoose.Types.ObjectId }[]>();
	const userOf = new Map(profiles.map((p) => [p.steamId, p.userId]));
	const hour = hourOf(Math.min(report.at * 1000, now.getTime()));
	const serverKey = `p:${String(server._id)}`;
	const used = await hourTotals(
		[serverKey, ...steamIds.map((id) => `s:${id}`)],
		hour,
		session
	);
	let left = Math.max(
		0,
		PARTNER_SERVER_HOURLY_CAP[server.tier] - (used.get(serverKey) ?? 0)
	);
	let over = false;
	const lines: Line[] = [];
	for (const player of report.players) {
		const base = baseXpOf(player, report);
		const share = shareOf(base, PARTNER_TIER_XP_PCT[server.tier]);
		const room =
			PARTNER_PLAYER_HOURLY_CAP[server.tier] -
			(used.get(`s:${player.steamId}`) ?? 0);
		const wanted = Math.max(0, Math.min(share, room));
		const xp = Math.min(wanted, left);
		over ||= xp < wanted;
		left -= xp;
		const userId = userOf.get(player.steamId) ?? null;
		lines.push({ base, held: !userId, steamId: player.steamId, userId, xp });
	}
	const total = lines.reduce((sum, l) => sum + l.xp, 0);
	await PartnerXpHourModel.bulkWrite(
		[
			...lines
				.filter((l) => l.xp > 0)
				.map((l) => ({
					updateOne: {
						filter: { hour, key: `s:${l.steamId}` },
						update: { $inc: { xp: l.xp } },
						upsert: true,
					},
				})),
			// Always written: two reports of one hour conflict and retry.
			{
				updateOne: {
					filter: { hour, key: serverKey },
					update: { $inc: { xp: total } },
					upsert: true,
				},
			},
		],
		{ session }
	);
	return { hour, lines, over };
}

async function payLines(
	reportId: mongoose.Types.ObjectId,
	lines: Line[],
	now: Date,
	session: Session
): Promise<Map<string, number>> {
	const paid = new Map<string, number>();
	for (const line of lines) {
		if (!line.userId || line.xp <= 0) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, in order
		const ctx = await siteCtxIn(
			{
				ledgerRef: { id: reportId, type: "PartnerXpReport" },
				now,
				type: "site.partner.xp",
				userId: line.userId,
			},
			session
		);
		if (!ctx) {
			line.held = true;
			continue;
		}
		const summary = await ctx.rewards.grant(
			line.userId,
			[{ baseMilliXp: line.xp * 1000, kind: "xp", reason: "partner" }],
			{ reason: PARTNER_XP_REASON }
		);
		paid.set(line.steamId, summary.xp);
	}
	return paid;
}

function resultOf(
	doc: { players: { held?: boolean; steamId: string; xp?: number }[] },
	reportId: string,
	duplicate: boolean,
	paid?: Map<string, number>
): PartnerReportResult {
	return {
		duplicate,
		players: doc.players.map((p) => ({
			held: p.held === true,
			steamId: p.steamId,
			xp: paid?.get(p.steamId) ?? p.xp ?? 0,
		})),
		reportId,
	};
}

async function storedResult(
	partnerId: mongoose.Types.ObjectId,
	reportId: string
): Promise<PartnerReportResult | null> {
	const doc = await PartnerXpReportModel.findOne(
		{ partnerId, reportId },
		{ players: 1 }
	).lean<{ players: { held: boolean; steamId: string; xp: number }[] }>();
	return doc ? resultOf(doc, reportId, true) : null;
}

/** Checks and pays one report. Throws 400/401/403 `DomainError`s. */
export async function acceptPartnerReport(
	req: PartnerRequest,
	now: Date = new Date()
): Promise<PartnerReportResult> {
	const nowS = Math.floor(now.getTime() / 1000);
	const server = await authenticate(req, nowS);
	const report = parseReport(req.payload, nowS);
	const known = await storedResult(server._id, report.id);
	if (known) {
		return known;
	}
	try {
		return await withTransaction(async (session) => {
			const current = await claimActive(server, now, session);
			const { hour, lines, over } = await capLines(
				current,
				report,
				now,
				session
			);
			// Staff already looked at this hour when they resumed the server.
			const pause = over && current.overHour?.getTime() !== hour.getTime();
			const reportDocId = new mongoose.Types.ObjectId();
			const paid = await payLines(reportDocId, lines, now, session);
			const total = lines.reduce((sum, l) => sum + l.xp, 0);
			await PartnerXpReportModel.create(
				[
					{
						_id: reportDocId,
						at: new Date(report.at * 1000),
						from: new Date(report.from * 1000),
						map: report.map ?? "",
						mvm: report.mvm === true,
						partnerId: server._id,
						players: lines,
						reportId: report.id,
						tier: current.tier,
						xp: total,
					},
				],
				{ session }
			);
			const paidXp = lines
				.filter((l) => !l.held)
				.reduce((sum, l) => sum + l.xp, 0);
			await PartnerServerModel.updateOne(
				{ _id: server._id },
				{
					$inc: { reports: 1, xpPaid: paidXp },
					...(pause
						? {
								$set: {
									overHour: hour,
									pausedReason: AUTO_PAUSE_REASON,
									status: "paused",
								},
							}
						: {}),
				},
				{ session }
			);
			return resultOf({ players: lines }, report.id, false, paid);
		});
	} catch (error) {
		// The same report arrived twice at once: the other one paid it.
		const stored = isDuplicateKeyError(error)
			? await storedResult(server._id, report.id)
			: null;
		if (stored) {
			return stored;
		}
		throw error;
	}
}
