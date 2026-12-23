// Blocking while a chat is open (#1313), against the local replica set with a
// real change stream: the block reaches the open streams of the blocker, which
// stop sending the blocked player's lines and typing until the unblock.
import { afterEach, expect, test } from "bun:test";
import { ChatMessageModel } from "@hype/db";

import { setupTestDb } from "../../commerce/test-helpers";
import { player } from "../../farm/test-helpers";
import { setBlock } from "../../social/blocks";
import { type ChatFeed, startChatFeed } from "./feed";
import { ChatHub, type ChatLiveEntry } from "./hub";
import { blocksOf, type ChatStreamViewer, followBlocks, frameOf } from "./web";

const WAIT_MS = 15_000;

setupTestDb("chat-live-blocks");

let feed: ChatFeed | null = null;

afterEach(async () => {
	await feed?.close();
	feed = null;
});

/** A feed on the real change stream; `next` waits for one of its events. */
async function watchFeed() {
	const hub = new ChatHub();
	const entries: ChatLiveEntry[] = [];
	hub.subscribe((entry) => entries.push(entry));
	feed = startChatFeed({ hub, openTimeoutMs: WAIT_MS });
	await feed.ready;
	expect(feed.state()).toBe("live");
	const next = async (match: (entry: ChatLiveEntry) => boolean) => {
		const end = Date.now() + WAIT_MS;
		while (Date.now() < end) {
			const at = entries.findIndex(match);
			if (at >= 0) {
				// Each event is handed out once.
				return entries.splice(at, 1)[0] as ChatLiveEntry;
			}
			// biome-ignore lint/performance/noAwaitInLoops: polling for a condition
			await new Promise((resolve) => setTimeout(resolve, 25));
		}
		throw new Error("timed out waiting for the feed");
	};
	return { hub, next };
}

test("a block and an unblock reach the blocker's open chat", async () => {
	const reader = await player();
	const other = await player();
	const blocked = await player();
	const { hub, next } = await watchFeed();
	const viewer = (who: typeof reader): ChatStreamViewer => ({
		channel: "global",
		hidden: new Set(),
		steamId: who.steamId,
		userId: who.id,
	});
	const mine = viewer(reader);
	const theirs = viewer(other);

	const line = async (message: string) => {
		await ChatMessageModel.create({
			channel: "global",
			message,
			steamId: blocked.steamId,
		});
		return next(({ event }) => event.kind === "message");
	};
	const signal = () => next(({ event }) => event.kind === "blocks");

	expect(await frameOf(hub, await line("before"), mine)).toMatchObject({
		event: "message",
	});

	await setBlock(reader.userId, blocked.steamId, true);
	const block = await signal();
	expect(block.event).toEqual({ kind: "blocks", userId: reader.id });
	// Never sent as an event of the channel, and nobody else's stream reads
	// its blocks again.
	expect(await frameOf(hub, block, mine)).toBeNull();
	expect(await followBlocks(block, theirs)).toBe(false);
	expect(await followBlocks(block, mine)).toBe(true);
	expect(blocksOf(mine)).toEqual({ hidden: [blocked.steamId] });

	const during = await line("during");
	expect(await followBlocks(during, mine)).toBe(false);
	expect(await frameOf(hub, during, mine)).toBeNull();
	expect(await frameOf(hub, during, theirs)).toMatchObject({
		event: "message",
	});

	await setBlock(reader.userId, blocked.steamId, false);
	expect(await followBlocks(await signal(), mine)).toBe(true);
	expect(blocksOf(mine)).toEqual({ hidden: [] });
	expect(await frameOf(hub, await line("after"), mine)).toMatchObject({
		event: "message",
	});
}, 60_000);
