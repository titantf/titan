// Admin XP backfill (#1202): rebuild staff XP from past moderation and admin
// work with the live rules (./rules.ts), so staff do not all start at 0.
//
// - Every source the live hooks count is read back from what the database
//   still holds (./backfill-moderation.ts, ./backfill-site.ts) and turned
//   into ledger steps: grants, and take-backs where the live rules would
//   have taken the XP back (a ban lifted on appeal, an unmute within the
//   hour, a restored removal, a reversed report approval).
// - The steps run oldest first through the live ledger (./ledger.ts) with
//   `backfill: true`, so the daily caps, the diminishing returns and the
//   same-target rule cut them as they would have live. No notification and
//   no audit line per row.
// - Rerunnable: each step uses the live hook's ledger key, so a rerun, or an
//   action the live hooks already paid, finds its row and writes nothing.
// - After the run: one staff log line, one server log line, and a quiet rank
//   title sync (../titles/role-sync.ts) of the staff who earned.
// Run with apps/server/src/scripts/backfill-admin-xp.ts.
import { staffRoleQuery } from "@hype/auth";
import { ADMIN_XP_SOURCES, type AdminXpSource } from "@hype/contracts/admin-xp";
import {
	AccountModel,
	AdminXpEventModel,
	mongoose,
	ServerLogModel,
	UserModel,
} from "@hype/db";

import { logEvent } from "../../lib/request-log";
import { ADMIN_RANK_TITLE_KEYS } from "../titles/admin-rank-titles";
import {
	adminRankTitlesBackfilled,
	ensureRoleTitleDefinitions,
	type RoleTitleSyncResult,
	reconcileRoleTitles,
	roleTitlesBackfilled,
} from "../titles/role-sync";
import {
	type AdminXpGrantInput,
	type AdminXpTakeBackInput,
	adminXpKey,
	grantAdminXp,
	refreshGameAdminLevels,
	takeBackAdminXp,
} from "./ledger";
import type { ServerIssueDeps } from "./sweep-server-issues";

type ObjectId = mongoose.Types.ObjectId;

/** What one step did: wrote a row, found it there already, or did not count. */
export type BackfillOutcome = "written" | "skipped" | "ineligible";

export interface BackfillStepResult {
	status: BackfillOutcome;
	/** Whose XP a written row moved. */
	userId?: string;
	/** XP of the written row (take-backs negative). */
	xp?: number;
}

export interface BackfillStep {
	at: Date;
	/** At the same instant, grants run before take-backs. */
	kind: "grant" | "revoke";
	run: () => Promise<BackfillStepResult>;
	source: AdminXpSource;
}

export interface BackfillCtx {
	/** Discord REST access for Discord moderation (unset: skipped). */
	discord: DiscordAuditDeps | null;
	/** GitHub access for server issues (tests stub it). */
	issues: ServerIssueDeps;
	/** Notes that are only known once the steps ran (counts per outcome). */
	lateNotes: (() => string | null)[];
	/** What a source could not read, for the summary line. */
	notes: string[];
	now: Date;
	/** Only actions from then on; null: everything the database holds. */
	since: Date | null;
	/** Current staff: user id -> SteamID64 (null without one). */
	staff: Map<string, string | null>;
	/** Current staff by linked Discord account id -> user id. */
	staffByDiscordId: Map<string, string>;
	/** Current staff by SteamID64 -> user id. */
	staffBySteamId: Map<string, string>;
}

/** Bot token and community server for reading the Discord audit log. */
export interface DiscordAuditDeps {
	fetch?: typeof fetch;
	guildId: string;
	token: string;
}

export type BackfillCollector = (ctx: BackfillCtx) => Promise<BackfillStep[]>;

export type BackfillGrant = Omit<AdminXpGrantInput, "backfill" | "session"> & {
	at: Date;
};
export type BackfillTakeBack = Omit<
	AdminXpTakeBackInput,
	"backfill" | "session"
