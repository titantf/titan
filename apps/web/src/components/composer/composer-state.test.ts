/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	type ComposerAction,
	type ComposerState,
	canFold,
	composerReducer,
	initialComposer,
	replyCheck,
	replyPrompt,
} from "@/components/composer/composer-state";

const run = (state: ComposerState, ...actions: ComposerAction[]) =>
	actions.reduce(composerReducer, state);

describe("reply bar: the pill (#487)", () => {
	test("starts folded, as the 'Reply to …' pill", () => {
		const s = initialComposer();
		expect(s.open).toBe(false);
		expect(s.status).toBe("idle");
		expect(s.hasDraft).toBe(false);
	});

	test("a tap on the pill opens the reply box", () => {
		expect(run(initialComposer(), { type: "open" }).open).toBe(true);
	});

	test("a comment's Reply opens it too", () => {
		expect(run(initialComposer(), { type: "reply" }).open).toBe(true);
	});

	test("the pill names who you answer", () => {
		expect(replyPrompt("Jun")).toBe("Reply to Jun…");
		expect(replyPrompt("<#ef8141>Poot Man")).toBe("Reply to Poot Man…");
		expect(replyPrompt("  ")).toBe("Reply…");
		expect(replyPrompt(null)).toBe("Reply…");
	});
});

describe("reply bar: folding back", () => {
	test("an empty box folds back to the pill", () => {
		const s = run(initialComposer(), { type: "open" }, { type: "close" });
		expect(s.open).toBe(false);
	});

	test("a box with a draft stays open", () => {
		const s = run(
			initialComposer(),
			{ type: "open" },
			{ has: true, type: "draft" },
			{ type: "close" }
		);
		expect(s.open).toBe(true);
		expect(canFold(s)).toBe(false);
	});

	test("once the draft is gone it may fold", () => {
		const s = run(
			initialComposer(),
			{ type: "open" },
			{ has: true, type: "draft" },
			{ has: false, type: "draft" },
			{ type: "close" }
		);
		expect(s.open).toBe(false);
	});

	test("a reply on its way keeps the box open", () => {
		const s = run(
			initialComposer(),
			{ type: "open" },
			{ type: "submit" },
			{ type: "close" }
		);
		expect(s.open).toBe(true);
	});

	test("a posted reply folds the bar back to the pill", () => {
		const s = run(
			initialComposer(),
			{ type: "open" },
			{ has: true, type: "draft" },
			{ type: "submit" },
			{ has: false, type: "draft" },
			{ type: "sent" }
		);
		expect(s.open).toBe(false);
		expect(s.status).toBe("idle");
	});

	test("a reply started while the last one was posted keeps the bar open", () => {
		const s = run(
			initialComposer(),
			{ type: "open" },
			{ has: true, type: "draft" },
			{ type: "submit" },
			{ has: false, type: "draft" },
			{ has: true, type: "draft" },
			{ type: "sent" }
		);
		expect(s.open).toBe(true);
		expect(s.status).toBe("idle");
	});

	test("the same draft state twice changes nothing", () => {
		const s = initialComposer();
		expect(run(s, { has: false, type: "draft" })).toBe(s);
	});
});

describe("reply bar: errors", () => {
	test("a refused reply opens the box with its reason", () => {
		const s = run(initialComposer(), {
			error: "Slow down.",
			type: "failed",
		});
		expect(s.open).toBe(true);
		expect(s.error).toBe("Slow down.");
		expect(s.status).toBe("error");
	});

	test("an error keeps the box open until the draft changes", () => {
		const failed = run(
			initialComposer(),
			{ type: "open" },
			{ error: "No.", type: "failed" },
			{ type: "close" }
		);
		expect(failed.open).toBe(true);
		const edited = run(failed, { type: "edit" });
		expect(edited.error).toBeNull();
		expect(edited.status).toBe("idle");
	});

	test("editing without an error changes nothing", () => {
		const s = initialComposer();
		expect(run(s, { type: "edit" })).toBe(s);
	});
});

describe("reply bar: replyCheck", () => {
	const idle = initialComposer();

	test("not while a reply is on its way", () => {
		const r = replyCheck(run(idle, { type: "submit" }), "hi", 100);
		expect(r.ok).toBe(false);
	});

	test("not empty", () => {
		expect(replyCheck(idle, "   ", 100)).toEqual({
			ok: false,
			reason: "Write a reply first.",
		});
	});

	test("not over the limit", () => {
		const r = replyCheck(idle, "x".repeat(2001), 2000);
		expect(r).toEqual({
			ok: false,
			reason: "Replies are at most 2,000 characters.",
		});
	});

	test("words within the limit go", () => {
		expect(replyCheck(idle, "hello", 2000)).toEqual({ ok: true });
	});
});
