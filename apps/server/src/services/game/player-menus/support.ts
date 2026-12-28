// `!support` (titantf/titan#1954): the player's open tickets, the messages of
// one, an answer and a new ticket. The tickets are the website's, for the same
// account and under the same limits (routes/support/tickets.ts).
import { formatSpan } from "@hype/contracts/contract-time";
import { htmlToPlainText } from "@hype/contracts/html-text";
import { ticketCategoryLabel } from "@hype/contracts/support";
import { ProfileModel, TICKET_STATUS } from "@hype/db";

import { badRequest, notFound, tooManyRequests } from "../../../lib/errors";
import { hitMongo } from "../../../lib/rate-limit";
import {
	TICKET_CATEGORIES,
	TICKET_CATEGORY_GROUPS,
} from "../../support/categories";
import { chatTicketBody } from "../../support/chat-ticket-schemas";
import { TICKET_CREATE_LIMIT } from "../../support/chat-tickets";
import { listUserTickets } from "../../support/ticket-list";
import {
	type Actor,
	createUserTicket,
	getTicketThread,
	replyToTicket,
} from "../../support/tickets";
import type { MenuPlayer, MenuRow, MenuScreen, PlayerMenu } from "./types";

/** The website's limit on answers (routes/support/tickets.ts). */
const TICKET_REPLY_LIMIT = {
	key: "support.ticket.reply",
	max: 20,
	windowMs: 10 * 60_000,
} as const;

const TICKETS_MAX = 50;
const MESSAGES_MAX = 20;
/** Bytes of a message on one page: what the title and the rows leave free. */
const PART_BYTES = 320;

const NEW_PAGE = "new";
const TOPICS_PAGE = "new:";
const TICKET_PAGE_RE = /^t:(\d{1,10})$/;
const MESSAGE_PAGE_RE = /^m:(\d{1,10}):(first|[a-f0-9]{24}):(\d{1,3})$/;
const ANSWER_RE = /^answer:(\d{1,10})$/;
const OPEN = "open:";
/** Pieces of at most 80 characters, so 320 bytes: a longer word has to split. */
const WORD_PIECES_RE = /.{1,80}/gsu;

const PRIVATE_CHAT = "Other players on the server do not see it.";

/** An application needs its own form, which one chat line can not fill in. */
const WEBSITE_TOPIC = "Applying for Staff Position";
const TOPIC_GROUPS = TICKET_CATEGORY_GROUPS.filter(
	({ options }) => !options.includes(WEBSITE_TOPIC)
);

type Thread = Awaited<ReturnType<typeof getTicketThread>>;

interface Message {
	at: Date;
	html: string;
	id: string;
	staff: boolean;
}

/** Always a player: the ticket services then only take their own tickets. */
const actorOf = (
	{ steamId, userId }: MenuPlayer,
	name: string = steamId
): Actor => ({ name, role: "user", steamId, userId: String(userId) });

/** With the name staff read in their alert. */
async function writerOf(player: MenuPlayer): Promise<Actor> {
	const profile = await ProfileModel.findOne(
		{ userId: player.userId },
		{ name: 1 }
	).lean();
	return actorOf(player, profile?.name || player.steamId);
}

/** "5 h": the largest unit is enough for a row. */
const shortSpan = (ms: number) =>
	formatSpan(ms).split(" ").slice(0, 2).join(" ");

const agoOf = (at: Date) => `${shortSpan(Date.now() - at.getTime())} ago`;

function stateOf(status: number): string {
	if (status === TICKET_STATUS.closed) {
		return "Closed. An answer opens it again.";
	}
	return status === TICKET_STATUS.supportReply
		? "Staff answered."
		: "Waiting for staff.";
}

/* ---------------------------------- pages --------------------------------- */

