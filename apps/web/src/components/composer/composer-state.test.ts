/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	type ComposerAction,
	type ComposerState,
	composerReducer,
	initialComposer,
	replyCheck,
	searchPageHref,
} from "./composer-state";

const run = (state: ComposerState, ...actions: ComposerAction[]) =>
	actions.reduce(composerReducer, state);

describe("floating composer: start", () => {
	test("a page that takes replies opens on Reply", () => {
		const s = initialComposer(true);
		expect(s.mode).toBe("reply");
		expect(s.status).toBe("idle");
		expect(s.resultsOpen).toBe(false);
	});

	test("a page without replies (locked, deleted) only searches", () => {
		const s = initialComposer(false);
		expect(s.mode).toBe("search");
		expect(run(s, { mode: "reply", type: "mode" }).mode).toBe("search");
		expect(run(s, { type: "reply" }).mode).toBe("search");
	});
});

describe("floating composer: mode switch", () => {
	test("Reply to Search and back", () => {
		const s = run(initialComposer(true), { mode: "search", type: "mode" });
		expect(s.mode).toBe("search");
		expect(run(s, { mode: "reply", type: "mode" }).mode).toBe("reply");
	});

	test("results open once the words are long enough to send", () => {
		let s = run(initialComposer(true), { mode: "search", type: "mode" });
		s = run(s, { query: "ab", type: "query" });
		expect(s.resultsOpen).toBe(false);
		s = run(s, { query: "abc", type: "query" });
		expect(s.resultsOpen).toBe(true);
		s = run(s, { query: "   ", type: "query" });
		expect(s.resultsOpen).toBe(false);
	});

	test("switching to Reply folds the results; back to Search reopens them", () => {
		let s = run(
			initialComposer(true),
			{ mode: "search", type: "mode" },
			{ query: "upward", type: "query" }
		);
		s = run(s, { mode: "reply", type: "mode" });
		expect(s.resultsOpen).toBe(false);
		expect(s.query).toBe("upward");
		s = run(s, { mode: "search", type: "mode" });
		expect(s.resultsOpen).toBe(true);
	});

	test("a comment's Reply brings the bar back to Reply", () => {
		const s = run(
			initialComposer(true),
			{ mode: "search", type: "mode" },
			{ query: "badwater", type: "query" },
			{ type: "reply" }
		);
		expect(s.mode).toBe("reply");
		expect(s.resultsOpen).toBe(false);
	});

	test("Escape or a tap outside closes the results, keeping the words", () => {
		const s = run(
			initialComposer(true),
			{ mode: "search", type: "mode" },
			{ query: "dustbowl", type: "query" },
			{ type: "closeResults" }
		);
		expect(s.resultsOpen).toBe(false);
		expect(s.query).toBe("dustbowl");
	});

	test("the search box takes at most the API's 64 characters", () => {
		const s = run(initialComposer(true), {
			query: "x".repeat(80),
			type: "query",
		});
		expect(s.query).toHaveLength(64);
	});
});

describe("floating composer: submit", () => {
	test("sending, then sent", () => {
		let s = run(initialComposer(true), { type: "submit" });
		expect(s.status).toBe("sending");
		s = run(s, { type: "sent" });
		expect(s.status).toBe("idle");
		expect(s.error).toBeNull();
	});

	test("an empty draft, one over the limit or one while sending is refused", () => {
		const idle = initialComposer(true);
		expect(replyCheck(idle, "   ", 2000)).toEqual({
			ok: false,
			reason: "Write a reply first.",
		});
		expect(replyCheck(idle, "x".repeat(2001), 2000).ok).toBe(false);
		expect(replyCheck(idle, "gg", 2000)).toEqual({ ok: true });
		const sending = run(idle, { type: "submit" });
		expect(replyCheck(sending, "gg", 2000).ok).toBe(false);
	});
});

describe("floating composer: error", () => {
	test("a refused reply shows its reason on Reply, even from Search", () => {
		const s = run(
			initialComposer(true),
			{ type: "submit" },
			{ mode: "search", type: "mode" },
			{ query: "payload", type: "query" },
			{
				error: "You're posting too fast. Try again in a minute.",
				type: "failed",
			}
		);
		expect(s.status).toBe("error");
		expect(s.mode).toBe("reply");
		expect(s.resultsOpen).toBe(false);
		expect(s.error).toBe("You're posting too fast. Try again in a minute.");
	});

	test("typing again or a new submit clears the error", () => {
		const failed = run(initialComposer(true), {
			error: "Your reply was held for review.",
			type: "failed",
		});
		expect(run(failed, { type: "edit" }).error).toBeNull();
		expect(run(failed, { type: "edit" }).status).toBe("idle");
		const again = run(failed, { type: "submit" });
		expect(again.error).toBeNull();
		expect(again.status).toBe("sending");
	});

	test("editing without an error changes nothing", () => {
		const s = initialComposer(true);
		expect(run(s, { type: "edit" })).toBe(s);
	});
});

describe("floating composer: full results page", () => {
	test("Enter opens /search with the words", () => {
		expect(searchPageHref(" cp_well ")).toBe("/search?q=cp_well");
		expect(searchPageHref("a&b")).toBe("/search?q=a%26b");
		expect(searchPageHref("")).toBe("/search");
	});
});
