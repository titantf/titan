// `!cards` (titantf/titan#1954): the Trading cards page in game: the sets,
// what is missing, and crafting full sets. A craft is the website's saved
// "Auto craft" job. Card art and Chemistry Sets stay on the website.
import { randomBytes } from "node:crypto";

import {
	BULK_DROPS_PAGE,
	BULK_MAX,
	type BulkDrop,
	type BulkJob,
} from "@hype/contracts/bulk-jobs";
import { crateSize, crateText } from "@hype/contracts/card-crate";
import { fullNumber } from "@hype/contracts/number-format";

import { notFound, tooManyRequests } from "../../../lib/errors";
import { hitMongo } from "../../../lib/rate-limit";
import { startCardsJob } from "../../bulk-jobs/start";
import { getBulkJob, listBulkDrops, listBulkJobs } from "../../bulk-jobs/views";
import { listCardSeries } from "../../inventory/card-list";
import { copyName } from "../../inventory/copy-words";
import { cardSetsOf } from "../../medals/progress";
import type { MenuPlayer, MenuRow, MenuScreen, PlayerMenu } from "./types";

const SITE = "/inventory/cards";
const TITLE = "Trading Cards";

/** The website's limit (routes/inventory), on the same counter. */
const CRAFT_LIMIT = { key: "inventory.craft", max: 20, windowMs: 60_000 };

/** Under the 60 rows of a menu, with a button above them. */
const DROPS_SHOWN = Math.min(BULK_DROPS_PAGE, 50);
const NONCE_BYTES = 8;

/** Cards on one page: with the craft rows and "More" it stays under 60. */
const PAGE_SIZE = 50;

/** A set, and the page of its cards when it is not the first. */
const SET_PAGE = /^s:([1-9]\d{0,2})(?::([1-9]))?$/;
const JOB_PAGE = /^j:([0-9a-f]{24})$/;
/** Series, how many sets, and a random part that makes it one craft. */
const CRAFT_ACTION = /^craft:([1-9]\d{0,2}):([1-9]\d{0,5}):[0-9a-f]{16}$/;

const SERIES_NAME = /^Series \d+: /;
const CARD_NAME = /^Trading Card Series \d+: /;

type CardSet = Awaited<ReturnType<typeof listCardSeries>>[number];
type Card = CardSet["cards"][number];

const setsText = (count: number) =>
	`${fullNumber(count)} ${count === 1 ? "set" : "sets"}`;

/** "Titan Maps": a row has no room for "Series 2: Titan Maps". */
const shortTitle = ({ title }: CardSet) => title.replace(SERIES_NAME, "");

/** How many full sets the cards make: as many as the card owned least. */
const fullSets = ({ cards }: CardSet): number =>
	cards.length === 0 ? 0 : Math.min(...cards.map(({ count }) => count));

const running = ({ status }: BulkJob) => status === "running";

/** The newest craft that runs, or that the player did not see on the website. */
async function lastCraft({ userId }: MenuPlayer): Promise<BulkJob | undefined> {
	const { jobs } = await listBulkJobs(String(userId));
	return jobs.find(({ kind }) => kind === "cards");
}

const craftRow = (job: BulkJob): MenuRow => ({
	gap: true,
	id: `j:${job.id}`,
	kind: "page",
	text: running(job)
		? `Crafting: ${job.done} of ${job.total} done`
		: `Your last craft: ${setsText(job.done)}`,
});

/* ---------------------------------- pages --------------------------------- */

function setRow(set: CardSet): MenuRow {
	const sets = fullSets(set);
	const ready = sets > 1 ? `Ready x${sets}` : "Ready";
	const state = sets > 0 ? ready : `${set.owned} of ${set.total}`;
	return {
		id: `s:${set.id}`,
		kind: "page",
		text: `${state}: ${shortTitle(set)}`,
	};
}

