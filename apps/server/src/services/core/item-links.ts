/**
 * Items in a text on the server (#1429): `#[Name](<its page>)` and the old
 * site's `!item <id>` become a link the site draws as an item card, with the
 * item's name, picture and rarity of now. How an item is written and read is
 * shared with the editors (@hype/contracts/item-mentions).
 */
import { randomUUID } from "node:crypto";
import { plainText } from "@hype/contracts/colour-codes";
import { PRESENT_IMAGE, PRESENT_NAME } from "@hype/contracts/gift-wrap";
import {
	type ItemMention,
	type ItemTarget,
	itemTargetHref,
	mapItemMentions,
	readItemMentions,
} from "@hype/contracts/item-mentions";
import { itemImageUrl } from "@hype/contracts/items";
import {
	ItemHistoryModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import type sanitizeHtml from "sanitize-html";
import { type StoreItemLike, toItemDefView } from "../inventory/catalog";

type Id = mongoose.Types.ObjectId;

/** What an item card shows. */
export interface LinkedItem {
	/** Its colour or text, for the items drawn from it (a name tag); or "". */
	fn: string;
	/** Item definition; empty for a wrapped present, which hides it. */
	id: string;
	/** Site path or address of the picture. */
	image: string;
	name: string;
	/** Set for a copy in a private inventory: only this player may show it. */
	ownerId?: string;
	quality: string;
	type: string;
}

/** The items a page of texts names, found once, by the page they open. */
export type ItemDirectory = ReadonlyMap<string, LinkedItem>;

export const NO_ITEMS: ItemDirectory = new Map();

/** Definitions or copies one lookup may load (a page of posts). */
const LOOKUP_MAX = 250;
const LEGACY_ID_RE = /^\d{1,10}$/u;

/** Whether a text may name an item (saves the full read). */
export const mayNameItems = (text: string): boolean =>
	text.includes("#[") || text.includes("!item ");

/** What a text may show of one copy, from its latest history entry. */
export interface CopyState {
	itemId: string;
	/** Who holds it, when their inventory is private; null shows it to all. */
	privateOwner: string | null;
	/** A Gift Wrap present: its contents stay secret until it is opened. */
	wrapped: boolean;
}

interface CopyEntry {
	event: string;
	holderId?: Id | null;
	itemId: Id;
	location: string;
	serial: number;
}

/** The players among `userIds` whose inventory or profile is private. */
async function privatePlayers(
	userIds: readonly string[]
): Promise<ReadonlySet<string>> {
	if (userIds.length === 0) {
		return new Set();
	}
	const rows = await ProfileModel.find({
		$or: [
			{ "settings.privateInventory": true },
			{ "settings.privateProfile": true },
		],
		userId: { $in: userIds },
	})
		.select({ userId: 1 })
		.lean<{ userId: Id }[]>();
	return new Set(rows.map((row) => String(row.userId)));
}

/** The player holding the copy; none on the market, where all can see it. */
const holderOf = ({ holderId, location }: CopyEntry): string | null =>
	holderId && location !== "market" ? String(holderId) : null;

/** The present state of each copy by serial (unknown serials are absent). */
export async function copyStates(
	serials: readonly string[]
): Promise<Map<string, CopyState>> {
	const states = new Map<string, CopyState>();
	if (serials.length === 0) {
		return states;
	}
	const entries = await ItemHistoryModel.find({
		serial: { $in: serials.map(Number) },
	})
		.select({ event: 1, holderId: 1, itemId: 1, location: 1, serial: 1 })
		.sort({ seq: 1, serial: 1 })
		.lean<CopyEntry[]>();
	// Oldest first: the last entry of a serial is where it is now.
	const latest = new Map<string, { entry: CopyEntry; wrapped: boolean }>();
	for (const entry of entries) {
		const key = String(entry.serial);
		let wrapped = latest.get(key)?.wrapped ?? false;
		if (entry.event === "wrapped" || entry.event === "unwrapped") {
			wrapped = entry.event === "wrapped";
		}
		latest.set(key, { entry, wrapped });
	}
	const hidden = await privatePlayers(
		[...latest.values()].flatMap(({ entry }) => holderOf(entry) ?? [])
	);
	for (const [key, { entry, wrapped }] of latest) {
		const holder = holderOf(entry);
		states.set(key, {
			itemId: String(entry.itemId),
			privateOwner: holder && hidden.has(holder) ? holder : null,
			wrapped,
		});
	}
	return states;
}

/** What anybody but its opener sees of a Gift Wrap present. */
export const PRESENT: LinkedItem = {
	fn: "",
	id: "",
	image: itemImageUrl(PRESENT_IMAGE),
	name: PRESENT_NAME,
	quality: "Common",
	type: "",
};

/** The definitions by id and by legacy number. */
export async function loadDefinitions(
	refs: ReadonlySet<string>
): Promise<Map<string, LinkedItem>> {
	const found = new Map<string, LinkedItem>();
	const all = [...refs].slice(0, LOOKUP_MAX);
	const legacyIds = all.filter((ref) => LEGACY_ID_RE.test(ref)).map(Number);
	const ids = all.filter((ref) => !LEGACY_ID_RE.test(ref));
	const or: Record<string, unknown>[] = [];
	if (ids.length > 0) {
		or.push({ _id: { $in: ids } });
	}
	if (legacyIds.length > 0) {
		or.push({ legacyId: { $in: legacyIds } });
	}
	if (or.length === 0) {
		return found;
	}
	for (const doc of await StoreItemModel.find({ $or: or }).lean()) {
		const view = toItemDefView(doc as unknown as StoreItemLike);
		const item: LinkedItem = {
			fn: view.function,
			id: view.itemId,
			image: view.image,
			name: plainText(view.name),
			quality: view.quality,
			type: view.type,
		};
		found.set(view.itemId, item);
		if (typeof view.legacyId === "number") {
			found.set(String(view.legacyId), item);
		}
	}
	return found;
}

/** What a page shows: its item, hidden in a present, or a private copy's. */
function shownItem(
	item: LinkedItem | undefined,
	copy: CopyState | undefined
): LinkedItem | undefined {
	if (copy?.wrapped) {
		return PRESENT;
	}
	const ownerId = copy?.privateOwner;
	return item && ownerId ? { ...item, ownerId } : item;
}

/** Finds the items the texts name (one or two indexed queries, or none). */
export async function lookupItems(
	texts: readonly string[]
): Promise<ItemDirectory> {
	const targets = new Map<string, ItemTarget>();
	for (const text of texts) {
		if (mayNameItems(text)) {
			for (const item of readItemMentions(text)) {
				targets.set(itemTargetHref(item), item);
			}
		}
	}
	if (targets.size === 0) {
		return NO_ITEMS;
	}
	const copies = await copyStates(
		[...targets.values()]
			.filter((target) => target.place === "copy")
			.map((target) => target.ref)
			.slice(0, LOOKUP_MAX)
	);
	const refOf = (target: ItemTarget) =>
		target.place === "copy" ? copies.get(target.ref)?.itemId : target.ref;
	const refs = new Set<string>();
	for (const target of targets.values()) {
		const ref = refOf(target);
		if (ref) {
			refs.add(ref);
		}
	}
	const definitions = await loadDefinitions(refs);
	const directory = new Map<string, LinkedItem>();
	for (const [href, target] of targets) {
		const copy = target.place === "copy" ? copies.get(target.ref) : undefined;
		const item = shownItem(definitions.get(refOf(target) ?? ""), copy);
		if (item) {
			directory.set(href, item);
		}
	}
	return directory;
}

/**
 * The title that marks a rendered item link until the sanitizer turns it into
 * `class="item-card"` (`itemAttributes`). It is random per process: a player
 * who types a title of their own cannot make a card with a false item on it.
 */
const ITEM_LINK_TITLE = `item-${randomUUID()}`;
/** Splits the title's marker and fields (a "|" would end a table cell). */
const TITLE_SEP = "+";

/**
 * Escapes a name for a Markdown link label. `@` and `:` too, so the mention
 * and emote steps that follow leave the name alone.
 */
const MD_LABEL_RE = /[[\]\\*_`~<>|@:]/gu;
const mdLabel = (text: string) => text.replace(MD_LABEL_RE, "\\$&");

/** Characters encodeURIComponent keeps that a Markdown title could trip on. */
const TITLE_REST_RE = /[!'()*~_]/gu;
const titleField = (value: string) =>
	encodeURIComponent(value).replace(
		TITLE_REST_RE,
		(char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
	);

const itemLink = (item: LinkedItem, href: string) =>
	`[${mdLabel(item.name)}](${href} "${[
		ITEM_LINK_TITLE,
		...[item.id, item.quality, item.type, item.image, item.fn].map(titleField),
	].join(TITLE_SEP)}")`;

/** A copy in a private inventory shows only in texts of its owner. */
const mayShow = (item: LinkedItem, authorId: unknown): boolean =>
	!item.ownerId || String(authorId ?? "") === item.ownerId;

/**
 * Each item as a Markdown link to its page, marked as an item card. An item
 * that was not looked up (or is gone), and a copy in somebody else's private
 * inventory (`authorId` wrote the text), stays a link with the name it was
 * written with; an unknown `!item <id>` stays as typed. Runs before the
 * mention step (`linkMentions`).
 */
export function linkItems(
	markdown: string,
	directory: ItemDirectory,
	authorId?: unknown
): string {
	if (!mayNameItems(markdown)) {
		return markdown;
	}
	return mapItemMentions(markdown, (mention: ItemMention) => {
		const href = itemTargetHref(mention);
		const item = directory.get(href);
		if (item && mayShow(item, authorId)) {
			return itemLink(item, href);
		}
		return mention.name ? `[${mdLabel(mention.name)}](${href})` : null;
	});
}

/** The attributes an item link may carry; the sanitizers allow these. */
export const ITEM_DATA_ATTRIBUTES = [
	"data-fn",
	"data-image",
	"data-item",
	"data-quality",
	"data-type",
];

/**
 * Sanitizer step for a rendered link: a marked item link gets
 * `class="item-card"` and what the card shows as data attributes.
 */
export function itemAttributes(
	attribs: sanitizeHtml.Attributes
): sanitizeHtml.Attributes {
	const title: string | undefined = attribs.title;
	if (!title?.startsWith(ITEM_LINK_TITLE)) {
		return attribs;
	}
	const { title: _title, ...rest } = attribs;
	const [id = "", quality = "", type = "", image = "", fn = ""] = title
		.split(TITLE_SEP)
		.slice(1)
		.map((field) => decodeURIComponent(field));
	return {
		...rest,
		class: "item-card",
		"data-fn": fn,
		"data-image": image,
		"data-item": id,
		"data-quality": quality,
		"data-type": type,
	};
}
