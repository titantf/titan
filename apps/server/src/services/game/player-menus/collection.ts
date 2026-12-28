// `!collection` (titantf/titan#1954): the player's own collection book as a
// menu: what is in it, slot a copy, take one out, and an Auto slot with the
// safest choices. Other books and other Auto slot choices stay on the website.
import { createHash } from "node:crypto";

import {
	AUTO_SLOT_NEVER,
	type AutoSlotCopy,
	type AutoSlotRules,
} from "@hype/contracts/collection-auto-slot";
import { plainText } from "@hype/contracts/colour-codes";
import { fullNumber } from "@hype/contracts/number-format";
import { BulkJobModel, CollectionSlotModel, ProfileModel } from "@hype/db";

import {
	badRequest,
	conflict,
	notFound,
	tooManyRequests,
} from "../../../lib/errors";
import { hitMongo } from "../../../lib/rate-limit";
import { startCollectionJob } from "../../bulk-jobs/start";
import type { BulkJobRow } from "../../bulk-jobs/types";
import { careerXpOf, MILLI_XP } from "../../core/career-xp";
import { autoSlotPreview } from "../../inventory/auto-slot";
import { storeCatalog } from "../../inventory/catalog-cache";
import {
	slotIntoCollection,
	takeOutOfCollection,
} from "../../inventory/collection";
import {
	availableForCollection,
	type CollectionItemView,
	type CollectionSection,
	collectionBook,
} from "../../inventory/collection-book";
import { COLLECTION_REWARDS } from "../../inventory/collection-data";
import { slottingPaid } from "../../inventory/collection-paid";
import { copyDetail, copyName } from "../../inventory/copy-words";
import type { MenuPlayer, MenuRow, MenuScreen, PlayerMenu } from "./types";

const TITLE = "Collection";
const SITE = "/collection";
const FIND = "find:";
const AUTO = "auto";
const READY = "ready";

/** Items on a section page: with "More" it stays under the row limit. */
const PAGE_SIZE = 50;
const FIND_SIZE = 60;
/** Copies of one Auto slot: every one is a row the player can read first. */
const AUTO_SIZE = 50;
/** What fits in a page id behind "find:". */
const TYPED_MAX = 58;

/** The website's limits (routes/inventory), on the same counters. */
const ITEM_LIMIT = { key: "inventory.item", max: 240 };
const PREVIEW_LIMIT = { key: "inventory.auto-slot", max: 60 };
const RUN_LIMIT = { key: "inventory.auto-slot-run", max: 20 };

/** The website's defaults: the last copy and every special one stay. */
const RULES: AutoSlotRules = { moreThan: 1, never: [...AUTO_SLOT_NEVER] };

/** A section and the page number. */
const SECTION_RE = /^s:([a-z0-9-]{1,55}):([1-9]\d?)$/;
const ITEM_RE = /^i:([0-9a-f]{24})$/;
/** The item, and the copy of it. */
const SLOT_RE = /^slot:([0-9a-f]{24}):([0-9a-f]{24})$/;
const OUT_RE = /^out:([0-9a-f]{24})$/;
/** Names the copies the player saw. */
const AUTO_RE = /^auto:([0-9a-f]{24})$/;

type Copy = NonNullable<
	Awaited<ReturnType<typeof availableForCollection>>
>[number];

const pageRow = (id: string, text: string): MenuRow => ({
	id,
	kind: "page",
	text,
});

const below = (name: string, rows: MenuRow[], text: string[]): MenuScreen => ({
	rows,
	site: SITE,
	text,
	title: `${TITLE} -> ${name}`,
});

const itemsText = (count: number) =>
	`${fullNumber(count)} ${count === 1 ? "item" : "items"}`;

const xpText = (xp: number) =>
	xp > 0
		? `You get ${fullNumber(xp)} XP.`
		: "It pays no XP: it paid its XP before.";

const nameOf = ({ name, quality }: { name: string; quality: string }) =>
	`${quality} ${plainText(name).trim()}`;

/** "Rare Unusual Champion (Level 42 Title, Unusual Effect: Sunbeams)". */
function copyLabel(copy: Parameters<typeof copyName>[0], quality: string) {
	const detail = copyDetail(copy);
	const name = `${quality} ${copyName(copy)}`;
	return detail ? `${name} (${detail})` : name;
}

async function countHit(
	{ actor }: MenuPlayer,
	{ key, max }: { key: string; max: number }
): Promise<void> {
	const { count } = await hitMongo(`${key}:u:${actor.id}`, 60_000);
	if (count > max) {
		throw tooManyRequests("You are too fast. Try again in a minute.");
	}
}

