// Admin XP backfill sources for moderation (#1202, ./backfill.ts): bans
// (website, in game and imported, with the live take-back rules for lifted
// ones; SourceBans bans get their issuer from its archive, other imported
// ones from the in-game ban line), decided ban appeals, and time on game servers (`admin.presence` since 21 Dec 2026,
// before that the daily playtime books). In-game kicks, mutes, gags and
// warnings are read from the staff log (./backfill-ingame.ts). Every step
// uses the live hook's ledger key (./hooks-bans.ts, ./hooks-presence.ts).
import { ADMIN_XP_SERVER_TIME_BLOCK_MIN } from "@hype/contracts/admin-xp";
import {
	BanModel,
	BanReviewModel,
	GameEventModel,
	GamePlaytimeDayModel,
	GameServerModel,
	mongoose,
} from "@hype/db";
import { ADMIN_PRESENCE_MIN_HUMANS } from "@hype/game-contract";

import {
	type BackfillCollector,
	type BackfillCtx,
	type BackfillStep,
	grantStep,
	isStaffId,
	sinceFilter,
	staffIdOf,
	takeBackStep,
} from "./backfill";
import { banLineIssuer, staffLines } from "./backfill-ingame";
import {
	isBulkLift,
	loadSourceBans,
	type SourceBan,
	sourceBanTally,
} from "./backfill-sourcebans";
import { liftTakesBack } from "./hooks-bans";
import {
	blockId,
	dayKey,
	SERVER_TIME_MAX_BLOCKS,
	serverTimeBlocks,
} from "./hooks-presence";

type ObjectId = mongoose.Types.ObjectId;

const BLOCK_SECONDS = ADMIN_XP_SERVER_TIME_BLOCK_MIN * 60;
const DAY_MS = 86_400_000;

const staffOids = (ctx: BackfillCtx) =>
	[...ctx.staff.keys()].map((id) => new mongoose.Types.ObjectId(id));

/** Game server id -> its name in the ledger (alias, else address). */
async function serverNames(): Promise<Map<string, string>> {
	const rows = await GameServerModel.find({}, { address: 1, alias: 1 }).lean<
		{ _id: ObjectId; address: string; alias?: string | null }[]
	>();
	return new Map(rows.map((r) => [String(r._id), r.alias || r.address]));
}

interface BanOrigin {
	/** The staff member who issued it in game (the event's player). */
	staffId: string | null;
	where: string | undefined;
}

/** Ban id -> the game server and issuer of an in-game ban (`admin.ban`). */
async function banOrigins(
	ctx: BackfillCtx,
	names: Map<string, string>
): Promise<Map<string, BanOrigin>> {
	const rows = await GameEventModel.find(
		{
			class: "admin",
			"result.banId": { $type: "string" },
			status: "applied",
			type: "admin.ban",
		},
		{ "result.banId": 1, serverId: 1, steamId: 1, userId: 1 }
	).lean<
		{
			result?: { banId?: string };
			serverId: ObjectId;
			steamId?: string | null;
			userId?: ObjectId | null;
		}[]
	>();
	const out = new Map<string, BanOrigin>();
	for (const row of rows) {
		if (row.result?.banId) {
			out.set(row.result.banId, {
				staffId: staffIdOf(ctx, row.userId, row.steamId),
				where: names.get(String(row.serverId)),
			});
		}
	}
	return out;
}

interface BanRow {
	_id: ObjectId;
	bannedById?: ObjectId | null;
	createdAt: Date;
	revokedAt?: Date | null;
	revokedById?: ObjectId | null;
	sbppId?: number | null;
	steamId: string;
	userId?: ObjectId | null;
}

/** "<SteamID64>|<ms>" of every case that lifted bans, at the lift time. */
async function reviewLifts(): Promise<Set<string>> {
	const rows = await BanReviewModel.find(
		{ decidedAt: { $ne: null }, outcome: "lifted" },
		{ decidedAt: 1, steamId: 1 }
	).lean<{ decidedAt: Date; steamId?: string | null }[]>();
	return new Set(
		rows.map((r) => `${r.steamId ?? ""}|${r.decidedAt.getTime()}`)
	);
}

