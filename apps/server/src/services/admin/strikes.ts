// Strikes (#221): the one place that writes them, for the website, the game
// (../game/server-admin/strikes.ts) and the automatic strike of a false ban
// (./strike-false-ban.ts).
//
// `recordStrike` runs inside the caller's transaction. It counts the player's
// strikes that were not taken back and, when the new one reaches the limit
// (./strike-settings.ts), orders the permanent ban on the strike itself
// (`pendingBan`). The ban is written right after the commit by
// `runStrikeBan` (./strike-ban.ts, retried by a job), because it goes
// through the website's own ban path and that path has its own transaction.
//
// One incident is one strike: a known `incidentKey` gives no second strike,
// and the player's user row is locked first, so two strikes at the same moment
// are counted one after the other. The owner (root) can not be struck.
import { staffRoleQuery } from "@hype/auth";
import { hasRole, outranks, type Role } from "@hype/auth/lib/roles";
import {
	type StrikeGivenResponse,
	type StrikeInput,
	type StrikeSettings,
	type StrikeSource,
	strikeCountText,
} from "@hype/contracts/strikes";
import {
	BanModel,
	type mongoose,
	RoleGrantModel,
	StrikeModel,
	UserModel,
} from "@hype/db";
import { activeBanFilter } from "@hype/db/lib/bans";
import { isAllServers } from "@hype/db/lib/server-scope";
import { withTransaction } from "@hype/db/lib/tx";
import {
	ADMIN_INGAME_BAN_MAX_MINUTES,
	ADMIN_STRIKE_NOTICE,
} from "@hype/game-contract";

import { logEvent } from "../../lib/request-log";
import { notify } from "../core/notifications";
import { queuePlayerPush } from "../game/core/player-push";
import { bumpRevs, revFromDate } from "../game/core/revs";
import { notifyEach } from "./ban-review-notify";
import { staffScopeOf } from "./ban-scope";
import { AdminError } from "./errors";
import { type LogActor, logStaffAction, type StaffActor } from "./logs";
import { runStrikeBan } from "./strike-ban";
import { getStrikeSettings } from "./strike-settings";

type Session = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;

/** Whose name is on an automatic strike and on the ban it leads to. */
export const STRIKE_SYSTEM: LogActor = { id: null, name: "Strike system" };

export interface StrikeTarget {
	id: string;
	name: string;
	role: Role;
	steamId: string;
}

export interface StrikeWrite {
	/** A timed ban with a warning strike; ignored when the limit bans. */
	banMinutes?: number;
	evidence?: string;
	/** Null for an automatic strike. */
	giver: StaffActor | null;
	/** What it is for: a second strike with the same key is not written. */
	incidentKey: string | null;
	reason: string;
	reviewId?: Id;
	/** Where the giver's staff role applies (`["*"]` for every server). */
	scope: string[];
	server?: { id: string; name: string };
	source: StrikeSource;
	target: StrikeTarget;
}

export interface StrikeResult {
	active: number;
	/** Banned for good: ordered now, or already in force. */
	banned: boolean;
	id: string;
	limit: number;
	/** A ban is ordered: call `runStrikeBan(id)` after the commit. */
	pending: boolean;
	/** The permanent ban waits for staff with rights on every server. */
	waiting: boolean;
}

/** Audit-log label of a player, as in the other staff logs. */
export const strikeLabel = (target: Pick<StrikeTarget, "name" | "steamId">) =>
	`"${target.steamId}" (${target.name})`;

/** An automatic permanent ban of this player is in force or on its way. */
async function autoBanStands(
	target: StrikeTarget,
	now: Date,
	session: Session
): Promise<boolean> {
	const rows = await StrikeModel.find(
		{ removedAt: null, userId: target.id },
		{ autoBanIds: 1, pendingBan: 1 }
	)
		.session(session)
		.lean();
	if (rows.some((r) => r.pendingBan?.auto && r.pendingBan.minutes === 0)) {
		return true;
	}
	const ids = rows.flatMap((r) => r.autoBanIds ?? []);
	if (ids.length === 0) {
		return false;
	}
	const ban = await BanModel.exists({
		...activeBanFilter(target.steamId, now),
		_id: { $in: ids },
		permanent: true,
	}).session(session);
	return ban !== null;
}

interface Outcome {
	banned: boolean;
	pendingBan: {
		auto: boolean;
		byId: Id | null;
		byName: string;
		bySteamId: string | null;
		minutes: number;
		servers?: string[];
	} | null;
	waiting: boolean;
}

