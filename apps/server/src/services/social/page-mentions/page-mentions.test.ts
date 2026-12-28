// Pages in a text (#1757): what each reader gets for a giveaway, a contract, a
// shop item and a market page, and that a hidden one tells nothing.
import { beforeEach, describe, expect, test } from "bun:test";
import type { PageTarget } from "@hype/contracts/page-mentions";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	GiveawayEntryModel,
	GiveawayModel,
	mongoose,
} from "@hype/db";

import { clearTestDatabase } from "../../../testing/db";
import { makeItem, makeUser, setupTestDb } from "../../commerce/test-helpers";
import { NO_MENTIONS } from "../../core/mention-links";
import { clearCache } from "../../stats/cache";
import { renderContentHtml } from "../content-text";
import { type PageViewer, pageCards, searchPages } from "./index";

setupTestDb("page_mentions");
beforeEach(async () => {
	await clearTestDatabase();
	clearCache();
});

const HOUR = 3_600_000;
const GUEST: PageViewer = { adult: false, userId: null };
const adult = (userId: unknown): PageViewer => ({
	adult: true,
	userId: String(userId),
});

const one = async (page: PageTarget, viewer: PageViewer) => {
	const [card] = await pageCards([page], viewer);
	if (!card) {
		throw new Error("no card");
	}
	return card;
};

async function giveaway(fields: Record<string, unknown> = {}) {
	return await GiveawayModel.create({
		clientSeed: "c",
		durationSec: 3600,
		endsAt: new Date(Date.now() + HOUR),
		entryCount: 3,
		hostId: new mongoose.Types.ObjectId(),
		itemCount: 2,
		number: 12,
		pot: 1250,
		serverSeed: "s",
		serverSeedHash: "h".repeat(64),
		startedAt: new Date(),
		status: "active",
		title: "Free Golden Pan",
		...fields,
	});
}

async function pack(
	fields: Record<string, unknown> = {},
	category: Record<string, unknown> = {}
): Promise<string> {
	const { _id: categoryId } = await ChallengeCategoryModel.create({
		enabled: true,
		name: "Group",
		...category,
	});
	const set = await ChallengeSetModel.create({
		categoryId,
		enabled: true,
		name: "Secret Pack",
		unlockAt: new Date(Date.now() - HOUR),
		...fields,
	});
	await ChallengeModel.create({
		lawModuleId: new mongoose.Types.ObjectId(),
		name: "Step",
		points: 10,
		setId: set._id,
	});
	return String(set._id);
}

describe("giveaways", () => {
	const page: PageTarget = { kind: "giveaway", ref: "12" };

	test("an adult gets the prize, the entries and Enter", async () => {
		const user = await makeUser();
		const { _id } = await giveaway();
		const card = await one(page, adult(user));
		expect(card).toMatchObject({
			action: "Enter",
			href: "/arcade/giveaways/12",
			state: "shown",
			time: { label: "Ends" },
			title: "Free Golden Pan",
		});
		// The same one by its id.
		expect(
			await one({ kind: "giveaway", ref: String(_id) }, adult(user))
		).toMatchObject({ state: "shown", title: "Free Golden Pan" });
		await GiveawayEntryModel.collection.insertOne({
			giveawayId: _id,
			userId: user,
		});
		expect(await one(page, adult(user))).toMatchObject({ action: "View" });
	});

	test("an ended one says so and cannot be entered", async () => {
		await giveaway({ status: "ended" });
		const card = await one(page, adult(await makeUser()));
		expect(card).toMatchObject({ action: "View", time: null });
		expect(JSON.stringify(card)).toContain("Ended");
	});

	test("one from the old site shows the entries it has", async () => {
		const { _id } = await giveaway({
			entryCount: 0,
			legacyId: 12,
			status: "ended",
		});
		await GiveawayEntryModel.collection.insertMany([
			{ giveawayId: _id, userId: new mongoose.Types.ObjectId() },
			{ giveawayId: _id, userId: new mongoose.Types.ObjectId() },
		]);
		const card = await one(page, adult(await makeUser()));
		expect(card).toMatchObject({
			facts: expect.arrayContaining([{ label: "Entries", value: "2" }]),
		});
	});

	test("18+: no card, no name and no search result without the answer", async () => {
		await giveaway();
		expect(await one(page, GUEST)).toEqual({ ...page, state: "closed" });
		expect(await searchPages("golden", null, GUEST)).toEqual([]);
		expect(await searchPages("", "giveaway", GUEST)).toEqual([]);
		const [group] = await searchPages("golden", null, adult(await makeUser()));
		expect(group).toMatchObject({
			items: [{ kind: "giveaway", ref: "12", title: "Free Golden Pan" }],
			kind: "giveaway",
		});
	});

	test("a deleted one is gone", async () => {
		expect(await one(page, adult(await makeUser()))).toEqual({
			...page,
			state: "gone",
		});
	});
});

