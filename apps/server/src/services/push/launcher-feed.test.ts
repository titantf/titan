// What the launcher shows as Windows notifications (#1532), and how the
// server knows that a launcher is running.
import { describe, expect, test } from "bun:test";

import {
	bell,
	call,
	db,
	HOME,
	makePlayer,
	networkKey,
	type Player,
	setPrefs,
	setupPushDatabase,
} from "./testing/browsers";

const { beatLaunchers, beginLauncherPresence, LAUNCHER_FRESH_MS } =
	await import("../live/launcher-presence");
const { openLiveStreams, releaseLiveStream, takeLiveStream } = await import(
	"../live/streams"
);
const { launcherFeed, LAUNCHER_FEED_WINDOW_MS } = await import(
	"./launcher-feed"
);
const { LauncherPresenceModel } = db;

setupPushDatabase();

/** The row is written in the background: wait until it is there. */
async function presenceOf(userId: string): Promise<void> {
	if ((await LauncherPresenceModel.countDocuments({ userId })) === 0) {
		await new Promise((resolve) => setTimeout(resolve, 5));
		await presenceOf(userId);
	}
}

describe("the launcher's notifications", () => {
	const feedOf = (player: Player, shown: string[] = [], now?: Date) =>
		launcherFeed({ id: player.id, steamId: player.steamId }, shown, now);

	test("unread and new ones the switches allow, oldest first", async () => {
		const player = await makePlayer();
		const first = await bell(player);
		await bell(player, { category: "activity", type: "social.like" });
		await bell(player, { read: true });
		await bell(player, { push: false });
		const second = await bell(player, {
			category: "support",
			message: "Ticket #42 has a new support reply.",
			payload: { href: "/tickets/42" },
			type: "support.ticket.reply",
		});
		const feed = await feedOf(player);
		expect(feed.enabled).toBe(true);
		expect(feed.quietInGame).toBe(true);
		expect(feed.items.map((item) => item.id)).toEqual([first, second]);
		expect(feed.items[1]).toMatchObject({
			body: "Ticket #42 has a new support reply.",
			group: "support",
			groupLabel: "Support",
			href: "/tickets/42",
		});
		const later = new Date(Date.now() + LAUNCHER_FEED_WINDOW_MS + 1000);
		expect((await feedOf(player, [], later)).items).toEqual([]);
	});

	test("many likes that are switched off do not push out a message", async () => {
		const player = await makePlayer();
		const message = await bell(player, {
			category: "activity",
			type: "social.message",
		});
		await Promise.all(
			Array.from({ length: 30 }, () =>
				bell(player, { category: "activity", type: "social.like" })
			)
		);
		const feed = await feedOf(player);
		expect(feed.items.map((item) => item.id)).toEqual([message]);
	});

	test("switched off: no items, but what was read is still told", async () => {
		const player = await makePlayer();
		await setPrefs(player, { launcher: false, launcherQuietInGame: false });
		const read = await bell(player, { read: true });
		const unread = await bell(player);
		const res = await call(
			"GET",
			`/api/core/notifications/launcher?shown=${read},${unread}`,
			player
		);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			enabled: false,
			items: [],
			quietInGame: false,
			read: [read],
		});
	});

	test("its live stream marks it as running until it ends", async () => {
		const player = await makePlayer();
		const slot = takeLiveStream({
			ip: HOME,
			launcher: true,
			presence: false,
			sessionId: player.sessionId,
			viewer: { admin: false, userId: player.id },
		});
		try {
			const end = beginLauncherPresence(slot);
			const now = Date.now() + 60_000;
			await presenceOf(player.id);
			expect(openLiveStreams().has(slot)).toBe(true);
			await beatLaunchers(now);
			const row = await LauncherPresenceModel.findOne({
				userId: player.id,
			}).lean();
			expect(row?.network).toBe(networkKey(HOME));
			expect(row?.expiresAt.getTime()).toBe(now + LAUNCHER_FRESH_MS);
			// A restart of the server: the launcher is back in a moment.
			await end("shutdown");
			const kept = await LauncherPresenceModel.findOne({
				userId: player.id,
			}).lean();
			expect(kept?.expiresAt.getTime()).toBeLessThan(now);
			const again = beginLauncherPresence(slot);
			await again(null);
			expect(
				await LauncherPresenceModel.countDocuments({ userId: player.id })
			).toBe(1);
		} finally {
			releaseLiveStream(slot);
		}
	});
});
