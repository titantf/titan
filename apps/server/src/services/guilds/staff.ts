// Staff tools for guilds: rename (name and/or tag) and disband. The routes
// gate them with requireRole (rename: mod, disband: admin) and pass the
// staff member as `actor`; every action writes its own staff log entry with
// the before and after values and the reason, inside the transaction.
import {
	GuildMemberModel,
	GuildModel,
	mongoose,
	NotificationModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { clearCache } from "../stats/cache";
import type { GuildLean } from "./dto";
import { guildNotFound } from "./errors";
import {
	guildKeys,
	mapDuplicate,
	nameClash,
	nameTaken,
	tagClash,
	tagTaken,
} from "./guards";
import { deleteGuild } from "./ranks";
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
