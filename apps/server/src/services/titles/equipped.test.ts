// The worn title (#945): only the item in the Title slot of the active
// preset counts, the player must still own a copy, an empty slot is None, and
// the in-memory copy for the site follows a change once it is forgotten.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { InventoryItemModel, LoadoutSlotModel, ProfileModel, StoreItemModel } =
	await import("@hype/db");
await import("../../services");
const { equipItem, setActivePreset, unequipSlot } = await import(
	"../inventory"
);
const {
	clearEquippedTitleCache,
	equippedTitleOf,
	equippedTitles,
	forgetEquippedTitle,
	loadEquippedTitleCache,
	toEquippedTitle,
	wornTitleOf,
} = await import("./equipped");
const { ensureGrant, ensureTitleDefinition } = await import("./grants");
const { makePlayer } = await import("./testing");

const ADMIN = { color: "#e7b53b", key: "role.admin", text: "Admin" };
const MOD = { color: "#3b9be7", key: "role.mod", text: "Mod" };
const TITLE_SLOT = 77;
const HEX = /^[0-9A-F]{6}$/;

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await clearTestDatabase();
	clearEquippedTitleCache();
});

afterAll(async () => {
	await clearTestDatabase();
});

/** A player holding the Admin title (not worn). */
async function admin() {
	await ensureTitleDefinition(ADMIN);
	const player = await makePlayer();
	await ensureGrant({
		key: ADMIN.key,
		silent: true,
		source: "test",
		userId: player.id,
	});
	const copy = await InventoryItemModel.findOne({
		userId: player.userId,
	}).lean();
	if (!copy) {
		throw new Error("the grant made no copy");
	}
	const owner = { steamId: player.steamId, userId: player.userId };
	return { copy, owner, player };
}

describe("equippedTitleOf", () => {
	test("a held title is not worn until it is put in the Title slot", async () => {
		const { copy, owner, player } = await admin();
		expect(await equippedTitleOf(player.id)).toBeNull();

		await equipItem(owner, String(copy._id), 0, TITLE_SLOT);
		expect(await equippedTitleOf(player.id)).toEqual({
			color: "E7B53B",
			gameColor: expect.stringMatching(HEX),
			inventoryId: String(copy._id),
			itemId: String(copy.itemId),
			key: ADMIN.key,
			name: "Admin",
		});

		// None: the slot is emptied.
		await unequipSlot(owner, 0, TITLE_SLOT);
		expect(await equippedTitleOf(player.id)).toBeNull();
	});

	test("of two copies the Unusual one is worn, with its effect (#1449)", async () => {
		const { copy, owner, player } = await admin();
		await equipItem(owner, String(copy._id), 0, TITLE_SLOT);
		const unusual = await InventoryItemModel.create({
			itemId: copy.itemId,
			steamId: owner.steamId,
			unusual: 13,
			userId: owner.userId,
		});
		expect(await equippedTitleOf(player.id)).toMatchObject({
			inventoryId: String(unusual._id),
			unusual: { id: 13, name: "Burning Flames" },
		});
	});

	test("only the active preset counts", async () => {
		const { copy, owner, player } = await admin();
		await equipItem(owner, String(copy._id), 1, TITLE_SLOT);
		expect(await equippedTitleOf(player.id)).toBeNull();
		await setActivePreset(owner, 1);
		expect((await equippedTitleOf(player.id))?.name).toBe("Admin");
	});

	test("a copy the player no longer owns, or an item that is not a title, shows nothing", async () => {
		const { copy, owner, player } = await admin();
		await equipItem(owner, String(copy._id), 0, TITLE_SLOT);
		await InventoryItemModel.deleteOne({ _id: copy._id });
		expect(await equippedTitleOf(player.id)).toBeNull();

		const other = await makePlayer();
		const hat = await StoreItemModel.create({
			legacyId: 9001,
			name: "Not a title",
			price: 0,
			type: "Hud Title",
		});
		await InventoryItemModel.create({
			itemId: hat._id,
			steamId: other.steamId,
			userId: other.userId,
		});
		// Written past the slot check, as old data could be.
		await LoadoutSlotModel.create({
			itemId: hat._id,
			preset: 0,
			slot: TITLE_SLOT,
			steamId: other.steamId,
			userId: other.userId,
		});
		expect(await equippedTitleOf(other.id)).toBeNull();
	});

	test("many players at once, each with their own title or none", async () => {
		const a = await admin();
		await ensureTitleDefinition(MOD);
		const b = await makePlayer();
		await ensureGrant({
			key: MOD.key,
			silent: true,
			source: "test",
			userId: b.id,
		});
		const bCopy = await InventoryItemModel.findOne({ userId: b.userId }).lean();
		const nobody = await makePlayer();
		await equipItem(a.owner, String(a.copy._id), 0, TITLE_SLOT);
		await equipItem(
			{ steamId: b.steamId, userId: b.userId },
			String(bCopy?._id),
			0,
			TITLE_SLOT
		);
		const worn = await equippedTitles([a.player.id, b.id, nobody.id]);
		expect(worn.get(a.player.id)?.name).toBe("Admin");
		expect(worn.get(b.id)?.name).toBe("Mod");
		expect(worn.has(nobody.id)).toBe(false);
	});
});

