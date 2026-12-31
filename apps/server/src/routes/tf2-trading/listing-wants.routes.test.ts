// The wants of Outpost listings (#1367, #1405): quantities, skins, wears and
// unusual effects on wanted items, the search for them, and the prices in keys and metal that
// became items.
import { beforeEach, describe, expect, test } from "bun:test";

import type { Listing, ListingPage } from "@hype/contracts/tf2-trading/listing";
import { formatPrice } from "@hype/contracts/tf2-trading/price";

import {
	board,
	call,
	DEFINDEX,
	db,
	EFFECT,
	expectError,
	listingInput,
	makeUser,
	nextAssetId,
	ok,
	postListing,
	postPath,
	registerOutpostSuite,
	type SessionUser,
	SKIN,
	scattergun,
} from "./testing/kit";

const { carryOverCurrencyWants, itemsOfPrice } = await import(
	"../../services/tf2/trading/listings/currency-wants"
);

registerOutpostSuite();

beforeEach(async () => {
	await db.Tf2TradePostModel.deleteMany({});
});

const captain = (effect?: number) => ({
	kind: "item",
	spec: {
		defindex: DEFINDEX.teamCaptain,
		...(effect === undefined ? {} : { effect, quality: "unusual" }),
	},
});

const wanting = (owner: SessionUser, ...wants: unknown[]): Promise<Listing> =>
	postListing(owner, { wants });

const NEW_NIGHT_OWL = {
	defindex: DEFINDEX.scattergun,
	skin: SKIN.nightOwl,
	wear: 1 as const,
};

const item = (spec: Record<string, unknown>) => ({ kind: "item", spec });

/** The one wanted item of a listing. */
const wantedItemOf = ({ wants: [want] }: Listing) =>
	want?.kind === "item" ? want.item : undefined;

/** The listings a search on the wanted side finds. */
async function found(query: string): Promise<string[]> {
	const page = await ok<ListingPage>(
		await call("GET", `/listings?side=want&${query}`)
	);
	return page.items.map((listing) => listing.id);
}

const itemsOf = (listing: Listing) =>
	listing.wants.map((want) =>
		want.kind === "item" ? [want.quantity, want.item.spec.defindex] : want
	);

