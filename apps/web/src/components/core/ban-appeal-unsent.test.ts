// bun test apps/web/src/components/core/ban-appeal-unsent.test.ts
import { describe, expect, test } from "bun:test";

import { readDraft } from "@/lib/form-draft";
import {
	appealReplyKey,
	EMPTY_REPLY,
	keepUnsentAppeal,
} from "./ban-appeal-unsent";

function tab(saved: Record<string, string> = {}) {
	const items = new Map(Object.entries(saved));
	return {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => {
			items.set(key, value);
		},
	};
}

/** What the reply box of appeal #7 shows. */
const shown = (storage: ReturnType<typeof tab>) =>
	readDraft(storage.getItem(appealReplyKey(7)), EMPTY_REPLY)?.message;

describe("an appeal sent while another one is open", () => {
	test("its text waits in the reply box of the open one", () => {
		const storage = tab();
		expect(keepUnsentAppeal(7, "It was my brother.", () => storage)).toBe(true);
		expect(shown(storage)).toBe("It was my brother.");
	});

	test("goes under a reply that was already started, once", () => {
		const storage = tab({
			[appealReplyKey(7)]: JSON.stringify({ message: "One more thing" }),
		});
		keepUnsentAppeal(7, "It was my brother.", () => storage);
		keepUnsentAppeal(7, "It was my brother.", () => storage);
		expect(shown(storage)).toBe("One more thing\n\nIt was my brother.");
	});

	test("says so when the tab keeps nothing", () => {
		const blocked = () => {
			throw new Error("SecurityError");
		};
		expect(keepUnsentAppeal(7, "It was my brother.", blocked)).toBe(false);
	});
});
