// Faction mutations by players: ranks, transfer, kick, leave, disband.
// The permission model and its checks are in ./guards.ts.
import { canKickRank, factionCan } from "@hype/contracts/factions-limits";
import {
	FactionMemberModel,
	FactionModel,
	FactionPendingModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { clearCache } from "../stats/cache";
import type { FactionLean } from "./dto";
import { FactionError, factionChanged, rankTooLow } from "./errors";
import type { FactionActor, ObjectId, Session } from "./guards";
import {
	KICK_TEXT,
	loadFactionByTag,
	notifyAll,
	oid,
	opts,
	removeMember,
	requireMember,
	requireRank,
	targetMember,
} from "./guards";
import { afterMembershipChange, FACTION_LIST_CACHE } from "./stats";

/* ---------------------------------- ranks --------------------------------- */

/** Owner makes a member an officer or an officer a member. */
export async function setMemberRank(
	actor: FactionActor,
	tag: string,
	userId: string,
	rank: "officer" | "member"
): Promise<void> {
	await withTransaction(async (session) => {
		const faction = await loadFactionByTag(tag, session);
		await requireRank(faction, actor.id, "promote", session);
		const target = await targetMember(faction, userId, session);
		if (target.rank === "owner") {
			throw new FactionError(
				400,
				"CANNOT_CHANGE_OWNER_RANK",
				"Hand the faction over to change the owner."
			);
		}
		if (target.rank === rank) {
			return;
		}
		const result = await FactionMemberModel.updateOne(
			{ _id: target._id, rank: target.rank },
			{ $set: { rank } },
			opts(session)
		);
		if (result.matchedCount === 0) {
			throw factionChanged();
		}
	});
}

/** Owner hands the faction to another member; the old owner becomes an officer. */
export async function transferOwnership(
	actor: FactionActor,
	tag: string,
	userId: string
): Promise<void> {
	await withTransaction(async (session) => {
		const faction = await loadFactionByTag(tag, session);
		const self = await requireRank(faction, actor.id, "transfer", session);
		if (userId === actor.id) {
			throw new FactionError(
				400,
				"ALREADY_OWNER",
				"You already own this faction."
			);
		}
		const target = await targetMember(faction, userId, session);
		const owner = await FactionModel.updateOne(
			{ _id: faction._id, ownerId: oid(actor.id) },
			{ $set: { ownerId: target.userId } },
			opts(session)
		);
		const promoted = await FactionMemberModel.updateOne(
			{ _id: target._id, rank: target.rank },
			{ $set: { rank: "owner" } },
			opts(session)
		);
		const stepped = await FactionMemberModel.updateOne(
			{ _id: self._id, rank: "owner" },
			{ $set: { rank: "officer" } },
			opts(session)
		);
		if (
			owner.matchedCount === 0 ||
			promoted.matchedCount === 0 ||
			stepped.matchedCount === 0
		) {
			throw factionChanged();
		}
		await notifyAll(
			[
				{
					message: `${actor.name} made you the owner of [${faction.tag}] ${faction.name}.`,
					recipientId: target.userId,
					senderId: actor.id,
					tag: faction.tag,
					title: "You own a faction now",
					type: "faction.owner",
				},
			],
			session
		);
	});
}

/* ------------------------------ kick / leave ------------------------------ */

/** Owner kicks officers and members; an officer kicks members (`canKickRank`). */
export async function kickMember(
	actor: FactionActor,
	tag: string,
	userId: string
): Promise<void> {
	const faction = await withTransaction(async (session) => {
		const f = await loadFactionByTag(tag, session);
		const self = await requireMember(f, actor.id, session);
		if (userId === actor.id) {
			throw new FactionError(
				400,
				"CANNOT_KICK_SELF",
				"Use Leave to leave the faction."
			);
		}
		const target = await targetMember(f, userId, session);
		if (!canKickRank(self.rank, target.rank)) {
			throw rankTooLow(KICK_TEXT[target.rank]);
		}
		await removeMember(f, target, session);
		await notifyAll(
			[
				{
					message: `You were removed from [${f.tag}] ${f.name}.`,
					recipientId: target.userId,
					tag: f.tag,
					title: "Removed from a faction",
					type: "faction.kicked",
				},
			],
			session
		);
		return f;
	});
	await afterMembershipChange(faction._id);
}

/** A member (not the owner) leaves. */
export async function leaveFaction(
	actor: FactionActor,
	tag: string
): Promise<void> {
	const faction = await withTransaction(async (session) => {
		const f = await loadFactionByTag(tag, session);
		const self = await requireMember(f, actor.id, session);
		if (!factionCan(self.rank, "leave")) {
			throw new FactionError(
				409,
				"OWNER_CANNOT_LEAVE",
				"Hand the faction over to another member or disband it first."
			);
		}
		await removeMember(f, self, session);
		return f;
	});
	await afterMembershipChange(faction._id);
}

/* --------------------------------- disband -------------------------------- */

/**
 * Delete a faction with its members and pending rows, and tell the members.
 * Shared by the owner route and the staff route; the caller has checked the
 * right to do it (`ownerId` guards the owner path again inside).
 */
export async function deleteFaction(
	faction: FactionLean,
	{
		ownerId,
		message,
		session,
	}: { message: string; ownerId?: string; session: Session }
): Promise<void> {
	const members = await FactionMemberModel.find(
		{ factionId: faction._id },
		"userId",
		opts(session)
	).lean<{ userId: ObjectId }[]>();
	const removed = await FactionModel.deleteOne(
		ownerId
			? { _id: faction._id, ownerId: oid(ownerId) }
			: { _id: faction._id },
		opts(session)
	);
	if (removed.deletedCount === 0) {
		throw factionChanged();
	}
	await FactionMemberModel.deleteMany(
		{ factionId: faction._id },
		opts(session)
	);
	await FactionPendingModel.deleteMany(
		{ factionId: faction._id },
		opts(session)
	);
	await notifyAll(
		members
			.filter((m) => String(m.userId) !== ownerId)
			.map((m) => ({
				message,
				recipientId: m.userId,
				tag: faction.tag,
				title: "Faction disbanded",
				type: "faction.disbanded",
			})),
		session
	);
}

/** Owner disbands their faction. */
export async function disbandFaction(
	actor: FactionActor,
	tag: string
): Promise<void> {
	await withTransaction(async (session) => {
		const faction = await loadFactionByTag(tag, session);
		await requireRank(faction, actor.id, "disband", session);
		await deleteFaction(faction, {
			message: `[${faction.tag}] ${faction.name} was disbanded by its owner.`,
			ownerId: actor.id,
			session,
		});
	});
	clearCache(FACTION_LIST_CACHE);
}
