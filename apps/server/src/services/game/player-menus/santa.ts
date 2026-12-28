// `!santa`: Secret Santa in game (titantf/titan#1954). It only words the state
// the website page gets (`buildState`), which decides what a player may know
// and when. Picking items and writing a card stay on the website.
import { formatLeft } from "@hype/contracts/guilds-week";
import { fullCents, fullNumber } from "@hype/contracts/number-format";
import {
	nextSantaOpening,
	SANTA_GIFT_MAX_ITEMS,
	type SantaEventView,
	type SantaIncomingView,
	type SantaOutgoingView,
	type SantaParcelItem,
	type SantaPerson,
	type SantaViewer,
} from "@hype/contracts/secret-santa";

import { notFound, tooManyRequests } from "../../../lib/http";
import { hitMongo } from "../../../lib/rate-limit";
import { SANTA_PATH, type SantaActor } from "../../secret-santa/common";
import { openParcel } from "../../secret-santa/delivery";
import { unwrapGift } from "../../secret-santa/parcels";
import { buildState } from "../../secret-santa/views";
import { fitText } from "./screen";
import type { MenuPlayer, MenuRow, MenuScreen, PlayerMenu } from "./types";

const TITLE = "Secret Santa";
const MINUTE_MS = 60_000;
/** Changes a minute: the website's own limit and bucket (routes/secret-santa.ts). */
const ACTS_PER_MINUTE = 30;
const MESSAGE_MAX = 200;
/** Of a card on one page: what is left of a menu beside its title and rows. */
const CARD_PAGE_BYTES = 360;
const CARD_PAGE_RE = /^card(?::([2-9]))?$/;
const MOVED_BACK =
	"Nobody was left to match you with, so your gift is back in your inventory.";
const NOT_DELIVERED =
	"The gift you put in could not be delivered, so its items are back in your inventory.";

interface Side {
	event: SantaEventView;
	now: number;
	viewer: SantaViewer;
}

/** The services take the name of a player from the profile, not from here. */
const actorOf = ({ actor, steamId, userId }: MenuPlayer): SantaActor => ({
	name: "",
	role: actor.role,
	steamId,
	userId: String(userId),
});

/** The player's side of the event; null when none is on. */
async function sideOf(player: MenuPlayer): Promise<Side | null> {
	const { event, now, viewer } = await buildState(actorOf(player), new Date());
	return event && viewer ? { event, now: Date.parse(now), viewer } : null;
}

const timeTo = (iso: string, now: number): string => {
	const left = Date.parse(iso) - now;
	return left < MINUTE_MS ? "under a minute" : formatLeft(left);
};

const nextYear = (now: number): string =>
	`Joining opens again in ${timeTo(nextSantaOpening(now), now)}.`;

const players = (count: number): string =>
	`${fullNumber(count)} ${count === 1 ? "player" : "players"}`;

/** The player's gift while it is in a parcel or was opened, not once it came back. */
const giftIn = ({ outgoing }: SantaViewer): SantaOutgoingView | null =>
	outgoing && outgoing.state !== "returned" ? outgoing : null;

/** Until the last match has run, a gift may still get another recipient. */
const matchPending = ({ entry, recipient }: SantaViewer): boolean =>
	entry !== null && entry.state !== "returned" && !recipient;

const nameOf = (santa?: SantaPerson | null): string =>
	santa?.name ?? "a player";

const itemLines = (items: SantaParcelItem[]): string =>
	items.map(({ name }) => `- ${name}`).join("\n");

/** Where the player's own gift is, as far as they may know. */
function giftStatus({ event, viewer }: Side): string {
	const name = viewer.recipient?.name;
	if (viewer.outgoing?.state === "opened") {
		return viewer.outgoing.autoDelivered
			? `The gift you put in was delivered to ${name ?? "your recipient"}.`
			: `${name ?? "Your recipient"} opened the gift you put in.`;
	}
	if (name) {
		return `Your gift goes to ${name}, who has not opened it yet.`;
	}
	if (viewer.entry?.state === "matched") {
		return "Your gift is in and has a recipient. Who it is stays a secret until gifts open.";
	}
	return event.stage === "join"
		? "Your gift is in. You are matched as soon as another player puts one in."
		: "Your gift is in. The last match is running now.";
}

function joinText(side: Side): string[] {
	const { event, now, viewer } = side;
	const closes = `Joining closes in ${timeTo(event.schedule.signupClosesAt, now)}.`;
	if (giftIn(viewer)) {
		return [
			giftStatus(side),
			`Gifts open in ${timeTo(event.schedule.opensAt, now)}. ${closes}`,
		];
	}
	return [
		`You have not joined yet. ${players(event.joinedCount)} joined so far.`,
		`Next: put in a gift on the website. Pick 1 to ${SANTA_GIFT_MAX_ITEMS} of your items, each worth more than ${fullCents(event.minItemValueCents)}.`,
		closes,
	];
}

