// /api/pets through the real app (#1608): hatching asks for the 18+ answer and
// gives one pet per Idempotency-Key, the odds are public, feeding, naming
// and titles work for the owner only, and the public view keeps what is the owner's.
//
// Run: bun test src/routes/pets.routes.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import type { EggsJobStart } from "@hype/contracts/bulk-jobs";
import { eggsJobStartSchema } from "@hype/contracts/bulk-jobs-schemas";
import { PET_EGG_ITEM_TYPE, PET_FOOD_ITEM_TYPE } from "@hype/contracts/pets";
import type {
	FeedPetResponse,
	HatchPetResponse,
	PetBookResponse,
	PetLooksResponse,
	PetOddsResponse,
	PetsResponse,
	PublicPetResponse,
	RenamePetResponse,
	SetPetLookResponse,
	SetPetTitleResponse,
} from "@hype/contracts/pets/api";
import { petFoodFunction } from "@hype/contracts/pets/care";
import { PET_TITLE_ITEM_TYPE } from "@hype/contracts/pets/title-item";

import { setAgeChecksForTests } from "../lib/age-checks";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const { InventoryItemModel, mongoose, ProfileModel, UserModel } = await import(
	"@hype/db"
);
const { routeHarness } = await import("../testing/route-harness");
const { grantItems } = await import("../services/inventory/items");
const { makeStoreItem } = await import(
	"../services/inventory/history-test-helpers"
);
const { givePet } = await import("../services/inventory/pets/testing");
const { TEST_CAUSE } = await import("../services/inventory/testing");
const { app, get, makeUser, origin } = await routeHarness();

type User = Awaited<ReturnType<typeof makeUser>>;

let owner: User;
let other: User;
let staff: User;

const asPlayer = (user: User) => ({
	name: user.name,
	steamId: user.steamId,
	userId: new mongoose.Types.ObjectId(user.id),
});

const setBracket = (user: User, ageBracket: string) =>
	UserModel.updateOne({ _id: user.id }, { $set: { ageBracket } });

beforeAll(async () => {
	await resetTestDatabase();
	owner = await makeUser("Pet Owner");
	other = await makeUser("Passer By");
	staff = await makeUser("Pet Doctor", "mod");
}, 60_000);

