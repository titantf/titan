// Staff tools for guilds: rename (name and/or tag), a new owner and disband. The
// routes gate them with requireRole (rename: mod, the others: admin) and pass the
// staff member as `actor`; every action writes its own staff log entry with
// the before and after values and the reason, inside the transaction.
import { GUILD_RANK_LABELS } from "@hype/contracts/guilds-limits";
import {
	GuildMemberModel,
	GuildModel,
	mongoose,
	NotificationModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { getActiveBan } from "../core/bans";
import { clearCache } from "../stats/cache";
import type { GuildLean } from "./dto";
import { GuildError, guildChanged, guildNotFound } from "./errors";
import { renameAnnouncement } from "./founding-post";
import {
	guildKeys,
	mapDuplicate,
	nameClash,
	nameTaken,
	tagClash,
	tagTaken,
	targetMember,
} from "./guards";
import { deleteGuild, giveOwnership } from "./ranks";
import { GUILD_LIST_CACHE } from "./stats";

async function loadById(
	id: string,
	session: mongoose.ClientSession
): Promise<GuildLean> {
	const guild = mongoose.isObjectIdOrHexString(id)
		? await GuildModel.findById(id, null, { session }).lean<GuildLean>()
		: null;
	if (!guild) {
		throw guildNotFound();
	}
	return guild;
}

const label = (f: { name: string; tag: string }) => `[${f.tag}] ${f.name}`;

/** Staff (mod): give a guild a new name and/or tag. */
export async function staffRenameGuild(
	actor: StaffActor,
	id: string,
	input: { name?: string; reason: string; tag?: string }
): Promise<GuildLean> {
	try {
		return await withTransaction(async (session) => {
			const guild = await loadById(id, session);
			const set: Record<string, string> = {};
			if (input.tag !== undefined && input.tag !== guild.tag) {
				const { tagLookKey = "" } = guildKeys({ tag: input.tag });
				if (
					await GuildModel.exists(
						tagClash(input.tag, tagLookKey, guild._id)
					).session(session)
				) {
					throw tagTaken();
				}
				set.tag = input.tag;
				set.tagLookKey = tagLookKey;
			}
			if (input.name !== undefined && input.name !== guild.name) {
				const { nameKey = "", nameLookKey = "" } = guildKeys({
					name: input.name,
				});
				if (
					await GuildModel.exists(
						nameClash(nameKey, nameLookKey, guild._id)
					).session(session)
				) {
					throw nameTaken();
				}
				set.name = input.name;
				set.nameKey = nameKey;
				set.nameLookKey = nameLookKey;
			}
			if (Object.keys(set).length === 0) {
				return guild;
			}
			await GuildModel.updateOne(
				{ _id: guild._id },
				{ $set: set },
				{ session }
			);
			const after = { ...guild, ...set } as GuildLean;
			await renameAnnouncement(after, session);
			await logStaffAction(
				actor,
				`renamed guild ${label(guild)} (${String(guild._id)}) to ${label(after)} (${input.reason})`,
				{ session }
			);
			await NotificationModel.create(
				[
					{
						category: "team",
						message: `Staff renamed your guild ${label(guild)} to ${label(after)}. Reason: ${input.reason}`,
						payload: { href: `/guilds/${after.tag}`, tag: after.tag },
						recipientId: guild.ownerId,
						title: "Your guild was renamed",
						type: "guild.renamed",
					},
				],
				{ session }
			);
			return after;
		});
	} catch (error) {
		throw mapDuplicate(error);
	} finally {
		clearCache(GUILD_LIST_CACHE);
	}
}

/**
 * Staff (admin): give a guild to one of its members (#3030). Only for a guild
 * whose owner is banned for good: they can not sign in, so they can not hand it
 * over. The old owner stays in the guild as an officer.
 */
export async function staffNewOwner(
	actor: StaffActor,
	id: string,
	{ reason, userId }: { reason: string; userId: string }
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadById(id, session);
		const from = await targetMember(guild, String(guild.ownerId), session);
		const to = await targetMember(guild, userId, session);
		if (String(from._id) === String(to._id)) {
			throw new GuildError(
				400,
				"ALREADY_OWNER",
				"This player owns the guild already."
			);
		}
		if (!(from.steamId && to.steamId)) {
			throw guildChanged();
		}
		const [ownerBan, memberBan] = await Promise.all([
			getActiveBan(from.steamId),
			getActiveBan(to.steamId),
		]);
		if (!ownerBan?.permanent) {
			throw new GuildError(
				409,
				"OWNER_NOT_BANNED",
				"The owner is not banned for good, so they can hand the guild over themselves."
			);
		}
		if (memberBan) {
			throw new GuildError(
				409,
				"MEMBER_BANNED",
				"This member is banned. Pick another one."
			);
		}
		await giveOwnership(
			guild,
			{ from, to },
			{
				message: `Staff made you the ${GUILD_RANK_LABELS.owner} of ${label(guild)}.`,
			},
			session
		);
		await logStaffAction(
			actor,
			`gave guild ${label(guild)} (${String(guild._id)}) from ${from.steamId} to ${to.steamId} (${reason})`,
			{ session }
		);
	});
	clearCache(GUILD_LIST_CACHE);
}

/** Staff (admin): disband a guild. */
export async function staffDisbandGuild(
	actor: StaffActor,
	id: string,
	reason: string
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadById(id, session);
		const members = await GuildMemberModel.countDocuments(
			{ guildId: guild._id },
			{ session }
		);
		await deleteGuild(guild, {
			byId: actor.id,
			message: `Staff disbanded ${label(guild)}. Reason: ${reason}`,
			session,
		});
		await logStaffAction(
			actor,
			`disbanded guild ${label(guild)} (${String(guild._id)}, ${members} members) (${reason})`,
			{ session }
		);
	});
	clearCache(GUILD_LIST_CACHE);
}
