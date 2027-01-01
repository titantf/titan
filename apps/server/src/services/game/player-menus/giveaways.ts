// `!giveaways` (titantf/titan#1954): titan.tf/arcade/giveaways as a menu: the
// running giveaways, what each one gives, and joining. Hosting one, the ended
// ones and their fairness data stay on the website.
import type { GiveawayDetail, GiveawayRow } from "@hype/contracts/casino";
import { formatSpan } from "@hype/contracts/contract-time";
import { WINNINGS_NOTE } from "@hype/contracts/gem-withdrawals";
import { htmlToPlainText } from "@hype/contracts/html-text";
import { GiveawayEntryModel } from "@hype/db";
import { PLAYER_MENU_ROWS_MAX } from "@hype/game-contract";

import { badRequest, notFound, tooManyRequests } from "../../../lib/http";
import { hitMongo } from "../../../lib/rate-limit";
import { joinGiveaway } from "../../casino/giveaway-join";
import {
	giveawayDetail,
	listActiveGiveaways,
} from "../../casino/giveaway-reads";
import { plainCredits } from "../../market/trade-post-text";
import type { MenuPlayer, MenuRow, MenuScreen, PlayerMenu } from "./types";

const TITLE = "Giveaways";
const SITE = "/arcade/giveaways";
/** One giveaway, its items, the message of its host. */
const PAGE_RE = /^([gim]):([0-9a-f]{24})$/;
const JOIN_RE = /^join:([0-9a-f]{24})$/;

/** The website's own limit (routes/casino.ts), on the same count. */
const JOIN_LIMIT = { key: "casino.giveaway.join", max: 30, windowMs: 60_000 };

/** From $100 on a row has no room for cents. */
const WHOLE_DOLLARS_FROM = 10_000;
/** Letters of a giveaway's own title that fit behind "Giveaways -> ". */
const TITLE_ROOM = 35;

const number = (n: number) => n.toLocaleString("en-US");
const entriesText = (n: number) =>
	`${number(n)} ${n === 1 ? "entry" : "entries"}`;

const msLeft = ({ endsAt }: GiveawayRow) => Date.parse(endsAt) - Date.now();
const isRunning = (g: GiveawayRow) => g.status === "active" && msLeft(g) > 0;
const isFull = (g: GiveawayRow) =>
	g.maxEntries > 0 && g.entryCount >= g.maxEntries;
const canJoin = (g: GiveawayDetail) =>
	isRunning(g) &&
	!(g.entered || g.isHost || isFull(g) || g.canEnterAt || g.readOnly);

/* ---------------------------------- list ---------------------------------- */

function shortCredits(cents: number): string {
	const text = plainCredits(cents);
	return cents >= WHOLE_DOLLARS_FROM ? text.slice(0, -".00".length) : text;
}

/** Only the largest unit: "3 h". */
const shortSpan = (ms: number) =>
	formatSpan(ms).split(" ").slice(0, 2).join(" ");

function listRow(
	g: GiveawayRow,
	userId: string,
	joined: ReadonlySet<string>
): MenuRow {
	const own = g.host?.id === userId ? "Yours" : "";
	const marks = [g.guild ? "Guild" : "", joined.has(g.id) ? "Joined" : own];
	const state = marks
		.filter(Boolean)
		.map((mark) => `${mark}: `)
		.join("");
	return {
		id: `g:${g.id}`,
		kind: "page",
		text: `${state}${shortCredits(g.pot)}, ${shortSpan(msLeft(g))}, ${number(g.entryCount)} in`,
	};
}

async function firstPage({ actor, userId }: MenuPlayer): Promise<MenuScreen> {
	// One that is over stays "active" until the next draw job.
	const running = (await listActiveGiveaways({ viewer: actor })).filter(
		isRunning
	);
	const shown = running.slice(0, PLAYER_MENU_ROWS_MAX);
	if (shown.length === 0) {
		return {
			rows: [],
			site: SITE,
			text: [
				"No giveaways right now.",
				"Players host them on the website.",
				WINNINGS_NOTE,
			],
			title: TITLE,
		};
	}
	const entries = await GiveawayEntryModel.find({
		giveawayId: { $in: shown.map(({ id }) => id) },
		userId,
	})
		.select({ giveawayId: 1 })
		.lean();
	const joined = new Set(entries.map(({ giveawayId }) => String(giveawayId)));
	return {
		rows: shown.map((g) => listRow(g, actor.id, joined)),
		site: SITE,
		text: [
			`${running.length} running, you joined ${joined.size}. Joining is free.`,
			"Each row: prize, time left, players in.",
			WINNINGS_NOTE,
			shown.length < running.length
				? `These ${shown.length} end first. The rest is on the website.`
				: "",
		],
		title: TITLE,
	};
}

/* ------------------------------ one giveaway ------------------------------ */

const siteOf = (g: GiveawayDetail) => `${SITE}/${g.id}`;
const titleOf = (g: GiveawayDetail) => `${TITLE} -> ${g.title}`;

/** "Fancy Hat worth $5.00", "3 items worth $12.50". */
function prizeText({ items, pot }: GiveawayDetail): string {
	const [only] = items;
	const what =
		only && items.length === 1 ? only.name : `${number(items.length)} items`;
	return `${what} worth ${plainCredits(pot)}`;
}

function endedText(g: GiveawayDetail, userId: string): string {
	if (g.status === "active") {
		return "It is over. The winner is drawn in a moment.";
	}
	if (g.returnedToHost) {
		return g.fromPool
			? "It is over. There was no winner, so the items are back in the prize pool."
			: "It is over. There was no winner, so the host got the items back.";
	}
	return g.winner?.id === userId
		? "You won! The items are in your inventory."
		: `It is over. ${g.winner?.name ?? "Another player"} won.`;
}

