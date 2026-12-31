// The ban a strike ordered (`pendingBan`, #221): the permanent ban of the
// strike that reached the limit, the 7-day ban of a giver whose role covers
// only some servers, or the timed ban staff gave with a warning.
//
// It goes through `banFromWebsite` like any other website ban, so the Ban
// Board, the staff vote, appeals, trading, renewals and the Discord sync work
// as they always do. The order is cleared in the ban's own transaction: a
// second run finds nothing to do, and a strike taken back in between makes no
// ban. A staff member loses their staff rights first, because staff are never
// locked out of the website (../../lib/ban-gate.ts).
import {
	hasRole,
	highestRole,
	outranks,
	type Role,
} from "@hype/auth/lib/roles";
import type {
	StrikeConfirmedResponse,
	StrikeConfirmInput,
} from "@hype/contracts/strikes";
import { type mongoose, StrikeModel, UserModel } from "@hype/db";
import { isAllServers } from "@hype/db/lib/server-scope";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { notify } from "../core/notifications";
import { assertBanWithinScope, staffScopeOf } from "./ban-scope";
import { banFromWebsite } from "./bans";
import { AdminError } from "./errors";
import { type LogActor, logStaffAction, type StaffActor } from "./logs";
import { removeStaff } from "./staff";
import { queueStaffRefresh } from "./staff-sync";
import { getStrikeSettings } from "./strike-settings";

type Id = string | mongoose.Types.ObjectId;

/** The job leaves younger orders to the request that made them. */
const RETRY_AFTER_MS = 60_000;
const SWEEP_LIMIT = 20;

/** The order was carried out or cancelled while this run was busy. */
class OrderGone extends Error {}

const notFound = () =>
	new AdminError(404, "STRIKE_NOT_FOUND", "This strike does not exist.");

async function loadUser(id: Id) {
	const user = await UserModel.findById(id, {
		name: 1,
		role: 1,
	}).lean<{ name?: string; role?: string | null }>();
	return { name: user?.name ?? "Unknown", role: highestRole(user?.role) };
}

/** Take the staff rights away (website role and in-game grant), logged. */
async function dropStaffRights(
	by: LogActor,
	target: { id: Id; name: string; role: Role; steamId: string }
): Promise<void> {
	const servers = await removeStaff(target.id, target.steamId);
	await logStaffAction(
		by,
		`removed ${target.role} from "${target.steamId}" (${target.name}): strike limit reached`
	);
	await queueStaffRefresh([servers], {
		steamId: target.steamId,
		userId: target.id,
	});
}

/**
 * The ban was refused, and trying again would be refused too. A permanent one
 * waits for someone else to decide; a shorter one is dropped, the strike stays.
 */
async function endOrder(
	strikeId: Id,
	forGood: boolean,
	error: AdminError
): Promise<void> {
	await StrikeModel.updateOne(
		{ _id: strikeId, pendingBan: { $ne: null }, removedAt: null },
		{
			$set: forGood
				? { confirm: "waiting", pendingBan: null }
				: { pendingBan: null },
		}
	);
	logEvent(
		"warn",
		{
			action: "admin.strike.ban_refused",
			code: error.code,
			strikeId: String(strikeId),
		},
		error
	);
}

/**
 * Write the ban a strike ordered. No-op when there is nothing to do; true when
 * a ban was written. Throws when it should be tried again.
 */
export async function runStrikeBan(
	strikeId: Id,
	now = new Date()
): Promise<boolean> {
	const strike = await StrikeModel.findOne({
		_id: strikeId,
		pendingBan: { $ne: null },
		removedAt: null,
	}).lean();
	const order = strike?.pendingBan;
	if (!(strike && order)) {
		return false;
	}
	const by: LogActor = {
		id: order.byId ?? null,
		name: order.byName || "Strike system",
		steamId: order.bySteamId ?? null,
	};
	const target = { ...(await loadUser(strike.userId)), id: strike.userId };
	if (hasRole(target.role, "root")) {
		// Became the owner after the strike: the owner is never banned by one.
		await StrikeModel.updateOne(
			{ _id: strikeId },
			{ $set: { pendingBan: null } }
		);
		return false;
	}
	const forGood = order.auto && order.minutes === 0;
	const { limit } = await getStrikeSettings();
	const reason = order.auto
		? `Strike ${limit} of ${limit}: ${strike.reason}`
		: strike.reason;
	try {
		if (forGood && target.role !== "user") {
			if (by.id) {
				// Checked first: no rights are taken for a ban that is refused.
				await assertBanWithinScope({ id: by.id, steamId: by.steamId }, null);
			}
			await dropStaffRights(by, { ...target, steamId: strike.steamId });
		}
		await banFromWebsite(
			by,
			{
				expiresInMinutes: order.minutes || undefined,
				inTransaction: async (banId, session) => {
					const res = await StrikeModel.updateOne(
						{ _id: strikeId, pendingBan: { $ne: null }, removedAt: null },
						order.auto
							? { $push: { autoBanIds: banId }, $set: { pendingBan: null } }
							: { $set: { banId, pendingBan: null } },
						{ session }
					);
					if (res.modifiedCount === 0) {
						throw new OrderGone();
					}
				},
				reason,
				servers: order.servers?.length ? order.servers : undefined,
				target: {
					id: strike.userId,
					label: `"${strike.steamId}"`,
					steamId: strike.steamId,
				},
			},
			now
		);
		return true;
	} catch (error) {
		if (error instanceof OrderGone) {
			return false;
		}
		if (error instanceof AdminError && error.status < 500) {
			await endOrder(strikeId, forGood, error);
			return false;
		}
		throw error;
	}
}