interface BanLift {
	at: Date;
	byId: string | null;
	review: boolean;
}

/**
 * When and by whom a ban was lifted, null when it was not. A SourceBans ban
 * ignores the unsigned bulk lift of 14 Dec 2026 (#600) and otherwise also
 * counts a removal recorded in SourceBans itself.
 */
function liftOf(
	ctx: BackfillCtx,
	ban: BanRow,
	copy: SourceBan | undefined,
	issuer: string,
	lifts: ReadonlySet<string>
): BanLift | null {
	const old = copy?.lift ?? null;
	const oldById = old?.bySteamId
		? (ctx.staffBySteamId.get(old.bySteamId) ?? null)
		: null;
	if (ban.revokedAt && !isBulkLift(ban)) {
		// An in-game unban lifts the actor's own bans and leaves revokedById unset.
		const unsigned = copy ? oldById : issuer;
		return {
			at: ban.revokedAt,
			byId: ban.revokedById ? String(ban.revokedById) : unsigned,
			review:
				old?.review === true ||
				lifts.has(`${ban.steamId}|${ban.revokedAt.getTime()}`),
		};
	}
	return old && { at: old.at, byId: oldById, review: old.review };
}

/** The grant of one ban, and its take-back where the live rules have one. */
function banSteps(
	ban: Pick<BanRow, "createdAt" | "steamId" | "userId">,
	pay: { id: string; issuer: string; where: string | undefined },
	lift: BanLift | null
): BackfillStep[] {
	const { id, issuer, where } = pay;
	const steps = [
		grantStep({
			at: ban.createdAt,
			reason: `banned "${ban.steamId}"`,
			source: "ban",
			sourceId: id,
			target: { steamId: ban.steamId, userId: ban.userId ?? null },
			userId: issuer,
			where,
		}),
	];
	const reason =
		lift &&
		liftTakesBack(
			{ bannedById: issuer, createdAt: ban.createdAt, id },
			lift,
			lift.at
		);
	if (lift && reason) {
		steps.push(
			takeBackStep({ at: lift.at, reason, source: "ban", sourceId: id })
		);
	}
	return steps;
}

/** Bans only the archive has: the import never made a row for them. */
function archiveOnlySteps(
	ctx: BackfillCtx,
	bans: ReadonlyMap<number, SourceBan>,
	onSite: ReadonlySet<number>,
	lifts: ReadonlySet<string>,
	tally: ReturnType<typeof sourceBanTally>
): BackfillStep[] {
	const steps: BackfillStep[] = [];
	for (const [sbppId, copy] of bans) {
		if (onSite.has(sbppId)) {
			continue;
		}
		const issuer =
			copy.issuerSteamId && ctx.staffBySteamId.get(copy.issuerSteamId);
		if (!(issuer && copy.steamId)) {
			tally.skip(copy.issuerSteamId ? "not site staff" : "no issuer");
			continue;
		}
		const ban: BanRow = {
			_id: new mongoose.Types.ObjectId(),
			createdAt: copy.createdAt,
			steamId: copy.steamId,
		};
		steps.push(
			...tally.track(
				banSteps(
					ban,
					{ id: `sbpp:${sbppId}`, issuer, where: "SourceBans" },
					liftOf(ctx, ban, copy, issuer, lifts)
				)
			)
		);
	}
	return steps;
}

/**
 * Bans: pay the issuer; take back the ones the live lift rules would. A
 * SourceBans ban was given by whoever its archive names. Other bans without
 * a recorded issuer (legacy site) go to the staff member of the `admin.ban`
 * event, else of the in-game ban line.
 */
