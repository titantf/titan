// SourceBans++ part of the admin XP ban backfill (#1202, used by
// ./backfill-moderation.ts): who gave each imported ban, and whether
// SourceBans itself lifted it, from the copy of its database
// (`legacy_bans_bans`, `legacy_bans_admins`). Not every Ban row has both.
import { mongoose } from "@hype/db";

import {
	archiveSteamId,
	LIFT_FROM,
	LIFT_TO,
	toDate,
	toNumber,
} from "../admin/sourcebans-restore-plan";
import type { BackfillCtx, BackfillStep } from "./backfill";

export interface SourceBan {
	createdAt: Date;
	/** SteamID64 of the moderator, null for the console or an unknown admin. */
	issuerSteamId: string | null;
	/** Removed by a person in SourceBans (running out is not a lift). */
	lift: { at: Date; bySteamId: string | null; review: boolean } | null;
	/** The banned player, null for a ban on an IP address only. */
	steamId: string | null;
}

export interface SourceBans {
	bans: Map<number, SourceBan>;
	/** Rows without an id or a start. */
	unreadable: number;
}

/** SourceBans has no appeal record; the reason a moderator typed says it. */
const APPEAL_RE = /appeal|false|mistake|wrong|innocent/i;

/** SourceBans `RemoveType`: U unbanned, D deleted, E ran out. */
const LIFTED = new Set(["U", "D"]);

/** One row of the copy, null when it has no id or no start. */
export function readSourceBan(
	row: Record<string, unknown>,
	admins: ReadonlyMap<number, string>
): { ban: SourceBan; sbppId: number } | null {
	const sbppId = toNumber(row.bid ?? row.legacyId);
	const createdAt = toDate(row.created);
	if (sbppId === null || !createdAt) {
		return null;
	}
	const admin = (aid: unknown) => admins.get(toNumber(aid) ?? 0) ?? null;
	const liftedAt = LIFTED.has(String(row.RemoveType))
		? toDate(row.RemovedOn)
		: null;
	return {
		ban: {
			createdAt,
			issuerSteamId: admin(row.aid),
			lift: liftedAt && {
				at: liftedAt,
				bySteamId: admin(row.RemovedBy),
				review: APPEAL_RE.test(String(row.ureason ?? "")),
			},
			steamId: archiveSteamId(row.authid),
		},
		sbppId,
	};
}

/** Every ban of the copy by SourceBans id, from `ctx.since` on. */
export async function loadSourceBans(
	ctx: Pick<BackfillCtx, "since">
): Promise<SourceBans> {
	const bans = new Map<number, SourceBan>();
	// SourceBans was retired before the lift, so newer runs have nothing here.
	if (ctx.since && ctx.since >= LIFT_FROM) {
		return { bans, unreadable: 0 };
	}
	const db = mongoose.connection;
	const [adminRows, rows] = await Promise.all([
		db
			.collection("legacy_bans_admins")
			.find({}, { projection: { aid: 1, authid: 1 } })
			.toArray(),
		db.collection("legacy_bans_bans").find({}).toArray(),
	]);
	const admins = new Map<number, string>();
	for (const row of adminRows) {
		const aid = toNumber(row.aid);
		const steamId = archiveSteamId(row.authid);
		if (aid !== null && steamId) {
			admins.set(aid, steamId);
		}
	}
	let unreadable = 0;
	for (const row of rows) {
		const read = readSourceBan(row, admins);
		if (!read) {
			unreadable += 1;
		} else if (!ctx.since || read.ban.createdAt >= ctx.since) {
			bans.set(read.sbppId, read.ban);
		}
	}
	return { bans, unreadable };
}

/**
 * The unsigned write of 14 Dec 2026 that lifted every imported ban at once
 * (#600): not a staff decision, so it takes nobody's XP back.
 */
export const isBulkLift = (ban: {
	revokedAt?: Date | null;
	revokedById?: unknown;
	sbppId?: number | null;
}): boolean =>
	typeof ban.sbppId === "number" &&
	!ban.revokedById &&
	ban.revokedAt instanceof Date &&
	ban.revokedAt >= LIFT_FROM &&
	ban.revokedAt < LIFT_TO;

/** Counts what happened to each SourceBans ban, for the summary line. */
export function sourceBanTally(unreadable: number) {
	const skipped = new Map<string, number>();
	let planned = 0;
	let ran = 0;
	let paid = 0;
	let takenBack = 0;
	const skip = (why: string, n = 1) => {
		if (n > 0) {
			skipped.set(why, (skipped.get(why) ?? 0) + n);
		}
	};
	skip("unreadable", unreadable);

	const counted = (step: BackfillStep): BackfillStep => ({
		...step,
		run: async () => {
			const done = await step.run();
			if (step.kind === "revoke") {
				takenBack += done.status === "written" ? 1 : 0;
				return done;
			}
			ran += 1;
			if (done.status === "skipped") {
				skip("already counted");
			} else if (done.status === "ineligible") {
				skip("own ban or staff banned");
			} else if (done.xp) {
				paid += 1;
			} else {
				skip("same player within a day or daily limit");
			}
			return done;
		},
	});

	return {
		note: (): string | null => {
			const why = [...skipped].map(([reason, n]) => `${n} ${reason}`);
			const left = [...skipped.values()].reduce((sum, n) => sum + n, 0);
			if (planned + left === 0) {
				return null;
			}
			const head = ran
				? `${paid} paid, ${takenBack} of them taken back as lifted`
				: `${planned} by site staff`;
			return `SourceBans bans: ${head}, ${left} skipped${why.length ? ` [${why.join(", ")}]` : ""}`;
		},
		skip,
		/** Count the outcome of one ban's steps (its grant and take-back). */
		track: (steps: BackfillStep[]): BackfillStep[] => {
			planned += 1;
			return steps.map(counted);
		},
	};
}
