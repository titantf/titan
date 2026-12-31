// Tickets and bug reports opened outside the website: from the Discord bot
// (/bug, /ticket) and the Steam bot's chat (!bug, !ticket). The bots send who
// asked (a Discord or Steam id) and what they wrote; the ticket is the same
// one the website makes, for the same account, under the same limit. The bots
// have no session, so the ban lockout (lib/ban-gate.ts) is checked here.
import { AccountModel, ProfileModel, UserModel } from "@hype/db";
import { cutText } from "@hype/game-contract";

import { banLockoutOf } from "../../lib/ban-gate";
import { hitMongo } from "../../lib/rate-limit";
import type {
	ChatTicketAnswer,
	ChatTicketBody,
	DiscordTicketBody,
} from "./chat-ticket-schemas";
import { SITE_URL } from "./constants";
import type { ObjectIdType } from "./mongo";
import { submitBugReport } from "./submissions/reports";
import { dropStoredFiles, storeDiscordFiles } from "./ticket-attachments";
import {
	type Actor,
	createUserTicket,
	type OpenTicketInput,
	ticketHref,
} from "./tickets";

/** The website's new-ticket limit (routes/support/tickets.ts), shared with it. */
export const TICKET_CREATE_LIMIT = {
	key: "support.ticket.create",
	max: 5,
	windowMs: 10 * 60_000,
} as const;

const NO_SUBJECT_MAX = 80;

const refused = (
	status: Exclude<ChatTicketAnswer["status"], "opened">
): ChatTicketAnswer => ({ skipped: [], status, ticket: null });

async function actorOfUser(
	userId: ObjectIdType | string
): Promise<Actor | null> {
	const [user, profile] = await Promise.all([
		UserModel.findById(userId, { name: 1, role: 1, steamId: 1 }).lean(),
		ProfileModel.findOne({ userId }, { name: 1, steamId: 1 }).lean(),
	]);
	return user
		? {
				name: profile?.name || user.name,
				role: user.role ?? "user",
				steamId: profile?.steamId ?? user.steamId ?? null,
				userId: String(user._id),
			}
		: null;
}

/** Why this account may not open a ticket now, or null. */
async function refusalOf(actor: Actor): Promise<ChatTicketAnswer | null> {
	const { role, steamId, userId } = actor;
	if (await banLockoutOf({ id: userId, role, steamId })) {
		return refused("banned");
	}
	return (await underLimit(userId)) ? null : refused("rate_limited");
}

async function underLimit(userId: string): Promise<boolean> {
	const { key, max, windowMs } = TICKET_CREATE_LIMIT;
	const { count } = await hitMongo(`${key}:u:${userId}`, windowMs);
	return count <= max;
}

/** First line of the message, for a ticket sent without a subject. */
function subjectOf(message: string): string {
	const line = (message.split("\n")[0] ?? "").trim();
	return line.length > NO_SUBJECT_MAX
		? `${cutText(line, NO_SUBJECT_MAX - 1)}…`
		: line;
}

async function open(
	actor: Actor,
	body: ChatTicketBody,
	from: Pick<OpenTicketInput, "attachments" | "source">
): Promise<number> {
	const { number } =
		body.kind === "bug"
			? await submitBugReport(
					actor,
					{
						description: body.message,
						evidence: body.details || "None given",
					},
					from
				)
			: await createUserTicket(
					actor,
					{
						category: "General",
						message: body.message,
						subject: body.subject || subjectOf(body.message),
					},
					from
				);
	return number;
}

const opened = (
	number: number,
	skipped: ChatTicketAnswer["skipped"]
): ChatTicketAnswer => ({
	skipped,
	status: "opened",
	ticket: { number, url: `${SITE_URL}${ticketHref(number)}` },
});

/** /bug or /ticket from a Discord account linked on the website. */
export async function openDiscordTicket(
	discordId: string,
	body: DiscordTicketBody
): Promise<ChatTicketAnswer> {
	const link = await AccountModel.findOne(
		{ accountId: discordId, providerId: "discord" },
		{ userId: 1 }
	).lean();
	const userId = link?.userId;
	const actor = userId ? await actorOfUser(userId) : null;
	if (!actor) {
		return refused("not_linked");
	}
	const refusal = await refusalOf(actor);
	if (refusal) {
		return refusal;
	}
	const { skipped, stored } = await storeDiscordFiles(body.files);
	try {
		const number = await open(actor, body, {
			attachments: stored,
			source: "discord",
		});
		return opened(number, skipped);
	} catch (error) {
		await dropStoredFiles(stored);
		throw error;
	}
}

/** !bug or !ticket in Steam chat, from a Steam account that signed in on the website. */
export async function openSteamTicket(
	steamId: string,
	body: ChatTicketBody
): Promise<ChatTicketAnswer> {
	const user = await UserModel.findOne({ steamId }, { _id: 1 }).lean();
	const actor = user ? await actorOfUser(String(user._id)) : null;
	if (!actor) {
		return refused("not_linked");
	}
	const refusal = await refusalOf(actor);
	if (refusal) {
		return refusal;
	}
	// The reply goes back to the chat it came from.
	return opened(
		await open({ ...actor, steamId }, body, { source: "steam" }),
		[]
	);
}