export const collectBans: BackfillCollector = async (ctx) => {
	const [bans, lifts, names, lines, archive] = await Promise.all([
		BanModel.find(
			{
				$or: [
					{ bannedById: { $in: staffOids(ctx) } },
					{ bannedById: null },
					{ sbppId: { $exists: true } },
				],
				...sinceFilter(ctx, "createdAt"),
			},
			{
				bannedById: 1,
				createdAt: 1,
				revokedAt: 1,
				revokedById: 1,
				sbppId: 1,
				steamId: 1,
				userId: 1,
			}
		).lean<BanRow[]>(),
		reviewLifts(),
		serverNames(),
		staffLines(ctx),
		loadSourceBans(ctx),
	]);
	const origins = await banOrigins(ctx, names);
	const lineIssuer = banLineIssuer(lines);
	const tally = sourceBanTally(archive.unreadable);
	const issuerOf = (ban: BanRow, copy: SourceBan | undefined) => {
		if (copy?.issuerSteamId) {
			return {
				issuer: ctx.staffBySteamId.get(copy.issuerSteamId) ?? null,
				where: "SourceBans",
			};
		}
		const origin = origins.get(String(ban._id));
		if (ban.bannedById) {
			return { issuer: staffIdOf(ctx, ban.bannedById), where: origin?.where };
		}
		const line = lineIssuer(ban.steamId, ban.createdAt);
		return {
			issuer: origin?.staffId ?? line?.staffId ?? null,
			where: origin?.where ?? line?.where,
		};
	};
	const steps: BackfillStep[] = [];
	const onSite = new Set<number>();
	for (const ban of bans) {
		const imported = typeof ban.sbppId === "number";
		const copy = imported ? archive.bans.get(Number(ban.sbppId)) : undefined;
		if (imported) {
			onSite.add(Number(ban.sbppId));
		}
		const { issuer, where } = issuerOf(ban, copy);
		if (!issuer) {
			if (imported) {
				tally.skip(copy?.issuerSteamId ? "not site staff" : "no issuer");
			}
			continue;
		}
		const made = banSteps(
			ban,
			{ id: String(ban._id), issuer, where },
			liftOf(ctx, ban, copy, issuer, lifts)
		);
		steps.push(...(imported ? tally.track(made) : made));
	}
	steps.push(...archiveOnlySteps(ctx, archive.bans, onSite, lifts, tally));
	ctx.lateNotes.push(tally.note);
	return steps;
};

interface CaseRow {
	_id: ObjectId;
	decidedAt: Date;
	decidedById?: ObjectId | null;
	outcome: "lifted" | "upheld";
	override?: boolean;
	playerName?: string;
	steamId?: string | null;
	userId: ObjectId;
	votes?: { voterId: ObjectId }[];
}

/** Decided appeals: each voter, and root when root decided it. */
export const collectAppeals: BackfillCollector = async (ctx) => {
	const cases = await BanReviewModel.find(
		{
			decidedAt: { $ne: null },
			outcome: { $in: ["lifted", "upheld"] },
			ticketNumber: { $ne: null },
			...sinceFilter(ctx, "decidedAt"),
		},
		{
			decidedAt: 1,
			decidedById: 1,
			outcome: 1,
			override: 1,
			playerName: 1,
			steamId: 1,
			userId: 1,
			"votes.voterId": 1,
		}
	).lean<CaseRow[]>();
	return cases.flatMap((c) => {
		const ids = new Set(
			[
				...(c.votes ?? []).map((v) => v.voterId),
				c.override ? c.decidedById : null,
			].flatMap((id) => (id ? [String(id)] : []))
		);
		return [...ids]
			.filter((id) => isStaffId(ctx, id))
			.map((id) =>
				grantStep({
					at: c.decidedAt,
					reason: `decided the ban appeal of ${c.playerName || "a player"} (${c.outcome})`,
					source: "appeal",
					sourceId: `${String(c._id)}:${id}`,
					target: { steamId: c.steamId ?? null, userId: c.userId },
					userId: id,
				})
			);
	});
};

interface PresenceRow {
	active?: { seconds?: number; steamId?: string }[];
	occurredAt: Date;
	serverId: ObjectId;
}

/**
 * Time on game servers (`admin.presence`): per staff member and UTC day, a
 * `server_time` block each time their counted seconds pass another 30
 * minutes, at the report that completed it, up to the daily cap.
 */
