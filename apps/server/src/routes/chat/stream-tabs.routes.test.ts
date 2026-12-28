// A player with a dozen chat tabs gets live chat in all of them: each tab has
// the stream of its channel and the one of the channel list. When the API stops,
// every one of them ends, so the release does not wait for its deadline.
import { afterAll, expect, test } from "bun:test";
import { sleep } from "bun";

import { callApi, makeUser, registerGuildTestDb } from "../guilds-test-kit";

const { chatStreamCount, closeChatStreams } = await import("./stream");
const { stopChatFeed } = await import("../../services/chat/live/feed");

afterAll(async () => {
	closeChatStreams();
	await stopChatFeed();
});
registerGuildTestDb();

const TABS = 12;

test("a dozen chat tabs of one player are all live", async () => {
	const user = await makeUser();
	const open = await Promise.all(
		Array.from({ length: TABS }, () => [
			callApi("GET", "/api/chat/stream?channel=global", user),
			callApi("GET", "/api/chat/stream?channel=global&list=1", user),
		]).flat()
	);
	try {
		expect(open.filter((res) => res.status !== 200)).toHaveLength(0);
	} finally {
		await Promise.all(open.map((res) => res.body?.cancel()));
	}
});

test("a stop ends the open chat streams", async () => {
	const user = await makeUser();
	const open = await Promise.all([
		callApi("GET", "/api/chat/stream?channel=global", user),
		callApi("GET", "/api/chat/stream?channel=global&list=1", user),
	]);
	expect(open.map((res) => res.status)).toEqual([200, 200]);
	const texts = open.map((res) => res.text());
	closeChatStreams();
	// The bodies end by themselves: nobody cancels them.
	await Promise.all(texts);
	expect(chatStreamCount()).toBe(0);
});

test("a stop also ends a chat stream that is still opening", async () => {
	const user = await makeUser();
	const opening = callApi("GET", "/api/chat/stream?channel=global", user);
	while (chatStreamCount() === 0) {
		// biome-ignore lint/performance/noAwaitInLoops: waiting for one state
		await sleep(0);
	}
	closeChatStreams();
	await (await opening).text();
	expect(chatStreamCount()).toBe(0);
});