afterAll(async () => {
	setAgeChecksForTests(false);
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** Send `body` as `user`; a new Idempotency-Key unless one is given. */
async function send<T>(
	method: "POST" | "PUT",
	path: string,
	body: unknown,
	{ key, user }: { key?: string; user?: User } = {}
) {
	const res = await app.request(path, {
		body: JSON.stringify(body),
		headers: {
			"content-type": "application/json",
			"idempotency-key": key ?? randomUUID(),
			origin,
			...(user ? { cookie: user.cookie } : {}),
		},
		method,
	});
	const json = (await res.json()) as T & { error?: { code?: string } };
	return { body: json, code: json.error?.code, status: res.status };
}

async function giveItem(user: User, type: string, name: string, fn?: string) {
	const item = await makeStoreItem({ function: fn, name, type });
	const [id] = await grantItems(asPlayer(user), item._id, 1, undefined, {
		cause: TEST_CAUSE,
	});
	return String(id);
}

describe("POST /api/pets/hatch", () => {
	test("needs a sign-in and the 18+ answer", async () => {
		const eggId = await giveItem(owner, PET_EGG_ITEM_TYPE, "Pet Egg");
		const path = "/api/pets/hatch";
		expect((await send("POST", path, { eggId })).status).toBe(401);

		setAgeChecksForTests(true);
		await setBracket(owner, "16plus");
		const young = await send("POST", path, { eggId }, { user: owner });
		expect(young.status).toBe(403);
		expect(young.code).toBe("ADULT_CONFIRMATION_REQUIRED");
		expect(await InventoryItemModel.exists({ _id: eggId })).not.toBeNull();

		await setBracket(owner, "18plus");
		const adult = await send("POST", path, { eggId }, { user: owner });
		setAgeChecksForTests(false);
		expect(adult.status).toBe(200);
	});

	test("a retry with the same key gives the same one pet", async () => {
		const eggId = await giveItem(owner, PET_EGG_ITEM_TYPE, "Retry Egg");
		const pets = () =>
			InventoryItemModel.countDocuments({
				pet: { $exists: true },
				userId: asPlayer(owner).userId,
			});
		const before = await pets();
		const once = { key: randomUUID(), user: owner };
		const first = await send<HatchPetResponse>(
			"POST",
			"/api/pets/hatch",
			{ eggId },
			once
		);
		const again = await send<HatchPetResponse>(
			"POST",
			"/api/pets/hatch",
			{ eggId },
			once
		);
		expect(first.status).toBe(200);
		expect(first.body.eggId).toBe(eggId);
		expect(again.body.pet.id).toBe(first.body.pet.id);
		expect(await pets()).toBe(before + 1);
		// With another key the egg is gone, and no second pet comes of it.
		const late = await send(
			"POST",
			"/api/pets/hatch",
			{ eggId },
			{ user: owner }
		);
		expect(late.code).toBe("ITEM_NOT_FOUND");
		expect(await pets()).toBe(before + 1);
	});

	test("many eggs are one saved job, for adults only", async () => {
		const user = await makeUser("Egg Collector");
		const eggId = await giveItem(user, PET_EGG_ITEM_TYPE, "Job Egg");
		const path = "/api/pets/hatch/jobs";
		const press = { key: randomUUID(), pick: { count: 5 } };
		expect((await send("POST", path, press)).status).toBe(401);

		setAgeChecksForTests(true);
		await setBracket(user, "16plus");
		const young = await send("POST", path, press, { user });
		setAgeChecksForTests(false);
		expect(young.code).toBe("ADULT_CONFIRMATION_REQUIRED");
		expect(await InventoryItemModel.exists({ _id: eggId })).not.toBeNull();

		const none = { ...press, pick: { count: 0 } };
		expect((await send("POST", path, none, { user })).status).toBe(400);
		const start = await send<EggsJobStart>("POST", path, press, { user });
		expect(eggsJobStartSchema.safeParse(start.body).success).toBe(true);
		expect(start.body.job).toMatchObject({ done: 1, kind: "eggs" });
		expect(start.body.results).toMatchObject([{ eggId }]);
	});

	test("the odds are public and add up", async () => {
		const { body, status } = await get<PetOddsResponse>("/api/pets/odds");
		expect(status).toBe(200);
		const sum = body.rarities.reduce((all, row) => all + row.chancePct, 0);
		expect(sum).toBeCloseTo(100, 6);
	});
});

describe("a player's pets", () => {
	test("are listed, fed and named by their owner only", async () => {
		const pet = await givePet(asPlayer(owner), { food: 10 });
		await giveItem(
			owner,
			PET_FOOD_ITEM_TYPE,
			"Bread",
			petFoodFunction("bread")
		);
		expect((await get("/api/pets")).status).toBe(401);
		const list = await get<PetsResponse>("/api/pets", owner);
		expect(list.body.pets.map((row) => row.id)).toContain(pet.id);
		expect(list.body.foods).toMatchObject([{ count: 1, key: "bread" }]);

		const feed = `/api/pets/${pet.id}/feed`;
		const meal = { food: "bread" };
		const theirs = await send("POST", feed, meal, { user: other });
		expect(theirs.code).toBe("ITEM_NOT_FOUND");
		const fed = await send<FeedPetResponse>("POST", feed, meal, {
			user: owner,
		});
		expect(fed.body).toMatchObject({
			favourite: false,
			left: 0,
			pet: { food: 30, hunger: "hungry" },
		});

		const path = `/api/pets/${pet.id}/name`;
		const named = await send<RenamePetResponse>(
			"PUT",
			path,
			{ name: "Rex" },
			{ user: owner }
		);
		expect(named.body.pet.name).toBe("Rex");
		const bad = await send("PUT", path, { name: "kys" }, { user: owner });
		expect(bad.code).toBe("NAME_NOT_ALLOWED");
		const foreign = await send("PUT", path, { name: "Me" }, { user: other });
		expect(foreign.code).toBe("ITEM_NOT_FOUND");
	});
});

describe("PUT /api/pets/:id/title", () => {
	test("puts a title on, takes it off, and refuses what is not theirs", async () => {
		const pet = await givePet(asPlayer(owner), { xp: 0 });
		const id = await giveItem(
			owner,
			PET_TITLE_ITEM_TYPE,
			"Pet Title: Bites Spies",
			"FF4040"
		);
		const path = `/api/pets/${pet.id}/title`;
		const none = { earned: null, id: null };
		expect((await send("PUT", path, { ...none, id })).status).toBe(401);
		const theirs = await send("PUT", path, { ...none, id }, { user: other });
		expect(theirs.code).toBe("ITEM_NOT_FOUND");

		const on = await send<SetPetTitleResponse>(
			"PUT",
			path,
			{ ...none, id },
			{ user: owner }
		);
		expect(on.body.pet.title).toEqual({
			colour: "FF4040",
			earned: null,
			id,
			text: "Bites Spies",
			unusual: null,
		});
		const shown = await get<PublicPetResponse>(`/api/pets/${pet.id}`);
		expect(shown.body.pet.title?.text).toBe("Bites Spies");
		const list = await get<PetsResponse>("/api/pets", owner);
		expect(list.body.titles).toMatchObject([{ id, onPet: pet.id }]);

		const young = await send(
			"PUT",
			path,
			{ ...none, earned: "level-10" },
			{ user: owner }
		);
		expect(young.code).toBe("TITLE_NOT_EARNED");
		const both = { earned: "level-10", id };
		expect((await send("PUT", path, both, { user: owner })).status).toBe(400);
		const off = await send<SetPetTitleResponse>("PUT", path, none, {
			user: owner,
		});
		expect(off.body.pet.title).toBeNull();
	});
});

describe("a meal sent twice", () => {
	const setup = async (name: string) => {
		const user = await makeUser(name);
		const pet = await givePet(asPlayer(user), { food: 10 });
		const bread = (copy: string) =>
			giveItem(
				user,
				PET_FOOD_ITEM_TYPE,
				`${name} ${copy} Bread`,
				petFoodFunction("bread")
			);
		await bread("First");
		await bread("Second");
		const feed = (key?: string) =>
			send<FeedPetResponse>(
				"POST",
				`/api/pets/${pet.id}/feed`,
				{ food: "bread" },
				{ key, user }
			);
		const now = async () => {
			const { body } = await get<PetsResponse>("/api/pets", user);
			return {
				food: body.pets.find((row) => row.id === pet.id)?.food,
				left: body.foods.reduce((all, { count }) => all + count, 0),
			};
		};
		return { feed, now };
	};

	test("with the same key costs one food and gives the same answer", async () => {
		const { feed, now } = await setup("Retry Eater");
		const key = randomUUID();
		const first = await feed(key);
		const again = await feed(key);
		expect(first.status).toBe(200);
		expect(first.body).toMatchObject({ left: 1, pet: { food: 30 } });
		expect(again.status).toBe(200);
		expect(again.body).toEqual(first.body);
		expect(await now()).toEqual({ food: 30, left: 1 });
		// Another key is another meal.
		expect((await feed()).body).toMatchObject({ left: 0, pet: { food: 50 } });
	});

	test("at the same moment with the same key costs one food", async () => {
		const { feed, now } = await setup("Double Clicker");
		const key = randomUUID();
		const answers = await Promise.all([feed(key), feed(key)]);
		expect(answers.map(({ status }) => status)).toContain(200);
		expect(await now()).toEqual({ food: 30, left: 1 });
	});
});

describe("the look of the pet", () => {
	const SCOUT = 46;
	const YETI = 55;
	const looks = async (user: User) =>
		(await get<PetLooksResponse>("/api/pets/look", user)).body;
	const pick = (user: User, look: unknown) =>
		send<SetPetLookResponse>("PUT", "/api/pets/look", { look }, { user });

	test("is a free skin for everyone and a Titan+ skin only with Titan+", async () => {
		expect((await get("/api/pets/look")).status).toBe(401);
		const user = await makeUser("Pet Stylist");
		const first = await looks(user);
		expect(first.look).toBeNull();
		for (const { owned, plus } of first.options) {
			expect(owned).toBe(!plus);
		}
		expect(first.options.find(({ id }) => id === SCOUT)).toEqual({
			id: SCOUT,
			name: "Scout",
			owned: true,
			picture: "art/pets/items/scout.webp",
			plus: false,
		});

		expect((await pick(user, SCOUT)).body).toEqual({ look: SCOUT });
		expect((await looks(user)).look).toBe(SCOUT);

		const locked = await pick(user, YETI);
		expect(locked.status).toBe(403);
		expect(locked.code).toBe("PLUS_REQUIRED");
		// A Seal is a pet, not a player skin.
		expect((await pick(user, 1)).code).toBe("INVALID_LOOK");
		expect((await looks(user)).look).toBe(SCOUT);

		await ProfileModel.updateOne(
			{ steamId: user.steamId },
			{ $set: { plusUntil: new Date(Date.now() + 60_000) } }
		);
		expect((await pick(user, YETI)).body).toEqual({ look: YETI });
		const member = await looks(user);
		expect(member.look).toBe(YETI);
		expect(member.options.every(({ owned }) => owned)).toBe(true);

		expect((await pick(user, null)).body).toEqual({ look: null });
		expect((await looks(user)).look).toBeNull();
	});
});

describe("GET /api/pets/book/:user", () => {
	test('is open to everyone, by SteamID, and to yourself as "me"', async () => {
		const user = await makeUser("Book Keeper");
		await givePet(asPlayer(user));
		const theirs = await get<PetBookResponse>(`/api/pets/book/${user.steamId}`);
		expect(theirs.status).toBe(200);
		expect(theirs.body.owner).toMatchObject({
			isOwner: false,
			name: user.name,
			steamId: user.steamId,
		});
		expect(theirs.body.species.filter(({ found }) => found)).toEqual([
			{ found: true, id: 1, name: "Seal", now: 1 },
		]);
		const own = await get<PetBookResponse>("/api/pets/book/me", user);
		expect(own.body.owner.isOwner).toBe(true);
		expect(own.body.species).toEqual(theirs.body.species);
	});

	test("answers 404 for nobody and 403 for a private inventory", async () => {
		interface Refusal {
			error?: { code?: string };
		}
		const none = await get<Refusal>("/api/pets/book/76561190000000001");
		expect(none.status).toBe(404);

		const user = await makeUser("Closed Book");
		await ProfileModel.updateOne(
			{ steamId: user.steamId },
			{ $set: { "settings.privateInventory": true } }
		);
		const path = `/api/pets/book/${user.steamId}`;
		const theirs = await get<Refusal>(path, other);
		expect(theirs.status).toBe(403);
		expect(theirs.body.error?.code).toBe("PRIVATE_INVENTORY");
		expect((await get(path, user)).status).toBe(200);
		expect((await get(path, staff)).status).toBe(200);
	});

	test("answers 403 for a private profile, not for its owner and staff", async () => {
		const user = await makeUser("Closed Profile");
		await ProfileModel.updateOne(
			{ steamId: user.steamId },
			{ $set: { "settings.privateProfile": true } }
		);
		const path = `/api/pets/book/${user.steamId}`;
		for (const viewer of [undefined, other]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
			const { body, status } = await get<{ error?: { code?: string } }>(
				path,
				viewer
			);
			expect(status).toBe(403);
			expect(body.error?.code).toBe("PRIVATE_PROFILE");
		}
		expect((await get(path, user)).status).toBe(200);
		expect((await get(path, staff)).status).toBe(200);
	});
});

describe("GET /api/pets/:id", () => {
	test("shows the pet and its owner, not its hunger or hidden genes", async () => {
		const { id } = await givePet(asPlayer(owner), { food: 10, name: "Rex" });
		const { body, status } = await get<PublicPetResponse>(`/api/pets/${id}`);
		expect(status).toBe(200);
		expect(body.owner).toMatchObject({
			name: owner.name,
			steamId: owner.steamId,
		});
		expect(body.pet).toMatchObject({ id, level: 10, name: "Rex" });
		for (const key of ["food", "genes", "hunger", "perksNow"]) {
			expect(body.pet).not.toHaveProperty(key);
		}
		expect(JSON.stringify(body)).not.toContain("hidden");
	});

	test("answers 404 for no pet and 403 for a private inventory", async () => {
		interface Refusal {
			error?: { code?: string };
		}
		const none = await get<Refusal>(
			`/api/pets/${String(new mongoose.Types.ObjectId())}`
		);
		expect(none.status).toBe(404);

		const { id } = await givePet(asPlayer(owner));
		const { userId } = asPlayer(owner);
		await ProfileModel.updateOne(
			{ userId },
			{ $set: { "settings.privateInventory": true } }
		);
		const theirs = await get<Refusal>(`/api/pets/${id}`, other);
		expect(theirs.status).toBe(403);
		expect(theirs.body.error?.code).toBe("PRIVATE_INVENTORY");
		expect((await get(`/api/pets/${id}`, owner)).status).toBe(200);
		expect((await get(`/api/pets/${id}`, staff)).status).toBe(200);
	});

	test("answers 403 for a private profile, not for its owner and staff", async () => {
		const user = await makeUser("Private Keeper");
		const { id } = await givePet(asPlayer(user));
		const path = `/api/pets/${id}`;
		expect((await get(path, other)).status).toBe(200);
		await ProfileModel.updateOne(
			{ steamId: user.steamId },
			{ $set: { "settings.privateProfile": true } }
		);
		const theirs = await get<{ error?: { code?: string } }>(path, other);
		expect(theirs.status).toBe(403);
		expect(theirs.body.error?.code).toBe("PRIVATE_PROFILE");
		expect((await get(path)).status).toBe(403);
		expect((await get(path, user)).status).toBe(200);
		expect((await get(path, staff)).status).toBe(200);
	});
});
