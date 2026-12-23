// Which SourceBans++ bans go back in force (#600), worked out with no I/O
// (./sourcebans-restore.ts loads and writes). One write on 14 Dec 2026
// 04:27:46 UTC lifted every imported SourceBans ban with no staff name. The
// owner decided on 19 Dec 2026 to restore the 94 that were still in force in
// the copy of SourceBans (`legacy_bans_bans`). Each of the 94 gets exactly one
// result here, so none can go missing without a reason.
import { isSteamId64, tryToSteamId64 } from "@hype/db/lib/steamid";

/** The one second the lift was written in. */
export const LIFT_FROM = new Date("2026-12-14T04:27:46.000Z");
export const LIFT_TO = new Date("2026-12-14T04:27:47.000Z");
/** When the 94 were counted (#600 opened): "in force" is judged at this time. */
export const COUNTED_AT = new Date("2026-12-15T07:55:33.000Z");
export const EXPECTED = { permanent: 93, timed: 1 };

/** A row of `legacy_bans_bans`, as far as the restore needs it. */
export interface ArchiveBan {
	/** SteamID64 of the moderator, null for the console or an unknown admin. */
	adminSteamId: string | null;
	createdAt: Date;
	expiresAt: Date | null;
	lengthSeconds: number;
	permanent: boolean;
	reason: string;
	sbppId: number;
	steamId: string | null;
}

/** The `Ban` row as it is now. */
export interface CurrentBan {
	id: string;
	revokedAt: Date | null;
	revokedById: string | null;
	sbppId: number;
	steamId: string;
}

export interface RestoreInput {
	/** Rows of the copy that were in force at COUNTED_AT. */
	archive: readonly ArchiveBan[];
	bans: readonly CurrentBan[];
	/** Votes that lifted a ban (appeals and unban requests). */
	grantedAppeals: readonly { decidedAt: Date; steamId: string }[];
	/** Bans for every server, made after the lift. */
	laterBans: readonly { createdAt: Date; steamId: string }[];
	now: Date;
	/** Ban ids an earlier run of the restore saved a backup of. */
	savedBanIds: ReadonlySet<string>;
	/** SteamID64s that hold a staff role (moderator or higher). */
	staff: ReadonlySet<string>;
}

/**
 * Left out on purpose.
 * - active: in force already, not through this script
 * - lifted-again: lifted at a later time, or by a named staff member
 * - expired: its own end has passed
 * - replaced: the player got a newer ban after the lift
 * - appeal-granted: staff voted to lift a ban of the player after this one
 * - staff: the player is staff now, a human decides
 */
export const EXCLUSIONS = [
	"active",
	"lifted-again",
	"expired",
	"replaced",
	"appeal-granted",
	"staff",
] as const;
export type Exclusion = (typeof EXCLUSIONS)[number];

/** Does not match what the issue found; any of these stops the write. */
export const PROBLEMS = [
	"no-ban-row",
	"other-player",
	"lifted-earlier",
] as const;
export type Problem = (typeof PROBLEMS)[number];

export interface PlanRow {
	/** Null when the copy has a ban the site does not. */
	ban: CurrentBan | null;
	copy: ArchiveBan;
	result: "restore" | "restored" | Exclusion | Problem;
}

/** Unix seconds (number or text) or a Date; null when missing or unreadable. */
export function toDate(value: unknown): Date | null {
	if (value instanceof Date) {
		return Number.isNaN(value.getTime()) ? null : value;
	}
	const seconds = toNumber(value);
	return seconds !== null && seconds > 0 ? new Date(seconds * 1000) : null;
}

export function toNumber(value: unknown): number | null {
	if (typeof value !== "number" && typeof value !== "string") {
		return null;
	}
	const n = value === "" ? Number.NaN : Number(value);
	return Number.isFinite(n) ? n : null;
}

/** SteamID64 of a SourceBans `authid`, null when it names no player. */
export function archiveSteamId(authid: unknown): string | null {
	const steamId =
		typeof authid === "string" ? tryToSteamId64(authid.trim()) : null;
	return isSteamId64(steamId) ? steamId : null;
}

/**
 * The rows of the copy that were in force at `at`, by SourceBans' own rule
 * (never removed, and permanent or not run out yet). `unreadable` counts rows
 * that were never removed but miss an id, a start or an end.
 */
