// Staff actions on sponsored servers (titantf/titan#672 S4, #956): make a
// registry server sponsored without a ticket or order ("adopted"), remove
// the sponsor, and the sponsor shown on each registry row. Routes:
// routes/servers/admin/sponsors.ts.
import type {
	RegistrySponsor,
	SponsoredServerPlan,
} from "@hype/contracts/staff-sponsored-servers";
import { GameServerModel, ProfileModel, SponsoredServerModel } from "@hype/db";
import type { Types } from "mongoose";

import { notFound } from "../../../lib/http";
import { loadProfileCards } from "../../core/user-cards";
import { syncRoleTitlesSoon } from "../../titles/role-sync-soon";
import { retireAfterChange } from "./plugin-retire";

export interface AdoptInput {
	note: string;
	ownerId: string;
	paidUntil?: Date;
	plan: SponsoredServerPlan;
}

interface SponsorRow {
	gameServerId: Types.ObjectId;
	note?: string | null;
	paidUntil?: Date | null;
	plan: string;
	source: string;
	startedAt: Date;
	steamId?: string | null;
	userId: Types.ObjectId;
}

const SPONSOR_FIELDS = {
	gameServerId: 1,
	note: 1,
	paidUntil: 1,
	plan: 1,
	source: 1,
	startedAt: 1,
	steamId: 1,
	userId: 1,
} as const;

/** Active sponsors keyed by GameServer id, with the owner's name and avatar. */
export async function registrySponsors(
	serverIds: Types.ObjectId[]
): Promise<Map<string, RegistrySponsor>> {
	const out = new Map<string, RegistrySponsor>();
	if (serverIds.length === 0) {
		return out;
	}
	const rows = (await SponsoredServerModel.find({
		active: true,
		gameServerId: { $in: serverIds },
	})
		.select(SPONSOR_FIELDS)
		.lean()) as SponsorRow[];
	const cards = await loadProfileCards(rows.map((r) => r.userId));
	for (const row of rows) {
		const card = cards.get(String(row.userId));
		out.set(String(row.gameServerId), {
			note: row.note ?? "",
			ownerAvatar: card?.avatar ?? "",
			ownerId: String(row.userId),
			ownerName: card?.name ?? "",
			ownerSteamId: row.steamId || card?.steamId || "",
			paidUntil: row.paidUntil ? row.paidUntil.toISOString() : null,
			plan: row.plan as RegistrySponsor["plan"],
			source: row.source as RegistrySponsor["source"],
			startedAt: row.startedAt.toISOString(),
		});
	}
	return out;
}

/** The registry server, or 404. */
async function serverOr404(id: string) {
	const server = await GameServerModel.findById(id)
		.select({ address: 1, legacyId: 1 })
		.lean();
	if (!server) {
		throw notFound("Server not found");
	}
	return server;
}

/** The active sponsor of a server that was just written. */
async function writtenSponsor(serverId: Types.ObjectId) {
	const sponsor = (await registrySponsors([serverId])).get(String(serverId));
	if (!sponsor) {
		throw new Error("sponsored server: row not written");
	}
	return sponsor;
}

/**
 * Change only the staff note of the active sponsor. A sponsor who pays by
 * order keeps the order, so the next payment still moves the end date
 * (./sync); a new owner, plan or date goes through `adoptSponsoredServer`.
 */
export async function noteServerSponsor(
	serverId: string,
	input: { note: string; ownerId: string }
) {
	const server = await serverOr404(serverId);
	const edited = await SponsoredServerModel.updateOne(
		{ active: true, gameServerId: server._id, userId: input.ownerId },
		{ $set: { note: input.note } },
		{ runValidators: true }
	);
	if (edited.matchedCount === 0) {
		throw notFound("This player is not the sponsor of this server any more");
	}
	return { server, sponsor: await writtenSponsor(server._id) };
}

/**
 * Make a server sponsored by `ownerId` (adopted by staff). Replaces any row
 * of the server. Its co-admins stay only while the owner stays the same: they
 * can run the server (./access), and the last owner picked them. So does the
 * start of the owner's time: their maps and changes from before it count as
 * the last owner's (./map-uploads, ./map-review, ./changes).
 */
export async function adoptSponsoredServer(
	serverId: string,
	input: AdoptInput,
	now = new Date()
) {
	const server = await serverOr404(serverId);
	const owner = await ProfileModel.findOne({ userId: input.ownerId })
		.select({ name: 1, steamId: 1, userId: 1 })
		.lean();
	if (!owner) {
		throw notFound("Player not found");
	}
	await SponsoredServerModel.updateOne(
		{ gameServerId: server._id, userId: { $ne: owner.userId } },
		{ $set: { coAdminSteamIds: [] } }
	);
	const fields = {
		active: true,
		endedAt: null,
		note: input.note,
		orderId: null,
		paidUntil: input.paidUntil ?? null,
		plan: input.plan,
		removedById: null,
		source: "adopted" as const,
		steamId: owner.steamId ?? "",
		userId: owner.userId,
	};
	const edited = await SponsoredServerModel.updateOne(
		{ active: true, gameServerId: server._id, userId: owner.userId },
		{ $set: fields },
		{ runValidators: true }
	);
	if (edited.matchedCount === 0) {
		await SponsoredServerModel.updateOne(
			{ gameServerId: server._id },
			{ $set: { ...fields, startedAt: now } },
			{ runValidators: true, upsert: true }
		);
	}
	// The plugins of an owner before this one leave the server.
	await retireAfterChange(serverId);
	// The Sponsor title follows (#945); a replaced owner loses it with the
	// 15-minute role title job.
	syncRoleTitlesSoon(owner.userId);
	return { owner, server, sponsor: await writtenSponsor(server._id) };
}

/** Remove the active sponsor of a server; the row stays as history. */
export async function removeServerSponsor(
	serverId: string,
	staffId: string,
	now = new Date()
) {
	const server = await serverOr404(serverId);
	const row = await SponsoredServerModel.findOneAndUpdate(
		{ active: true, gameServerId: server._id },
		{ $set: { active: false, endedAt: now, removedById: staffId } },
		{ returnDocument: "after" }
	)
		.select({ steamId: 1, userId: 1 })
		.lean();
	if (!row) {
		throw notFound("This server has no sponsor");
	}
	await retireAfterChange(serverId);
	syncRoleTitlesSoon(row.userId);
	return { row, server };
}
