// Staff answers in Steam chat: none is lost while Steam is away (#4458), none
// arrives twice when the backend does not confirm it (#4459).
import { describe, expect, test } from "bun:test";
import SteamUser from "steam-user";

import { answerRounds } from "../src/tickets-chat";
import { BOT, makeBot } from "./fake-steam-bot";
import { captureLogger, OTHER, PARTNER } from "./fixtures";

const relay = (id: string) => ({ id, target: PARTNER, text: `Answer ${id}` });

/** The bot on a fake Steam client that has one friend once its list is loaded. */
function signedIn() {
	const { bot, client } = makeBot();
	const said: string[] = [];
	const steam = Object.assign(client, {
		chat: {
			sendFriendMessage: (_steamId: string, text: string) => {
				said.push(text);
				return Promise.resolve();
			},
		},
		myFriends: {} as Record<string, number>,
		steamID: { getSteamID64: () => BOT },
	});
	const loadFriends = () => {
		steam.myFriends = { [PARTNER]: SteamUser.EFriendRelationship.Friend };
		steam.emit("friendsList");
	};
	// What steam-user does when the connection drops: list first, event after.
	const drop = () => {
		steam.myFriends = {};
		steam.emit("disconnected", 3, "NoConnection");
	};
	steam.emit("loggedOn");
	return { bot, drop, loadFriends, said, steam };
}

describe("a chat message while the friends list is not loaded", () => {
	test("is refused with an error, never as 'not a friend'", async () => {
		const { bot, drop, loadFriends, said, steam } = signedIn();
		await expect(bot.sendFriendMessage(PARTNER, "a")).rejects.toThrow("list");
		loadFriends();
		expect(await bot.sendFriendMessage(PARTNER, "b")).toBe(true);
		expect(await bot.sendFriendMessage(OTHER, "c")).toBe(false);
		drop();
		await expect(bot.sendFriendMessage(PARTNER, "d")).rejects.toThrow("list");
		steam.emit("loggedOn");
		await expect(bot.sendFriendMessage(PARTNER, "e")).rejects.toThrow("list");
		loadFriends();
		expect(await bot.sendFriendMessage(PARTNER, "f")).toBe(true);
		expect(said).toEqual(["b", "f"]);
		bot.shutdown();
	});
});

describe("passing staff answers on", () => {
	const rounds = (
		steam: Parameters<typeof answerRounds>[0]["steam"],
		waiting: ReturnType<typeof relay>[],
		report: (id: string, sent: boolean) => Promise<unknown>
	) =>
		answerRounds({
			claim: () => Promise.resolve(waiting),
			logger: captureLogger().logger,
			report,
			steam,
		});

	test("Steam drops in the middle: the rest is not reported and goes out later", async () => {
		const { bot, drop, loadFriends, said, steam } = signedIn();
		loadFriends();
		const reports: [string, boolean][] = [];
		const waiting = [relay("1"), relay("2"), relay("3")];
		const round = rounds(bot, waiting, (id, sent) => {
			reports.push([id, sent]);
			if (id === "1" && reports.length === 1) {
				drop();
			}
			return Promise.resolve();
		});
		await round();
		expect(reports).toEqual([["1", true]]);
		waiting.shift();
		steam.emit("loggedOn");
		await round();
		expect(reports).toHaveLength(1);
		loadFriends();
		await round();
		expect(reports).toEqual([
			["1", true],
			["2", true],
			["3", true],
		]);
		expect(said).toEqual(["Answer 1", "Answer 2", "Answer 3"]);
		bot.shutdown();
	});

	test("a report that fails is sent again, the answer is not", async () => {
		const { bot, loadFriends, said } = signedIn();
		loadFriends();
		let down = true;
		const reports: boolean[] = [];
		const round = rounds(bot, [relay("1")], (_id, sent) => {
			reports.push(sent);
			return down ? Promise.reject(new Error("503")) : Promise.resolve();
		});
		await round();
		down = false;
		await round();
		expect(reports).toEqual([true, true]);
		expect(said).toEqual(["Answer 1"]);
		bot.shutdown();
	});
});
