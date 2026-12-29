// The other kinds of pages a text can mention (#1757): events, guilds, the
// forum, posts, loadouts, the Outpost and the 18+ games. What a page does not
// show a reader, its card does not either.
import { beforeEach, describe, expect, test } from "bun:test";
import type { PageKind, PageTarget } from "@hype/contracts/page-mentions";
import {
	BlockModel,
	EventModel,
	ForumThreadModel,
	GuildModel,
	mongoose,
	PostModel,
	Tf2CreationModel,
	Tf2ListingModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import { clearTestDatabase } from "../../../testing/db";
import { makeUser, setupTestDb } from "../../commerce/test-helpers";
import { clearCache } from "../../stats/cache";
import { offerLink, unusualCaptain } from "../../tf2/trading/testing/board";
import { type PageViewer, pageCards, searchPages } from "./index";

setupTestDb("page_mention_kinds");
beforeEach(async () => {
	await clearTestDatabase();
	clearCache();
});

const HOUR = 3_600_000;
const GUEST: PageViewer = { adult: false, userId: null };
const STEAM_ID = "76561198000000001";
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR);
const newId = () => new mongoose.Types.ObjectId();

const one = async (
	kind: PageKind,
	ref: unknown,
	viewer: PageViewer = GUEST
) => {
	const page: PageTarget = { kind, ref: String(ref) };
	const [card] = await pageCards([page], viewer);
	if (!card) {
		throw new Error("no card");
	}
	return card;
};

const isGone = async (kind: PageKind, ref: unknown, viewer?: PageViewer) => {
	expect(await one(kind, ref, viewer)).toEqual({
		kind,
		ref: String(ref),
		state: "gone",
	});
};

describe("events", () => {
	const event = async (fields: Record<string, unknown> = {}) =>
		(
			await EventModel.create({
				endAt: inHours(4),
				startAt: inHours(2),
				title: "Friday Cup",
				...fields,
			})
		)._id;

	test("one to come counts down to its start, one on now to its end", async () => {
		expect(await one("event", await event())).toMatchObject({
			state: "shown",
			time: { label: "Starts" },
			title: "Friday Cup",
		});
		expect(
			await one("event", await event({ startAt: inHours(-1) }))
		).toMatchObject({
			facts: [{ label: "Status", value: "On now" }],
			time: { label: "Ends" },
		});
	});

	test("one that is over says on which day it ended", async () => {
		const dates = {
			endAt: new Date("2026-03-05T20:00:00Z"),
			startAt: new Date("2026-03-05T18:00:00Z"),
		};
		expect(await one("event", await event(dates))).toMatchObject({
			facts: [{ label: "Ended", value: "5 Mar 2026" }],
			time: null,
		});
	});

	test("a deleted one and one waiting for staff tell nothing", async () => {
		await isGone("event", await event({ deleted: true }));
		await isGone("event", await event({ pending: true }));
	});
});

test("a guild is found by its tag, in any case", async () => {
	await GuildModel.create({
		color: "#3b82f6",
		description: "Fixture guild",
		emblem: "shield",
		memberCount: 2,
		name: "Fixture Guild",
		nameKey: "fixtureguild",
		ownerId: await makeUser(),
		tag: "FIX",
	});
	expect(await one("guild", "fix")).toMatchObject({
		action: "View",
		guild: { color: "#3b82f6", emblem: "shield" },
		href: "/guilds/FIX",
		state: "shown",
		title: "Fixture Guild",
	});
	await GuildModel.updateOne({ tag: "FIX" }, { joinMode: "open" });
	expect(await one("guild", "fix")).toMatchObject({ action: "Join" });
	const [group] = await searchPages("fixture", "guild", GUEST);
	expect(group?.items).toMatchObject([{ kind: "guild", ref: "fix" }]);
	await isGone("guild", "none");
});

test("a deleted Workshop submission tells nothing", async () => {
	const submission = {
		title: "Hat",
		type: "Item" as const,
		userId: newId(),
	};
	const shown = await WorkshopSubmissionModel.create(submission);
	expect(await one("workshop", shown._id)).toMatchObject({ title: "Hat" });
	const gone = await WorkshopSubmissionModel.create({
		...submission,
		deleted: true,
	});
	await isGone("workshop", gone._id);
});

test("a removed thread tells nothing", async () => {
	const thread = { authorId: newId(), steamId: STEAM_ID, title: "Hello all" };
	const shown = await ForumThreadModel.create(thread);
	expect(await one("thread", shown._id)).toMatchObject({ title: "Hello all" });
	const gone = await ForumThreadModel.create({ ...thread, deleted: 1 });
	await isGone("thread", gone._id);
});

