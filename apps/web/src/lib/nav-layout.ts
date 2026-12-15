// The sidebar layout in this browser: one cookie, so the server's first HTML
// already has the player's order and no row jumps after hydration. Signed in,
// the account keeps a copy too (components/site/nav-layout-sync.tsx). The
// rules (merge, move, hide) are @hype/contracts/nav-layout-merge.
import {
	NAV_LAYOUT_ID_PATTERN,
	NAV_LAYOUT_LIMITS,
	type NavLayout,
} from "@hype/contracts/nav-layout";
import { sectionOf } from "@hype/contracts/nav-layout-merge";

export const NAV_COOKIE = "titan-nav";
export const NAV_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** The sidebar's one section. */
export const NAV_SECTION = "main";

/** A menu entry's id in a saved layout: `/chat` is `chat`. */
export const navId = (href: string) => href.slice(1);

export interface SavedNav {
	layout: NavLayout;
	/** The account it belongs to; null when it was made signed out. */
	owner: string | null;
}

const VERSION = "1";
const FIELD = "~";
const ITEM = "!";
const OWNER_RE = /^[\w-]{0,64}$/;
/** 8 640 000 000 000 000 ms is the last date there is. */
const LAST_TIME = 8.64e15;

/**
 * `1~<time>~<owner>~<order>~<hidden>`, ids joined with `!`: characters no id
 * has and no cookie needs to escape.
 */
export function serializeNav({ layout, owner }: SavedNav): string {
	const section = sectionOf(layout, NAV_SECTION);
	return [
		VERSION,
		Date.parse(layout.updatedAt).toString(36),
		owner ?? "",
		(section?.order ?? []).join(ITEM),
		(section?.hidden ?? []).join(ITEM),
	].join(FIELD);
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

/** The saved layout in a cookie value (decoded), or null for anything else. */
export function parseNav(value: string | undefined): SavedNav | null {
	const [version, time, owner, order, hidden, ...rest] = (value ?? "").split(
		FIELD
	);
	if (
		version !== VERSION ||
		rest.length > 0 ||
		time === undefined ||
		owner === undefined ||
		order === undefined ||
		hidden === undefined ||
		!OWNER_RE.test(owner)
	) {
		return null;
	}
	const at = Number.parseInt(time, 36);
	const orderIds = parseIds(order);
	const hiddenIds = parseIds(hidden);
	if (!(at >= 0 && at <= LAST_TIME && orderIds && hiddenIds)) {
		return null;
	}
	const empty = orderIds.length === 0 && hiddenIds.length === 0;
	return {
		layout: {
			sections: empty
				? []
				: [{ hidden: hiddenIds, id: NAV_SECTION, order: orderIds }],
			updatedAt: new Date(at).toISOString(),
			version: 1,
		},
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