> & { at: Date };

/** A grant through the live ledger, flagged as backfill. */
export const grantStep = (input: BackfillGrant): BackfillStep => ({
	at: input.at,
	kind: "grant",
	run: async () => {
		const { status, xp } = await grantAdminXp({ ...input, backfill: true });
		if (status === "granted") {
			return { status: "written", userId: String(input.userId), xp };
		}
		return { status: status === "duplicate" ? "skipped" : "ineligible" };
	},
	source: input.source,
});

/** A take-back through the live ledger, flagged as backfill. */
export const takeBackStep = (input: BackfillTakeBack): BackfillStep => ({
	at: input.at,
	kind: "revoke",
	run: async () => {
		const xp = await takeBackAdminXp({ ...input, backfill: true });
		if (xp <= 0) {
			return { status: "skipped" };
		}
		const grant = await AdminXpEventModel.findOne(
			{ key: adminXpKey(input.source, input.sourceId, "grant") },
			{ userId: 1 }
		).lean<{ userId: ObjectId }>();
		return { status: "written", userId: String(grant?.userId), xp: -xp };
	},
	source: input.source,
});

/** True when `id` is a current staff member's user id. */
export const isStaffId = (ctx: BackfillCtx, id: unknown): boolean =>
	id !== null && id !== undefined && ctx.staff.has(String(id));

/**
 * The staff member behind a record: its user id when that is current staff,
 * else its SteamID64 (legacy rows were imported before many staff had an
 * account, so their user id is unset or points elsewhere). Null: not staff.
 */
export function staffIdOf(
	ctx: BackfillCtx,
	userId: unknown,
	steamId?: string | null
): string | null {
	if (isStaffId(ctx, userId)) {
		return String(userId);
	}
	return (steamId && ctx.staffBySteamId.get(steamId)) || null;
}

/** `{ $gte: since }` on `field`, or nothing without a start. */
export const sinceFilter = (ctx: BackfillCtx, field: string) =>
	ctx.since ? { [field]: { $gte: ctx.since } } : {};

/** Oldest first; grants before take-backs at the same instant; stable. */
export function orderSteps(steps: BackfillStep[]): BackfillStep[] {
	const rank = (s: BackfillStep) => (s.kind === "grant" ? 0 : 1);
	return [...steps].sort(
		(a, b) => a.at.getTime() - b.at.getTime() || rank(a) - rank(b)
	);
}

export interface BackfillSourceTotals {
	/** Steps read from the sources. */
	steps: number;
	/** Rows this run wrote. */
	written: number;
	/** XP of the rows this run wrote (take-backs negative). */
	xp: number;
}

export interface BackfillSummary {
	/** Staff with rows from this run. */
	earners: number;
	failed: number;
	/** Steps that did not count (not staff, own action, bot, staff target). */
	ineligible: number;
	line: string;
	notes: string[];
	perSource: Partial<Record<AdminXpSource, BackfillSourceTotals>>;
	/** Steps whose row was there already (an earlier run or a live hook). */
	skipped: number;
	staff: number;
	steps: number;
	titles: RoleTitleSyncResult | null;
	write: boolean;
	written: number;
}

export interface BackfillOptions {
	/** The sources to read (default every one). */
	collectors?: readonly BackfillCollector[];
	discord?: DiscordAuditDeps | null;
	issues?: ServerIssueDeps;
	now?: Date;
	/** No server log line when the run wrote nothing (scheduled runs). */
	quiet?: boolean;
	since?: Date | null;
	/** Write the rows; false counts what the sources hold. */
	write?: boolean;
}

const MAX_FAILURE_LOGS = 5;

function totalsOf(
	perSource: BackfillSummary["perSource"],
	source: AdminXpSource
): BackfillSourceTotals {
	const found = perSource[source];
	if (found) {
		return found;
	}
	const made = { steps: 0, written: 0, xp: 0 };
	perSource[source] = made;
	return made;
}

