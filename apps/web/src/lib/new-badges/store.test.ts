/// <reference types="bun" />
// The seen "New" badges, as a viewer meets them: a badge shows until its
// section is opened, then stays gone after a reload, in this browser when
// signed out and on every device when signed in.
import { describe, expect, test } from "bun:test";
import { SEEN_BADGES_MAX } from "@hype/contracts/core";

import {
	accountSeen,
	hereSince,
	SEEN_BADGES_PATH,
	showsNewBadge,
	withAccountSeen,
} from "@/lib/new-badges/account";
import {
	cleanSeen,
	createSeenStore,
	firstVisit,
	isBadgeId,
	SEEN_BADGES_KEY,
	type SeenStorage,
} from "@/lib/new-badges/store";

import { badgesOpenedBy, NEW_BADGES, newBadgesAt } from "./registry";

/** A browser's localStorage: it outlives the page, so a "reload" reuses it. */
function browserStorage(initial?: string) {
	const values = new Map<string, string>();
	if (initial !== undefined) {
		values.set(SEEN_BADGES_KEY, initial);
	}
	const storage: SeenStorage = {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => {
			values.set(key, value);
		},
	};
	return { storage, values };
}

/** What a page view does: open `pathname`, then ask whether `id` shows. */
function visit(storage: SeenStorage | null, pathname: string) {
	const store = createSeenStore(storage);
	store.mark(badgesOpenedBy(pathname));
	return store;
}

describe("a New badge, signed out (this browser's localStorage)", () => {
	test("shows before the section is opened", () => {
		const { storage } = browserStorage();
		const store = visit(storage, "/");
		expect(showsNewBadge("arcade", store.has("arcade"), null)).toBe(true);
	});

	test("is gone once the section is opened", () => {
		const { storage } = browserStorage();
		const store = visit(storage, "/arcade");
		expect(showsNewBadge("arcade", store.has("arcade"), null)).toBe(false);
	});

	test("stays gone after a reload, on any page", () => {
		const { storage, values } = browserStorage();
		visit(storage, "/arcade");
		expect(JSON.parse(values.get(SEEN_BADGES_KEY) ?? "null")).toEqual([
			"arcade",
		]);
		// A reload is a new store over the same localStorage.
		const reloaded = visit(storage, "/");
		expect(showsNewBadge("arcade", reloaded.has("arcade"), null)).toBe(false);
	});

	test("another browser still shows it", () => {
		const phone = browserStorage();
		const laptop = browserStorage();
		visit(phone.storage, "/arcade");
		const store = visit(laptop.storage, "/");
		expect(showsNewBadge("arcade", store.has("arcade"), null)).toBe(true);
	});

	test("every badge works the same: the farm card clears on the farm", () => {
		const { storage } = browserStorage();
		// The Arcade hub opens the Arcade, not the farm inside it.
		const hub = visit(storage, "/arcade");
		expect(hub.has("arcade")).toBe(true);
		expect(hub.has("titan-farm")).toBe(false);
		const farm = visit(storage, "/arcade/farm");
		expect(farm.has("titan-farm")).toBe(true);
		expect(visit(storage, "/").list()).toEqual(["arcade", "titan-farm"]);
	});

	test("a page inside a section opens it; a look-alike path does not", () => {
		expect(badgesOpenedBy("/arcade/coinflips")).toEqual(["arcade"]);
		expect(badgesOpenedBy("/arcade/farm")).toEqual(["arcade", "titan-farm"]);
		expect(badgesOpenedBy("/arcades")).toEqual([]);
		expect(badgesOpenedBy("/leaderboards/arcade")).toEqual([]);
		expect(badgesOpenedBy("/")).toEqual([]);
	});

	test("holds for the page view when storage is missing or refuses writes", () => {
		const none = visit(null, "/arcade");
		expect(none.has("arcade")).toBe(true);
		const full: SeenStorage = {
			getItem: () => null,
			setItem: () => {
				throw new Error("QuotaExceededError");
			},
		};
		expect(visit(full, "/arcade").has("arcade")).toBe(true);
	});

	test("a broken or foreign stored value reads as nothing seen", () => {
		for (const stored of ["{not json", '"arcade"', '{"arcade":true}', "null"]) {
			const { storage } = browserStorage(stored);
			expect(createSeenStore(storage).list()).toEqual([]);
		}
		const { storage } = browserStorage(
			JSON.stringify(["arcade", 7, "Bad Id", '"]{}', "arcade", null])
		);
		expect(createSeenStore(storage).list()).toEqual(["arcade"]);
	});

	test("another tab's visit reaches this one, and tells its badges", () => {
		const { storage } = browserStorage();
		const here = createSeenStore(storage);
		let told = 0;
		const stop = here.subscribe(() => {
			told += 1;
		});
		visit(storage, "/arcade");
		expect(here.has("arcade")).toBe(false);
		here.reload();
		expect(here.has("arcade")).toBe(true);
		expect(told).toBe(1);
		// Nothing new: nobody is told again.
		here.reload();
		expect(told).toBe(1);
		stop();
		here.mark(["titan-farm"]);
		expect(told).toBe(1);
	});

	test("marking again changes nothing and keeps the same list", () => {
		const { storage } = browserStorage();
		const store = createSeenStore(storage);
		expect(store.mark(["arcade"])).toEqual(["arcade"]);
		const list = store.list();
		expect(store.mark(["arcade"])).toEqual([]);
		expect(store.list()).toBe(list);
	});
});

