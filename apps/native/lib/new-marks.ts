// The "New" marks of the app (titan#3000): the website's, with the same dates,
// ids and rules (`@hype/contracts/new-badges`), for the pages and settings the
// app has too. What was opened here is gone on the site, and the other way
// round: both keep it on the account. Platform-free (bun-tested).
import { SEEN_BADGE_IDS_PER_CALL } from "@hype/contracts/core";
import {
	accountSeen,
	hereSince,
	showsNewBadge,
} from "@hype/contracts/new-badges/account";
import {
	inSection,
	NEW_BADGES,
	type NewBadgeMark,
	newBadgesAt,
} from "@hype/contracts/new-badges/registry";
import { createSeenStore } from "@hype/contracts/new-badges/store";
import type { NewIn } from "@hype/contracts/new-badges/trail";

import { resolveLink } from "./deep-links";

export type { NewIn } from "@hype/contracts/new-badges/trail";

/**
 * The screens the rows of a tab lead to (`<MenuRow to>`), so the tab can show
 * that one of them is new. Every other tab is a screen itself.
 */
export const MENUS = {
	index: ["/progress", "/events", "/giveaways", "/trades", "/leaderboards"],
	me: [
		"/trades",
		"/inventory",
		"/market/mine",
		"/progress",
		"/events",
		"/giveaways",
		"/lottery",
		"/leaderboards",
		"/notifications",
		"/settings/notifications",
		"/settings/licenses",
	],
} as const;

export type MenuScreen = (typeof MENUS)[keyof typeof MENUS][number];

/**
 * The settings with a date that a screen of the app shows, by the id of their
 * row on the website. A new one goes here and on its row (`<ToggleRow anchor>`).
 */
export const SETTINGS: Readonly<Record<string, readonly string[]>> = {
	"/settings/notifications": [
		"setting-phone-notifications",
		"setting-event-reminders",
		"setting-storm-reminders",
		"setting-new-votes",
		"setting-vote-results",
		"setting-wishlist-sale",
		"setting-wishlist-back",
		"setting-guild-giveaways",
		"notification-topics",
	],
};

export interface AppMark {
	id: string;
	/** A page: its address on the website. */
	page?: string;
	/** The screen that shows it. */
	screen: string;
}

const SCREEN_OF_SETTING = new Map(
	Object.entries(SETTINGS).flatMap(([screen, anchors]) =>
		anchors.map((anchor) => [anchor, screen] as const)
	)
);

/** Where the app shows a page or setting of the site, if it does. */
function inApp({ anchor, href, id }: NewBadgeMark): AppMark[] {
	if (href !== undefined) {
		// The app has a page when a link to it opens a screen.
		const { path, type } = resolveLink(href);
		return type === "app" ? [{ id, page: href, screen: path }] : [];
	}
	const screen = SCREEN_OF_SETTING.get(anchor ?? "");
	return screen === undefined ? [] : [{ id, screen }];
}

/** Every dated page and setting the app has. */
export const APP_MARKS: readonly AppMark[] = NEW_BADGES.flatMap(inApp);

const APP_IDS = new Set(APP_MARKS.map(({ id }) => id));
const NONE: ReadonlySet<string> = new Set();

/**
 * What a row that opens `screen` says while the marks `ids` show. `itself`:
 * the word "New", for a new page and, as on the site, for new settings on it.
 * `inside`: a dot, for a new part of a screen that was there before (the
 * Career board on Leaderboards) or a new screen below it.
 */
export function markOf(screen: string, ids: ReadonlySet<string>): NewIn {
	const found = APP_MARKS.filter(
		(mark) => ids.has(mark.id) && inSection(mark.screen, screen)
	);
	if (found.length === 0) {
		return null;
	}
	return found.some(
		(mark) =>
			mark.page === undefined ||
			(mark.screen === screen && mark.page.endsWith(screen))
	)
		? "itself"
		: "inside";
}

/** Whether something new is in the tab `name` (its file in `app/(tabs)`). */
export function tabHasNew(name: string, ids: ReadonlySet<string>): boolean {
	const screens: readonly string[] =
		name in MENUS ? MENUS[name as keyof typeof MENUS] : [`/${name}`];
	return screens.some((screen) => markOf(screen, ids) !== null);
}

/**
 * The pages that opening the screen `pathname` clears. Settings clear once
 * their rows show: the screen may still be loading them.
 */
export const openedBy = (pathname: string): string[] =>
	APP_MARKS.filter(
		({ page, screen }) => page !== undefined && inSection(pathname, screen)
	).map(({ id }) => id);

/** What a screen reader says for a row or tab with a mark. */
export function withNews(label: string, mark: NewIn): string {
	if (mark === null) {
		return label;
	}
	return mark === "itself" ? `${label}, New` : `${label}, New inside`;
}

/**
 * The marks that show for the player of the `/me` answer: live for less than
 * 30 days, from after they joined, and not opened here or on another device.
 * None before that answer is here, so none when signed out.
 */
export function freshMarks(
	me: unknown,
	opened: readonly string[],
	now: number
): ReadonlySet<string> {
	const start = hereSince(me);
	const account = accountSeen(me);
	if (start === null || account === null) {
		return NONE;
	}
	return new Set(
		newBadgesAt(start, now)
			.map(({ id }) => id)
			.filter(
				(id) =>
					APP_IDS.has(id) && showsNewBadge(id, opened.includes(id), account)
			)
	);
}

const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
	a.size === b.size && [...a].every((id) => b.has(id));

/** The marks that show now, for every row and tab (`useSyncExternalStore`). */
export function createNewMarks() {
	let owner: string | null = null;
	/** Opened on this phone since the app started; the account keeps the rest. */
	let opened = createSeenStore(null);
	let fresh = NONE;
	const listeners = new Set<() => void>();
	const show = (next: ReadonlySet<string>) => {
		if (same(fresh, next)) {
			return;
		}
		fresh = next;
		for (const listener of listeners) {
			listener();
		}
	};
	return {
		/** The same set until a mark comes or goes. */
		fresh: () => fresh,
		/** Clears marks that show; any other id is ignored. */
		open(ids: readonly string[]) {
			if (opened.mark(ids.filter((id) => fresh.has(id))).length > 0) {
				show(new Set([...fresh].filter((id) => !opened.has(id))));
			}
		},
		/** Takes in the `/me` answer of `userId` (`null`: signed out). */
		read(userId: string | null, me: unknown, now: number) {
			if (userId !== owner) {
				// What one player opened says nothing about the next one.
				owner = userId;
				opened = createSeenStore(null);
			}
			show(userId === null ? NONE : freshMarks(me, opened.list(), now));
		},
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		/** Opened here and not in the account's list: at most one save. */
		unsaved: (account: readonly string[]) =>
			opened
				.list()
				.filter((id) => !account.includes(id))
				.slice(0, SEEN_BADGE_IDS_PER_CALL),
	};
}

/** The app's one list of marks. */
export const newMarks = createNewMarks();