async function listScreen({ userId }: MenuPlayer): Promise<MenuScreen> {
	const { items, total } = await listUserTickets(String(userId), {
		limit: TICKETS_MAX,
		status: "open",
	});
	const answered = items.filter(
		({ status }) => status === TICKET_STATUS.supportReply
	).length;
	return {
		rows: [
			{ gap: true, id: NEW_PAGE, kind: "page", text: "Open a new ticket" },
			...items.map(
				({ number, status, subject }): MenuRow => ({
					id: `t:${number}`,
					kind: "page",
					text: `${status === TICKET_STATUS.supportReply ? "Answered" : "Waiting"}: ${subject}`,
				})
			),
		],
		site: "/tickets",
		text: [
			total === 0
				? "You have no open tickets."
				: `Open tickets: ${total}, answered by staff: ${answered}`,
		],
		title: "Support",
	};
}

const topicsScreen = (): MenuScreen => ({
	rows: TOPIC_GROUPS.map(({ label }) => ({
		id: `${TOPICS_PAGE}${label}`,
		kind: "page",
		text: label,
	})),
	site: "/tickets/new",
	text: ["What is it about?"],
	title: "Support -> New ticket",
});

function topicScreen(label: string): MenuScreen {
	const group = TOPIC_GROUPS.find((one) => one.label === label);
	if (!group) {
		throw notFound();
	}
	return {
		rows: group.options.map((category) => ({
			confirm: `${ticketCategoryLabel(category)}: type in chat what happened, in one message. You can add more to the ticket later. ${PRIVATE_CHAT}`,
			id: `${OPEN}${category}`,
			kind: "say",
			text: ticketCategoryLabel(category),
		})),
		site: "/tickets/new",
		text: ["Pick one, then type your message in chat."],
		title: `Support -> ${label}`,
	};
}

/** The ticket's own text and its answers, the newest first. */
const messagesOf = ({ replies, ticket }: Thread): Message[] =>
	[
		{ at: ticket.createdAt, html: ticket.html, id: "first", staff: false },
		...replies.map(({ createdAt, html, id, staff }) => ({
			at: createdAt,
			html,
			id,
			staff: staff === true,
		})),
	].reverse();

const writerLabel = ({ staff }: Message) => (staff ? "Staff" : "You");

const textOf = ({ html }: Message) =>
	htmlToPlainText(html) || "(only a picture: see it on the website)";

const answerRow = (number: number): MenuRow => ({
	confirm: `Type your answer in chat. ${PRIVATE_CHAT}`,
	gap: true,
	id: `answer:${number}`,
	kind: "say",
	text: "Write an answer",
});

async function ticketScreen(
	player: MenuPlayer,
	number: number
): Promise<MenuScreen> {
	const thread = await getTicketThread(number, actorOf(player));
	const { attachments, status, subject } = thread.ticket;
	const messages = messagesOf(thread);
	return {
		rows: [
			answerRow(number),
			...messages.slice(0, MESSAGES_MAX).map(
				(message): MenuRow => ({
					id: `m:${number}:${message.id}:0`,
					kind: "page",
					text: `${writerLabel(message)}, ${agoOf(message.at)}: ${textOf(message)}`,
				})
			),
		],
		site: `/tickets/${number}`,
		text: [
			stateOf(status),
			attachments.length > 0 ? "Its files are on the website." : "",
			messages.length > MESSAGES_MAX
				? "Older messages are on the website."
				: "",
			subject,
		],
		title: `Support -> Ticket #${number}`,
	};
}

/** `text` in parts that fit a page, between words. */
function partsOf(text: string): string[] {
	const parts: string[] = [];
	let part = "";
	const words = text
		.split(" ")
		.flatMap((word) => word.match(WORD_PIECES_RE) ?? []);
	for (const word of words) {
		const longer = part ? `${part} ${word}` : word;
		if (Buffer.byteLength(longer) > PART_BYTES) {
			parts.push(part);
			part = word;
		} else {
			part = longer;
		}
	}
	return [...parts, part];
}

