/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";

import {
	allDrafts,
	draftKey,
	EMPTY_DRAFT,
	forgetLine,
	putDrafts,
	readDraft,
	returnDraft,
	sendLine,
	writeDraft,
} from "./chat-drafts";

const ana = { steamId: "76561198000000001", text: "@Ana" };
const ben = { steamId: "76561198000000002", text: "@Ben" };

describe("chat drafts", () => {
	test("each chat keeps its own text", () => {
		const one = draftKey("u1", "channel:global");
		const two = draftKey("u1", "channel:hk1");
		writeDraft(one, { players: [ana], text: "hi @Ana" });
		expect(readDraft(two)).toBe(EMPTY_DRAFT);
		writeDraft(two, { players: [], text: "other" });
		expect(readDraft(one)).toEqual({ players: [ana], text: "hi @Ana" });
	});

	test("another account in the same tab does not see it", () => {
		writeDraft(draftKey("u2", "message:1"), { players: [], text: "secret" });
		expect(readDraft(draftKey("u3", "message:1"))).toBe(EMPTY_DRAFT);
		expect(readDraft(draftKey(undefined, "message:1"))).toBe(EMPTY_DRAFT);
	});

	test("an emptied box forgets its picks", () => {
		const key = draftKey("u4", "message:1");
		writeDraft(key, { players: [ana], text: "@Ana" });
		writeDraft(key, { players: [ana], text: "" });
		expect(readDraft(key)).toBe(EMPTY_DRAFT);
	});

	test("a failed message comes back, not over newer text", () => {
		const key = draftKey("u5", "message:1");
		returnDraft(key, { players: [ana], text: "hi @Ana" });
		expect(readDraft(key)).toEqual({ players: [ana], text: "hi @Ana" });
		writeDraft(key, { players: [ben], text: "hi @Ben" });
		returnDraft(key, { players: [ana], text: "hi @Ana" });
		expect(readDraft(key)).toEqual({ players: [ana, ben], text: "hi @Ben" });
	});

	test("the launcher's next window gets them, not over newer text (#6396)", () => {
		const one = draftKey("u6", "channel:global");
		const two = draftKey("u6", "message:1");
		writeDraft(one, { players: [ana], text: "hi @Ana" });
		writeDraft(two, { players: [], text: "old" });
		const saved = JSON.parse(JSON.stringify(allDrafts()));
		writeDraft(one, EMPTY_DRAFT);
		writeDraft(two, { players: [], text: "new" });
		putDrafts(saved);
		expect(readDraft(one)).toEqual({ players: [ana], text: "hi @Ana" });
		expect(readDraft(two).text).toBe("new");
	});
});

// The box is mounted anew for every chat, and a message with a lost answer was
// there twice when the player had looked at another one (#5314).
describe("the key of a message", () => {
	const hi = { mentions: [], text: "hi" };
	const sent = async (key: string, line = hi, error?: Error) => {
		let used = "";
		await sendLine(key, line, (idempotencyKey) => {
			used = idempotencyKey;
			return error ? Promise.reject(error) : Promise.resolve();
		}).catch((failed: unknown) => expect(failed).toBe(error));
		return used;
	};
	const lost = new ApiError(503, "OUTCOME_UNKNOWN", "No answer.");

	test("stays after a lost answer, also when another chat was written in", async () => {
		const first = await sent("u6:message:1", hi, lost);
		const other = await sent("u6:message:2");
		expect(other).not.toBe(first);
		expect(await sent("u6:message:1")).toBe(first);
		// That one arrived: the same words again are a new message.
		expect(await sent("u6:message:1")).not.toBe(first);
	});

	test("is new for other words, after a refusal and after an emptied box", async () => {
		const key = "u7:message:1";
		const first = await sent(key, hi, lost);
		const longer = { mentions: [], text: "hi all" };
		const second = await sent(key, longer, lost);
		expect(second).not.toBe(first);
		const refused = new ApiError(422, "TOO_LONG", "Too long.");
		expect(await sent(key, longer, refused)).toBe(second);
		const third = await sent(key, longer, lost);
		expect(third).not.toBe(second);
		forgetLine(key);
		expect(await sent(key, longer)).not.toBe(third);
	});
});