const closedText = (event: SantaEventView): string =>
	`Joining is closed. ${players(event.joinedCount)} joined in ${event.year}.`;

const cameBack = ({ outgoing }: SantaViewer): boolean =>
	outgoing?.returnedReason === "solo";

function waitingText(side: Side): string[] {
	const { event, now, viewer } = side;
	const opens = `Gifts open in ${timeTo(event.schedule.opensAt, now)}.`;
	if (giftIn(viewer)) {
		return [giftStatus(side), opens];
	}
	return cameBack(viewer)
		? [MOVED_BACK, nextYear(now)]
		: [closedText(event), opens];
}

function incomingText(
	{ event, now }: Side,
	{ autoDelivered, santa, state }: SantaIncomingView
): string[] {
	if (state === "wrapped") {
		return [
			"A gift is here for you. Next: open it to see what is inside and who sent it.",
			event.stage === "open"
				? `Not opened, it goes to your inventory by itself in ${timeTo(event.schedule.deliverAt, now)}.`
				: "Not opened, it goes to your inventory by itself soon.",
		];
	}
	return [
		autoDelivered
			? `Your gift from ${nameOf(santa)} went to your inventory by itself.`
			: `You opened your gift from ${nameOf(santa)}. The items are in your inventory.`,
	];
}

/** What became of the gift the player put in. Empty without one. */
function ownGift(side: Side): string {
	if (giftIn(side.viewer)) {
		return giftStatus(side);
	}
	return side.viewer.outgoing?.returnedReason === "refused"
		? NOT_DELIVERED
		: "";
}

/** From opening day on, and when the event is over. */
function openText(side: Side): string[] {
	const { event, now, viewer } = side;
	const { entry, incoming } = viewer;
	if (matchPending(viewer)) {
		return ["The last match is still running. Look again in a minute."];
	}
	const own = ownGift(side);
	if (incoming) {
		const next = incoming.canOpen ? "" : nextYear(now);
		return [...incomingText(side, incoming), own, next];
	}
	if (cameBack(viewer)) {
		return [MOVED_BACK, nextYear(now)];
	}
	return entry?.state === "matched"
		? ["There is no gift for you in this event.", own, nextYear(now)]
		: [closedText(event), nextYear(now)];
}

const cancelledText = ({ event, viewer }: Side): string[] => [
	`Secret Santa ${event.year} was cancelled.`,
	viewer.outgoing?.returnedReason === "cancelled"
		? "Your gift came back: its items are in your inventory."
		: "",
	event.cancelReason ?? "",
];

function homeText(side: Side): string[] {
	const { event, now } = side;
	switch (event.stage) {
		case "upcoming":
			return [
				"Joining has not opened yet.",
				`It opens in ${timeTo(event.schedule.signupOpensAt, now)}. Then you can put in a gift.`,
			];
		case "join":
			return joinText(side);
		case "waiting":
			return waitingText(side);
		case "open":
			return openText(side);
		case "done":
			return [`Secret Santa ${event.year} is over.`, ...openText(side)];
		default:
			return cancelledText(side);
	}
}

const HOW_ROW: MenuRow = { id: "how", kind: "page", text: "How it works" };

function homeRows({ viewer }: Side): MenuRow[] {
	const { incoming } = viewer;
	const rows: MenuRow[] = [];
	if (incoming?.canOpen) {
		rows.push({
			confirm:
				"The items go to your inventory, and you see who your Secret Santa is.",
			gap: true,
			id: "open",
			kind: "act",
			text: "Open my gift",
			yes: "Open it",
		});
	}
	if (incoming?.state === "opened") {
		rows.push(
			{ id: "got", kind: "page", text: "What I got" },
			{ id: "inv", kind: "cmd", text: "My inventory" }
		);
	}
	if (giftIn(viewer)) {
		rows.push({ id: "gift", kind: "page", text: "The gift I put in" });
	}
	return [...rows, HOW_ROW];
}

const noEventText = (now: number): string[] => [
	"There is no Secret Santa right now. It runs every December.",
	`Joining opens in ${timeTo(nextSantaOpening(now), now)}.`,
];

const HOW: MenuScreen = {
	rows: [],
	site: SANTA_PATH,
	text: [
		`Put 1 to ${SANTA_GIFT_MAX_ITEMS} of your items in a gift. It goes to another player who joined, and somebody else's gift comes to you.`,
		"Who gives to whom is a secret. On opening day you see who yours goes to. Open the one you got to see who sent it.",
		"Picking the items, swapping them and writing a card is done on the website.",
	],
	title: `${TITLE} -> How it works`,
};