async function firstPage(player: MenuPlayer): Promise<MenuScreen> {
	const [all, job] = await Promise.all([
		listCardSeries(player.userId),
		lastCraft(player),
	]);
	const sets = all.filter(({ total }) => total > 0);
	const ready = sets.filter((set) => fullSets(set) > 0);
	const rest = sets.filter((set) => fullSets(set) === 0);
	const none = sets.every(({ owned }) => owned === 0);
	return {
		page: "",
		rows: [...(job ? [craftRow(job)] : []), ...[...ready, ...rest].map(setRow)],
		site: SITE,
		text: [
			none ? "You do not have any trading cards." : "",
			"Craft a full set to get a supply crate. Bigger sets give more rewards.",
			"Cards come from supply drops, supply chests, playing and trading.",
		],
		title: TITLE,
	};
}

function cardRow({ count, itemId, name, quality }: Card): MenuRow {
	const state = count > 0 ? `${fullNumber(count)}x` : "Missing:";
	return {
		id: `c:${itemId}`,
		kind: "info",
		text: `${state} ${quality} ${name.replace(CARD_NAME, "")}`,
	};
}

/** What the shop does with the items of `count` crates, after `before` crafts. */
function resaleText(before: number, count: number): string {
	if (before > 0) {
		return `Items from ${count > 1 ? "these crates" : "this crate"} can't be sold to the shop.`;
	}
	return count > 1
		? "Only items from the first crate can be sold to the shop."
		: "";
}

/** `screen.ts` cuts it at 220 bytes, so the rarities stay on the page. */
function confirmText(set: CardSet, count: number, before: number): string {
	const many = count > 1;
	const { total } = set;
	return [
		`Uses up ${many ? `${fullNumber(count)} of each` : "one of each"} of the ${total} cards of ${shortTitle(set)}, for good.`,
		`You get ${many ? `${fullNumber(count)} supply crates` : "a supply crate"}`,
		`${many ? "each with" : "with"} ${crateSize(total)} random rewards.`,
		"It costs no credits.",
		resaleText(before, count),
	]
		.filter(Boolean)
		.join(" ");
}

/** The random part is the craft's key: one confirm can craft only once. */
const craftAction = (set: CardSet, count: number, before: number): MenuRow => ({
	confirm: confirmText(set, count, before),
	id: `craft:${set.id}:${count}:${randomBytes(NONCE_BYTES).toString("hex")}`,
	kind: "act",
	text: count === 1 ? "Craft one set" : `Craft ${setsText(count)}`,
	yes: count === 1 ? "Craft one set" : `Craft ${setsText(count)}`,
});

function craftRows(set: CardSet, busy: boolean, before: number): MenuRow[] {
	const sets = Math.min(fullSets(set), BULK_MAX);
	if (sets === 0 || busy) {
		const off: MenuRow = {
			gap: true,
			id: "craft",
			kind: "info",
			text: "Craft one set",
		};
		return [off];
	}
	const counts = sets > 1 ? [1, sets] : [1];
	return counts.map((count, at) => ({
		...craftAction(set, count, before),
		gap: at === counts.length - 1,
	}));
}

/** One page of the cards: what is missing first, then in the set's order. */
function cardRows({ cards, id }: CardSet, page: number): MenuRow[] {
	const missing = cards.filter(({ count }) => count === 0);
	const owned = cards.filter(({ count }) => count > 0);
	const end = page * PAGE_SIZE;
	const rows = [...missing, ...owned].slice(end - PAGE_SIZE, end).map(cardRow);
	return cards.length > end
		? [...rows, { id: `s:${id}:${page + 1}`, kind: "page", text: "More" }]
		: rows;
}

