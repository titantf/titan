// Who has a server's chat open on the website (titantf/titan#842): one entry
// per person, gone after a while without a word, told to the server once.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	BanModel,
	ChatPlayerLineModel,
	ChatSignalModel,
	GameServerModel,
	ProfileModel,
	RateLimitModel,
} from "@hype/db";

import { makeUser, setupTestDb } from "../commerce/test-helpers";
import { clearCache } from "../stats/cache";
import {
	CHANNEL_MEMBERS_CACHE,
	channelMemberIds,
	channelMembers,
} from "./members";
import { markNetworkGag } from "./network-gags";
import { chatServerDirectory, registerChatServerDirectory } from "./servers";
import {
	CHANNEL_VIEWERS_CACHE,
	mayBeSeen,
	sharedViewers,
	VIEWER_LINES_PER_SERVER,
	VIEWER_TIMEOUT_MS,
	viewerSeen,
	type WebViewer,
	withoutHidden,
} from "./web-viewers";

setupTestDb("chat-web-viewers");

const channel = "10.9.8.7:27015";
const idOf = (n: number) => String(76_561_198_000_000_400n + BigInt(n));

let playing: string[] = [];
const before = chatServerDirectory();

beforeAll(() => {
	registerChatServerDirectory({
		listServers: () => Promise.resolve([]),
		playersIn: () => Promise.resolve(playing),
	});
});

afterAll(() => {
	registerChatServerDirectory(before);
});

beforeEach(async () => {
	playing = [];
	await Promise.all([
		BanModel.deleteMany({}),
		ChatPlayerLineModel.deleteMany({}),
		ChatSignalModel.deleteMany({}),
		GameServerModel.deleteMany({}),
		ProfileModel.deleteMany({}),
		RateLimitModel.deleteMany({}),
	]);
});

/** Person `n` with the server's chat open. */
async function viewer(n: number, privateProfile = false): Promise<WebViewer> {
	const steamId = idOf(n);
	const userId = await makeUser(
		{},
		{ name: `Viewer ${n}`, settings: { privateProfile }, steamId }
	);
	return { channel, steamId, userId: String(userId) };
}

/** The list as it is now, not as somebody read it a moment ago. */
const listNow = (of = channel) => {
	clearCache(CHANNEL_MEMBERS_CACHE);
	clearCache(CHANNEL_VIEWERS_CACHE);
	return sharedViewers(of);
};

const lines = () => ChatPlayerLineModel.countDocuments({});

const timeoutAgo = () => new Date(Date.now() - VIEWER_TIMEOUT_MS - 1000);

describe("the list", () => {
	test("several tabs are one viewer", async () => {
		const me = await viewer(1);
		await viewerSeen(me);
		await viewerSeen(me);
		expect(await listNow()).toMatchObject({
			count: 1,
			people: [{ name: "Viewer 1", steamId: me.steamId }],
		});
	});

	test("somebody not heard from is gone, without a line", async () => {
		await viewerSeen(await viewer(1), timeoutAgo());
		expect(await listNow()).toEqual({ count: 0, people: [] });
		expect(await lines()).toBe(1);
	});

	test("a private profile is counted without a name", async () => {
		await viewerSeen(await viewer(1, true));
		expect(await listNow()).toEqual({ count: 1, people: [] });
	});

	test("who plays on the server is no viewer", async () => {
		const me = await viewer(1);
		playing = [me.steamId];
		await viewerSeen(me);
		expect(await listNow()).toEqual({ count: 0, people: [] });
	});

	test("a reader does not see the people they blocked", async () => {
		await viewerSeen(await viewer(1));
		await viewerSeen(await viewer(2));
		const seen = withoutHidden(await listNow(), new Set([idOf(1)]));
		expect(seen).toMatchObject({ count: 1, people: [{ steamId: idOf(2) }] });
		expect(withoutHidden(undefined, new Set([idOf(1)]))).toBeUndefined();
	});
});

describe("Global", () => {
	/** Person `n` with the website open. */
	async function onTheWeb(n: number, privateProfile = false): Promise<string> {
		const { steamId } = await viewer(n, privateProfile);
		await ProfileModel.updateOne(
			{ steamId },
			{ $set: { lastSeenWebAt: new Date(), status: "Web" } }
		);
		return steamId;
	}
	const named = async () =>
		(await channelMembers("global")).map((member) => member.steamId);

	test("names who is on the website, and has no other list", async () => {
		const open = await onTheWeb(1);
		expect(await named()).toEqual([open]);
		expect(await listNow("global")).toBeUndefined();
	});

	test("a private profile on the website is counted without a name", async () => {
		const open = await onTheWeb(1);
		const hidden = await onTheWeb(2, true);
		expect(await named()).toEqual([open]);
		expect(await listNow("global")).toEqual({ count: 1, people: [] });
		// Everybody still counts in the number of people here now.
		expect((await channelMemberIds("global")).sort()).toEqual([open, hidden]);
	});

	test("on a game server they are in its public player list", async () => {
		const player = await onTheWeb(1, true);
		playing = [player];
		expect(await named()).toEqual([player]);
		expect(await listNow("global")).toBeUndefined();
	});
});

describe("the line", () => {
	test("once, not for a reload and not when somebody is back soon", async () => {
		const me = await viewer(1);
		expect(await viewerSeen(me, timeoutAgo())).toBe(true);
		// They were gone, but chat said it a moment ago.
		expect(await viewerSeen(me)).toBe(false);
		// Still there: a second tab, a reload.
		expect(await viewerSeen(me)).toBe(false);
		expect(await lines()).toBe(1);
	});

	test("none for a private, gagged or playing person", async () => {
		expect(await viewerSeen(await viewer(1, true))).toBe(false);
		const gagged = await viewer(2);
		await markNetworkGag(gagged.steamId, { marks: ["gag"], on: true });
		expect(await viewerSeen(gagged)).toBe(false);
		const player = await viewer(3);
		playing = [player.steamId];
		expect(await viewerSeen(player)).toBe(false);
		expect(await lines()).toBe(0);
	});

	test("a server gets a few per minute, however many people come", async () => {
		for (let n = 0; n < VIEWER_LINES_PER_SERVER + 2; n += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other is the point
			await viewerSeen(await viewer(n));
		}
		expect(await lines()).toBe(VIEWER_LINES_PER_SERVER);
		expect((await listNow())?.count).toBe(VIEWER_LINES_PER_SERVER + 2);
	});
});

describe("mayBeSeen", () => {
	test("on a listed server, unless banned", async () => {
		const me = await viewer(1);
		expect(await mayBeSeen(me)).toBe(false);
		await GameServerModel.create({ address: channel, enabled: true });
		expect(await mayBeSeen(me)).toBe(true);
		await BanModel.create({
			permanent: true,
			reason: "test",
			steamId: me.steamId,
		});
		expect(await mayBeSeen(me)).toBe(false);
	});
});
