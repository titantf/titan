import { beforeEach, describe, expect, test } from "bun:test";
import { channelReadMark, markRead, takeAccountReads } from "./chat-reads";

const KEY = "reads:a";

const at = (minutes: number) =>
	new Date(Date.now() + minutes * 60_000).toISOString();

describe("marks from the account (#2155)", () => {
	test("a channel read further on another device counts as read here", () => {
		const mark = at(5);
		takeAccountReads(KEY, { "10.0.0.1:27015": mark });
		expect(channelReadMark(KEY, "10.0.0.1:27015")).toBe(mark);
	});

	test("a mark never goes back, and channels do not touch each other", () => {
		const mark = at(6);
		takeAccountReads(KEY, { "10.0.0.2:27015": mark });
		const other = channelReadMark(KEY, "10.0.0.3:27015");
		takeAccountReads(KEY, { "10.0.0.2:27015": at(2) });
		takeAccountReads(KEY, undefined);
		expect(channelReadMark(KEY, "10.0.0.2:27015")).toBe(mark);
		expect(channelReadMark(KEY, "10.0.0.3:27015")).toBe(other);
	});

	test("the account knows nothing from before the first visit: no change", () => {
		const since = channelReadMark(KEY, "10.0.0.4:27015");
		takeAccountReads(KEY, { "10.0.0.4:27015": at(-600) });
		expect(channelReadMark(KEY, "10.0.0.4:27015")).toBe(since);
	});
});

describe("two players on one browser", () => {
	// No marks from the account: these tests have no page to send any from.
	beforeEach(() => takeAccountReads(KEY, undefined));

	test("a channel one of them read is not read for the other", () => {
		const channel = "10.0.0.5:27015";
		const mark = at(5);
		const other = channelReadMark("reads:b", channel);
		markRead(KEY, channel, mark);
		expect(channelReadMark(KEY, channel)).toBe(mark);
		expect(channelReadMark("reads:b", channel)).toBe(other);
		expect(channelReadMark("reads:guest", channel)).not.toBe(mark);
	});

	test("what is read while the account loads becomes nobody's", () => {
		const channel = "10.0.0.6:27015";
		const mark = at(5);
		markRead(null, channel, mark);
		expect(channelReadMark(null, channel)).toBe(mark);
		expect(channelReadMark(KEY, channel)).not.toBe(mark);
	});
});
