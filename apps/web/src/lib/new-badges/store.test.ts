/// <reference types="bun" />
// The seen "New" badges, as a viewer meets them: a badge shows until its
// section is opened, then stays gone after a reload, in this browser when
// signed out and on every device when signed in.
import { describe, expect, test } from "bun:test";

import {
	accountSeen,
	SEEN_BADGES_PATH,
	showsNewBadge,
	withAccountSeen,
} from "./account";
import { SEEN_BADGES_SCRIPT, SEEN_BADGES_STYLE_ID } from "./prepaint";
import { badgesOpenedBy, NEW_BADGES } from "./registry";
import type { SeenStorage } from "./store";
import {
	cleanSeen,
	createSeenStore,
	isBadgeId,
	SEEN_BADGES_KEY,
} from "./store";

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
	test("every registered badge has a valid id and a section path", () => {
		for (const [id, href] of Object.entries(NEW_BADGES)) {
			expect(isBadgeId(id)).toBe(true);
			expect(href.startsWith("/")).toBe(true);
			expect(href.endsWith("/")).toBe(false);
		}
	});

	test("a list is cleaned: ids only, each once", () => {
		expect(cleanSeen(["arcade", "arcade", "", "A", "a b", 1, null])).toEqual([
			"arcade",
		]);
		expect(cleanSeen("arcade")).toEqual([]);
		expect(cleanSeen(undefined)).toEqual([]);
	});
});

describe("no flash on load: the script in <head>", () => {
	/** Runs the inline script against a page with this stored value. */
	function run(stored: string | null) {
		const added: { id: string; textContent: string }[] = [];
		const page = {
			document: {
				createElement: () => ({ id: "", textContent: "" }),
				head: {
					appendChild: (node: { id: string; textContent: string }) => {
						added.push(node);
					},
				},
			},
			localStorage: {
				getItem: (key: string) => (key === SEEN_BADGES_KEY ? stored : null),
			},
		};
		new Function("document", "localStorage", SEEN_BADGES_SCRIPT)(
			page.document,
			page.localStorage
		);
		return added;
	}

	test("hides the badges this browser has opened, before React runs", () => {
		const [style, ...rest] = run(JSON.stringify(["arcade", "titan-farm"]));
		expect(rest).toEqual([]);
		expect(style?.id).toBe(SEEN_BADGES_STYLE_ID);
		expect(style?.textContent).toBe(
			'[data-new-badge="arcade"],[data-new-badge="titan-farm"]{display:none!important}'
		);
	});

	test("adds nothing for a first visit or a broken value", () => {
		expect(run(null)).toEqual([]);
		expect(run("[]")).toEqual([]);
		expect(run("{not json")).toEqual([]);
		expect(run('"arcade"')).toEqual([]);
	});

	test("a stored value cannot write its own CSS", () => {
		const [style] = run(
			JSON.stringify(['x"]{}body{display:none}', "arcade", 4])
		);
		expect(style?.textContent).toBe(
			'[data-new-badge="arcade"]{display:none!important}'
		);
	});

	test("blocked storage does not break the page", () => {
		const blocked = {
			getItem: () => {
				throw new Error("SecurityError");
			},
		};
		expect(() =>
			new Function("document", "localStorage", SEEN_BADGES_SCRIPT)({}, blocked)
		).not.toThrow();
	});
});