async function setPage(
	player: MenuPlayer,
	id: number,
	page: number
): Promise<MenuScreen> {
	const [all, crafted, job] = await Promise.all([
		listCardSeries(player.userId),
		cardSetsOf(player.userId),
		lastCraft(player),
	]);
	const set = all.find((one) => one.id === id && one.total > 0);
	const pages = Math.ceil((set?.cards.length ?? 0) / PAGE_SIZE);
	if (!set || page > pages) {
		throw notFound("This set does not exist.");
	}
	const busy = job !== undefined && running(job);
	const sets = fullSets(set);
	const before = crafted.find(({ series }) => series === id)?.crafted ?? 0;
	return {
		rows: [
			...(page === 1 ? craftRows(set, busy, before) : []),
			...cardRows(set, page),
		],
		site: SITE,
		text: [
			sets > 0
				? `Your cards make ${setsText(sets)}.`
				: `You have ${set.owned} of ${set.total} cards.`,
			pages > 1 ? `Page ${page} of ${pages}.` : "",
			`A full set gives ${crateText(set.total)}.`,
			before > 0 ? `Crafted so far: ${setsText(before)}.` : "",
			sets > 0 && before > 0 ? resaleText(before, 1) : "",
			busy ? "A craft is running. Wait until it is done." : "",
		],
		title: `${TITLE} -> ${set.title}`,
	};
}

const dropRow = ({ count, item, key, unusual }: BulkDrop): MenuRow => ({
	id: `g:${key}`.slice(0, 63),
	kind: "info",
	text: `${fullNumber(count)}x ${item.quality} ${copyName({ ...item, unusual })}`,
});

function jobText(job: BulkJob): string {
	const progress = `${job.done} of ${setsText(job.total)}`;
	if (running(job)) {
		return job.retrying
			? `${progress} done. This takes longer than usual, it goes on by itself.`
			: `${progress} done. Look again in a moment.`;
	}
	return job.done < job.total
		? `Crafted ${progress}. The other cards were not used.`
		: `Crafted ${setsText(job.done)}.`;
}

/** One craft and what it gave, best first. */
async function jobPage(player: MenuPlayer, id: string): Promise<MenuScreen> {
	const userId = String(player.userId);
	const { job } = await getBulkJob(userId, id);
	if (job.kind !== "cards") {
		throw notFound();
	}
	const { items, total } = await listBulkDrops(userId, id, {
		limit: DROPS_SHOWN,
		page: 1,
	});
	const again: MenuRow = {
		gap: true,
		id: `j:${id}`,
		kind: "page",
		text: "Look again",
	};
	return {
		rows: [...(running(job) ? [again] : []), ...items.map(dropRow)],
		site: SITE,
		text: [
			job.label ?? "",
			jobText(job),
			items.length > 0 ? "In your inventory now:" : "",
			total > items.length
				? `The best ${items.length} of ${fullNumber(total)} different items.`
				: "",
		],
		title: `${TITLE} -> Craft`,
	};
}

/* ---------------------------------- craft --------------------------------- */

async function countHit({ actor }: MenuPlayer): Promise<void> {
	const { count } = await hitMongo(
		`${CRAFT_LIMIT.key}:u:${actor.id}`,
		CRAFT_LIMIT.windowMs
	);
	if (count > CRAFT_LIMIT.max) {
		throw tooManyRequests("You are too fast. Try again in a minute.");
	}
}

const act: PlayerMenu["act"] = async (player, { action }) => {
	const [, series, count] = CRAFT_ACTION.exec(action) ?? [];
	if (!(series && count)) {
		throw notFound("That is no longer there.");
	}
	await countHit(player);
	const { steamId, userId } = player;
	const { job, started } = await startCardsJob(
		{ steamId, userId },
		// Unique per player: the same confirm again answers the craft it made.
		{ count: Number(count), key: `menu:${action}`, series: Number(series) }
	);
	const page = `j:${job.id}`;
	if (started) {
		const message = `Crafting ${setsText(job.total)} of ${job.label ?? "cards"}. Look again in a moment for your rewards.`;
		return { message, page };
	}
	const message = running(job)
		? "A craft is running already. No other cards are used."
		: "This was crafted already. No other cards were used.";
	return { message, page };
};

const screen: PlayerMenu["screen"] = async (player, page) => {
	if (page === "") {
		return await firstPage(player);
	}
	const [, series, at] = SET_PAGE.exec(page) ?? [];
	if (series) {
		return await setPage(player, Number(series), Number(at ?? 1));
	}
	const [, job] = JOB_PAGE.exec(page) ?? [];
	if (job) {
		return await jobPage(player, job);
	}
	throw notFound();
};

export const cardsMenu: PlayerMenu = { act, screen };
