// The site search finds what has a page of its own by its name (#819):
// guilds, events, workshop, votes. Hidden ones stay hidden.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { MATCH } from "@hype/contracts/search-rank";
import {
	CampaignModel,
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	EventModel,
	GiveawayModel,
	GuildModel,
	mongoose,
	ServerCommandModel,
	UserModel,
	VoteModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import { testDatabaseUrl } from "../../testing/db";
import { clearCache } from "../stats/cache";
import { globalSearch } from "./search";
import { SEARCH_NAMES_CACHE } from "./search-names";
import "./search-providers";

const id = () => new mongoose.Types.ObjectId();
const minor = id();
const winter = id();
const campaign = id();
const paused = id();

/** Rows as they are stored, without the fields a search never reads. */
const put = (
	model: { collection: { insertMany: (rows: never[]) => Promise<unknown> } },
	rows: Record<string, unknown>[]
) => model.collection.insertMany(rows as never[]);

const found = async (q: string, key: string, viewer: string | null = null) =>
	(await globalSearch(q, viewer)).find((s) => s.key === key)?.items ?? [];

beforeAll(async () => {
	await mongoose.connect(testDatabaseUrl("search_sources"));
	await mongoose.connection.dropDatabase();
	const soon = new Date(Date.now() + 86_400_000);
	await Promise.all([
		put(GuildModel, [
			{
				memberCount: 12,
				name: "Walrus Club",
				nameKey: "walrus club",
				score: 5,
				tag: "WC",
			},
			{
				memberCount: 1,
				name: "Seals",
				nameKey: "seals",
				score: 1,
				tag: "SEAL",
			},
		]),
		put(EventModel, [
			{ deleted: false, pending: false, startAt: soon, title: "Walrus night" },
			{ deleted: false, pending: true, startAt: soon, title: "Walrus secret" },
			{ deleted: true, pending: false, startAt: soon, title: "Walrus gone" },
		]),
		put(WorkshopSubmissionModel, [
			{ deleted: false, title: "Walrus hat", type: "Item", views: 3 },
			{ deleted: true, title: "Walrus boots", type: "Item", views: 9 },
		]),
		put(VoteModel, [
			{
				createdAt: new Date(0),
				deleted: false,
				legacyId: 7,
				title: String.raw`Revert the Beggar\'s Bazooka`,
			},
		]),
		put(ServerCommandModel, [
			{ alias: "!wave, !hi", command: "!walrus", description: "Waves" },
		]),
		put(GiveawayModel, [
			{ endsAt: soon, number: 4, status: "active", title: "Walrus giveaway" },
		]),
		put(CampaignModel, [
			{
				enabled: true,
				name: "Narwhal pass",
				seasonNumber: 1,
				slug: "narwhal-1",
				startsAt: new Date(0),
			},
			{
				enabled: true,
				name: "Narwhal pass next",
				seasonNumber: 2,
				slug: "narwhal-2",
				startsAt: soon,
			},
		]),
		put(ChallengeCategoryModel, [
			{ _id: winter, enabled: true, name: "Winter" },
		]),
		put(
			ChallengeSetModel,
			[
				{ _id: campaign, name: "Walrus week" },
				{ _id: paused, name: "Walrus on hold" },
				{ _id: id(), name: "Walrus without steps" },
			].map((set) => ({
				...set,
				categoryId: winter,
				code: "",
				enabled: true,
				expiresAt: null,
				tournamentId: null,
				unlockAt: new Date(0),
			}))
		),
		put(ChallengeModel, [
			{ name: "Play", setId: campaign },
			{
				filter: { gamemodes: { any: ["paused"] } },
				name: "Play",
				setId: paused,
			},
		]),
		put(UserModel, [{ _id: minor, ageBracket: "under18", name: "Kid" }]),
	]);
	clearCache(SEARCH_NAMES_CACHE);
});

afterAll(async () => {
	clearCache(SEARCH_NAMES_CACHE);
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
});

describe("sections found by name", () => {
	test("each result opens the thing itself", async () => {
		expect((await found("walrus", "guilds"))[0]).toMatchObject({
			description: "[WC] · 12 members",
			href: "/guilds/WC",
			title: "Walrus Club",
		});
		expect((await found("walrus", "commands"))[0]?.href).toBe(
			"/commands?q=!walrus"
		);
		expect((await found("walrus", "giveaways"))[0]?.href).toBe(
			"/arcade/giveaways/4"
		);
	});

	test("what is hidden, waiting or deleted is not found", async () => {
		const titles = async (key: string) =>
			(await found("walrus", key)).map((item) => item.title);
		expect(await titles("events")).toEqual(["Walrus night"]);
		expect(await titles("workshop")).toEqual(["Walrus hat"]);
		// A campaign nobody can play (#2000).
		expect(await titles("campaigns")).toEqual(["Walrus week"]);
	});

	test("a vote of the old site is called what its page calls it", async () => {
		expect((await found("beggar", "votes"))[0]?.title).toBe(
			"Revert the Beggar's Bazooka"
		);
	});

	test("the pass of the next season waits for its start", async () => {
		const passes = await found("narwhal", "battle-passes");
		expect(passes.map((item) => item.title)).toEqual(["Narwhal pass"]);
	});

	test("two letters, a slip of the finger and another name all work", async () => {
		expect((await found("wc", "guilds"))[0]?.title).toBe("Walrus Club");
		expect((await found("warlus club", "guilds"))[0]?.title).toBe(
			"Walrus Club"
		);
		expect((await found("wave", "commands"))[0]?.title).toBe("!walrus");
	});

	test("the section with the best match comes first", async () => {
		const [first] = await globalSearch("walrus club");
		expect(first?.key).toBe("guilds");
	});

	test("words typed as in the game's chat find the command first (#2322)", async () => {
		const [plain] = await globalSearch("walrus week");
		expect(plain?.key).toBe("campaigns");
		const [first] = await globalSearch("!walrus");
		expect(first?.key).toBe("commands");
		expect(first?.items[0]?.score).toBeGreaterThan(MATCH.exact);
	});

	test("a Slender Fortress boss is found by its name (#2919)", async () => {
		expect((await found("slender man", "bosses"))[0]).toMatchObject({
			href: "/docs/servers/game-modes#slender-fortress",
			title: "Slender Man",
		});
		expect((await found("foxy", "bosses"))[0]?.title).toBe("Foxy the Fox");
	});

	test("a title opens the page that shows it: of the day or weekly", async () => {
		expect((await found("owner of europe", "titles"))[0]?.href).toBe(
			"/titles/weekly#region-owner:eu"
		);
		expect((await found("tryhard hat", "titles"))[0]?.href).toBe(
			"/titles#fast-learner"
		);
	});

	test("a player under 18 is not shown giveaways", async () => {
		expect(await found("walrus", "giveaways", String(minor))).toEqual([]);
	});
});
