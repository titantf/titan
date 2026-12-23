// The sidebar layout in this browser: one cookie, so the server's first HTML
// already has the player's order and no row jumps after hydration. Signed in,
// the account keeps a copy too (components/site/nav-layout-sync.tsx). The
// rules (merge, move, hide) are @hype/contracts/nav-places.
import {
	NAV_LAYOUT_ID_PATTERN,
	NAV_LAYOUT_LIMITS,
	type NavLayout,
	type NavLayoutSection,
} from "@hype/contracts/nav-layout";
import { sectionOf } from "@hype/contracts/nav-layout-merge";

export const NAV_COOKIE = "titan-nav";
export const NAV_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * "1" while the player keeps the rail open (the button at the foot of the
 * rail, app-sidebar.tsx). A cookie, so the first HTML already has the open
 * rail and the page does not jump after load (#858).
 */
export const RAIL_OPEN_COOKIE = "titan-rail-open";

/** The sidebar's own section; the account menu's are in config/nav-places.ts. */
const NAV_SECTION = "main";

const OFF_SITE_RE = /^https?:\/\//;

/**
 * A menu entry's id in a saved layout: `/chat` is `chat`, `/arcade/giveaways`
 * is `arcade.giveaways` (a cookie would have to escape the slash), and an
 * address elsewhere goes by its host and path.
 */
export const navId = (href: string) =>
	href
		.replace(OFF_SITE_RE, "/")
		.slice(1)
		.replaceAll("/", ".")
		.slice(0, NAV_LAYOUT_LIMITS.idLength);

export interface SavedNav {
	layout: NavLayout;
	/** The account it belongs to; null when it was made signed out. */
	owner: string | null;
}

/** Only the sidebar is changed: the one section, as every older cookie. */
const ONE = "1";
/** Any number of sections, each with its name. */
const MANY = "2";
const FIELD = "~";
const ITEM = "!";
/** A section in a cookie: its name, its order, what is hidden. */
const FIELDS = 3;
const OWNER_RE = /^[\w-]{0,64}$/;
/** 8 640 000 000 000 000 ms is the last date there is. */
const LAST_TIME = 8.64e15;

/**
 * `1~<time>~<owner>~<order>~<hidden>` for the sidebar alone, and
 * `2~<time>~<owner>` with `~<section>~<order>~<hidden>` for each section once
 * the account menu is changed too; ids joined with `!`. Characters no id has
 * and no cookie needs to escape.
 */
export function serializeNav({ layout, owner }: SavedNav): string {
	const head = [Date.parse(layout.updatedAt).toString(36), owner ?? ""];
	const lists = (section?: NavLayoutSection) => [
		(section?.order ?? []).join(ITEM),
		(section?.hidden ?? []).join(ITEM),
	];
	const changed = layout.sections.filter(
		({ hidden, order }) => order.length + hidden.length > 0
	);
	const one = changed.every((section) => section.id === NAV_SECTION);
	return (
		one
			? [ONE, ...head, ...lists(sectionOf(layout, NAV_SECTION))]
			: [
					MANY,
					...head,
					...changed.flatMap((section) => [section.id, ...lists(section)]),
				]
	).join(FIELD);
}

function parseIds(list: string): string[] | null {
	const ids = list === "" ? [] : list.split(ITEM);
	const fine =
		ids.length <= NAV_LAYOUT_LIMITS.idsPerSection &&
		new Set(ids).size === ids.length &&
		ids.every(
			(id) =>
				id.length <= NAV_LAYOUT_LIMITS.idLength &&
				NAV_LAYOUT_ID_PATTERN.test(id)
		);
	return fine ? ids : null;
}

/** The sections in a cookie's fields, or null for anything else. */
function parseSections(
	version: string | undefined,
	fields: string[]
): NavLayoutSection[] | null {
	const flat = version === ONE ? [NAV_SECTION, ...fields] : fields;
	const count = flat.length / FIELDS;
	const known = version === MANY || (version === ONE && count === 1);
	if (
		!(known && Number.isInteger(count)) ||
		count === 0 ||
		count > NAV_LAYOUT_LIMITS.sections
	) {
		return null;
	}
	const sections: NavLayoutSection[] = [];
	for (let at = 0; at < flat.length; at += FIELDS) {
		const [id = "", order = "", hidden = ""] = flat.slice(at, at + FIELDS);
		const orderIds = parseIds(order);
		const hiddenIds = parseIds(hidden);
		if (!(id && parseIds(id)?.length === 1 && orderIds && hiddenIds)) {
			return null;
		}
		sections.push({ hidden: hiddenIds, id, order: orderIds });
	}
	return new Set(sections.map(({ id }) => id)).size === sections.length
		? sections.filter(({ hidden, order }) => order.length + hidden.length > 0)
		: null;
}

/** The saved layout in a cookie value (decoded), or null for anything else. */
export function parseNav(value: string | undefined): SavedNav | null {
	const [version, time, owner, ...fields] = (value ?? "").split(FIELD);
	const sections = parseSections(version, fields);
	if (
		!sections ||
		time === undefined ||
		owner === undefined ||
		!OWNER_RE.test(owner)
	) {
		return null;
	}
	const at = Number.parseInt(time, 36);
	if (!(at >= 0 && at <= LAST_TIME)) {
		return null;
	}
	return {
		layout: { sections, updatedAt: new Date(at).toISOString(), version: 1 },
		owner: owner === "" ? null : owner,
	};
}

/**
 * The default sidebar, as a saved choice with its time: an older copy on the
 * account or on another device cannot win over a reset.
 */
export const emptyLayout = (now: Date): NavLayout => ({
	sections: [],
	updatedAt: now.toISOString(),
	version: 1,
});

/** The time of an edit: now, or just after the last save if a clock is behind. */
export const editTime = (layout: NavLayout | null, now = Date.now()): Date =>
	new Date(Math.max(now, layout ? Date.parse(layout.updatedAt) + 1 : 0));

/**
 * What to do when the account's copy comes in: `take` it, `push` ours, or
 * `keep` both as they are. The newer one wins; another account's layout in
 * this browser never does.
 */
export function settleNav(
	saved: SavedNav | null,
	account: NavLayout | null,
	owner: string
): "keep" | "push" | "take" {
	if (saved && saved.owner !== null && saved.owner !== owner) {
		return "take";
	}
	if (!saved) {
		return account ? "take" : "keep";
	}
	if (!account) {
		return "push";
	}
	const ours = Date.parse(saved.layout.updatedAt);
	const theirs = Date.parse(account.updatedAt);
	if (ours === theirs) {
		return "keep";
	}
	return ours > theirs ? "push" : "take";
}
