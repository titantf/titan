// Save, Wear and Undo on the loadout page (#2031): a saved loadout changes only
// when the player saves it, and no pick is ever lost.

import { beforeEach, describe, expect, test } from "bun:test";
import type {
	PresetLoadout,
	PresetLoadouts,
} from "@hype/contracts/tf2-creations/active";
import type { Loadout } from "@hype/contracts/tf2-creations/loadout";
import type { SharedPreset } from "@hype/contracts/tf2-creations/preset";
import type { Wear } from "@hype/contracts/tf2-creations/wear";
import { weaponSlotId } from "@hype/contracts/weapon-loadout";

import {
	ban,
	call,
	clearCreations,
	type Detail,
	db,
	expectError,
	makeUser,
	NO_SUCH_SLUG,
	ok,
	type Page,
	registerCreationsSuite,
	type SessionUser,
	SOLDIER_PAYLOAD,
	STOCK_SCOUT_PAYLOAD,
	saveLoadout,
	saveToList,
} from "./testing/kit";

registerCreationsSuite();
beforeEach(clearCreations);

const BAT_ONLY: Loadout["Payload"] = {
	...STOCK_SCOUT_PAYLOAD,
	held: "melee",
	items: [{ defindex: 0, killstreak: 1, slot: "melee" }],
};
const PISTOL_ONLY: Loadout["Payload"] = {
	...STOCK_SCOUT_PAYLOAD,
	held: "secondary",
	items: [{ defindex: 23, slot: "secondary" }],
};

const one = ({ loadouts }: PresetLoadouts): PresetLoadout => {
	const [first] = loadouts;
	if (!first) {
		throw new Error("The preset wears nothing");
	}
	return first;
};
const pick = async (
	user: SessionUser,
	payload: Loadout["Payload"],
	preset = 0
) =>
	one(
		await ok<PresetLoadouts>(
			await call("PUT", `/active/presets/${preset}`, user, { body: payload })
		)
	);
const now = async (user: SessionUser, preset = 0) =>
	ok<PresetLoadouts>(await call("GET", `/active/presets/${preset}`, user));
const put = (user: SessionUser | null, wears: Wear[], preset = 0) =>
	call("PUT", `/active/presets/${preset}/wear`, user, { body: { wears } });
const wear = async (user: SessionUser, wears: Wear[], preset = 0) =>
	ok<PresetLoadouts>(await put(user, wears, preset));
const patch = async (user: SessionUser, slug: string, body: unknown) =>
	ok<Detail>(await call("PATCH", `/${slug}`, user, { body }));
const read = async (user: SessionUser, slug: string) =>
	ok<Detail>(await call("GET", `/${slug}`, user));
const mine = async (user: SessionUser) =>
	(await ok<Page>(await call("GET", "/mine", user))).items;

describe("save", () => {
	test("picks are in no list until they are saved under a name", async () => {
		const ann = await makeUser();
		const draft = await pick(ann, STOCK_SCOUT_PAYLOAD);
		expect(draft.saved).toBeNull();
		expect(await mine(ann)).toEqual([]);

		await patch(ann, draft.slug, { name: "Rush", visibility: "unlisted" });
		expect(one(await now(ann))).toMatchObject({
			name: "Rush",
			saved: {
				changed: false,
				name: "Rush",
				slug: draft.slug,
				visibility: "unlisted",
			},
			slug: draft.slug,
		});
		expect(await mine(ann)).toMatchObject([{ name: "Rush" }]);
	});

	test("a pick later leaves the saved one alone until Save changes", async () => {
		const ann = await makeUser();
		const saved = await saveLoadout(ann, {
			name: "Mine",
			visibility: "private",
		});
		await wear(ann, [{ class: "scout", slug: saved.slug }]);
		const changed = await pick(ann, BAT_ONLY);
		expect(changed.slug).not.toBe(saved.slug);
		expect(changed.saved).toEqual({
			changed: true,
			name: "Mine",
			slug: saved.slug,
			visibility: "private",
		});
		expect((await read(ann, saved.slug)).payload).toEqual(STOCK_SCOUT_PAYLOAD);
		// More picks go into the same draft, and it still knows where it began.
		const more = await pick(ann, PISTOL_ONLY);
		expect(more).toMatchObject({
			saved: { slug: saved.slug },
			slug: changed.slug,
		});
		// The same items again, in another order: nothing to save.
		const back = await pick(ann, {
			...STOCK_SCOUT_PAYLOAD,
			items: STOCK_SCOUT_PAYLOAD.items.toReversed(),
		});
		expect(back.saved?.changed).toBe(false);

		await pick(ann, BAT_ONLY);
		await patch(ann, saved.slug, { payload: BAT_ONLY });
		expect(one(await now(ann))).toMatchObject({
			payload: BAT_ONLY,
			saved: { changed: false, slug: saved.slug },
			slug: saved.slug,
		});
		expect(await mine(ann)).toHaveLength(1);
	});

	test("one from before drafts still takes the picks itself", async () => {
		const ann = await makeUser();
		const old = await saveLoadout(ann, {
			name: "Scout A",
			visibility: "private",
		});
		await db.Tf2CreationModel.collection.updateOne(
			{ slug: old.slug },
			{ $unset: { draft: "" } }
		);
		await wear(ann, [{ class: "scout", slug: old.slug }]);
		expect(await pick(ann, BAT_ONLY)).toMatchObject({
			saved: null,
			slug: old.slug,
		});
		expect(await mine(ann)).toMatchObject([{ name: "Scout A" }]);
	});

	test("a deleted one lets go of the picks that began with it", async () => {
		const ann = await makeUser();
		const saved = await saveLoadout(ann);
		await wear(ann, [{ class: "scout", slug: saved.slug }]);
		await pick(ann, BAT_ONLY);
		expect((await call("DELETE", `/${saved.slug}`, ann)).status).toBe(204);
		expect(one(await now(ann))).toMatchObject({
			payload: BAT_ONLY,
			saved: null,
		});
	});
});

