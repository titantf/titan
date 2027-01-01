/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	clearDrafts,
	draftKey,
	dropSent,
	holdsSent,
	keepDraft,
	loadDraft,
	restorePosted,
	saveDraft,
} from "./drafts";

const EMPTY = { message: "", tagIds: [] as string[], title: "" };

function memoryStorage() {
	const map = new Map<string, string>();
	return {
		getAllKeys: () => Promise.resolve([...map.keys()]),
		getItem: (key: string) => Promise.resolve(map.get(key) ?? null),
		map,
		multiRemove: (keys: string[]) => {
			for (const key of keys) {
				map.delete(key);
			}
			return Promise.resolve();
		},
		removeItem: (key: string) => {
			map.delete(key);
			return Promise.resolve();
		},
		setItem: (key: string, value: string) => {
			map.set(key, value);
			return Promise.resolve();
		},
	};
}

describe("drafts", () => {
	const key = draftKey("u1", "thread");

	test("a draft comes back after the app closed", async () => {
		const storage = memoryStorage();
		const draft = { message: "Who is in?", tagIds: ["t1"], title: "Tonight" };
		await saveDraft(storage, key, draft);
		expect(await loadDraft(storage, key, EMPTY)).toEqual(draft);
	});

	test("another account and another box have their own", async () => {
		const storage = memoryStorage();
		await saveDraft(storage, key, { ...EMPTY, title: "Mine" });
		expect(await loadDraft(storage, draftKey("u2", "thread"), EMPTY)).toBe(
			null
		);
		expect(await loadDraft(storage, draftKey("u1", "other"), EMPTY)).toBe(null);
	});

	test("a draft with nothing in it is removed", async () => {
		const storage = memoryStorage();
		await saveDraft(storage, key, { ...EMPTY, title: "Tonight" });
		await saveDraft(storage, key, { ...EMPTY, title: "  " });
		expect(storage.map.size).toBe(0);
	});

	test("damaged or older data never breaks the screen", async () => {
		const storage = memoryStorage();
		storage.map.set(key, "{oops");
		expect(await loadDraft(storage, key, EMPTY)).toBeNull();
		storage.map.set(key, JSON.stringify({ tagIds: [1], title: "Tonight" }));
		expect(await loadDraft(storage, key, EMPTY)).toEqual({
			...EMPTY,
			title: "Tonight",
		});
	});

	test("a refused thread is back in its box, never over a newer one", async () => {
		const storage = memoryStorage();
		const body = { message: "Who is in?", tagIds: ["t1"], title: "Tonight" };
		const req = { body, method: "POST", path: "/api/forum/threads" };
		expect(await restorePosted(storage, "u1", req)).toBe(true);
		expect(await loadDraft(storage, key, EMPTY)).toEqual(body);
		await saveDraft(storage, key, EMPTY);
		const off = { ...req, body: { ...body, allowReactions: false } };
		await restorePosted(storage, "u1", off);
		expect(await loadDraft(storage, key, { ...EMPTY, reactions: "" })).toEqual({
			...body,
			reactions: "off",
		});
		await saveDraft(storage, key, { ...EMPTY, title: "Newer" });
		expect(await restorePosted(storage, "u1", req)).toBe(false);
		expect((await loadDraft(storage, key, EMPTY))?.title).toBe("Newer");
	});

	test("a refused reply keeps the comment it answers", async () => {
		const storage = memoryStorage();
		const path = "/api/forum/threads/t1/comments";
		const body = { content: "Me too", replyTo: "c1" };
		await restorePosted(storage, "u1", { body, method: "POST", path });
		const empty = { replyToId: "", replyToName: "", text: "" };
		const box = draftKey("u1", "comment.t1");
		expect(await loadDraft(storage, box, empty)).toEqual({
			replyToId: "c1",
			replyToName: "a comment",
			text: "Me too",
		});
		const other = { body: { amount: 1 }, method: "POST", path: "/api/x" };
		expect(await restorePosted(storage, "u1", other)).toBe(false);
	});

	test("what was sent leaves its box, a newer text stays", async () => {
		const storage = memoryStorage();
		const sent = { message: "Who is in?", title: "Tonight" };
		const draft = { ...sent, message: "Who is in? ", tagIds: ["t1"] };
		await saveDraft(storage, key, draft);
		await dropSent(storage, key, sent);
		expect(storage.map.size).toBe(0);
		await saveDraft(storage, key, { ...draft, message: "Who is out?" });
		await dropSent(storage, key, sent);
		expect((await loadDraft(storage, key, EMPTY))?.message).toBe("Who is out?");
		expect(holdsSent(draft, sent)).toBe(true);
		expect(holdsSent({ ...draft, title: "Tomorrow" }, sent)).toBe(false);
	});

	test("a refused text never replaces a newer one", async () => {
		const storage = memoryStorage();
		expect(await keepDraft(storage, key, EMPTY)).toBe(false);
		expect(await keepDraft(storage, key, { ...EMPTY, title: "One" })).toBe(
			true
		);
		expect(await keepDraft(storage, key, { ...EMPTY, title: "Two" })).toBe(
			false
		);
		expect((await loadDraft(storage, key, EMPTY))?.title).toBe("One");
	});

	test("signing out forgets drafts and nothing else", async () => {
		const storage = memoryStorage();
		await saveDraft(storage, key, { ...EMPTY, title: "Tonight" });
		storage.map.set("hype.theme", "dark");
		await clearDrafts(storage);
		expect([...storage.map.keys()]).toEqual(["hype.theme"]);
	});
});