async function messageScreen(
	player: MenuPlayer,
	number: number,
	id: string,
	index: number
): Promise<MenuScreen> {
	const thread = await getTicketThread(number, actorOf(player));
	const message = messagesOf(thread).find((one) => one.id === id);
	if (!message) {
		throw notFound();
	}
	const parts = partsOf(textOf(message));
	const part = parts[index];
	if (part === undefined) {
		throw notFound();
	}
	const next = index + 1;
	const place = parts.length > 1 ? ` (${next}/${parts.length})` : "";
	const more: MenuRow[] =
		next < parts.length
			? [{ id: `m:${number}:${id}:${next}`, kind: "page", text: "Read on" }]
			: [];
	return {
		rows: [...more, answerRow(number)],
		site: `/tickets/${number}`,
		text: [`${writerLabel(message)}, ${agoOf(message.at)}${place}`, part],
		title: `Support -> Ticket #${number}`,
	};
}

/* --------------------------------- actions -------------------------------- */

/** What was typed, cleaned as on the website; its start is the subject. */
function typedText(typed: string): { message: string; subject: string } {
	const { data } = chatTicketBody.safeParse({
		kind: "ticket",
		message: typed,
		subject: typed,
	});
	if (!data?.subject) {
		throw badRequest("Nothing was sent: type your message in chat.");
	}
	return { message: data.message, subject: data.subject };
}

/** One hit on the window the website's route counts for this account too. */
async function hitLimit(
	{ userId }: MenuPlayer,
	limit: { key: string; max: number; windowMs: number },
	refusal: string
): Promise<void> {
	const { count, resetAt } = await hitMongo(
		`${limit.key}:u:${String(userId)}`,
		limit.windowMs
	);
	if (count > limit.max) {
		throw tooManyRequests(
			`${refusal} Try again in ${shortSpan(resetAt - Date.now())}.`
		);
	}
}

async function openNew(player: MenuPlayer, category: string, typed: string) {
	if (category === WEBSITE_TOPIC || !TICKET_CATEGORIES.includes(category)) {
		throw notFound("This topic does not exist.");
	}
	const text = typedText(typed);
	await hitLimit(
		player,
		TICKET_CREATE_LIMIT,
		"You opened too many tickets in a short time."
	);
	const { number } = await createUserTicket(
		await writerOf(player),
		{ category, ...text },
		{ source: "game" }
	);
	return {
		message: `Ticket #${number} is open. The answer of staff comes to !support and titan.tf/tickets.`,
		page: "",
	};
}

async function answer(player: MenuPlayer, number: number, typed: string) {
	const { message } = typedText(typed);
	await hitLimit(
		player,
		TICKET_REPLY_LIMIT,
		"You sent too many answers in a short time."
	);
	await replyToTicket(number, await writerOf(player), message);
	return {
		message: `Your answer is on ticket #${number}.`,
		page: `t:${number}`,
	};
}

export const supportMenu: PlayerMenu = {
	act: async (player, { action, text }) => {
		const answered = ANSWER_RE.exec(action);
		if (answered) {
			return await answer(player, Number(answered[1]), text);
		}
		if (action.startsWith(OPEN)) {
			return await openNew(player, action.slice(OPEN.length), text);
		}
		throw notFound();
	},
	screen: async (player, page) => {
		if (page === "") {
			return await listScreen(player);
		}
		if (page === NEW_PAGE) {
			return topicsScreen();
		}
		if (page.startsWith(TOPICS_PAGE)) {
			return topicScreen(page.slice(TOPICS_PAGE.length));
		}
		const ticket = TICKET_PAGE_RE.exec(page);
		if (ticket) {
			return await ticketScreen(player, Number(ticket[1]));
		}
		const message = MESSAGE_PAGE_RE.exec(page);
		if (message) {
			const [, number, id = "", index] = message;
			return await messageScreen(player, Number(number), id, Number(index));
		}
		throw notFound();
	},
};
