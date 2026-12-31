// Staff replies and closes sent back to where a ticket was opened.
//
// A ticket opened from the Discord bot (/bug, /ticket) or the Steam bot's chat
// (!bug, !ticket) gets each staff reply and close queued here, in the same
// transaction as the reply. The Discord presence service (the only service
// that holds the bot token) sends them as DMs; the Steam bot sends them in
// Steam chat. Each bot fetches its own channel through its bot API
// (routes/discord-tickets.ts, routes/steam-chat.ts), claims the rows for a
// while and reports each one sent or not.
import type { TicketSource } from "@hype/contracts/support";
import {
	AccountModel,
	SUPPORT_RELAY_MAX_ATTEMPTS,
	type SupportRelayChannel,
	SupportRelayModel,
} from "@hype/db";
import { cutText } from "@hype/game-contract";

import { logEvent } from "../../lib/request-log";
import { inviteDmDue } from "../discord-bot/guild-invite-dm";
import { SITE_URL } from "./constants";
import type { ClientSession, ObjectIdType } from "./mongo";
import { ticketHref } from "./ticket-replies";

/**
 * A poller holds a row it fetched this long before it can go out again; each
 * further attempt doubles it, so an outage of an hour loses nothing.
 */
export const RELAY_CLAIM_MS = 60_000;
/** Rows one poll takes at most. */
export const RELAY_BATCH = 20;
/** The staff text quoted in a relay (Discord DMs take 2000 characters). */
const RELAY_QUOTE_MAX = 1500;

export interface RelayTicket {
	_id: ObjectIdType;
	number: number;
	source?: TicketSource | null;
	steamId?: string | null;
	subject: string;
	userId: ObjectIdType;
}

export type RelayEvent =
	| { close: boolean; kind: "reply"; message: string }
	| { kind: "closed" };

export interface RelayItem {
	/** The guild invite the message is about: add Accept and Decline. */
	guildInvite?: string;
	id: string;
	/** Discord user id or SteamID64. */
	target: string;
	text: string;
	/** The ticket's number; 0 for a notice not about a ticket. */
	ticket: number;
}

const quote = (s: string): string => {
	const flat = s.trim();
	return flat.length > RELAY_QUOTE_MAX
		? `${cutText(flat, RELAY_QUOTE_MAX - 1)}…`
		: flat;
};

/** The plain-text message the player gets (no markdown: Steam shows it raw). */
export function relayText(
	ticket: RelayTicket,
	event: RelayEvent,
	name = "Ticket"
): string {
	const link = `${SITE_URL}${ticketHref(ticket.number)}`;
	const head = `${name} #${ticket.number} (${ticket.subject})`;
	if (event.kind === "closed") {
		return `${head} was closed by staff. If it is not solved, reply on the site to reopen it: ${link}`;
	}
	const closed = event.close ? " and closed it" : "";
	return `Staff replied to ${head}${closed}:\n\n${quote(event.message)}\n\nReply on the site: ${link}`;
}

/** Where the ticket's owner is reached, or null when there is no way back. */
async function relayTarget(
	ticket: RelayTicket,
	session: ClientSession
): Promise<{ channel: SupportRelayChannel; target: string } | null> {
	if (ticket.source === "steam") {
		return ticket.steamId ? { channel: "steam", target: ticket.steamId } : null;
	}
	if (ticket.source === "discord") {
		const link = await AccountModel.findOne({
			providerId: "discord",
			userId: ticket.userId,
		})
			.select({ accountId: 1 })
			.session(session)
			.lean<{ accountId: string } | null>();
		return link ? { channel: "discord", target: link.accountId } : null;
	}
	return null;
}

/**
 * A staff answer or guild invite that never reached the player leaves a line in
 * the log: the ticket and why, never the player or the text.
 */
const logUndelivered = (
	reason: "attempts-ran-out" | "no-discord-link" | "refused",
	channel: SupportRelayChannel,
	about: { guildInviteId?: unknown; ticketNumber?: number | null }
): void =>
	logEvent("warn", {
		action: "support-relay.undelivered",
		relay: {
			channel,
			...(about.guildInviteId ? { guildInvite: true } : {}),
			reason,
			ticket: about.ticketNumber ?? null,
		},
	});

/**
 * Queue the message for a staff reply or close when the ticket came from
 * Discord or Steam chat (no-op otherwise, or when the Discord link was removed
 * since). Runs inside the reply's transaction.
 */
export async function queueTicketRelay(
	ticket: RelayTicket,
	event: RelayEvent,
	session: ClientSession,
	/** What the message calls the record (./cases.ts). */
	name = "Ticket"
): Promise<void> {
	const to = await relayTarget(ticket, session);
	if (!to) {
		if (ticket.source === "discord") {
			logUndelivered("no-discord-link", "discord", {
				ticketNumber: ticket.number,
			});
		}
		return;
	}
	await SupportRelayModel.create(
		[
			{
				channel: to.channel,
				target: to.target,
				text: relayText(ticket, event, name),
				ticketId: ticket._id,
				ticketNumber: ticket.number,
			},
		],
		{ session }
	);
}