export function inForceRows(
	rows: readonly Record<string, unknown>[],
	adminSteamIds: ReadonlyMap<number, string>,
	at: Date = COUNTED_AT
): { bans: ArchiveBan[]; unreadable: number } {
	const bans: ArchiveBan[] = [];
	let unreadable = 0;
	for (const row of rows) {
		if (row.RemoveType) {
			continue;
		}
		const sbppId = toNumber(row.bid ?? row.legacyId);
		const createdAt = toDate(row.created);
		const length = toNumber(row.length);
		const permanent = length === 0;
		const expiresAt = permanent ? null : toDate(row.ends);
		if (
			sbppId === null ||
			length === null ||
			!createdAt ||
			!(permanent || expiresAt)
		) {
			unreadable += 1;
			continue;
		}
		if (expiresAt && expiresAt.getTime() <= at.getTime()) {
			continue;
		}
		bans.push({
			adminSteamId: adminSteamIds.get(toNumber(row.aid) ?? 0) ?? null,
			createdAt,
			expiresAt,
			lengthSeconds: Math.max(0, length),
			permanent,
			reason: typeof row.reason === "string" ? row.reason : "",
			sbppId,
			steamId: archiveSteamId(row.authid),
		});
	}
	return { bans, unreadable };
}

function judge(
	copy: ArchiveBan,
	ban: CurrentBan | undefined,
	input: RestoreInput
): PlanRow["result"] {
	if (!ban) {
		return "no-ban-row";
	}
	if (ban.steamId !== copy.steamId) {
		return "other-player";
	}
	if (!ban.revokedAt) {
		return input.savedBanIds.has(ban.id) ? "restored" : "active";
	}
	const liftedAt = ban.revokedAt.getTime();
	if (liftedAt >= LIFT_TO.getTime() || ban.revokedById) {
		return "lifted-again";
	}
	if (liftedAt < LIFT_FROM.getTime()) {
		return "lifted-earlier";
	}
	if (copy.expiresAt && copy.expiresAt.getTime() <= input.now.getTime()) {
		return "expired";
	}
	const { steamId } = ban;
	if (
		input.laterBans.some(
			(b) =>
				b.steamId === steamId && b.createdAt.getTime() >= LIFT_FROM.getTime()
		)
	) {
		return "replaced";
	}
	if (
		input.grantedAppeals.some(
			(a) =>
				a.steamId === steamId &&
				a.decidedAt.getTime() > copy.createdAt.getTime()
		)
	) {
		return "appeal-granted";
	}
	return input.staff.has(steamId) ? "staff" : "restore";
}

/** One result per ban that was in force in the copy. */
export function planRestore(input: RestoreInput): PlanRow[] {
	const byId = new Map(input.bans.map((b) => [b.sbppId, b]));
	return input.archive.map((copy) => {
		const ban = byId.get(copy.sbppId);
		return { ban: ban ?? null, copy, result: judge(copy, ban, input) };
	});
}

export const countResult = (
	rows: readonly PlanRow[],
	result: PlanRow["result"]
): number => rows.filter((r) => r.result === result).length;

/** Why the plan must not be written; empty when it is safe. */
export function refusals(
	rows: readonly PlanRow[],
	unreadable: number,
	expected: { permanent: number; timed: number } = EXPECTED
): string[] {
	const out: string[] = [];
	const permanent = rows.filter((r) => r.copy.permanent).length;
	const timed = rows.length - permanent;
	if (permanent !== expected.permanent || timed !== expected.timed) {
		out.push(
			`the copy has ${permanent} permanent and ${timed} timed bans in force, expected ${expected.permanent} and ${expected.timed}`
		);
	}
	if (unreadable > 0) {
		out.push(`${unreadable} rows of the copy cannot be read`);
	}
	for (const problem of PROBLEMS) {
		const n = countResult(rows, problem);
		if (n > 0) {
			out.push(`${n} bans with problem ${problem}`);
		}
	}
	const lifts = new Set(
		rows
			.filter((r) => r.result === "restore")
			.map((r) => r.ban?.revokedAt?.getTime())
	);
	if (lifts.size > 1) {
		out.push(`the bans were lifted by ${lifts.size} writes, expected one`);
	}
	return out;
}