describe("a New badge, signed in (the account's list)", () => {
	test("opened on another device: gone here, without a visit", () => {
		const { storage } = browserStorage();
		const store = visit(storage, "/");
		const account = accountSeen({ seenBadges: ["arcade"] });
		expect(showsNewBadge("arcade", store.has("arcade"), account)).toBe(false);
		expect(showsNewBadge("titan-farm", store.has("titan-farm"), account)).toBe(
			true
		);
	});

	test("merge: the account's list comes into this browser", () => {
		const { storage, values } = browserStorage();
		const store = visit(storage, "/");
		expect(store.mergeAccount(["arcade"])).toEqual([]);
		expect(store.has("arcade")).toBe(true);
		// Kept in the browser, so it stays gone after signing out too.
		expect(JSON.parse(values.get(SEEN_BADGES_KEY) ?? "null")).toEqual([
			"arcade",
		]);
	});

	test("merge: what this browser opened and the account lacks is to be saved", () => {
		const { storage } = browserStorage();
		// Opened signed out, then signed in on an account that saw the farm.
		const store = visit(storage, "/arcade");
		expect(store.mergeAccount(["titan-farm"])).toEqual(["arcade"]);
		expect([...store.list()].sort()).toEqual(["arcade", "titan-farm"]);
		// Once the account holds both, there is nothing left to send.
		expect(store.mergeAccount(["titan-farm", "arcade"])).toEqual([]);
	});

	test("the viewer payload: a list when sent, none when signed out or not sent", () => {
		expect(accountSeen(null)).toBeNull();
		expect(accountSeen(undefined)).toBeNull();
		// An API that does not send the list yet: the browser's list decides.
		expect(accountSeen({ user: { id: "u1" } })).toBeNull();
		expect(accountSeen({ seenBadges: "arcade" })).toBeNull();
		expect(accountSeen({ seenBadges: [] })).toEqual([]);
		expect(accountSeen({ seenBadges: ["arcade", 3, "arcade"] })).toEqual([
			"arcade",
		]);
	});

	test("the saved answer replaces the list in the viewer payload", () => {
		const me = { level: 3, seenBadges: ["arcade"] };
		expect(withAccountSeen(me, ["arcade", "titan-farm"])).toEqual({
			level: 3,
			seenBadges: ["arcade", "titan-farm"],
		});
		expect(me.seenBadges).toEqual(["arcade"]);
		expect(withAccountSeen(null, ["arcade"])).toBeNull();
	});

	test("the endpoint is the one agreed with the API", () => {
		expect(SEEN_BADGES_PATH).toBe("/api/core/seen-badges");
	});
});

describe("badge ids", () => {
	test("every badge has a valid id of its own", () => {
		const ids = NEW_BADGES.map(({ id }) => id);
		expect(ids.filter((id) => !isBadgeId(id))).toEqual([]);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("a list is cleaned: ids only, each once", () => {
		expect(cleanSeen(["arcade", "arcade", "", "A", "a b", 1, null])).toEqual([
			"arcade",
		]);
		expect(cleanSeen("arcade")).toEqual([]);
		expect(cleanSeen(undefined)).toEqual([]);
	});
});

const DAY_MS = 24 * 60 * 60 * 1000;

describe("what is new, and to whom", () => {
	const ids = (start: number, now: number) =>
		newBadgesAt(start, now).map(({ id }) => id);

	test("from the day it went live, for 30 days", () => {
		const live = Date.parse("2026-12-17");
		expect(ids(0, live - 1)).not.toContain("arcade");
		expect(ids(0, live)).toContain("arcade");
		expect(ids(0, live + 30 * DAY_MS - 1)).toContain("arcade");
		expect(ids(0, live + 30 * DAY_MS)).not.toContain("arcade");
	});

	test("a new account has none of what was there when it was made", () => {
		const made = Date.parse("2026-12-23T18:00:00Z");
		const now = Date.parse("2026-12-27");
		const shown = ids(made, now);
		expect(shown).not.toContain("arcade");
		// The day the account was made is no news either.
		expect(shown).not.toContain("p-insights");
		expect(shown).toContain("p-messages");
		expect(ids(now, now)).toEqual([]);
	});

	test("the account's day comes from the viewer payload", () => {
		const createdAt = "2026-12-20T10:00:00.000Z";
		expect(hereSince({ profile: { createdAt } })).toBe(Date.parse(createdAt));
		expect(hereSince({ profile: null })).toBeNull();
		// An account from the old site has no date: everything here came later.
		expect(hereSince({ profile: { createdAt: null } })).toBe(0);
		expect(hereSince(null)).toBeNull();
	});

	test("signed out, it is the first visit, kept in the browser", () => {
		const { storage } = browserStorage();
		expect(firstVisit(storage, 1000)).toBe(1000);
		expect(firstVisit(storage, 5000)).toBe(1000);
		expect(firstVisit(null, 5000)).toBe(5000);
	});

	test("an account can hold every badge that shows at one time", () => {
		const days = new Set(NEW_BADGES.map(({ since }) => since));
		for (const day of days) {
			const atOnce = ids(0, Date.parse(day)).length;
			expect(atOnce).toBeLessThan(SEEN_BADGES_MAX);
		}
	});
});
