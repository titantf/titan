// A chat that was read closes its notification in the player's browsers too,
// as reading it in the bell does (#4369). Push services are faked.
import { describe, expect, test } from "bun:test";

import {
	addBrowser,
	db,
	dispatch,
	makePlayer,
	type Player,
	setupPushDatabase,
	shownIn,
} from "./testing/browsers";

const { chatHref } = await import("../social/groups/bell-kinds");
const { clearChatBells } = await import("../social/groups/bells");
const { markConversationRead } = await import("../social/messages/read");
const { mongoose, NotificationModel } = db;

setupPushDatabase();

const oid = (id: string) => new mongoose.Types.ObjectId(id);

/** A bell about `from`, shown in a browser of `to`: its id and the browser. */
async function shownBell(
	from: Player,
	to: Player,
	row: { payload?: { href: string }; type: string }
) {
	// Safari's service: closing sends nothing, so no test reaches the network.
	const browser = await addBrowser(to, { host: "web.push.apple.com" });
	const bell = await NotificationModel.create({
		category: "activity",
		message: "Something was written.",
		recipientId: to.id,
		senderId: from.id,
		title: "Chat",
		...row,
	});
	await dispatch();
	expect(await shownIn(browser)).toEqual([String(bell._id)]);
	return { bell, browser };
}

/** What the browser still shows, once the clear that nobody waits for ran. */
async function leftIn(browser: string): Promise<string[]> {
	let left = await shownIn(browser);
	for (let i = 0; left.length > 0 && i < 100; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: waits for the clear
		await new Promise((resolve) => setTimeout(resolve, 20));
		left = await shownIn(browser);
	}
	return left;
}

const isRead = async (id: unknown) =>
	(await NotificationModel.findById(id).lean())?.read;

describe("reading a chat", () => {
	test("closes the notification of a private message", async () => {
		const [ana, ben] = [await makePlayer(), await makePlayer()];
		const { bell, browser } = await shownBell(ana, ben, {
			type: "social.message",
		});
		await markConversationRead(oid(ben.id), ana.steamId, 1);
		expect(await isRead(bell._id)).toBe(true);
		expect(await leftIn(browser)).toEqual([]);
	});

	test("closes the notification of a group chat, not of another one", async () => {
		const [ana, ben] = [await makePlayer(), await makePlayer()];
		const chat = { _id: new mongoose.Types.ObjectId(), kind: "group" } as const;
		const other = { ...chat, _id: new mongoose.Types.ObjectId() };
		const { bell, browser } = await shownBell(ana, ben, {
			payload: { href: chatHref(chat) },
			type: "social.group_message",
		});
		await clearChatBells(other, oid(ben.id));
		expect(await isRead(bell._id)).toBe(false);
		await clearChatBells(chat, oid(ben.id));
		expect(await isRead(bell._id)).toBe(true);
		expect(await leftIn(browser)).toEqual([]);
	});
});