export const collectServerTime: BackfillCollector = async (ctx) => {
	const names = await serverNames();
	const cursor = GameEventModel.aggregate<PresenceRow>([
		{
			$match: {
				class: "admin",
				"extra.active.0": { $exists: true },
				"extra.humans": { $gte: ADMIN_PRESENCE_MIN_HUMANS },
				status: "applied",
				type: "admin.presence",
				...sinceFilter(ctx, "occurredAt"),
			},
		},
		{ $project: { active: "$extra.active", occurredAt: 1, serverId: 1 } },
		{ $sort: { occurredAt: 1 } },
	])
		.allowDiskUse(true)
		.cursor();
	const days = new Map<string, { blocks: number; seconds: number }>();
	const steps: BackfillStep[] = [];
	for await (const row of cursor) {
		for (const entry of row.active ?? []) {
			const userId = entry.steamId && ctx.staffBySteamId.get(entry.steamId);
			if (!userId) {
				continue;
			}
			const key = `${userId}|${dayKey(row.occurredAt)}`;
			const day = days.get(key) ?? { blocks: 0, seconds: 0 };
			days.set(key, day);
			day.seconds += entry.seconds ?? 0;
			while (
				day.blocks < SERVER_TIME_MAX_BLOCKS &&
				day.seconds >= (day.blocks + 1) * BLOCK_SECONDS
			) {
				day.blocks += 1;
				steps.push(
					grantStep({
						at: row.occurredAt,
						reason: `${ADMIN_XP_SERVER_TIME_BLOCK_MIN} minutes active on game servers (${dayKey(row.occurredAt)}, block ${day.blocks})`,
						source: "server_time",
						sourceId: blockId(userId, row.occurredAt, day.blocks),
						userId,
						where: names.get(String(row.serverId)) ?? "a game server",
					})
				);
			}
		}
	}
	steps.push(...(await playtimeDaySteps(ctx, days)));
	return steps;
};

/**
 * Days before `admin.presence` (or with less of it): the daily playtime
 * books (`GamePlaytimeDay`, kept 40 days) of staff, time in game minus the
 * time flagged AFK, pay the blocks presence did not, at the end of the day.
 * Same block keys as the live hook, so a block is never paid twice.
 */
async function playtimeDaySteps(
	ctx: BackfillCtx,
	paid: Map<string, { blocks: number }>
): Promise<BackfillStep[]> {
	const rows = await GamePlaytimeDayModel.find(
		{
			steamId: { $in: [...ctx.staffBySteamId.keys()] },
			...(ctx.since ? { day: { $gte: dayKey(ctx.since) } } : {}),
		},
		{ afk: 1, day: 1, steamId: 1, total: 1 }
	).lean<{ afk?: number; day: string; steamId: string; total?: number }[]>();
	const steps: BackfillStep[] = [];
	for (const row of rows) {
		const userId = ctx.staffBySteamId.get(row.steamId);
		const start = new Date(`${row.day}T00:00:00Z`);
		if (!userId || Number.isNaN(start.getTime())) {
			continue;
		}
		const at = new Date(
			Math.min(start.getTime() + DAY_MS - 1, ctx.now.getTime())
		);
		const active = Math.max(0, (row.total ?? 0) - (row.afk ?? 0));
		const blocks = serverTimeBlocks(active);
		const from = (paid.get(`${userId}|${row.day}`)?.blocks ?? 0) + 1;
		for (let n = from; n <= blocks; n += 1) {
			steps.push(
				grantStep({
					at,
					reason: `${ADMIN_XP_SERVER_TIME_BLOCK_MIN} minutes in game (${row.day}, block ${n}, daily playtime)`,
					source: "server_time",
					sourceId: blockId(userId, start, n),
					userId,
					where: "game servers",
				})
			);
		}
	}
	return steps;
}

export const MODERATION_COLLECTORS: readonly BackfillCollector[] = [
	collectBans,
	collectAppeals,
	collectServerTime,
];
