// HTTP checks of Paint Cans (#1357): painting an owned name tag or title on
// the site and in game, the "Paint Color: ..." line, painting over, removing
// the paint, and every refusal leaving the can and the item as they were.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/routes/inventory/paint.routes.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import {
	CUSTOM_PAINT_KEY,
	PAINT_CAN_TYPE,
	paintCanByKey,
	paintLine,
} from "@hype/contracts/item-paint";
import { NAME_TAG_SLOT } from "@hype/contracts/name-tags";
import { TITLE_SLOT_ID } from "@hype/contracts/player-titles";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const {
	InventoryItemModel,
	ItemHistoryModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { ENV } = await import("../../env.server");
const { auth } = await import("../../services");
const { createSimServer } = await import("../../services/game/testing/sim");
const { grantItems } = await import("../../services/inventory/items");
const { equipItem } = await import("../../services/inventory/loadout");
const { loadNameTags } = await import("../../services/inventory/name-tags");
const { equippedTitleOf } = await import("../../services/titles/equipped");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const PINK = "FF69B4";
const TAG_COLOUR = "e7b53b";

interface User {
	cookie: string;
	steamId: string;
	userId: string;
}

let n = 76_561_198_310_000_000n;

/** A signed-in player with a profile. */
async function makeUser(): Promise<User> {
	n += 1n;
	const steamId = String(n);
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `painter-${steamId.slice(-5)}`,
			role: "user",
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `Painter ${steamId.slice(-5)}`,
		steamId,
		userId: user.id,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		steamId,
		userId: user.id,
	};
}

/** One copy of a new store item in the player's inventory; its row id. */
async function give(
	user: User,
	item: { function: string; name: string; type: string }
): Promise<string> {
	const def = await StoreItemModel.create({
		...item,
		price: 0,
		quality: "Common",
	});
	const [id] = await grantItems(user, def._id, 1, undefined, {
		cause: { origin: "chest" },
	});
	return String(id);
}

const giveTag = (user: User) =>
	give(user, {
		function: TAG_COLOUR,
		name: "Name Tag: Sir",
		type: "Name Tag",
	});

const giveTitle = (user: User) =>
	give(user, {
		function: "4FE3D0",
		name: "The Unbreakable",
		type: "Player Title",
	});

const giveCan = (user: User, key: string) =>
	give(user, {
		function: key,
		name: `Paint Can: ${paintCanByKey(key)?.name ?? "Custom"}`,
		type: PAINT_CAN_TYPE,
	});

async function call(
	method: "DELETE" | "POST",
	user: User | null,
	itemId: string,
	{ body, key }: { body?: { canId: string; spec?: string }; key?: string } = {}
) {
	const res = await app.request(`/api/inventory/items/${itemId}/paint`, {
		body: body ? JSON.stringify(body) : undefined,
		headers: {
			"idempotency-key": key ?? randomUUID(),
			origin: ORIGIN,
			...(body ? { "content-type": "application/json" } : {}),
			...(user ? { cookie: user.cookie } : {}),
		},
		method,
	});
	const text = await res.text();
	return { json: text ? JSON.parse(text) : null, status: res.status };
}

const paintOf = async (id: string) =>
	(await InventoryItemModel.findById(id).lean())?.paint ?? null;

const owned = async (id: string) =>
	(await InventoryItemModel.exists({ _id: id })) !== null;

const frontTag = async (user: User) =>
	(await loadNameTags([{ userId: user.userId }])).get(user.userId)?.front ??
	null;

