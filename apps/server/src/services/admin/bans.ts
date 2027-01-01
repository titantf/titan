// Website bans and unbans (manage.php). Every ban is a `Ban` row (history,
// shown on /admin/users/:id) mirrored onto User.banned/banReason/banExpires,
// which Better Auth's admin plugin checks at sign-in. An unban revokes every
// active row for the player, in-game bans by other staff included: the game
// tells staff to "lift it on the website" for those (WEB_UNBAN_REQUIRED).
//
// A ban also asks, in the same transaction, for the player's card
// subscriptions to end at the period end (services/commerce/renewal-stops).
// The ban never waits on Polar: a job does that part later, with retries. An
// unban leaves the stop alone and does not restart any subscription.
// A ban also closes the player's open trading in the same transaction
// (../market/ban-cleanup.ts): pending trade offers always, and for a
// permanent ban the listings, buy orders, trade posts and mystery boxes.
//
// No one decides a long ban alone: a ban of `reviewMinDays` or more (or a
// permanent one) opens a staff vote in the same transaction (./ban-reviews.ts).
// The ban holds while staff vote; if enough of them vote to lift it, it is
// lifted.
//
// A ban limited to some game servers (`servers`, docs/game/STAFF-SYNC.md) is a
// game-only ban: the Ban row (history, staff vote, game `bans` section on the
// servers it covers) and nothing on the website (no user mirror, sign-out,
// renewal stop, trading closure or email). Either kind is pushed to the
// online servers it covers (./staff-sync.ts through `resyncBans`).
// Staff whose own grant is limited to some servers can only ban inside it,
// and a scope must name servers and modes that exist (./ban-scope.ts).
// A ban without an issuer (`actor.id` null) is the site's own: the strike
// limit reached by a false ban (./strike-ban.ts). It has no grant to check.
import { BanModel, type mongoose, UserModel } from "@hype/db";
import { isAllServers, normalizeServers } from "@hype/db/lib/server-scope";
import { withTransaction } from "@hype/db/lib/tx";
import { adminXpBansLifted, adminXpForBan } from "../admin-xp/hooks-bans";
import { requestRenewalStop } from "../commerce/renewal-stops";
import { emailBanNotice } from "../email/triggers";
import {
	afterBanCleanup,
	type BanCleanup,
	banCleanupNote,
	closeTradingOnBan,
} from "../market/ban-cleanup";
import {
	APPEAL_ACCEPTED_TEXT,
	mailAppealDecision,
	postAppealDecision,
} from "../support/ban-appeal-decision";
import { liftActiveBanRows, mirrorActiveBan, resyncBans } from "./ban-lift";
import {
	activeBanRows,
	reviewNewBan,
	voidOpenReview,
} from "./ban-review-cases";
import { assertBanWithinScope, assertScopeExists } from "./ban-scope";
import { signOutBannedStaff } from "./ban-sessions";
import { AdminError } from "./errors";
import { type LogActor, logStaffAction, type StaffActor } from "./logs";
import { scopeLabel } from "./server-choices";

type Id = string | mongoose.Types.ObjectId;