function stateText(g: GiveawayDetail, userId: string): string {
	if (!isRunning(g)) {
		return endedText(g, userId);
	}
	if (g.entered) {
		return "You are in. Good luck!";
	}
	if (g.isHost) {
		return "This is your giveaway, so you can not join it.";
	}
	if (isFull(g)) {
		return "It is full.";
	}
	if (g.canEnterAt) {
		return Date.parse(g.canEnterAt) < Date.parse(g.endsAt)
			? `You are new in the guild. You can join in ${formatSpan(Date.parse(g.canEnterAt) - Date.now())}.`
			: "You are too new in the guild for this one.";
	}
	return g.readOnly
		? "Only members of the guild can join it."
		: "You are not in yet. Joining is free.";
}

function countText(g: GiveawayDetail): string {
	const entries =
		g.maxEntries > 0
			? `${number(g.entryCount)} of ${number(g.maxEntries)} entries`
			: entriesText(g.entryCount);
	return isRunning(g)
		? `Ends in ${formatSpan(msLeft(g))}, ${entries}.`
		: `${entries}.`;
}

function joinRow(g: GiveawayDetail): MenuRow {
	const last = g.maxEntries > 0 && g.entryCount + 1 >= g.maxEntries;
	return {
		confirm: [
			"One entry, for free. You can not take it back.",
			g.items.length === 1
				? "One player wins the item."
				: "One player wins all the items.",
			last ? "This is the last entry: the winner is drawn at once." : "",
		]
			.filter(Boolean)
			.join("\n\n"),
		gap: true,
		id: `join:${g.id}`,
		kind: "act",
		text: "Join this giveaway",
		yes: "Join",
	};
}

const messageOf = (g: GiveawayDetail) => htmlToPlainText(g.messageHtml).trim();

function giveawayPage(g: GiveawayDetail, userId: string): MenuScreen {
	const rows: MenuRow[] = [];
	if (canJoin(g)) {
		rows.push(joinRow(g));
	}
	if (g.items.length > 1) {
		rows.push({
			id: `i:${g.id}`,
			kind: "page",
			text: `See the ${number(g.items.length)} items`,
		});
	}
	if (messageOf(g)) {
		rows.push({
			id: `m:${g.id}`,
			kind: "page",
			text: "Read the host's message",
		});
	}
	return {
		rows,
		site: siteOf(g),
		text: [
			g.title.length > TITLE_ROOM ? g.title : "",
			g.guild ? "Guild only: other players do not see it." : "",
			stateText(g, userId),
			`Prize: ${prizeText(g)}.`,
			countText(g),
			g.host ? `Hosted by ${g.host.name}.` : "",
		],
		title: titleOf(g),
	};
}

/** Copies that look the same share a row; the most valuable ones come first. */
function itemsPage(g: GiveawayDetail): MenuScreen {
	const counts = new Map<string, number>();
	for (const { name, price } of g.items) {
		// The price goes first: a long name is what gets cut.
		const text = `${plainCredits(price)} ${name}`;
		counts.set(text, (counts.get(text) ?? 0) + 1);
	}
	const rows = [...counts].map(
		([text, copies], i): MenuRow => ({
			id: `item:${i}`,
			kind: "info",
			text: copies > 1 ? `${number(copies)}x ${text}` : text,
		})
	);
	return {
		rows: rows.slice(0, PLAYER_MENU_ROWS_MAX),
		site: siteOf(g),
		text: [
			`One player wins all of it: ${prizeText(g)}.`,
			rows.length > PLAYER_MENU_ROWS_MAX
				? "These are worth the most. The rest is on the website."
				: "",
		],
		title: `${TITLE} -> Items`,
	};
}

const messagePage = (g: GiveawayDetail): MenuScreen => ({
	rows: [],
	site: siteOf(g),
	text: [messageOf(g) || "The host left no message."],
	title: `${TITLE} -> Message`,
});

/* ---------------------------------- join ---------------------------------- */

async function join({ actor }: MenuPlayer, id: string): Promise<string> {
	const { key, max, windowMs } = JOIN_LIMIT;
	const { count } = await hitMongo(`${key}:u:${actor.id}`, windowMs);
	if (count > max) {
		throw tooManyRequests("Too many tries. Wait a minute, then try again.");
	}
	const { drawn, won } = await joinGiveaway(actor, id);
	if (won) {
		return "You won this giveaway! The items are in your inventory.";
	}
	return drawn
		? "Yours was the last entry. The winner is drawn: not you this time."
		: "You have entered this giveaway. Good luck!";
}

export const giveawaysMenu: PlayerMenu = {
	act: async (player, { action }) => {
		const id = JOIN_RE.exec(action)?.[1];
		if (!id) {
			throw badRequest("This can not be done in game.");
		}
		return { message: await join(player, id), page: `g:${id}` };
	},
	// The website asks for 18 or older on every arcade page.
	adult: true,
	screen: async (player, page) => {
		if (page === "") {
			return firstPage(player);
		}
		const [, kind, id] = PAGE_RE.exec(page) ?? [];
		const g = id ? await giveawayDetail(id, player.actor) : null;
		if (!g) {
			throw notFound("This giveaway is gone.");
		}
		if (kind === "i") {
			return itemsPage(g);
		}
		return kind === "m" ? messagePage(g) : giveawayPage(g, player.actor.id);
	},
};
