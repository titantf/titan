/**
 * Items in a text (#1429): how a mentioned item is written and read, shared by
 * the server (which draws it as an item card) and every text box on the site.
 *
 * A picked or shared item is stored as `#[Name](<its page>)`. Like a player
 * mention (./mentions) it is a Markdown link, so any reader shows a working
 * link, and the name in it is only what the item was called then: pages show
 * the item as it is now. The page says what was shared: the item in the
 * catalog, on the market, in a shop, or one exact copy (`/item/<serial>`).
 *
 * Text from the old site has `!item <id>`, which reads as the catalog item.
 * No imports: the editors use this file directly.
 */

/** Items one text shows as cards (more stay links). */
export const ITEM_MENTION_MAX = 10;

/** Longest name kept in a stored item. */
const NAME_MAX = 80;

/** Where a mentioned item's card leads. */
export type ItemPlace =
	| "catalog"
	| "copy"
	| "gifts"
	| "market"
	| "shop"
	| "supply";

/** What a card opens: a page and the item, or the serial of one copy. */
export interface ItemTarget {
	place: ItemPlace;
	/** Definition id or legacy number, lower case; a copy's serial. */
	ref: string;
}

export interface ItemMention extends ItemTarget {
	/** The name it was written with; empty for an old `!item <id>`. */
	name: string;
}

/** The address of each place, up to the item. */
const PLACE_PATHS: Readonly<Record<ItemPlace, string>> = {
	catalog: "/items/",
	copy: "/item/",
	gifts: "/gifts?item=",
	market: "/market/",
	shop: "/shop?item=",
	supply: "/supply?item=",
};
const PLACES = Object.keys(PLACE_PATHS) as ItemPlace[];

/** A definition id (24 hex digits) or a number of the old site. */
const ITEM_REF_RE = /^(?:[a-f0-9]{24}|\d{1,10})$/iu;
/** A catalog address may go on with the item's name (`3201-the-scout`). */
const CATALOG_REF_RE = /^([a-f0-9]{24}|\d{1,10})(?:-[a-z0-9-]*)?$/iu;
const SERIAL_RE = /^[1-9]\d{0,14}$/u;

/** Inline and fenced code: items there are text. */
const CODE_SPLIT_RE = /(```[\s\S]*?```|`[^`\n]*`)/u;

/** A stored item (groups 1, 2) or an old `!item <id>` (groups 3, 4). */
const ITEM_RE =
	/#\[((?:\\.|[^\\\]\n]){1,200})\]\((\/(?:gifts|items?|market|shop|supply)[/?][^\s()]{1,120})\)|(^|[^A-Za-z0-9_])!item ([A-Za-z0-9]{1,24})(?![A-Za-z0-9])/gu;

/** Characters a name escapes inside the link label. */
const LABEL_ESCAPE_RE = /[\\[\]*_`~<>|]/gu;
const LABEL_UNESCAPE_RE = /\\(.)/gu;
const CONTROL_RE = /[\p{Cc}\p{Cf}]+/gu;
const SPACES_RE = /\s+/gu;
/** An `@` in an item's name must never read as a player mention. */
const AT_RE = /@/gu;
/** Brackets end a link's label early in some readers: they become round. */
const OPEN_RE = /\[/gu;
const CLOSE_RE = /\]/gu;

/** Whether `value` can name an item definition. */
export const isItemRef = (value: string): boolean => ITEM_REF_RE.test(value);

/** The page a mentioned item opens. */
export const itemTargetHref = ({ place, ref }: ItemTarget): string =>
	`${PLACE_PATHS[place]}${ref}`;

/** The item an own-site address names, or null when it names none. */
export function itemTargetOf(href: string): ItemTarget | null {
	const place = PLACES.find((name) => href.startsWith(PLACE_PATHS[name]));
	if (!place) {
		return null;
	}
	const rest = href.slice(PLACE_PATHS[place].length);
	if (place === "copy") {
		return SERIAL_RE.test(rest) ? { place, ref: rest } : null;
	}
	if (place === "catalog") {
		const ref = CATALOG_REF_RE.exec(rest)?.[1];
		return ref ? { place, ref: ref.toLowerCase() } : null;
	}
	return ITEM_REF_RE.test(rest) ? { place, ref: rest.toLowerCase() } : null;
}

/** An item's name as one plain line, short enough for a text. */
export function itemMentionName(name: string): string {
	return name
		.replace(CONTROL_RE, "")
		.replace(AT_RE, "")
		.replace(OPEN_RE, "(")
		.replace(CLOSE_RE, ")")
		.replace(SPACES_RE, " ")
		.trim()
		.slice(0, NAME_MAX)
		.trim();
}

/** The stored form of an item: `#[Name](/items/<id>)`. */
export function itemToken(name: string, target: ItemTarget): string {
	const label = itemMentionName(name) || "Item";
	return `#[${label.replace(LABEL_ESCAPE_RE, "\\$&")}](${itemTargetHref(target)})`;
}

/** The item a stored `#[Name](<its page>)` names, or null. */
function storedItem(label: string, href: string): ItemMention | null {
	const target = itemTargetOf(href);
	return target
		? { ...target, name: label.replace(LABEL_UNESCAPE_RE, "$1") }
		: null;
}

/** The item an old `!item <id>` names, or null. */
const oldItem = (id: string | undefined): ItemMention | null =>
	id && isItemRef(id)
		? { name: "", place: "catalog", ref: id.toLowerCase() }
		: null;

/**
 * Rewrites every item outside code. `replace` returns the new text of the
 * item, or null to keep it as written.
 */
export function mapItemMentions(
	text: string,
	replace: (item: ItemMention, written: string) => string | null
): string {
	return text
		.split(CODE_SPLIT_RE)
		.map((part, index) =>
			index % 2 === 1
				? part
				: part.replace(
						ITEM_RE,
						(
							all: string,
							label: string | undefined,
							href: string | undefined,
							lead: string | undefined,
							old: string | undefined
						) => {
							if (label !== undefined && href) {
								const item = storedItem(label, href);
								return (item && replace(item, all)) ?? all;
							}
							const item = oldItem(old);
							const next = item && replace(item, `!item ${old}`);
							return next === null ? all : `${lead ?? ""}${next}`;
						}
					)
		)
		.join("");
}

/** The items a text names, each once, in order, at most `max`. */
export function readItemMentions(
	text: string,
	max = ITEM_MENTION_MAX
): ItemMention[] {
	const found = new Map<string, ItemMention>();
	mapItemMentions(text, (item) => {
		const key = itemTargetHref(item);
		if (found.size < max && !found.has(key)) {
			found.set(key, item);
		}
		return null;
	});
	return [...found.values()];
}

/** The text with each stored item as its name, for plain-text places. */
export const plainItemMentions = (text: string): string =>
	mapItemMentions(text, (item) => item.name || null);