/** Job: carry out the orders whose request did not get to it. */
export async function sweepStrikeBans(
	now = new Date()
): Promise<{ failed: number; written: number }> {
	const rows = await StrikeModel.find(
		{
			createdAt: { $lte: new Date(now.getTime() - RETRY_AFTER_MS) },
			"pendingBan.minutes": { $gte: 0 },
			removedAt: null,
		},
		{ _id: 1 }
	)
		.sort({ createdAt: 1 })
		.limit(SWEEP_LIMIT)
		.lean();
	const counts = { failed: 0, written: 0 };
	for (const row of rows) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: a few bans, each its own transaction
			counts.written += (await runStrikeBan(row._id, now)) ? 1 : 0;
		} catch (error) {
			counts.failed += 1;
			logEvent(
				"error",
				{ action: "admin.strike.ban_failed", strikeId: String(row._id) },
				error
			);
		}
	}
	return counts;
}

/** The strike said that staff decide about a permanent ban: they decided no. */
const tellDeclined = (userId: Id, session: mongoose.ClientSession) =>
	notify(
		{
			category: "system",
			href: "/bans",
			message:
				"Staff decided not to ban you for good. Your strikes still count, and another one can be a permanent ban.",
			recipientId: userId,
			title: "No permanent ban",
			type: "strike.declined",
		},
		session
	);

/**
 * POST /api/admin/strikes/:id/confirm: make the permanent ban that waits
 * because the giver's role covers only some servers, or leave it at the
 * strike. Needs a role above the player's, on every server.
 */
export async function decideStrikeBan(
	actor: StaffActor & { role: Role },
	strikeId: string,
	input: StrikeConfirmInput,
	now = new Date()
): Promise<StrikeConfirmedResponse> {
	const strike = await StrikeModel.findById(strikeId, {
		targetRole: 1,
		userId: 1,
	}).lean();
	if (!strike) {
		throw notFound();
	}
	const target = await loadUser(strike.userId);
	if (
		String(strike.userId) === String(actor.id) ||
		!(
			outranks(actor.role, target.role) &&
			outranks(actor.role, highestRole(strike.targetRole))
		)
	) {
		throw new AdminError(
			403,
			"FORBIDDEN",
			"Only staff above this player's role can decide this ban."
		);
	}
	if (!isAllServers(await staffScopeOf(actor))) {
		throw new AdminError(
			403,
			"OUTSIDE_STAFF_SCOPE",
			"Your staff role is limited to some servers: someone with rights on every server decides this ban."
		);
	}
	await withTransaction(async (session) => {
		const doc = await StrikeModel.findOneAndUpdate(
			{ _id: strikeId, confirm: "waiting", removedAt: null },
			{
				$set: {
					confirm: input.ban ? "confirmed" : "declined",
					confirmedAt: now,
					confirmedById: actor.id,
					confirmReason: input.reason,
					...(input.ban
						? {
								pendingBan: {
									auto: true,
									byId: actor.id,
									byName: actor.name,
									bySteamId: actor.steamId ?? null,
									minutes: 0,
								},
							}
						: {}),
				},
			},
			{ session }
		).lean();
		if (!doc) {
			throw new AdminError(
				409,
				"STRIKE_NOT_WAITING",
				"This ban is no longer waiting for a decision."
			);
		}
		await logStaffAction(
			actor,
			`${input.ban ? "confirmed" : "declined"} the permanent ban of "${doc.steamId}" (${target.name}) for reaching the strike limit (${input.reason})`,
			{ session }
		);
		if (!input.ban) {
			await tellDeclined(doc.userId, session);
		}
	});
	if (input.ban) {
		await runStrikeBan(strikeId, now).catch((error: unknown) => {
			logEvent("error", { action: "admin.strike.ban_failed", strikeId }, error);
		});
	}
	return { banned: input.ban, ok: true };
}
