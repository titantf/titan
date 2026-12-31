import { afterEach, describe, expect, test } from "bun:test";
import type { ChatMessage } from "@hype/contracts/chat";
import { QueryClient } from "@tanstack/react-query";

import { isAnswerLost, linesShown } from "./chat-answers";
import { chatBridge, retryChat, sendChat } from "./chat-send";
import { failedMessages, failedSnapshot } from "./chat-store";

const client = new QueryClient();
const realCall = chatBridge.call;
const lost = { code: "NETWORK", message: "The connection was cut off." };
const refused = { code: "RATE_LIMITED", message: "Slow down." };

/** Each test has a channel of its own: the newest line seen is remembered. */
let channel = "";
let count = 0;
const nextChannel = () => {
	count += 1;
	channel = `answers-${count}`;
};

const line = (id: string, message: string, extra: Partial<ChatMessage> = {}) =>
	({ id, message, mine: true, web: true, ...extra }) as ChatMessage;

/** The bridge gives these answers, one per send. */
function answers(...list: (() => Promise<unknown>)[]) {
	const left = [...list];
	chatBridge.call = (() =>
		(left.shift() ?? (() => Promise.reject(lost)))()) as typeof realCall;
}
const never = () => Promise.reject(lost);
const posted = (item: ChatMessage) => () =>
	Promise.resolve({ emotes: {}, item });
const send = (key: string, message: string) =>
	sendChat(channel, { key, message }, client);
const failedKeys = () => (failedSnapshot()[channel] ?? []).map((m) => m.key);

afterEach(() => {
	chatBridge.call = realCall;
	failedMessages.clear();
	// As after signing out: no send of this test waits in the next one.
	linesShown(channel, []);
});

describe("a send whose answer was lost", () => {
	test("goes from the failed lines once its line comes in", async () => {
		nextChannel();
		linesShown(channel, [line("a1", "gg", { mine: false })]);
		answers(never);
		await expect(send("k1", "gg")).rejects.toEqual(lost);
		expect(failedKeys()).toEqual(["k1"]);
		linesShown(channel, [line("a2", "gg")]);
		expect(failedKeys()).toEqual([]);
	});

	test("counts as sent when its line came in before the failure", async () => {
		nextChannel();
		const item = line("a2", "gg");
		answers(() => {
			linesShown(channel, [item]);
			return Promise.reject(lost);
		});
		expect(await send("k1", "gg")).toEqual({ emotes: {}, item });
		expect(failedKeys()).toEqual([]);
	});

	test("the same text sent twice stays two lines", async () => {
		nextChannel();
		answers(never, posted(line("a2", "gg")));
		await expect(send("k1", "gg")).rejects.toEqual(lost);
		await send("k2", "gg");
		// The line of the second send, also from the live updates.
		linesShown(channel, [line("a2", "gg")]);
		expect(failedKeys()).toEqual(["k1"]);
	});

	test("two lost sends and one line: both keep Retry until it is clear", async () => {
		nextChannel();
		answers(never, never);
		await expect(send("k1", "gg")).rejects.toEqual(lost);
		await expect(send("k2", "gg")).rejects.toEqual(lost);
		linesShown(channel, [line("a2", "gg")]);
		expect(failedKeys()).toEqual(["k1", "k2"]);
		linesShown(channel, [line("a3", "gg")]);
		expect(failedKeys()).toEqual([]);
	});

	test("a line from before, from TF2 or with another text is not its line", async () => {
		nextChannel();
		linesShown(channel, [line("a5", "gg")]);
		answers(never);
		await expect(send("k1", "gg")).rejects.toEqual(lost);
		linesShown(channel, [
			line("a5", "gg"),
			line("a6", "gg", { web: false }),
			line("a7", "gg", { mine: false }),
			line("a8", "gg wp"),
		]);
		expect(failedKeys()).toEqual(["k1"]);
	});

	test("a Retry under way keeps its claim on the line it posts", async () => {
		nextChannel();
		answers(never, () => {
			linesShown(channel, [line("a2", "gg")]);
			return Promise.resolve({ emotes: {}, item: line("a2", "gg") });
		});
		await expect(send("k1", "gg")).rejects.toEqual(lost);
		await retryChat(channel, { key: "k1", message: "gg" }, client);
		expect(failedKeys()).toEqual([]);
	});
});

test("a refused line stays: titan.tf did not post it", async () => {
	nextChannel();
	answers(() => Promise.reject(refused));
	await expect(send("k1", "gg")).rejects.toEqual(refused);
	linesShown(channel, [line("a2", "gg")]);
	expect(failedKeys()).toEqual(["k1"]);
});

test("only a missing answer leaves it open whether the line was posted", () => {
	expect(isAnswerLost(lost)).toBe(true);
	expect(isAnswerLost({ code: "HTTP_504" })).toBe(true);
	expect(isAnswerLost({ code: "HTTP_403" })).toBe(false);
	expect(isAnswerLost(refused)).toBe(false);
	expect(isAnswerLost(new Error("odd"))).toBe(false);
	expect(isAnswerLost(null)).toBe(false);
});