const bookOf = ({ userId }: MenuPlayer) =>
	collectionBook(userId, "book", true, { counts: false });

/** What the player can do something with comes first, what is missing last. */
function rankOf({ available, owned }: CollectionItemView): number {
	if (available) {
		return 0;
	}
	return owned ? 1 : 2;
}

const STATES = ["Slot", "In book", "Missing"];

const itemRow = (item: CollectionItemView): MenuRow =>
	pageRow(
		`i:${item.itemId}`,
		`${STATES[rankOf(item)]}: ${plainText(item.name).trim()}`
	);

/** Sorting is stable, so the book's own order stays within each state. */
const sorted = (items: CollectionItemView[]) =>
	items.toSorted((a, b) => rankOf(a) - rankOf(b));

/** Each item once: one can stand in more than one section. */
function itemsOf(sections: CollectionSection[]): CollectionItemView[] {
	const items = sections.flatMap((section) => section.items);
	return [...new Map(items.map((item) => [item.itemId, item])).values()];
}

async function firstPage(player: MenuPlayer): Promise<MenuScreen> {
	const { count, percent, sections, total } = await bookOf(player);
	const ready = itemsOf(sections).filter((item) => item.available).length;
	return {
		page: "",
		rows: [
			{
				...pageRow(READY, `Ready to slot: ${fullNumber(ready)}`),
				off: ready === 0,
			},
			pageRow(AUTO, "Auto slot"),
			{
				confirm: "Type the name of an item in chat.",
				gap: true,
				id: "search",
				kind: "say",
				text: "Search by name",
			},
			...sections
				.filter((section) => section.total > 0)
				.map(({ count: done, key, title, total: all }) =>
					pageRow(`s:${key}:1`, `${done}/${all} ${title}`)
				),
		],
		site: SITE,
		text: [
			`${fullNumber(count)} of ${fullNumber(total)} items in your book (${percent.toFixed(2)}%).`,
			ready > 0
				? `You have ${itemsText(ready)} that your book is missing.`
				: "You have nothing to slot right now.",
		],
		title: TITLE,
	};
}

async function sectionPage(player: MenuPlayer, key: string, page: number) {
	const { sections } = await bookOf(player);
	const section = sections.find((one) => one.key === key);
	const pages = Math.ceil((section?.total ?? 0) / PAGE_SIZE);
	if (!section || page > pages) {
		throw notFound("That part of the book is no longer there.");
	}
	const { count, items, note, subtitle, title, total } = section;
	const shown = sorted(items).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
	const rows = shown.map(itemRow);
	return below(
		title,
		page < pages ? [...rows, pageRow(`s:${key}:${page + 1}`, "More")] : rows,
		[
			`${count} of ${total} in your book.${pages > 1 ? ` Page ${page} of ${pages}.` : ""}`,
			subtitle ?? "",
			note ?? "",
		]
	);
}

async function listPage(
	player: MenuPlayer,
	name: string,
	about: string,
	wanted: (item: CollectionItemView) => boolean
): Promise<MenuScreen> {
	const { sections } = await bookOf(player);
	const found = sorted(itemsOf(sections).filter(wanted));
	const first = `The first ${FIND_SIZE} of ${itemsText(found.length)}.`;
	return below(name, found.slice(0, FIND_SIZE).map(itemRow), [
		about,
		found.length === 0 ? "No items found." : "",
		found.length > FIND_SIZE ? first : "",
	]);
}

const readyPage = (player: MenuPlayer) =>
	listPage(
		player,
		"Ready to slot",
		"Items you have that your book is missing.",
		(item) => item.available
	);

const findPage = (player: MenuPlayer, typed: string) =>
	listPage(player, "Search", `You typed: ${typed}`, ({ name }) =>
		plainText(name).toLowerCase().includes(typed.toLowerCase())
	);

/** The XP each copy would pay, as `slotIntoCollection` gives it. */
async function xpOf(
	{ userId }: MenuPlayer,
	{ itemId, quality }: CollectionItemView,
	copies: Copy[]
): Promise<(copy: Copy) => number> {
	const [profile, paid] = await Promise.all([
		ProfileModel.findOne({ userId }, { "rebirth.count": 1 }).lean(),
		slottingPaid(
			userId,
			copies.map(({ serial }) => ({ itemId, serial }))
		),
	]);
	const { xp } = careerXpOf(
		(COLLECTION_REWARDS[quality] ?? 0) * MILLI_XP,
		profile?.rebirth?.count ?? 0
	);
	return ({ serial }) => (paid({ itemId, serial }) ? 0 : xp);
}