async function staffMaps(): Promise<
	Pick<BackfillCtx, "staff" | "staffByDiscordId" | "staffBySteamId">
> {
	const rows = await UserModel.find(
		{ role: staffRoleQuery() },
		{ _id: 1, steamId: 1 }
	).lean<{ _id: ObjectId; steamId?: string | null }[]>();
	const staff = new Map<string, string | null>();
	const staffBySteamId = new Map<string, string>();
	for (const row of rows) {
		staff.set(String(row._id), row.steamId ?? null);
		if (row.steamId) {
			staffBySteamId.set(row.steamId, String(row._id));
		}
	}
	const links = await AccountModel.find(
		{ providerId: "discord", userId: { $in: rows.map((r) => r._id) } },
		{ accountId: 1, userId: 1 }
	).lean<{ accountId: string; userId: ObjectId }[]>();
	const staffByDiscordId = new Map(
		links.map((l) => [l.accountId, String(l.userId)])
	);
	return { staff, staffByDiscordId, staffBySteamId };
}

/** Rank titles of the staff who earned, without notifications. */
async function syncTitlesQuietly(
	userIds: ObjectId[]
): Promise<RoleTitleSyncResult | null> {
	if (userIds.length === 0 || !(await roleTitlesBackfilled())) {
		return null;
	}
	await ensureRoleTitleDefinitions();
	const ranks = await adminRankTitlesBackfilled();
	return await reconcileRoleTitles({
		silent: true,
		skipKeys: ranks ? [] : ADMIN_RANK_TITLE_KEYS,
		userIds,
	});
}

const num = (n: number) => n.toLocaleString("en-US");

/** The run's one summary line. */
export function summaryLine(s: Omit<BackfillSummary, "line">): string {
	const xp = ADMIN_XP_SOURCES.flatMap((source) => {
		const t = s.perSource[source];
		if (!t) {
			return [];
		}
		return [`${source} ${num(s.write ? t.xp : t.steps)}`];
	});
	const head = s.write
		? `admin XP backfill: ${s.staff} staff (${s.earners} earned), ${num(s.written)} rows written, ${num(s.skipped + s.ineligible)} skipped (${num(s.skipped)} already there, ${num(s.ineligible)} not counted)${s.failed ? `, ${s.failed} failed` : ""}`
		: `admin XP backfill (dry run): ${s.staff} staff, ${num(s.steps)} steps read, nothing written`;
	const titles = s.titles
		? `; rank titles +${s.titles.granted} -${s.titles.revoked}`
		: "";
	const label = s.write ? "XP by source" : "steps by source";
	return `${head}; ${label}: ${xp.join(", ") || "none"}${titles}${s.notes.length ? ` (${s.notes.join("; ")})` : ""}`;
}

async function defaultCollectors(): Promise<readonly BackfillCollector[]> {
	const [moderation, ingame, site, work, discord] = await Promise.all([
		import("./backfill-moderation"),
		import("./backfill-ingame"),
		import("./backfill-site"),
		import("./backfill-work"),
		import("./backfill-discord"),
	]);
	return [
		...moderation.MODERATION_COLLECTORS,
		...ingame.INGAME_COLLECTORS,
		...site.SITE_COLLECTORS,
		...work.WORK_COLLECTORS,
		...discord.DISCORD_COLLECTORS,
	];
}

/**
 * A source row without a usable date (old imports, legacy rows) can't be
 * placed in time for the caps, so it is left out and counted in a note.
 */
function dropUndated(read: BackfillStep[], notes: string[]): BackfillStep[] {
	const undated = new Map<string, number>();
	const dated = read.filter((step) => {
		const ok = step.at instanceof Date && !Number.isNaN(step.at.getTime());
		if (!ok) {
			undated.set(step.source, (undated.get(step.source) ?? 0) + 1);
		}
		return ok;
	});
	for (const [source, n] of undated) {
		notes.push(`${n} ${source} rows without a date skipped`);
	}
	return dated;
}