describe("a wanted item", () => {
	test("has a quantity, a quality and an effect, and is named by them", async () => {
		const listing = await wanting(await makeUser(), {
			...captain(EFFECT.burningFlames),
			quantity: 2,
		});
		expect(listing.wants).toEqual([
			{
				item: expect.objectContaining({
					name: "Burning Flames Team Captain",
					spec: {
						defindex: DEFINDEX.teamCaptain,
						effect: EFFECT.burningFlames,
						quality: "unusual",
					},
				}),
				kind: "item",
				quantity: 2,
			},
		]);
	});

	test("has a skin and a wear, with the skin's picture", async () => {
		const listing = await wanting(await makeUser(), item(NEW_NIGHT_OWL));
		expect(wantedItemOf(listing)).toMatchObject({
			iconUrl: "https://example.com/night-owl-scattergun.png",
			name: "Night Owl Scattergun (Factory New)",
			spec: NEW_NIGHT_OWL,
		});
	});

	test("an older skin and a war paint are written one way", async () => {
		const owner = await makeUser();
		const old = await wanting(
			owner,
			item({ defindex: DEFINDEX.oldNightOwl, wear: 1 })
		);
		expect(wantedItemOf(old)?.spec).toEqual(NEW_NIGHT_OWL);
		const paint = await wanting(
			owner,
			item({ defindex: DEFINDEX.civicDutyWarPaint })
		);
		expect(wantedItemOf(paint)).toMatchObject({
			name: "Civic Duty Mk.II War Paint",
			spec: { skin: SKIN.civicDuty },
		});
	});

	test("an effect on a taunt and on a skinned weapon", async () => {
		const owner = await makeUser();
		const taunt = await wanting(
			owner,
			item({
				defindex: DEFINDEX.kazotskyKick,
				effect: EFFECT.showstopper,
				quality: "unusual",
			})
		);
		expect(wantedItemOf(taunt)?.name).toBe("Showstopper Taunt: Kazotsky Kick");
		const weapon = await wanting(
			owner,
			item({ ...NEW_NIGHT_OWL, effect: EFFECT.hot, quality: "strange" })
		);
		expect(wantedItemOf(weapon)?.name).toBe(
			"Strange Hot Night Owl Scattergun (Factory New)"
		);
	});

	test("400 for a skin, wear or effect the item does not have", async () => {
		// A trader each: more wants than new listings one may post an hour.
		const refused = async (spec: Record<string, unknown>) => {
			const owner = await makeUser();
			const assetId = nextAssetId();
			board.setBackpack(owner.steamId, [scattergun(assetId)]);
			const res = await call("POST", "/listings", owner, {
				body: listingInput(owner, [assetId], { wants: [item(spec)] }),
			});
			await expectError(res, 400, "VALIDATION_ERROR");
		};
		for (const spec of [
			{ defindex: DEFINDEX.teamCaptain, effect: EFFECT.hot },
			{ defindex: DEFINDEX.scattergun, effect: EFFECT.burningFlames },
			{ defindex: DEFINDEX.key, effect: EFFECT.burningFlames },
			{ defindex: DEFINDEX.kazotskyKick, effect: EFFECT.burningFlames },
			// No skin of the Rocket Launcher, so no effect either.
			{ defindex: DEFINDEX.rocketLauncher, effect: EFFECT.hot },
			{ defindex: DEFINDEX.rocketLauncher, skin: SKIN.nightOwl },
			{ defindex: DEFINDEX.rocketLauncher, wear: 1 },
			{ defindex: DEFINDEX.teamCaptain, skin: SKIN.nightOwl },
			{ defindex: DEFINDEX.scattergun, skin: 9999 },
			{ defindex: DEFINDEX.civicDutyWarPaint, wear: 5 },
			{ defindex: DEFINDEX.scattergun, wear: 6 },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await refused(spec);
		}
	});
});

describe("searching what traders want", () => {
	test("by an effect's name, with or without an item", async () => {
		const owner = await makeUser();
		const burning = await wanting(owner, captain(EFFECT.burningFlames));
		const anyCaptain = await wanting(owner, captain());
		await wanting(owner, captain(EFFECT.scorchingFlames));
		await wanting(owner, { kind: "item", spec: { defindex: DEFINDEX.key } });

		// An effect alone: only who asks for it, not every open want.
		expect(await found("q=burning+flames")).toEqual([burning.id]);
		// With the item: who takes any Team Captain takes this one too.
		expect(await found("q=burning+flames+captain")).toEqual([
			anyCaptain.id,
			burning.id,
		]);
		expect(await found("q=team+captain&effect=13")).toEqual([
			anyCaptain.id,
			burning.id,
		]);
		expect(await found("quality=unusual&effect=13")).toEqual([burning.id]);
	});

	test("both ids of an effect the game has twice under one name", async () => {
		const owner = await makeUser();
		const one = await wanting(owner, captain(EFFECT.cloudyMoon));
		const two = await wanting(owner, captain(EFFECT.cloudyMoonAgain));
		for (const query of ["q=cloudy+moon", `effect=${EFFECT.cloudyMoon}`]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			expect(await found(query)).toEqual([two.id, one.id]);
		}
	});
});

describe("searching for words no item name can have", () => {
	test("finds nothing instead of the first items of the catalog", async () => {
		const owner = await makeUser();
		const listing = await wanting(owner, captain());
		expect(await found("q=captain")).toEqual([listing.id]);
		for (const q of ["帽子", "шапка", "???"]) {
			const query = `q=${encodeURIComponent(q)}`;
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			expect([q, await found(query)]).toEqual([q, []]);
		}
	});
});

describe("searching for skins, wears and their effects", () => {
	test("by a skin's name and by a wear, with or without the weapon", async () => {
		const owner = await makeUser();
		const owl = await wanting(owner, item(NEW_NIGHT_OWL));
		const anyScattergun = await wanting(
			owner,
			item({ defindex: DEFINDEX.scattergun })
		);
		const paint = await wanting(
			owner,
			item({ defindex: DEFINDEX.civicDutyWarPaint, wear: 2 })
		);
		for (const [query, ids] of [
			["q=night+owl", [owl.id]],
			["q=factory+new", [owl.id]],
			["q=(factory+new)", [owl.id]],
			["q=civic+duty", [paint.id]],
			["q=civic+duty+war+paint", [paint.id]],
			[`skin=${SKIN.nightOwl}`, [owl.id]],
			["wear=2", [paint.id]],
			["q=night+owl&wear=2", []],
			// With the weapon: who takes any Scattergun takes this one too.
			["q=factory+new+night+owl+scattergun", [anyScattergun.id, owl.id]],
			["q=scattergun&wear=5", [anyScattergun.id]],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			expect([query, await found(query)]).toEqual([query, [...ids]]);
		}
	});

	test("an unusual weapon and an unusual taunt", async () => {
		const owner = await makeUser();
		const weapon = await wanting(
			owner,
			item({ ...NEW_NIGHT_OWL, effect: EFFECT.hot })
		);
		const taunt = await wanting(
			owner,
			item({ defindex: DEFINDEX.kazotskyKick, effect: EFFECT.showstopper })
		);
		expect(await found("q=hot")).toEqual([weapon.id]);
		expect(await found("q=hot+night+owl+scattergun")).toEqual([weapon.id]);
		expect(await found("q=showstopper")).toEqual([taunt.id]);
		expect(await found("q=showstopper+kazotsky+kick")).toEqual([taunt.id]);
		expect(await found(`effect=${EFFECT.showstopper}`)).toEqual([taunt.id]);
	});
});

describe("prices from before wants had a quantity", () => {
	test("a price is keys and as few pieces of metal as it takes", () => {
		expect(itemsOfPrice({ keys: 30, scrap: 0 })).toEqual([
			{ defindex: DEFINDEX.key, quantity: 30 },
		]);
		expect(itemsOfPrice({ keys: 0, scrap: 22 })).toEqual([
			{ defindex: DEFINDEX.refined, quantity: 2 },
			{ defindex: DEFINDEX.reclaimed, quantity: 1 },
			{ defindex: DEFINDEX.scrap, quantity: 1 },
		]);
	});

	test("are shown as written until they become items, once", async () => {
		const owner = await makeUser();
		const listing = await postListing(owner);
		const price = { keys: 2, scrap: 13 };
		await db.Tf2TradePostModel.collection.updateOne(
			{ _id: new db.mongoose.Types.ObjectId(listing.id) },
			{
				$set: {
					wants: [
						{ kind: "currency", price },
						{ kind: "offers", text: "any craft hat" },
					],
				},
			}
		);
		const read = async () =>
			ok<Listing>(await call("GET", postPath(listing), null));
		const offers = { kind: "offers", text: "any craft hat" } as const;
		expect((await read()).wants).toEqual([
			{ kind: "offers", text: formatPrice(price) },
			offers,
		]);

		expect(await carryOverCurrencyWants(board.deps.catalog)).toBe(1);
		const carried = await read();
		expect(itemsOf(carried)).toEqual([
			[2, DEFINDEX.key],
			[1, DEFINDEX.refined],
			[1, DEFINDEX.reclaimed],
			[1, DEFINDEX.scrap],
			offers,
		]);
		expect(carried.bumpedAt).toBe(listing.bumpedAt);
		expect(await carryOverCurrencyWants(board.deps.catalog)).toBe(0);
	});
});