function slotRow(itemId: string, copy: Copy, xp: number): MenuRow {
	const id = `slot:${itemId}:${copy.id}`;
	const detail = copyDetail(copy);
	if (copy.wrap) {
		return { id, kind: "act", off: true, text: "Gift wrapped: unwrap it" };
	}
	return {
		confirm: [
			"It moves from your backpack into your book. You can not use or trade it there, but you can take it out again.",
			xpText(xp),
			// Last: only a long name may be cut.
			`Slot ${copyLabel(copy, copy.quality)}?`,
		].join(" "),
		id,
		kind: "act",
		text: detail ? `Slot: ${detail}` : "Slot it",
		yes: "Slot it",
	};
}

async function missingPage(player: MenuPlayer, item: CollectionItemView) {
	const { itemId } = item;
	const copies = (await availableForCollection(player.userId, itemId)) ?? [];
	const shown = copies.slice(0, PAGE_SIZE);
	const xp = await xpOf(player, item, shown);
	const more = `The first ${PAGE_SIZE} of your ${fullNumber(copies.length)}.`;
	return below(
		plainText(item.name).trim(),
		shown.map((copy) => slotRow(itemId, copy, xp(copy))),
		[
			nameOf(item),
			copies.length > 0
				? `Not in your book. You have ${fullNumber(copies.length)}.`
				: "Not in your book, and you do not have one.",
			copies.length > shown.length ? more : "",
		]
	);
}

async function ownedPage(item: CollectionItemView): Promise<MenuScreen> {
	const { copy, itemId, name, quality, slotId } = item;
	const type = (await storeCatalog()).get(itemId)?.type;
	const label = copyLabel({ ...copy, name, type }, quality);
	const row: MenuRow = {
		confirm: `The same copy goes back to your backpack and its place in the book is empty. You keep the XP, but slotting it again pays none. Take out ${label}?`,
		id: `out:${slotId}`,
		kind: "act",
		text: "Take it out",
		yes: "Take it out",
	};
	return below(plainText(name).trim(), slotId ? [row] : [], [
		label,
		"In your book.",
		slotId
			? ""
			: "It was slotted when that still used the copy up, so there is none to take out.",
	]);
}

async function itemPage(player: MenuPlayer, itemId: string) {
	const { sections } = await bookOf(player);
	const item = itemsOf(sections).find((one) => one.itemId === itemId);
	if (!item) {
		throw notFound("That item is not in the book.");
	}
	return await (item.owned ? ownedPage(item) : missingPage(player, item));
}

async function slot(player: MenuPlayer, itemId: string, copyId: string) {
	await countHit(player, ITEM_LIMIT);
	const { userId } = player;
	if (await CollectionSlotModel.exists({ itemId, userId })) {
		return { message: "This item is already in your collection book." };
	}
	const { item, reward } = await slotIntoCollection(player, copyId);
	const xp = reward > 0 ? ` (+${fullNumber(reward)} XP)` : "";
	return { message: `Slotted into your book${xp}: ${nameOf(item)}` };
}

async function takeOut(player: MenuPlayer, slotId: string) {
	await countHit(player, ITEM_LIMIT);
	const { item } = await takeOutOfCollection(player, slotId);
	return {
		message: `Back in your backpack: ${nameOf(item)}`,
		page: `i:${item.itemId}`,
	};
}

const lastJob = ({ userId }: MenuPlayer) =>
	BulkJobModel.findOne({ kind: "collection", userId })
		.sort({ _id: -1 })
		.lean<BulkJobRow>();

/** The copies on offer, how many wait behind them, and what is left alone. */
async function offerOf(player: MenuPlayer) {
	const { copies, left } = await autoSlotPreview(player, {
		...RULES,
		order: "lowest",
		qualities: null,
		sections: null,
	});
	return {
		copies: copies.slice(0, AUTO_SIZE),
		kept: left.reduce((sum, { count }) => sum + count, 0),
		waiting: Math.max(0, copies.length - AUTO_SIZE),
	};
}

/**
 * Names the copies and the XP of a confirm. The last job is part of it: the
 * same copies, taken out again, are a new Auto slot and not that one.
 */
const markOf = (copies: AutoSlotCopy[], last: BulkJobRow | null): string =>
	createHash("sha256")
		.update(
			[String(last?._id), ...copies.map(({ id, xp }) => `${id}:${xp}`)].join()
		)
		.digest("hex")
		.slice(0, 24);