/** The run's server log line; a quiet run that wrote nothing leaves none. */
async function logRun(
	line: string,
	written: number,
	quiet = false
): Promise<void> {
	if (quiet && written === 0) {
		return;
	}
	await ServerLogModel.create({
		hostname: "Website",
		message: `"Admin XP backfill <><>" ${line}`,
		name: "Admin XP backfill",
		status: "optional",
	});
}

/**
 * Read every source, then (with `write`) run the steps oldest first through
 * the ledger. Never notifies; one summary line per run.
 */
export async function runAdminXpBackfill(
	opts: BackfillOptions = {}
): Promise<BackfillSummary> {
	const write = opts.write === true;
	const ctx: BackfillCtx = {
		discord: opts.discord ?? null,
		issues: opts.issues ?? {},
		lateNotes: [],
		notes: [],
		now: opts.now ?? new Date(),
		since: opts.since ?? null,
		...(await staffMaps()),
	};
	const { notes } = ctx;
	const addLateNotes = () =>
		notes.push(...ctx.lateNotes.flatMap((note) => note() ?? []));
	const collectors = opts.collectors ?? (await defaultCollectors());
	const read: BackfillStep[] = [];
	for (const collect of collectors) {
		// biome-ignore lint/performance/noAwaitInLoops: one source at a time keeps the database load flat
		read.push(...(await collect(ctx)));
	}
	const dated = dropUndated(read, notes);
	const steps = orderSteps(
		dated.filter((step) => !ctx.since || step.at >= ctx.since)
	);
	const perSource: BackfillSummary["perSource"] = {};
	for (const step of steps) {
		totalsOf(perSource, step.source).steps += 1;
	}
	const base = {
		earners: 0,
		failed: 0,
		ineligible: 0,
		notes,
		perSource,
		skipped: 0,
		staff: ctx.staff.size,
		steps: steps.length,
		titles: null,
		write,
		written: 0,
	};
	if (!write) {
		addLateNotes();
		return { ...base, line: summaryLine(base) };
	}
	const s: Omit<BackfillSummary, "line"> = { ...base };
	const earners = new Map<string, ObjectId>();
	for (const step of steps) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: oldest first, so the caps and the same-target rule see the earlier rows
			const done = await step.run();
			if (done.status === "written") {
				const t = totalsOf(perSource, step.source);
				t.written += 1;
				t.xp += done.xp ?? 0;
				s.written += 1;
				if (done.userId && mongoose.isValidObjectId(done.userId)) {
					earners.set(done.userId, new mongoose.Types.ObjectId(done.userId));
				}
			} else {
				s[done.status] += 1;
			}
		} catch (error) {
			s.failed += 1;
			if (s.failed <= MAX_FAILURE_LOGS) {
				logEvent(
					"warn",
					{ action: "admin_xp.backfill_step_failed", source: step.source },
					error
				);
			}
		}
	}
	s.earners = earners.size;
	s.titles = await syncTitlesQuietly([...earners.values()]).catch(
		(error: unknown) => {
			notes.push("rank title sync failed, the 15-minute job catches up");
			logEvent("warn", { action: "admin_xp.backfill_titles_failed" }, error);
			return null;
		}
	);
	// Connected staff refetch their game profile, so the in-game level is the
	// board's without a reconnect.
	await refreshGameAdminLevels(
		[...earners.keys()].map((id) => ctx.staff.get(id))
	);
	addLateNotes();
	const line = summaryLine(s);
	await logRun(line, s.written, opts.quiet);
	logEvent("info", {
		action: "admin_xp.backfill",
		earners: s.earners,
		failed: s.failed,
		skipped: s.skipped + s.ineligible,
		staff: s.staff,
		written: s.written,
	});
	return { ...s, line };
}