/** What the new strike leads to: a ban, a ban that waits, or nothing. */
async function outcomeOf(
	input: StrikeWrite,
	active: number,
	settings: StrikeSettings,
	now: Date,
	session: Session
): Promise<Outcome> {
	const giver = input.giver ?? STRIKE_SYSTEM;
	const everywhere = !input.giver || isAllServers(input.scope);
	const by = {
		byId: giver.id,
		byName: giver.name,
		bySteamId: giver.steamId ?? null,
		servers: everywhere ? undefined : input.scope,
	};
	if (!(settings.autoBan && active >= settings.limit)) {
		return {
			banned: false,
			pendingBan: input.banMinutes
				? { ...by, auto: false, minutes: input.banMinutes }
				: null,
			waiting: false,
		};
	}
	if (await autoBanStands(input.target, now, session)) {
		// A second permanent ban would end the staff vote on the first one.
		return { banned: true, pendingBan: null, waiting: false };
	}
	return everywhere
		? {
				banned: true,
				pendingBan: { ...by, auto: true, minutes: 0 },
				waiting: false,
			}
		: {
				banned: false,
				pendingBan: {
					...by,
					auto: true,
					minutes: ADMIN_INGAME_BAN_MAX_MINUTES,
				},
				waiting: true,
			};
}

/** Tell the staff who may confirm the waiting permanent ban. */
async function tellConfirmers(
	input: StrikeWrite,
	count: string,
	session: Session
): Promise<void> {
	const staff = await UserModel.find(
		{ banned: { $ne: true }, role: staffRoleQuery() },
		{ role: 1, steamId: 1 }
	)
		.session(session)
		.limit(1000)
		.lean<{ _id: Id; role?: string | null; steamId?: string | null }[]>();
	const higher = staff.filter(
		(s) =>
			String(s._id) !== input.target.id && outranks(s.role, input.target.role)
	);
	const grants = await RoleGrantModel.find(
		{ steamId: { $in: higher.flatMap((s) => (s.steamId ? [s.steamId] : [])) } },
		{ servers: 1, steamId: 1 }
	)
		.session(session)
		.lean();
	const limited = new Set(
		grants.filter((g) => !isAllServers(g.servers)).map((g) => g.steamId)
	);
	await notifyEach(
		higher
			.filter((s) => !(s.steamId && limited.has(s.steamId)))
			.map((s) => s._id),
		{
			href: `/admin/users/${input.target.id}`,
			message: `${input.target.name} reached the strike limit (${count}): ${input.reason}. ${input.giver?.name ?? "The giver"} only has rights on some servers, so confirm or decline the permanent ban.`,
			title: "Permanent ban to confirm",
			type: "strike.confirm",
		},
		session,
		input.giver?.id
	);
}

/** What the player reads in their inbox under "Strike 2 of 3". */
function playerMessage(
	reason: string,
	result: Pick<StrikeResult, "banned" | "waiting">,
	settings: StrikeSettings
): string {
	const why = `Reason: ${reason}.`;
	if (result.banned) {
		return `${why} You reached the limit, so you are banned for good on the website and every server. You can appeal the ban.`;
	}
	if (result.waiting) {
		return `${why} You reached the limit. Staff now decide about a permanent ban.`;
	}
	return settings.autoBan
		? `${why} ${settings.limit} strikes are a permanent ban.`
		: why;
}

/** Inbox message, and the chat line for a player who is in game. */
async function tellPlayer(
	input: StrikeWrite,
	result: StrikeResult,
	settings: StrikeSettings,
	session: Session
): Promise<void> {
	await notify(
		{
			category: "system",
			href: "/bans",
			message: playerMessage(input.reason, result, settings),
			recipientId: input.target.id,
			title: strikeCountText(result.active, result.limit),
			type: "strike.given",
		},
		session
	);
	// In game titan-admin tells the player itself, from the event's result.
	if (input.source !== "game") {
		await queuePlayerPush(
			{
				hot: [],
				notice: {
					data: {
						active: result.active,
						banned: result.banned,
						limit: result.limit,
						reason: input.reason,
					},
					kind: ADMIN_STRIKE_NOTICE,
				},
				steamId: input.target.steamId,
			},
			session
		);
	}
}

/**
 * Write one strike inside the caller's transaction. Null when its incident
 * already has one. The caller checked who may strike whom.
 */