function giftScreen(side: Side): MenuScreen {
	const gift = giftIn(side.viewer);
	if (!gift) {
		throw notFound();
	}
	const rows: MenuRow[] = gift.canUnwrap
		? [
				{
					confirm:
						"The items go back to your inventory and you leave Secret Santa. You can join again with a new gift until joining closes.",
					id: "take",
					kind: "act",
					text: "Take my gift back",
					yes: "Take it back",
				},
			]
		: [];
	return {
		rows,
		site: SANTA_PATH,
		text: [
			giftStatus(side),
			itemLines(gift.items),
			gift.canChange ? "Swap the items or the card on the website." : "",
		],
		title: `${TITLE} -> Your gift`,
	};
}

/** The gift the player opened. */
function openedOf({ viewer: { incoming } }: Side): SantaIncomingView {
	if (incoming?.state !== "opened") {
		throw notFound();
	}
	return incoming;
}

function gotScreen(side: Side): MenuScreen {
	const { card, items, santa } = openedOf(side);
	return {
		rows: card ? [{ id: "card", kind: "page", text: "Read the card" }] : [],
		site: SANTA_PATH,
		text: [`From ${nameOf(santa)}:`, itemLines(items ?? [])],
		title: `${TITLE} -> What you got`,
	};
}

/** How much of `text` fits a page, to the end of a word when there is one. */
function cardCut(text: string): number {
	let end = 0;
	let used = 0;
	for (const letter of text) {
		used += Buffer.byteLength(letter);
		if (used > CARD_PAGE_BYTES) {
			const space = text.lastIndexOf(" ", end);
			return space > end / 2 ? space : end;
		}
		end += letter.length;
	}
	return end;
}

/** A card is up to 500 characters: more than one menu page can show. */
function cardPages(card: string): string[] {
	const pages: string[] = [];
	let rest = card.trim();
	while (rest) {
		const cut = cardCut(rest);
		pages.push(rest.slice(0, cut));
		rest = rest.slice(cut).trimStart();
	}
	return pages;
}

function cardScreen(side: Side, number: number): MenuScreen {
	const pages = cardPages(openedOf(side).card ?? "");
	const text = pages[number - 1];
	if (!text) {
		throw notFound();
	}
	return {
		rows:
			number < pages.length
				? [{ id: `card:${number + 1}`, kind: "page", text: "Read on" }]
				: [],
		text: [text],
		title: `${TITLE} -> The card`,
	};
}

async function screen(player: MenuPlayer, page: string): Promise<MenuScreen> {
	if (page === "how") {
		return HOW;
	}
	const side = await sideOf(player);
	if (page === "") {
		return {
			rows: side ? homeRows(side) : [HOW_ROW],
			site: SANTA_PATH,
			text: side ? homeText(side) : noEventText(Date.now()),
			title: TITLE,
		};
	}
	if (!side) {
		throw notFound();
	}
	if (page === "gift") {
		return giftScreen(side);
	}
	const card = CARD_PAGE_RE.exec(page);
	if (card) {
		return cardScreen(side, Number(card[1] ?? 1));
	}
	if (page === "got") {
		return gotScreen(side);
	}
	throw notFound();
}

async function openGift(player: MenuPlayer): Promise<string> {
	await openParcel(actorOf(player), new Date());
	// True for a second try too: the gift is open then, and nothing moves.
	const incoming = (await sideOf(player))?.viewer.incoming;
	const names = (incoming?.items ?? []).map(({ name }) => name).join(", ");
	return fitText(
		`Your gift from ${nameOf(incoming?.santa)} is in your inventory: ${names}`,
		MESSAGE_MAX
	);
}

const ACTIONS: Record<string, (player: MenuPlayer) => Promise<string>> = {
	open: openGift,
	take: async (player) => {
		await unwrapGift(actorOf(player), new Date());
		return "Taken back. The items are in your inventory.";
	},
};

export const santaMenu: PlayerMenu = {
	act: async (player, { action }) => {
		const run = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined;
		if (!run) {
			throw notFound("That is no longer there.");
		}
		const bucket = `santa.mutate:u:${String(player.userId)}`;
		if ((await hitMongo(bucket, MINUTE_MS)).count > ACTS_PER_MINUTE) {
			throw tooManyRequests("Too many tries. Please wait a minute.");
		}
		// Both change what the first page says, and "gift" may be gone.
		return { message: await run(player), page: "" };
	},
	screen,
};
