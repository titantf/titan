// The `!invite` menu (titantf/titan#1954, #2090): the code, who joined, a
// reward that is paid once, and a new player who says who invited them.
//
// Run: bun test src/services/game/player-menus/referral.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	GamePlaytimeDayModel,
	LedgerEntryModel,
	ProfileModel,
	RateLimitModel,
	REFERRAL_REWARD_GEMS,
	ReferralModel,
	ServerConnectModel,
} from "@hype/db";
import { PlayerMenuActResponse, PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import {
	REFERRAL_MIN_LEVEL,
	REFERRAL_MIN_PLAY_SECONDS,
} from "../../core/referral-rules";
import { claimReferral } from "../../core/referrals";
import {
	A,
	B,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { DAY_MS } from "../players-chat/util";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([...PLAYERS_CHAT_MODELS, "RateLimit", "Referral"]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	sim = await createSimServer(app);
	sim.connect(A);
	sim.connect(B);
	await sim.flush();
});

const get = (steamId: string, page = "", from = sim) =>
	getJson(
		from,
		`/players/${steamId}/menus/referral?page=${encodeURIComponent(page)}`
	);

async function read(steamId: string, page = ""): Promise<PlayerMenuScreen> {
	const { body, status } = await get(steamId, page);
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const post = (
	steamId: string,
	action: string,
	{ from = sim, key = crypto.randomUUID() as string, page = "", text = "" } = {}
) =>
	from.request("POST", "/player-menu", {
		action,
		key,
		menu: "referral",
		page,
		steamId,
		text,
	});

async function done(answer: Response): Promise<PlayerMenuActResponse> {
	expect(answer.status).toBe(200);
	return PlayerMenuActResponse.parse(await answer.json());
}

async function codeOf(answer: Response): Promise<string> {
	const body = (await answer.json()) as { error: { code: string } };
	return `${answer.status} ${body.error.code}`;
}

const ids = ({ rows }: PlayerMenuScreen) => rows.map(({ id }) => id);

const gemsOf = async (steamId: string) =>
	(await ProfileModel.findOne({ steamId }).lean())?.gems ?? 0;

const rewardRows = () =>
	LedgerEntryModel.countDocuments({
		reason: { $in: ["referral.referrer", "referral.referred"] },
	});

/** B reaches the level and the play time the reward asks for. */
async function reachBar(): Promise<void> {
	await ProfileModel.updateOne(
		{ steamId: B },
		{ $set: { score: REFERRAL_MIN_LEVEL * 1000 } }
	);
	await GamePlaytimeDayModel.updateOne(
		{ day: new Date().toISOString().slice(0, 10), steamId: B },
		{
			$set: {
				afk: 0,
				expiresAt: new Date(Date.now() + 40 * DAY_MS),
				total: REFERRAL_MIN_PLAY_SECONDS,
			},
		},
		{ upsert: true }
	);
}

/** B joined with the code of A, as on the website. */
async function join(): Promise<void> {
	const profile = await ProfileModel.findOne({ steamId: B }).lean();
	if (!profile) {
		throw new Error("no profile");
	}
	await claimReferral({ code: A, userId: profile.userId });
}

describe("the pages", () => {
	test("the first page has the code", async () => {
		const first = await read(A);
		expect(first.text).toContain(`Your code: ${A}`);
		expect(first.text).toContain("Nobody has joined");
		expect(first.site).toBe("/referrals");
		expect(first.text).toContain(`titan.tf/join/${A}`);
		expect(first.title).toBe("Referrals");
		expect(ids(first)).toEqual(["who", "how"]);
		expect((await read(A, "how")).text).toContain("5,000 gems");
	});

	test("an unknown page and another player's referral are not there", async () => {
		await join();
		const row = await ReferralModel.findOne({ referredSteamId: B }).lean();
		expect((await get(A, `r:${String(row?._id)}`)).status).toBe(200);
		expect((await get(B, `r:${String(row?._id)}`)).status).toBe(404);
		expect((await get(A, "mine")).status).toBe(404);
		expect((await get(A, "nope")).status).toBe(404);
	});

	test("who joined, on both sides", async () => {
		await join();
		expect(ids(await read(B))).toEqual(["mine", "how"]);
		expect((await read(B, "mine")).text).toContain("Invited by: Player 0101");
		const joined = await read(A, "joined");
		expect(joined.rows).toHaveLength(1);
		expect(joined.rows[0]?.text).toContain("level 1/5, 0/2 h");
		expect((await read(A)).text).toContain("1 joined: 0 paid, 1 waiting.");
		expect(await rewardRows()).toBe(0);
	});

	test("only for a player on the server", async () => {
		const other = await createSimServer(app);
		expect((await get(A, "", other)).status).toBe(403);
		expect((await post(A, "collect", { from: other })).status).toBe(403);
	});
});

describe("the reward", () => {
	test("collected once, for both players", async () => {
		await join();
		expect(ids(await read(A))).not.toContain("collect");
		await reachBar();
		const [before, friendBefore] = [await gemsOf(A), await gemsOf(B)];
		expect((await read(A)).rows[0]).toMatchObject({
			id: "collect",
			kind: "act",
			yes: "Collect",
		});
		expect(ids(await read(B))).toContain("collect");

		const key = crypto.randomUUID();
		const { message, screen } = await done(await post(A, "collect", { key }));
		expect(message).toContain("Collected: 1.");
		expect(ids(screen)).not.toContain("collect");
		expect(screen.text).toContain("Earned: 5,000 gems");

		await done(await post(A, "collect", { key }));
		const again = await done(await post(A, "collect"));
		expect(again.message).toBe("There is nothing to collect right now.");
		await done(await post(B, "collect"));
		expect((await gemsOf(A)) - before).toBe(REFERRAL_REWARD_GEMS);
		expect((await gemsOf(B)) - friendBefore).toBe(REFERRAL_REWARD_GEMS);
		expect(await rewardRows()).toBe(2);
		expect((await read(A, "joined")).rows[0]?.text).toBe("Player 0102: paid");
	});

	test("tries on the website and in game count together", async () => {
		await join();
		await reachBar();
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		await RateLimitModel.create({
			count: 10,
			key: `core.referral-check:u:${String(profile?.userId)}`,
			resetAt: new Date(Date.now() + 60_000),
		});
		expect(await codeOf(await post(A, "collect"))).toBe("429 RATE_LIMITED");
		expect(await rewardRows()).toBe(0);
	});

	test("nothing before the bar, and an unknown action does nothing", async () => {
		await join();
		const early = await done(await post(A, "collect"));
		expect(early.message).toBe("There is nothing to collect right now.");
		expect(await codeOf(await post(A, "pay"))).toBe("404 NOT_FOUND");
		expect(await rewardRows()).toBe(0);
	});
});

describe("a new player says who invited them (#2090)", () => {
	const recorded = () => ReferralModel.find().lean();

	test("picks a friend on the server, and both are paid after the bar", async () => {
		const who = await read(B, "who");
		expect(ids(who)).toEqual(["code", `by:${A}`]);
		expect(who.rows[1]).toMatchObject({ kind: "act", yes: "Yes" });
		expect(who.rows[1]?.confirm).toContain("Did Player 0101 invite you");

		const { message, screen } = await done(await post(B, `by:${A}`));
		expect(message).toBe(
			"Saved: Player 0101 invited you. You both get 5,000 gems at level 5 and 2 h of play."
		);
		expect(screen).toMatchObject({ page: "mine" });
		expect(await recorded()).toMatchObject([
			{ referredSteamId: B, referrerSteamId: A, status: "waiting" },
		]);
		expect(ids(await read(B))).toEqual(["mine", "how"]);
		expect((await read(A)).text).toContain("1 joined");
		expect(await rewardRows()).toBe(0);

		await reachBar();
		await done(await post(A, "collect"));
		expect(await rewardRows()).toBe(2);
	});

	test("types a code or a link, sees the name and says yes", async () => {
		const typed = await done(
			await post(B, "code", { text: `https://titan.tf/join/${A}` })
		);
		expect(typed.screen.page).toBe(`find:${A}`);
		expect(typed.screen.text).toContain("the code of Player 0101");
		expect(ids(typed.screen)).toEqual([`by:${A}`]);
		expect(await recorded()).toHaveLength(0);
		await done(await post(B, `by:${A}`, { page: `find:${A}` }));
		expect(await recorded()).toHaveLength(1);

		expect(await codeOf(await post(A, "code", { text: "hello" }))).toBe(
			"404 NOT_FOUND"
		);
		expect(await codeOf(await post(A, "code", { text: "123" }))).toBe(
			"404 NOT_FOUND"
		);
	});

	test("`!invite <name>` finds a player on the server", async () => {
		expect(ids(await read(B, "find:player 0101"))).toEqual(["code", `by:${A}`]);
		const none = await read(B, "find:nobody");
		expect(ids(none)).toEqual(["code"]);
		expect(none.text).toContain('No player here is called "nobody".');
		expect((await read(B, "find:123")).text).toContain("No player has");
	});

	test("not a player who has been here for longer than 7 days", async () => {
		await ServerConnectModel.collection.insertOne({
			createdAt: new Date(Date.now() - 8 * DAY_MS),
			steamId: B,
		} as never);
		expect(ids(await read(B))).toEqual(["how"]);
		expect((await read(B, "who")).page).toBe("");
		expect((await read(B, `find:${A}`)).page).toBe("");
		expect(await codeOf(await post(B, `by:${A}`))).toBe("403 NOT_NEW_ACCOUNT");
		expect(await recorded()).toHaveLength(0);
	});

	test("not themselves, and not each other", async () => {
		expect(await codeOf(await post(B, `by:${B}`))).toBe("400 SELF_REFERRAL");
		await done(await post(B, `by:${A}`));
		expect(await codeOf(await post(A, `by:${B}`))).toBe("400 SELF_REFERRAL");
		expect(await codeOf(await post(B, `by:${A}`))).toBe("409 ALREADY_REFERRED");
	});

	test("tries on the website and in game count together", async () => {
		const profile = await ProfileModel.findOne({ steamId: B }).lean();
		await RateLimitModel.create({
			count: 5,
			key: `core.referral-claim:u:${String(profile?.userId)}`,
			resetAt: new Date(Date.now() + 60_000),
		});
		expect(await codeOf(await post(B, `by:${A}`))).toBe("429 RATE_LIMITED");
		expect(await recorded()).toHaveLength(0);
	});
});