beforeAll(async () => {
	await mongoose.connection.asPromise();
}, 60_000);
beforeEach(async () => {
	await clearTestDatabase();
});
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("painting on the site", () => {
	test("a name tag takes the can's colour, reads its Paint Color line and gets its own colour back", async () => {
		const ann = await makeUser();
		const tag = await giveTag(ann);
		const can = await giveCan(ann, "pink-as-hell");
		const canSerial =
			(await InventoryItemModel.findById(can).lean())?.serial ?? 0;
		await equipItem(ann, tag, 0, NAME_TAG_SLOT.front);
		expect(await frontTag(ann)).toEqual({ color: TAG_COLOUR, text: "Sir" });

		const painted = await call("POST", ann, tag, { body: { canId: can } });
		expect(painted.status).toBe(200);
		expect(painted.json.message).toBe("Painted Pink as Hell.");
		expect(painted.json.item).toMatchObject({
			id: tag,
			paint: { key: "pink-as-hell", spec: PINK },
		});
		expect(paintLine(painted.json.item.paint)).toBe(
			"Paint Color: Pink as Hell"
		);
		expect(await frontTag(ann)).toEqual({
			color: PINK.toLowerCase(),
			text: "Sir",
		});

		// The can is spent, and its history says on what.
		expect(await owned(can)).toBe(false);
		expect(
			await ItemHistoryModel.findOne({
				event: "used",
				serial: canSerial,
			}).lean()
		).toMatchObject({ refId: tag, via: "applied" });

		const removed = await call("DELETE", ann, tag);
		expect(removed.status).toBe(200);
		expect(removed.json.item).toMatchObject({ id: tag, paint: null });
		expect(await paintOf(tag)).toBeNull();
		expect(await frontTag(ann)).toEqual({ color: TAG_COLOUR, text: "Sir" });
		// Removing the paint does not give the can back.
		expect(await owned(can)).toBe(false);

		const again = await call("DELETE", ann, tag);
		expect(again.status).toBe(409);
		expect(again.json.error.code).toBe("NOT_PAINTED");
	});

	test("a worn title is painted, painted over with a custom gradient, and restored", async () => {
		const ann = await makeUser();
		const title = await giveTitle(ann);
		const pink = await giveCan(ann, "pink-as-hell");
		const custom = await giveCan(ann, CUSTOM_PAINT_KEY);
		await equipItem(ann, title, 0, TITLE_SLOT_ID);

		expect(
			(await call("POST", ann, title, { body: { canId: pink } })).status
		).toBe(200);
		const solid = await equippedTitleOf(ann.userId);
		expect(solid).toMatchObject({ color: PINK, name: "The Unbreakable" });
		expect(solid?.gradient).toBeUndefined();

		const spec = "sweep 7 4FE3D0 B48CFF";
		const over = await call("POST", ann, title, {
			body: { canId: custom, spec },
		});
		expect(over.status).toBe(200);
		expect(over.json.item.paint).toMatchObject({ key: CUSTOM_PAINT_KEY, spec });
		expect(paintLine(over.json.item.paint)).toBe(
			"Paint Color: Custom gradient"
		);
		expect((await equippedTitleOf(ann.userId))?.gradient).toBe(spec);

		expect((await call("DELETE", ann, title)).status).toBe(200);
		const own = await equippedTitleOf(ann.userId);
		expect(own?.color).toBe("4FE3D0");
		expect(own?.gradient).toBeUndefined();
	});

	test("a request sent twice spends one can", async () => {
		const ann = await makeUser();
		const tag = await giveTag(ann);
		const can = await giveCan(ann, "pink-as-hell");
		const key = randomUUID();
		const first = await call("POST", ann, tag, { body: { canId: can }, key });
		const second = await call("POST", ann, tag, { body: { canId: can }, key });
		expect([first.status, second.status]).toEqual([200, 200]);
		expect(second.json).toEqual(first.json);
	});

	test("a refused paint spends and changes nothing", async () => {
		const ann = await makeUser();
		const bob = await makeUser();
		const tag = await giveTag(ann);
		const can = await giveCan(ann, "pink-as-hell");
		const custom = await giveCan(ann, CUSTOM_PAINT_KEY);
		const trail = await give(ann, {
			function: "",
			name: "Plain Trail",
			type: "Trail",
		});
		const bobsCan = await giveCan(bob, "pink-as-hell");

		const signedOut = await call("POST", null, tag, { body: { canId: can } });
		expect(signedOut.status).toBe(401);

		const notPaintable = await call("POST", ann, trail, {
			body: { canId: can },
		});
		expect(notPaintable.status).toBe(409);
		expect(notPaintable.json.error.code).toBe("NOT_PAINTABLE");

		const notACan = await call("POST", ann, tag, { body: { canId: trail } });
		expect(notACan.status).toBe(400);
		expect(notACan.json.error.code).toBe("NOT_A_PAINT_CAN");

		const noColour = await call("POST", ann, tag, { body: { canId: custom } });
		expect(noColour.status).toBe(400);
		expect(noColour.json.error.code).toBe("INVALID_PAINT");

		// Neither another player's can nor another player's name tag.
		const theirCan = await call("POST", ann, tag, { body: { canId: bobsCan } });
		expect(theirCan.status).toBe(404);
		const theirTag = await call("POST", bob, tag, { body: { canId: bobsCan } });
		expect(theirTag.status).toBe(404);

		expect(await paintOf(tag)).toBeNull();
		expect(await Promise.all([can, custom, trail, bobsCan].map(owned))).toEqual(
			[true, true, true, true]
		);
	});
});

describe("painting in game", () => {
	test("answers with the Paint Color line and spends the can", async () => {
		const ann = await makeUser();
		const tag = await giveTag(ann);
		const can = await giveCan(ann, "team-spirit");
		const spec = paintCanByKey("team-spirit")?.spec;
		const body = { canId: can, itemId: tag, steamId: ann.steamId };
		const sim = await createSimServer(app);

		// Only for a player who is on the server.
		expect((await sim.request("POST", "/paint", body)).status).toBe(403);
		expect(await owned(can)).toBe(true);

		sim.connect(ann.steamId);
		await sim.flush();
		const res = await sim.request("POST", "/paint", body);
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			itemId: tag,
			line: "Paint Color: Team Spirit",
			paint: "team-spirit",
			spec,
		});
		expect(await paintOf(tag)).toMatchObject({ key: "team-spirit", spec });
		expect(await owned(can)).toBe(false);
	});
});