describe("my lists for one class", () => {
	test("my own and my saved ones follow the class, and page", async () => {
		const [ann, ben] = await Promise.all([makeUser(), makeUser()]);
		const payload = SOLDIER_PAYLOAD;
		const [scout] = await Promise.all([
			saveLoadout(ben, { name: "Scout" }),
			saveLoadout(ann, { name: "My Scout" }),
			saveLoadout(ann, { name: "My Soldier", payload }),
		]);
		const first = await saveLoadout(ben, { name: "One", payload });
		const second = await saveLoadout(ben, { name: "Two", payload });
		await saveToList(ann, first.slug);
		await saveToList(ann, scout.slug);
		await saveToList(ann, second.slug);

		const list = async (path: string) => ok<Page>(await call("GET", path, ann));
		const names = ({ items }: Page) => items.map(({ name }) => name);
		expect(names(await list("/mine?class=soldier"))).toEqual(["My Soldier"]);
		expect(names(await list("/mine?class=spy"))).toEqual([]);
		expect(names(await list("/saved"))).toEqual(["Two", "Scout", "One"]);
		expect(names(await list("/saved?class=scout"))).toEqual(["Scout"]);
		const page = await list("/saved?class=soldier&limit=1");
		expect(names(page)).toEqual(["Two"]);
		const next = encodeURIComponent(page.nextCursor ?? "");
		expect(
			names(await list(`/saved?class=soldier&limit=1&cursor=${next}`))
		).toEqual(["One"]);
		await expectError(
			await call("GET", "/mine?class=civilian", ann),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(
			await call("GET", "/mine?sort=new", ann),
			400,
			"VALIDATION_ERROR"
		);
	});
});

describe("wear", () => {
	test("unsaved picks go into the list, and Undo puts them back", async () => {
		const ann = await makeUser();
		const saved = await saveLoadout(ann, { name: "Mine" });
		const other = await saveLoadout(ann, {
			name: "Other",
			payload: PISTOL_ONLY,
		});
		await wear(ann, [{ class: "scout", slug: saved.slug }]);
		const draft = await pick(ann, BAT_ONLY);

		const worn = one(await wear(ann, [{ class: "scout", slug: other.slug }]));
		expect(worn).toMatchObject({ name: "Other", slug: other.slug });
		expect((await mine(ann)).map(({ slug }) => slug)).toContain(draft.slug);

		const undone = one(
			await wear(ann, [{ class: "scout", from: saved.slug, slug: draft.slug }])
		);
		expect(undone).toEqual(draft);
		expect((await mine(ann)).map(({ name }) => name).toSorted()).toEqual([
			"Mine",
			"Other",
		]);
		expect((await read(ann, other.slug)).payload).toEqual(PISTOL_ONLY);
	});

	test("picks equal to the saved one add nothing to the list", async () => {
		const ann = await makeUser();
		const saved = await saveLoadout(ann);
		await wear(ann, [{ class: "scout", slug: saved.slug }]);
		await pick(ann, BAT_ONLY);
		await pick(ann, STOCK_SCOUT_PAYLOAD);
		const bare = await wear(ann, [{ class: "scout", slug: null }]);
		expect(bare.loadouts).toEqual([]);
		expect(await mine(ann)).toHaveLength(1);
	});

	test("one taken from the list is a saved one from then on", async () => {
		const ann = await makeUser();
		const draft = await pick(ann, BAT_ONLY);
		await wear(ann, [{ class: "scout", slug: null }]);
		expect(await mine(ann)).toHaveLength(1);
		expect(
			one(await wear(ann, [{ class: "scout", slug: draft.slug }]))
		).toMatchObject({ saved: { changed: false, slug: draft.slug } });
		const next = await pick(ann, PISTOL_ONLY);
		expect(next).toMatchObject({ saved: { slug: draft.slug } });
		expect((await read(ann, draft.slug)).payload).toEqual(BAT_ONLY);
	});

	test("the other ways out keep the picks too", async () => {
		const ann = await makeUser();
		await pick(ann, BAT_ONLY);
		await ok(await call("DELETE", "/active/scout", ann));
		expect(await mine(ann)).toHaveLength(1);
		await pick(ann, PISTOL_ONLY);
		const saved = await saveLoadout(ann);
		await ok(await call("PUT", "/active", ann, { body: { slug: saved.slug } }));
		expect(await mine(ann)).toHaveLength(3);
	});

	test("of someone else's I wear a copy", async () => {
		const [ann, bob] = await Promise.all([makeUser(), makeUser()]);
		const shared = await saveLoadout(bob, {
			name: "From Bob",
			visibility: "unlisted",
		});
		const worn = one(await wear(ann, [{ class: "scout", slug: shared.slug }]));
		expect(worn).toMatchObject({
			name: "From Bob",
			payload: STOCK_SCOUT_PAYLOAD,
			saved: null,
		});
		expect(worn.slug).not.toBe(shared.slug);
		await pick(ann, BAT_ONLY);
		expect((await read(bob, shared.slug)).payload).toEqual(STOCK_SCOUT_PAYLOAD);
		const hidden = await saveLoadout(bob, { visibility: "private" });
		await expectError(
			await put(ann, [{ class: "scout", slug: hidden.slug }]),
			404,
			"NOT_FOUND"
		);
	});

	test("an untouched copy is never listed, whatever became of theirs (#6704)", async () => {
		const [ann, bob] = await Promise.all([makeUser(), makeUser()]);
		const { slug } = await saveLoadout(bob, { visibility: "unlisted" });
		const wears: Wear[] = [{ class: "scout", slug }];
		const takeOff = () => wear(ann, [{ class: "scout", slug: null }]);
		await wear(ann, wears);
		await patch(bob, slug, { payload: PISTOL_ONLY });
		await takeOff();
		expect(await mine(ann)).toEqual([]);
		// With a pick of Ann's own it is.
		await wear(ann, wears);
		await pick(ann, BAT_ONLY);
		await takeOff();
		expect(await mine(ann)).toHaveLength(1);
	});

	test("many classes at once, all or none", async () => {
		const ann = await makeUser();
		const { loadouts } = await wear(
			ann,
			[{ name: "Link", payload: BAT_ONLY }, { payload: SOLDIER_PAYLOAD }],
			3
		);
		expect(loadouts).toHaveLength(2);
		expect(loadouts).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ name: "Link", payload: BAT_ONLY }),
				expect.objectContaining({ name: "Soldier" }),
			])
		);
		await expectError(
			await put(
				ann,
				[
					{ class: "scout", slug: null },
					{ class: "soldier", slug: NO_SUCH_SLUG },
				],
				3
			),
			404,
			"NOT_FOUND"
		);
		expect((await now(ann, 3)).loadouts).toHaveLength(2);
	});

	test("a kept weapon makes room, and Undo gives it back its slot", async () => {
		const ann = await makeUser();
		const row = {
			inventoryId: new db.mongoose.Types.ObjectId(),
			itemId: new db.mongoose.Types.ObjectId(),
			preset: 0,
			steamId: ann.steamId,
			userId: ann.id,
		};
		await db.LoadoutSlotModel.create([
			{ ...row, slot: weaponSlotId(1, 0) },
			{ ...row, slot: weaponSlotId(1, 2) },
		]);
		const slots = async () =>
			(
				await db.LoadoutSlotModel.distinct("slot", { userId: ann.id })
			).toSorted();
		// The loadout has only a melee weapon.
		await wear(ann, [{ payload: BAT_ONLY }]);
		expect(await slots()).toEqual([weaponSlotId(1, 0)]);
		await wear(ann, [{ kept: [], payload: STOCK_SCOUT_PAYLOAD }]);
		expect(await slots()).toEqual([weaponSlotId(1, 0)]);
	});

	test("the Spy's kept revolver and sapper make room too", async () => {
		const ann = await makeUser();
		const spy = 8;
		const revolver: Loadout["Payload"] = {
			class: "spy",
			held: "secondary",
			items: [{ defindex: 24, slot: "secondary" }],
			schemaVersion: 1,
		};
		await db.Tf2CreationModel.create({
			kind: "loadout",
			name: "Quiet",
			payload: revolver,
			slug: "SpyLoadout",
			userId: ann.id,
			visibility: "private",
		});
		await db.LoadoutSlotModel.create(
			[0, 1].map((slot) => ({
				inventoryId: new db.mongoose.Types.ObjectId(),
				itemId: new db.mongoose.Types.ObjectId(),
				preset: 0,
				slot: weaponSlotId(spy, slot),
				steamId: ann.steamId,
				userId: ann.id,
			}))
		);
		await wear(ann, [{ class: "spy", slug: "SpyLoadout" }]);
		// The revolver takes his gun slot; his kept sapper stays.
		expect(
			await db.LoadoutSlotModel.distinct("slot", { userId: ann.id })
		).toEqual([weaponSlotId(spy, 1)]);
	});

	test("another class, a class twice, a bad name and other players are refused", async () => {
		const ann = await makeUser();
		const { slug } = await saveLoadout(ann);
		await expectError(
			await put(ann, [{ class: "spy", slug }]),
			409,
			"WRONG_CLASS"
		);
		await expectError(
			await put(ann, [
				{ class: "scout", slug },
				{ class: "scout", slug: null },
			]),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(await put(ann, []), 400, "VALIDATION_ERROR");
		expect((await put(null, [{ class: "scout", slug }])).status).toBe(401);
		await ban(ann);
		expect((await put(ann, [{ class: "scout", slug }])).status).toBe(403);
		expect(await db.Tf2ActiveLoadoutModel.countDocuments({})).toBe(0);
	});

	test("the same request twice at once leaves one", async () => {
		const [ann, bob] = await Promise.all([makeUser(), makeUser()]);
		const { slug } = await saveLoadout(bob);
		const wears: Wear[] = [{ class: "scout", slug }];
		await Promise.all([wear(ann, wears), wear(ann, wears)]);
		expect(
			await db.Tf2ActiveLoadoutModel.countDocuments({ userId: ann.id })
		).toBe(1);
	});
});