export async function recordStrike(
	input: StrikeWrite,
	now: Date,
	session: Session
): Promise<StrikeResult | null> {
	const { target } = input;
	if (hasRole(target.role, "root")) {
		throw new AdminError(
			403,
			"TARGET_IMMUNE",
			"The owner can not get a strike."
		);
	}
	await UserModel.updateOne(
		{ _id: target.id },
		{ $set: { updatedAt: new Date() } },
		{ session }
	);
	if (input.incidentKey) {
		const known = await StrikeModel.exists({
			incidentKey: input.incidentKey,
		}).session(session);
		if (known) {
			return null;
		}
	}
	const settings = await getStrikeSettings(session);
	const active =
		(await StrikeModel.countDocuments({
			removedAt: null,
			userId: target.id,
		}).session(session)) + 1;
	const { banned, pendingBan, waiting } = await outcomeOf(
		input,
		active,
		settings,
		now,
		session
	);
	if (banned || waiting) {
		// The newest strike at the limit is the one that waits, or none does.
		await StrikeModel.updateMany(
			{ confirm: "waiting", userId: target.id },
			{ $set: { confirm: null } },
			{ session }
		);
	}
	const [doc] = await StrikeModel.create(
		[
			{
				confirm: waiting ? "waiting" : null,
				createdAt: now,
				evidence: input.evidence || null,
				givenById: input.giver?.id ?? null,
				...(input.incidentKey ? { incidentKey: input.incidentKey } : {}),
				pendingBan,
				reason: input.reason,
				reviewId: input.reviewId ?? null,
				serverId: input.server?.id ?? null,
				serverName: input.server?.name ?? null,
				source: input.source,
				steamId: target.steamId,
				targetRole: target.role,
				userId: target.id,
			},
		],
		{ session }
	);
	if (!doc) {
		throw new Error("strike insert failed");
	}
	const result: StrikeResult = {
		active,
		banned,
		id: String(doc._id),
		limit: settings.limit,
		pending: pendingBan !== null,
		waiting,
	};
	const count = strikeCountText(active, settings.limit);
	const next = waiting ? " [permanent ban waits for confirmation]" : "";
	await logStaffAction(
		input.giver ?? STRIKE_SYSTEM,
		`gave ${strikeLabel(target)} a strike, ${count} (${input.reason})${next}`,
		{ hostname: input.server?.name, session }
	);
	await tellPlayer(input, result, settings, session);
	if (waiting) {
		await tellConfirmers(input, count, session);
	}
	return result;
}

/**
 * After the commit of a strike: write the ban it ordered, and wake the game
 * server the player is on so its notice arrives now. Never throws: the strike
 * stands, and the job retries a ban that failed.
 */
export async function afterStrike(
	strike: Pick<StrikeResult, "id" | "pending"> & { steamId: string },
	now: Date
): Promise<void> {
	await bumpRevs(strike.steamId, ["bans"], revFromDate(now)).catch(
		(error: unknown) => {
			logEvent("warn", { action: "admin.strike.rev_bump_failed" }, error);
		}
	);
	if (strike.pending) {
		await runStrikeBan(strike.id, now).catch((error: unknown) => {
			logEvent(
				"error",
				{ action: "admin.strike.ban_failed", strikeId: strike.id },
				error
			);
		});
	}
}

/** The checks of a strike given on the website; throws when it is refused. */
export function assertMayStrike(
	actor: StaffActor & { role: Role },
	target: { _id: unknown; name: string; role?: string; steamId?: string }
): void {
	if (String(target._id) === String(actor.id)) {
		throw new AdminError(
			400,
			"CANNOT_MODIFY_SELF",
			"You can not give yourself a strike."
		);
	}
	if (hasRole(target.role, "root")) {
		throw new AdminError(
			403,
			"TARGET_IMMUNE",
			"The owner can not get a strike."
		);
	}
	if (!outranks(actor.role, target.role)) {
		throw new AdminError(
			403,
			"FORBIDDEN",
			"You can only give a strike to someone below your own role."
		);
	}
	if (!target.steamId) {
		throw new AdminError(400, "NO_STEAM_ID", "This user has no SteamID");
	}
}

/** POST /api/admin/users/:id/strikes: a strike from the player's admin page. */
export async function giveStrike(
	actor: StaffActor & { role: Role },
	target: StrikeTarget,
	input: StrikeInput,
	now = new Date()
): Promise<StrikeGivenResponse> {
	const scope = await staffScopeOf(actor);
	const result = await withTransaction(
		async (session) =>
			await recordStrike(
				{
					banMinutes: input.banMinutes,
					evidence: input.evidence,
					giver: actor,
					incidentKey: null,
					reason: input.reason,
					scope,
					source: "website",
					target,
				},
				now,
				session
			)
	);
	if (!result) {
		throw new Error("a website strike has no incident key");
	}
	await afterStrike({ ...result, steamId: target.steamId }, now);
	const { active, banned, id, limit, waiting } = result;
	return { active, banned, id, limit, ok: true, waiting };
}