function lastText(last: BulkJobRow | null): string {
	if (last?.detail?.kind !== "collection") {
		return "";
	}
	const { skipped, xp } = last.detail;
	const failed = fullNumber(skipped.length);
	const left = skipped.length > 0 ? `, ${failed} not slotted` : "";
	return `Last Auto slot: +${fullNumber(xp)} XP${left}.`;
}

function autoRow(copies: AutoSlotCopy[], last: BulkJobRow | null): MenuRow {
	const xp = copies.reduce((sum, copy) => sum + copy.xp, 0);
	const count = itemsText(copies.length);
	return {
		confirm: `One copy of each item in the list you just saw (${count}) moves from your backpack into your book. You get ${fullNumber(xp)} XP. You can take them out again.`,
		gap: true,
		id: `auto:${markOf(copies, last)}`,
		kind: "act",
		text: `Slot ${count}: +${fullNumber(xp)} XP`,
		yes: "Slot them",
	};
}

async function autoPage(player: MenuPlayer): Promise<MenuScreen> {
	await countHit(player, PREVIEW_LIMIT);
	const last = await lastJob(player);
	if (last?.status === "running") {
		const text = `Slotting your items: ${last.done} of ${last.total}.`;
		return below("Auto slot", [pageRow(AUTO, "Refresh")], [text]);
	}
	const { copies, kept, waiting } = await offerOf(player);
	const rows = copies.map(
		({ id, item }): MenuRow => ({
			id: `copy:${id}`,
			kind: "info",
			text: nameOf(item),
		})
	);
	return below(
		"Auto slot",
		copies.length > 0 ? [autoRow(copies, last), ...rows] : [],
		[
			copies.length > 0 ? "" : "Nothing to slot with these rules.",
			"Only items you have more than once. Worn, favourite, Unusual, painted and changed copies stay.",
			waiting > 0 ? `${itemsText(waiting)} more after these.` : "",
			kept > 0 ? `${itemsText(kept)} left alone: slot by hand.` : "",
			lastText(last),
		]
	);
}

async function startAuto(player: MenuPlayer, mark: string) {
	await countHit(player, RUN_LIMIT);
	const { userId } = player;
	const key = `menu:${mark}`;
	const known = await BulkJobModel.exists({
		$or: [{ key }, { kind: "collection", status: "running" }],
		userId,
	});
	const already = "Your Auto slot was started already.";
	if (known) {
		return { message: already, page: AUTO };
	}
	const [last, { copies }] = await Promise.all([
		lastJob(player),
		offerOf(player),
	]);
	if (copies.length === 0 || markOf(copies, last) !== mark) {
		throw conflict("Your items changed, so nothing was slotted. Look again.");
	}
	const { started } = await startCollectionJob(player, {
		copies: copies.map(({ id, item }) => ({ id, itemId: item.itemId })),
		key,
		rules: RULES,
	});
	const message = `Slotting ${itemsText(copies.length)} into your book.`;
	return { message: started ? message : already, page: AUTO };
}

const act: PlayerMenu["act"] = async (player, { action, text }) => {
	if (action === "search") {
		const name = text.trim().slice(0, TYPED_MAX);
		if (!name) {
			throw badRequest("Type a part of the name.");
		}
		return { message: `Search: ${name}`, page: `${FIND}${name}` };
	}
	const [, itemId, copyId] = SLOT_RE.exec(action) ?? [];
	if (itemId && copyId) {
		return await slot(player, itemId, copyId);
	}
	const [, slotId] = OUT_RE.exec(action) ?? [];
	if (slotId) {
		return await takeOut(player, slotId);
	}
	const [, mark] = AUTO_RE.exec(action) ?? [];
	if (mark) {
		return await startAuto(player, mark);
	}
	throw notFound("That is no longer there.");
};

const screen: PlayerMenu["screen"] = async (player, page) => {
	const typed = page.startsWith(FIND) ? page.slice(FIND.length).trim() : "";
	if (typed) {
		return await findPage(player, typed);
	}
	if (page === "" || page.startsWith(FIND)) {
		return await firstPage(player);
	}
	if (page === READY) {
		return await readyPage(player);
	}
	if (page === AUTO) {
		return await autoPage(player);
	}
	const [, itemId] = ITEM_RE.exec(page) ?? [];
	if (itemId) {
		return await itemPage(player, itemId);
	}
	const [, key, at] = SECTION_RE.exec(page) ?? [];
	if (key) {
		return await sectionPage(player, key, Number(at));
	}
	throw notFound();
};

export const collectionMenu: PlayerMenu = { act, finds: true, screen };