test("the newest threads leave out those of a player the reader blocked", async () => {
	const [blocked, other, reader] = [newId(), newId(), newId()];
	await ForumThreadModel.create([
		{ authorId: blocked, steamId: STEAM_ID, title: "From the blocked one" },
		{ authorId: other, steamId: STEAM_ID, title: "From another" },
	]);
	await BlockModel.create({ blockedId: blocked, blockerId: reader });
	const titles = async (userId: string | null) => {
		const [group] = await searchPages("", "thread", { adult: true, userId });
		return group?.items.map((item) => item.title).sort();
	};
	expect(await titles(String(reader))).toEqual(["From another"]);
	expect(await titles(null)).toEqual(["From another", "From the blocked one"]);
});

describe("posts", () => {
	test("a removed one and one for a guild only tell nothing", async () => {
		const authorId = await makeUser();
		const shown = await PostModel.create({ authorId, message: "Hello" });
		expect(await one("post", shown._id)).toMatchObject({ title: "Hello" });
		const removed = await PostModel.create({
			authorId,
			deleted: 1,
			message: "Secret",
		});
		await isGone("post", removed._id);
		const guildOnly = await PostModel.create({
			authorId,
			guildId: newId(),
			guildOnly: true,
			message: "Secret",
		});
		await isGone("post", guildOnly._id);
	});

	test("the post of a player the reader blocked is not shown", async () => {
		const [authorId, reader] = [await makeUser(), await makeUser()];
		const post = await PostModel.create({ authorId, message: "Hello" });
		await BlockModel.create({ blockedId: authorId, blockerId: reader });
		await isGone("post", post._id, { adult: true, userId: String(reader) });
		expect(await one("post", post._id)).toMatchObject({ state: "shown" });
	});
});

test("only a public loadout is shown, and its name keeps its case", async () => {
	const loadout = {
		kind: "loadout" as const,
		name: "Fancy",
		payload: { class: "soldier", items: {}, schemaVersion: 1 },
		userId: await makeUser(),
	};
	await Tf2CreationModel.create([
		{ ...loadout, slug: "AbCdEfGh12", visibility: "public" },
		{ ...loadout, slug: "PrivateOne", visibility: "private" },
		{ ...loadout, slug: "UnlistedOn", visibility: "unlisted" },
	]);
	expect(await one("loadout", "AbCdEfGh12")).toMatchObject({
		href: "/loadout/shared/AbCdEfGh12",
		state: "shown",
		title: "Fancy",
	});
	await isGone("loadout", "PrivateOne");
	await isGone("loadout", "UnlistedOn");
	const [group] = await searchPages("fancy", "loadout", GUEST);
	expect(group?.items.map((item) => item.ref)).toEqual(["AbCdEfGh12"]);
});

test("an Outpost listing never shows the owner's trade link", async () => {
	const listing = {
		bumpedAt: new Date(),
		haves: [unusualCaptain("1")],
		note: "",
		ownerId: await makeUser(),
		ownerSteamId: STEAM_ID,
		tradeOfferUrl: offerLink(STEAM_ID),
		wants: [{ kind: "offers" as const, text: "any" }],
	};
	const shown = await Tf2ListingModel.create(listing);
	const card = await one("outpost", shown._id);
	expect(card.state).toBe("shown");
	expect(JSON.stringify(card)).not.toContain("tradeoffer");
	const hidden = await Tf2ListingModel.create({ ...listing, hidden: true });
	await isGone("outpost", hidden._id);
});

test("coinflips and the jackpot are closed without the 18+ answer", async () => {
	expect(await one("coinflip", "1")).toEqual({
		kind: "coinflip",
		ref: "1",
		state: "closed",
	});
	expect(await one("jackpot", "now")).toEqual({
		kind: "jackpot",
		ref: "now",
		state: "closed",
	});
	expect(await searchPages("jackpot", null, GUEST)).toEqual([]);
	const viewer = { adult: true, userId: String(await makeUser()) };
	expect(await one("jackpot", "now", viewer)).toMatchObject({
		action: "Enter",
		facts: [
			{ label: "Pot", value: "0 Lucky Coins" },
			{ label: "Players", value: "0" },
		],
		href: "/arcade/jackpot",
		title: "Super Jackpot",
	});
	await isGone("coinflip", "1", viewer);
});

test("servers, maps, trade posts and a hunt that are not there are gone", async () => {
	await isGone("server", newId());
	await isGone("map", "koth_nowhere");
	await isGone("trade", newId());
	await isGone("legends", "now");
});
