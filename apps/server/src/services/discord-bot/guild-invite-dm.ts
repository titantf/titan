// A guild invite as a Discord DM (#717), for a player who linked Discord and
// turned "Titan may message me on Discord" on (`messageMe` on the link row,
// off by default). The DM waits in the same queue as the staff answers
// (../support/relays), made in the invite's transaction: one row per invite,
// so a repeated invite never sends a second one, and neither does a bot that
// stopped before it reported the DM (`inviteDmDue`). The consent and the invite
// are checked again each time the bot fetches the row, so unlinking, turning
// the setting off, or an answer on the website stops it.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { AccountModel, GuildPendingModel, SupportRelayModel } from "@hype/db";

import { discordText } from "../discord-feeds/text";
import { type ObjectId, openPending, type Session } from "../guilds/guards";
import { SITE_URL } from "../support/constants";

const NAME_MAX = 100;
/** The bot gets one invite at most this many times. */
const MAX_TRIES = 3;
/** An unreported DM may be tried again this long after its claim ran out. */
const RETRY_MS = 60_000;

/** The linked Discord accounts whose owner lets the bot message them. */
const REACHABLE = { messageMe: true, providerId: "discord" } as const;

/** The DM of one invite; the bot adds the Accept and Decline buttons. */
export const inviteDmText = (
	guild: { name: string; tag: string },
	sender: string
): string =>
	[
		`${discordText(plainPlayerName(sender) || "A player", NAME_MAX)} invited you to join the guild ${discordText(`[${guild.tag}] ${guild.name}`, NAME_MAX)}.`,
		`Guild page: <${SITE_URL}/guilds/${encodeURIComponent(guild.tag)}>`,
		`You get this because you let Titan message you on Discord. Turn it off: <${SITE_URL}/settings/connections>`,
	].join("\n");

/** Queue the DM of a new invite, in its transaction. No link or no consent: nothing. */
export async function queueInviteDm(
	invite: {
		guild: { name: string; tag: string };
		id: ObjectId;
		sender: string;
		userId: ObjectId;
	},
	session: Session
): Promise<void> {
	const link = await AccountModel.findOne(
		{ ...REACHABLE, userId: invite.userId },
		"accountId",
		{ session }
	).lean<{ accountId: string } | null>();
	if (!link) {
		return;
	}
	await SupportRelayModel.create(
		[
			{
				channel: "discord",
				guildInviteId: invite.id,
				target: link.accountId,
				text: inviteDmText(invite.guild, invite.sender),
			},
		],
		{ session }
	);
}

/**
 * Whether a queued DM may still go out: invite open, same link, consent on.
 *
 * A DM the bot fetched but never reported may have arrived: the bot stopped in
 * between. Discord drops a repeat of the same message only within a few minutes
 * (the nonce in apps/discord-bot/src/dm-relay.ts), so after that it stays
 * unsent. The player still has the notification on the site.
 */
export async function inviteDmDue(
	row: { attempts: number; claimedUntil?: Date | null; target: string },
	inviteId: ObjectId,
	now: Date
): Promise<boolean> {
	const tooLate =
		row.claimedUntil && now.getTime() - row.claimedUntil.getTime() > RETRY_MS;
	if (tooLate || row.attempts >= MAX_TRIES) {
		return false;
	}
	const invite = await GuildPendingModel.findOne(
		{ _id: inviteId, kind: "invite", ...openPending(now) },
		"userId"
	).lean<{ userId: ObjectId } | null>();
	return Boolean(
		invite &&
			(await AccountModel.exists({
				...REACHABLE,
				accountId: row.target,
				userId: invite.userId,
			}))
	);
}
