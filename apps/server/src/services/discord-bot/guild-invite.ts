// `/guild accept:True`: the asker takes the open invite a guild sent them, the
// same as the button on the guild's page (joinGuild). Only ever an invite: a
// guild that is open or takes requests is joined on the website, where the
// player sees what they agree to.
//
// Also the Accept and Decline buttons of an invite sent as a DM (#717,
// ./guild-invite-dm.ts).
import { guildTagSchema } from "@hype/contracts/guilds";
import {
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	type mongoose,
} from "@hype/db";

import { getActiveBan } from "../core/bans";
import { answerGuildInvite } from "../game/players-chat/guild-invites";
import { GuildError } from "../guilds/errors";
import { loadGuildByTag, oid, openPending } from "../guilds/guards";
import { joinGuild } from "../guilds/membership";
import { findAsker } from "./asker";
import type { GuildInviteAnswer, InviteDmAnswer } from "./world-schemas";

async function guildOf(rawTag: string) {
	const tag = guildTagSchema.safeParse(rawTag);
	if (!tag.success) {
		return null;
	}
	try {
		return await loadGuildByTag(tag.data);
	} catch (error) {
		if (error instanceof GuildError && error.status === 404) {
			return null;
		}
		throw error;
	}
}

/** Accept the invite of the guild with this tag, in any case. */
export async function acceptGuildInvite(
	discordId: string,
	rawTag: string
): Promise<GuildInviteAnswer> {
	const asker = await findAsker(discordId);
	if (!asker) {
		return { status: "not_linked" };
	}
	const guild = await guildOf(rawTag);
	if (!guild) {
		return { status: "not_found" };
	}
	// The website has no session for a banned player; the bot asks here.
	if (await getActiveBan(asker.steamId)) {
		return { status: "banned" };
	}
	const joined = {
		name: guild.name,
		status: "joined" as const,
		tag: guild.tag,
	};
	const who = { guildId: guild._id, userId: oid(asker.userId) };
	// Joining uses up the invite. When that answer came too late for the bot,
	// the member was told to try again: tell them they are in (#2205).
	const alreadyIn = async () => Boolean(await GuildMemberModel.exists(who));
	const invite = await GuildPendingModel.exists({
		...who,
		kind: "invite",
		...openPending(new Date()),
	});
	if (!invite) {
		return (await alreadyIn()) ? joined : { status: "no_invite" };
	}
	try {
		await joinGuild(
			{ id: asker.userId, name: asker.name, steamId: asker.steamId },
			guild.tag
		);
	} catch (error) {
		// Full, already in a guild, or changed at that moment: the site's words.
		if (error instanceof GuildError) {
			return (await alreadyIn())
				? joined
				: { message: error.message, status: "refused" };
		}
		throw error;
	}
	return joined;
}

/** The invite is no longer stored, so what became of it is not known. */
const INVITE_GONE: InviteDmAnswer = {
	message:
		"This guild invite is no longer open: it was answered, withdrawn or has lapsed.",
	status: "gone",
};

/**
 * A button of an invite's DM: the player linked to the Discord account that
 * pressed it answers the invite, only if it is theirs. The rest is the answer
 * the game's `!invites` menu gives, which goes through the website's code: a
 * ban, an invite that is no longer open, a full guild.
 */
export async function answerInviteDm(
	discordId: string,
	inviteId: string,
	accept: boolean
): Promise<InviteDmAnswer> {
	const asker = await findAsker(discordId);
	if (!asker) {
		return {
			message: "Your Discord is not linked to an account on the site.",
			status: "not_linked",
		};
	}
	const invite = await GuildPendingModel.findOne(
		{ _id: inviteId, kind: "invite", userId: oid(asker.userId) },
		"guildId"
	).lean<{ guildId: mongoose.Types.ObjectId } | null>();
	const guild = invite
		? await GuildModel.findById(invite.guildId, "tag").lean<{
				tag: string;
			} | null>()
		: null;
	if (!guild) {
		return INVITE_GONE;
	}
	const { message, status } = await answerGuildInvite(
		asker.steamId,
		guild.tag,
		accept
	);
	return { message, status };
}
