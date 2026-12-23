import { describe, expect, test } from "bun:test";

import type { ChatMention } from "./chat";
import { splitMentions } from "./chat-mentions";

const KIWI = "76561198000000001";
const JOE = "76561198000000002";

const at = (
	message: string,
	typed: string,
	steamId = KIWI,
	name = "Kiwi"
): ChatMention => ({
	length: typed.length,
	name,
	start: message.indexOf(typed),
	steamId,
});

describe("a chat line with mentions", () => {
	test("a line without mentions is one part, @ or not", () => {
		expect(splitMentions("mail me @kiwi", undefined)).toEqual([
			{ text: "mail me @kiwi" },
		]);
		expect(splitMentions("", [])).toEqual([]);
	});

	test("each mention is its own part, in the order of the line", () => {
		const line = "@kiwi and @big joe, hi";
		const kiwi = at(line, "@kiwi");
		const joe = at(line, "@big joe", JOE, "Big Joe");
		expect(splitMentions(line, [joe, kiwi])).toEqual([
			{ mention: kiwi, text: "@kiwi" },
			{ text: " and " },
			{ mention: joe, text: "@big joe" },
			{ text: ", hi" },
		]);
	});

	test("a place that does not fit the text stays text", () => {
		const line = "hey @kiwi";
		const good = at(line, "@kiwi");
		expect(splitMentions(line, [{ ...good, start: 0 }])).toEqual([
			{ text: line },
		]);
		expect(splitMentions(line, [{ ...good, length: 40 }])).toEqual([
			{ text: line },
		]);
		// Two on the same place: the first one counts.
		expect(splitMentions(line, [good, { ...good, steamId: JOE }])).toEqual([
			{ text: "hey " },
			{ mention: good, text: "@kiwi" },
		]);
	});
});