describe("worn title in memory", () => {
	test("is loaded once, kept for 30 seconds, and reloaded after a forget", async () => {
		const { copy, owner, player } = await admin();
		const now = new Date();
		await loadEquippedTitleCache(now);
		expect(wornTitleOf(player.id)).toBeNull();

		// A write that is not forgotten is not seen within the 30 seconds.
		await LoadoutSlotModel.create({
			itemId: copy.itemId,
			preset: 0,
			slot: TITLE_SLOT,
			steamId: player.steamId,
			userId: player.userId,
		});
		await loadEquippedTitleCache(now);
		expect(wornTitleOf(player.id)).toBeNull();

		forgetEquippedTitle(player.id);
		await loadEquippedTitleCache(now);
		expect(wornTitleOf(player.id)?.name).toBe("Admin");

		// The loadout services forget on their own.
		await unequipSlot(owner, 0, TITLE_SLOT);
		expect(wornTitleOf(player.id)).toBeNull();
		await loadEquippedTitleCache(now);
		expect(wornTitleOf(player.id)).toBeNull();

		await equipItem(owner, String(copy._id), 0, TITLE_SLOT);
		await loadEquippedTitleCache(now);
		expect(wornTitleOf(player.id)?.name).toBe("Admin");

		await ProfileModel.updateOne(
			{ userId: player.userId },
			{ $set: { "gameSettings.loadoutPreset": 2 } }
		);
		await loadEquippedTitleCache(new Date(now.getTime() + 31_000));
		expect(wornTitleOf(player.id)).toBeNull();
	});
});

describe("title gradients (#1343)", () => {
	const id = "64b000000000000000000001";
	test("the Titan+ title and a title of the day carry their preset", () => {
		expect(
			toEquippedTitle(
				{ _id: id as never, name: "Titan+", titleKey: "plus" },
				"c"
			).gradient
		).toStartWith("sweep 7 9EFFEF");
		expect(
			toEquippedTitle(
				{
					_id: id as never,
					name: "Secret Saxton",
					titleKey: "leaderboard.daily.gift-giver",
				},
				"c"
			).gradient
		).toBe("sweep 6 FF6F6F FFF1DC 7FE08A FFD27A");
	});

	test("a title's own spec in `function` counts; a solid colour has none", () => {
		const own = toEquippedTitle(
			{
				_id: id as never,
				function: "pulse 5 ff0000 0000ff",
				name: "Title: Duo",
			},
			"c"
		);
		expect(own.gradient).toBe("pulse 5 FF0000 0000FF");
		expect(own.name).toBe("Duo");
		const solid = toEquippedTitle(
			{ _id: id as never, function: "#E7B53B", name: "Title: Gold" },
			"c"
		);
		expect(solid.gradient).toBeUndefined();
		expect(solid.color).toBe("E7B53B");
	});
});