/**
 * Queue a Discord DM that is not about a ticket (the account-deleted notice,
 * #205). Never throws: false when it could not be queued.
 */
export async function queueDiscordNotice(
	target: string,
	text: string
): Promise<boolean> {
	try {
		await SupportRelayModel.create({ channel: "discord", target, text });
		return true;
	} catch {
		return false;
	}
}

/**
 * Up to RELAY_BATCH pending rows of one channel, oldest first, claimed for
 * RELAY_CLAIM_MS or longer. Each claim counts as an attempt; a row claimed
 * SUPPORT_RELAY_MAX_ATTEMPTS times without being sent is marked failed.
 */
export async function claimRelays(
	channel: SupportRelayChannel,
	now = new Date()
): Promise<RelayItem[]> {
	const spent = await SupportRelayModel.find({
		attempts: { $gte: SUPPORT_RELAY_MAX_ATTEMPTS },
		channel,
		claimedUntil: { $lt: now },
		state: "pending",
	})
		.select({ guildInviteId: 1, ticketNumber: 1 })
		.lean();
	if (spent.length > 0) {
		await SupportRelayModel.updateMany(
			{ _id: { $in: spent.map((r) => r._id) }, state: "pending" },
			{ $set: { state: "failed" } }
		);
		for (const row of spent) {
			logUndelivered("attempts-ran-out", channel, row);
		}
	}
	const free = {
		$or: [{ claimedUntil: null }, { claimedUntil: { $lt: now } }],
		channel,
		state: "pending" as const,
	};
	const candidates = await SupportRelayModel.find(free)
		.sort({ createdAt: 1 })
		.limit(RELAY_BATCH)
		.select({
			attempts: 1,
			claimedUntil: 1,
			guildInviteId: 1,
			target: 1,
			ticketId: 1,
		})
		.lean();
	const items: RelayItem[] = [];
	for (const candidate of candidates) {
		const { _id, attempts, guildInviteId, ticketId } = candidate;
		// biome-ignore lint/performance/noAwaitInLoops: one row at a time, see below
		if (guildInviteId && !(await inviteDmDue(candidate, guildInviteId, now))) {
			// Answered, withdrawn or lapsed, not allowed any more, or maybe sent.
			await SupportRelayModel.updateOne(
				{ _id, ...free },
				{ $set: { state: "failed" } }
			);
			continue;
		}
		const until = new Date(now.getTime() + RELAY_CLAIM_MS * 2 ** attempts);
		// One row at a time so two pollers never claim the same row.
		const row = await SupportRelayModel.findOneAndUpdate(
			{ _id, ...free },
			{ $inc: { attempts: 1 }, $set: { claimedUntil: until } },
			{ returnDocument: "after" }
		)
			.populate<{ ticketId: { number: number } | null }>("ticketId", {
				number: 1,
			})
			.lean();
		// Rows keep their record's number since #1629; an older row reads it
		// from the ticket and is skipped when that is gone. A notice made
		// without a ticket (account deleted) goes out with ticket 0.
		if (row && (row.ticketNumber || row.ticketId || !ticketId)) {
			items.push({
				...(row.guildInviteId
					? { guildInvite: String(row.guildInviteId) }
					: {}),
				id: String(row._id),
				target: row.target,
				text: row.text,
				ticket: row.ticketNumber ?? row.ticketId?.number ?? 0,
			});
		}
	}
	return items;
}

/**
 * A bot gives back rows it fetched and did not try (it stops after failures in
 * a row): they wait as if nobody fetched them. Only after their first claim:
 * an earlier try that was not reported may have arrived, so there the try
 * counts and the claim runs out. Returns how many wait again.
 */
export async function releaseRelays(
	channel: SupportRelayChannel,
	ids: string[]
): Promise<number> {
	const { modifiedCount } = await SupportRelayModel.updateMany(
		{ _id: { $in: ids }, attempts: 1, channel, state: "pending" },
		{ $set: { attempts: 0, claimedUntil: null } }
	);
	return modifiedCount;
}

/**
 * A bot's report on one relay of its channel: sent, or failed for good (the
 * player blocks DMs, is not a Steam friend any more). Anything else the bot
 * leaves alone and the row comes back after its claim runs out.
 */
export async function finishRelay(
	channel: SupportRelayChannel,
	id: string,
	sent: boolean
): Promise<boolean> {
	const row = await SupportRelayModel.findOneAndUpdate(
		{ _id: id, channel, state: "pending" },
		{ $set: { claimedUntil: null, state: sent ? "sent" : "failed" } },
		{ projection: { guildInviteId: 1, ticketNumber: 1 } }
	).lean();
	if (row && !sent) {
		logUndelivered("refused", channel, row);
	}
	return row !== null;
}