describe("contracts", () => {
	test("a pack shows its goal and the reader's own progress", async () => {
		const ref = await pack();
		const card = await one({ kind: "contract", ref }, adult(await makeUser()));
		expect(card).toMatchObject({
			facts: [{ label: "Goal", value: "1 contract" }],
			progress: { done: 0, goal: 1 },
			state: "shown",
			title: "Secret Pack",
		});
		expect(await one({ kind: "contract", ref }, GUEST)).toMatchObject({
			progress: null,
		});
	});

	test("what the Contracts page hides stays hidden, name and all", async () => {
		const hidden = [
			await pack({ enabled: false }),
			await pack({ code: "SECRET" }),
			await pack({ unlockAt: new Date(Date.now() + HOUR) }),
			await pack({}, { enabled: false }),
			String(new mongoose.Types.ObjectId()),
		];
		await Promise.all(
			hidden.map(async (ref) => {
				const card = await one({ kind: "contract", ref }, GUEST);
				expect(card).toEqual({ kind: "contract", ref, state: "gone" });
			})
		);
	});
});

describe("items", () => {
	test("a shop item has its price; one that is not sold is gone", async () => {
		const ref = await makeItem({ name: "Party Hat", price: 1000, sale: 0.25 });
		expect(await one({ kind: "shop", ref }, GUEST)).toMatchObject({
			facts: [{ cents: 750, label: "Sale price" }],
			item: { id: ref },
			title: "Party Hat",
		});
		const retired = await makeItem({
			name: "Old Hat",
			retiredAt: new Date(),
		});
		expect(await one({ kind: "shop", ref: retired }, GUEST)).toEqual({
			kind: "shop",
			ref: retired,
			state: "gone",
		});
		const [group] = await searchPages("hat", "shop", GUEST);
		expect(group?.items.map((item) => item.title)).toEqual(["Party Hat"]);
	});

	test("a market page without listings still names its item", async () => {
		const ref = await makeItem({ name: "Party Hat" });
		expect(await one({ kind: "listing", ref }, GUEST)).toMatchObject({
			facts: [{ label: "Listed", value: "None right now" }],
			title: "Party Hat",
		});
	});
});

test("the cards come in the order asked, one per page", async () => {
	const ref = await makeItem();
	const pages: PageTarget[] = [
		{ kind: "listing", ref },
		{ kind: "giveaway", ref: "1" },
		{ kind: "shop", ref },
	];
	const cards = await pageCards(pages, adult(await makeUser()));
	expect(cards.map(({ kind, state }) => [kind, state])).toEqual([
		["listing", "shown"],
		["giveaway", "gone"],
		["shop", "shown"],
	]);
});

test("a post's page is a marked link without a name", () => {
	const message =
		"join #[Giveaway](/arcade/giveaways/12) or https://titan.tf/shop?item=42";
	const html = renderContentHtml(
		{ message },
		{ mentions: new Map(), players: NO_MENTIONS }
	);
	expect(html).toContain('href="/arcade/giveaways/12"');
	expect(html).toContain('href="/shop?item=42"');
	expect(html.split('class="page-mention"')).toHaveLength(3);
	expect(html).not.toContain("title=");
});