export interface WebBanInput {
	expiresInDays?: number;
	/** Custom length; wins over `expiresInDays`. */
	expiresInMinutes?: number;
	/** More writes in the ban's own transaction (the IP ban of ./ip-bans.ts). */
	inTransaction?: (
		banId: string,
		session: mongoose.ClientSession
	) => Promise<void>;
	reason: string;
	/** The report it is given from (#2066, ./ban-report.ts). */
	reportNumber?: number;
	/** Unset/`["*"]`: every server and the website; else those game servers only. */
	servers?: string[];
	target: { id: Id; label: string; steamId: string | null };
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** "for 3 days", "for 90 minutes", "permanently" (audit log wording). */
export function banLengthText(lengthSeconds: number): string {
	if (lengthSeconds <= 0) {
		return "permanently";
	}
	const minutes = Math.round(lengthSeconds / 60);
	if (minutes % 1440 === 0) {
		return `for ${plural(minutes / 1440, "day")}`;
	}
	if (minutes % 60 === 0) {
		return `for ${plural(minutes / 60, "hour")}`;
	}
	return `for ${plural(minutes, "minute")}`;
}

/** Ban length in seconds (0 = permanent). */
export const banLengthSeconds = (
	input: Pick<WebBanInput, "expiresInDays" | "expiresInMinutes">
): number =>
	input.expiresInMinutes
		? input.expiresInMinutes * 60
		: (input.expiresInDays ?? 0) * 86_400;

interface BanWrite {
	actor: LogActor;
	expiresAt: Date | null;
	lengthSeconds: number;
	now: Date;
	reason: string;
	reportNumber?: number;
	servers: string[];
	siteWide: boolean;
	target: WebBanInput["target"];
}

/** The Ban row (and, site-wide, the user mirror); returns the ban id. */
async function writeBan(w: BanWrite, session: mongoose.ClientSession) {
	const { target } = w;
	if (!target.steamId) {
		// No SteamID (should not happen for Steam users): mirror only.
		await UserModel.updateOne(
			{ _id: target.id },
			{
				$set: {
					banExpires: w.expiresAt,
					banned: true,
					banReason: w.reason,
					updatedAt: w.now,
				},
			},
			{ session }
		);
		return null;
	}
	const [ban] = await BanModel.create(
		[
			{
				bannedById: w.actor.id ?? undefined,
				createdAt: w.now,
				expiresAt: w.expiresAt ?? undefined,
				lengthSeconds: w.lengthSeconds,
				permanent: w.lengthSeconds === 0,
				reason: w.reason,
				reportNumber: w.reportNumber,
				servers: w.siteWide ? undefined : w.servers,
				steamId: target.steamId,
				userId: target.id,
			},
		],
		{ session }
	);
	if (w.siteWide) {
		await mirrorActiveBan(target.id, target.steamId, w.now, session);
	}
	return ban ? String(ban._id) : null;
}

/** Website side of a site-wide ban: renewal stop, staff signed out, trading closed. */
async function endWebsiteAccess(
	w: BanWrite,
	banId: string | null,
	session: mongoose.ClientSession
): Promise<BanCleanup> {
	const { target } = w;
	await requestRenewalStop({ banId, userId: target.id }, session, w.now);
	await signOutBannedStaff(target.id, session);
	return await closeTradingOnBan({
		now: w.now,
		permanent: w.lengthSeconds === 0,
		session,
		staffId: w.actor.id,
		target: { steamId: target.steamId, userId: target.id },
	});
}

/**
 * Ban from the website: Ban row + user mirror + renewal stop, audited. The
 * player stays signed in and is locked out (./ban-sessions.ts). A ban limited to some servers writes the Ban row only.
 */
export async function banFromWebsite(
	actor: LogActor,
	input: WebBanInput,
	now = new Date()
): Promise<{ banId: string; refreshed: number; reviewId: string | null }> {
	const { reason, reportNumber, target } = input;
	const servers = normalizeServers(input.servers);
	const siteWide = isAllServers(servers);
	if (!(siteWide || target.steamId)) {
		throw new AdminError(400, "NO_STEAM_ID", "This user has no SteamID");
	}
	if (actor.id) {
		await assertBanWithinScope(
			{ id: actor.id, steamId: actor.steamId },
			servers
		);
	}
	await assertScopeExists(servers);
	const lengthSeconds = banLengthSeconds(input);
	const expiresAt = lengthSeconds
		? new Date(now.getTime() + lengthSeconds * 1000)
		: null;
	const w: BanWrite = {
		actor,
		expiresAt,
		lengthSeconds,
		now,
		reason,
		reportNumber,
		servers,
		siteWide,
		target,
	};
	const where = siteWide ? "" : ` on ${await scopeLabel(servers)}`;
	const from = reportNumber ? ` for report #${reportNumber}` : "";
	let closed: BanCleanup | null = null;
	let reviewId: string | null = null;
	const banId = await withTransaction(async (session) => {
		const id = await writeBan(w, session);
		closed = siteWide ? await endWebsiteAccess(w, id, session) : null;
		await logStaffAction(
			actor,
			`banned ${target.label}${where} ${banLengthText(lengthSeconds)} (${reason})${from}${closed ? banCleanupNote(closed) : ""}`,
			{ session }
		);
		reviewId = await reviewNewBan(
			{ days: lengthSeconds ? lengthSeconds / 86_400 : null, target },
			now,
			session
		);
		await input.inTransaction?.(id ?? String(target.id), session);
		return id ?? String(target.id);
	});
	if (closed) {
		afterBanCleanup(closed);
	}
	if (actor.id) {
		await adminXpForBan({
			actorId: actor.id,
			at: now,
			banId,
			label: target.label,
			target: { steamId: target.steamId, userId: target.id },
		});
	}
	const refreshed = await resyncBans(target.steamId, now, [servers]);
	if (siteWide) {
		emailBanNotice({
			// Without a SteamID there is no ban row and `banId` is the account: the
			// time keeps the notice of a later ban from counting as this one's.
			banId: banId === String(target.id) ? `${banId}:${now.getTime()}` : banId,
			expiresAt,
			reason,
			userId: target.id,
		});
	}
	return { banId, refreshed, reviewId };
}

/**
 * Lift a ban now: revoke every active Ban row (any issuer, website or
 * in-game) and clear the user mirror in one transaction; an open staff vote
 * on the player ends with nothing to decide, and an open appeal is accepted
 * with it. With `banIds` only those rows are revoked: when another ban is
 * active by then, the player stays banned and the vote and the appeal stay
 * open. Returns the number of revoked rows. Staff go through `requestUnban` (./ban-reviews.ts), which calls this
 * only when no vote is needed.
 */
export async function unbanFromWebsite(
	actor: StaffActor,
	input: {
		banIds?: readonly mongoose.Types.ObjectId[];
		reason?: string;
		target: { id: Id; label: string; steamId: string | null };
	},
	now = new Date()
): Promise<{ revoked: number }> {
	const { banIds, target } = input;
	const { lifted, mail } = await withTransaction(async (session) => {
		const rows = await liftActiveBanRows(
			{ ...(banIds ? { banIds } : {}), revokedById: actor.id, target },
			now,
			session
		);
		const count = rows.length;
		const why = input.reason ? ` (${input.reason})` : "";
		const note = count ? ` [${count} ban rows revoked]` : "";
		if (
			banIds &&
			target.steamId &&
			(await activeBanRows(target.steamId, now, session)).length > 0
		) {
			await logStaffAction(
				actor,
				`lifted their own ban of ${target.label}, a newer one stays${why}${note}`,
				{ session }
			);
			return { lifted: rows, mail: null };
		}
		await logStaffAction(actor, `unbanned ${target.label}${why}${note}`, {
			session,
		});
		await voidOpenReview(
			target.id,
			`${actor.name} lifted the ban directly${why}.`,
			now,
			session
		);
		const appeal = await postAppealDecision(
			{ userId: target.id },
			{
				byId: actor.id,
				message: APPEAL_ACCEPTED_TEXT,
				note: input.reason ?? null,
				outcome: "accepted",
			},
			now,
			session
		);
		return { lifted: rows, mail: appeal };
	});
	if (mail) {
		mailAppealDecision(mail);
	}
	await adminXpBansLifted(lifted, { byId: actor.id, review: false }, now);
	await resyncBans(target.steamId, now);
	return { revoked: lifted.length };
}

export interface BanHistoryRow {
	bannedById: string | null;
	createdAt: Date;
	expiresAt: Date | null;
	id: string;
	legacyId: string | null;
	permanent: boolean;
	reason: string;
	revokedAt: Date | null;
	servers: string[];
}

/** Ban history of a player (newest first), for /admin/users/:id. */
export async function banHistory(
	steamId: string | null,
	limit = 25
): Promise<BanHistoryRow[]> {
	if (!steamId) {
		return [];
	}
	const rows = await BanModel.find({ steamId })
		.sort({ createdAt: -1 })
		.limit(limit)
		.lean();
	return rows.map((r) => ({
		bannedById: r.bannedById ? String(r.bannedById) : null,
		createdAt: r.createdAt,
		expiresAt: r.permanent ? null : (r.expiresAt ?? null),
		id: String(r._id),
		legacyId: r.legacyId === undefined ? null : String(r.legacyId),
		permanent: r.permanent,
		reason: r.reason,
		revokedAt: r.revokedAt ?? null,
		servers: normalizeServers(r.servers),
	}));
}