describe("a whole preset in one link", () => {
	const kind = "presets";
	const input: SharedPreset["CreateInput"] = {
		name: "Preset A",
		payload: { loadouts: [BAT_ONLY, SOLDIER_PAYLOAD], schemaVersion: 1 },
		visibility: "unlisted",
	};

	test("opens for anyone and stays as it was shared", async () => {
		const ann = await makeUser();
		await pick(ann, BAT_ONLY);
		const { slug } = await ok<SharedPreset["Detail"]>(
			await call("POST", "", ann, { body: input, kind }),
			201
		);
		await pick(ann, PISTOL_ONLY);
		const opened = await ok<SharedPreset["Detail"]>(
			await call("GET", `/${slug}`, null, { kind })
		);
		expect(opened).toMatchObject({
			name: "Preset A",
			owner: { id: ann.id },
			payload: input.payload,
		});
		// Not one of the loadouts.
		expect(await mine(ann)).toEqual([]);
	});

	test("a class twice and an item of another class are refused", async () => {
		const ann = await makeUser();
		const post = (loadouts: Loadout["Payload"][]) =>
			call("POST", "", ann, {
				body: { ...input, payload: { loadouts, schemaVersion: 1 } },
				kind,
			});
		await expectError(
			await post([BAT_ONLY, PISTOL_ONLY]),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(await post([]), 400, "VALIDATION_ERROR");
		const { details } = await expectError(
			await post([
				BAT_ONLY,
				{
					...SOLDIER_PAYLOAD,
					items: [{ defindex: 999_999, slot: "melee" }],
				},
			]),
			400,
			"LOADOUT_ITEMS_INVALID"
		);
		expect(details?.issues?.[0]?.path).toStartWith("payload.loadouts.1.items");
	});
});
