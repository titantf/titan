// The final blow in the feed and on every server (#163): one post of its own,
// told once, that never names a player with a private profile.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	GlobalLineModel,
	LegendNewsModel,
	mongoose,
	PostModel,
	ProfileModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { announceFinalBlow } from "./news";

setDefaultTimeout(30_000);

const STEAM_ID = "76561198000000042";

beforeAll(async () => {
	await setupGameTests(["GlobalLine", "LegendNews", "Post", "Profile"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const boss = () => ({
	_id: new mongoose.Types.ObjectId(),
	name: "Jun",
	slot: 1,
});

const player = (settings: Record<string, unknown> = {}) =>
	ProfileModel.create({
		name: "Ember",
		settings,
		steamId: STEAM_ID,
		userId: new mongoose.Types.ObjectId(),
	});

describe("the final blow", () => {
	test("is one post and one line for every server", async () => {
		await player();
		const jun = boss();
		await announceFinalBlow(jun, STEAM_ID);
		await announceFinalBlow(jun, STEAM_ID);
		const payload = {
			legend: "Legend I · Jun",
			winnerName: "Ember",
			winnerSteamId: STEAM_ID,
		};
		expect(await PostModel.find().lean()).toMatchObject([
			{ kind: "legend_defeated", payload },
		]);
		expect(await GlobalLineModel.find().lean()).toMatchObject([
			{ kind: "legend_defeated" },
		]);
		expect(await LegendNewsModel.countDocuments({})).toBe(1);
	});

	test("does not name a player with a private profile", async () => {
		await player({ privateProfile: true });
		await announceFinalBlow(boss(), STEAM_ID);
		const [post] = await PostModel.find().lean();
		expect(post?.payload).toEqual({ legend: "Legend I · Jun" });
		// The line that every server prints, which Discord gets too.
		const [line] = await LegendNewsModel.find().lean();
		expect(line?.text).toBe(
			"Legend I · Jun has fallen! Final blow: A private player."
		);
	});
});
