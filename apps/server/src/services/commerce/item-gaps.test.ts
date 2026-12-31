// Items made without a picture or description get the one of their kind
// (#1078); uploaded pictures and written descriptions are kept.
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

const { StoreItemModel } = await import("@hype/db");
await import("../../services");
const { fillItemGaps, itemGapFix } = await import("./item-gaps");

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
});

describe("itemGapFix", () => {
	test("a medal gets its collection drawing", () => {
		expect(
			itemGapFix({
				description: "A medal.",
				image: "",
				medalKey: "donor-1",
				name: "Donor I",
				type: "Medal",
			})
		).toEqual({ image: "art/medals/donor-1.webp" });
	});

	test("a name tag gets the tag picture and says what it shows", () => {
		expect(
			itemGapFix({
				description: "",
				function: "ff0000",
				image: "",
				name: "*The Larper",
				type: "Name Tag",
			})
		).toEqual({
			description:
				'Shows "The Larper" next to your name in game chat and on the site.',
			image: "images/items/name_tag.png",
		});
	});

	test("painted art goes by name, also over the old ? picture", () => {
		expect(
			itemGapFix({
				description: "Kick yourself, literally.",
				image: "/assets/images/items/unknown.png",
				name: "Kick Yourself",
				type: "Consumable",
			})
		).toEqual({ image: "art/items/kick-yourself.webp" });
	});

	test("a Chemistry Set says what it takes and gives", () => {
		expect(
			itemGapFix({
				description: "",
				image: "images/items/consumables/reanimator.png",
				name: "Holy Chemistry Set: Reanimator",
				quality: "Holy",
				type: "Chemistry Set",
			})
		).toEqual({
			description:
				"Takes 200 copies of Reanimator and gives one Holy Reanimator back.",
		});
	});

	test("a Backbling with the shared package gets its own picture", () => {
		const lantern = {
			description: "Worn on your back.",
			function: "lantern",
			image: "art/tf2/store-package.webp",
			name: "Backbling: Lantern",
			type: "Backbling",
		};
		expect(itemGapFix(lantern)).toEqual({
			image: "art/items/backbling-lantern.webp",
		});
		const uploaded = "https://media.titan.tf/uploads/lantern.webp";
		expect(itemGapFix({ ...lantern, image: uploaded })).toBeNull();
		expect(itemGapFix({ ...lantern, type: "Display" })).toBeNull();
	});

	test("a music track with the shared picture gets its own (#5173)", () => {
		const track = {
			description: "Changes the sound clip of your taunt.",
			function: "1427",
			image: "images/items/taunt_effect_3.png",
			name: "Disco Fever: Stayin' Alive",
			type: "Taunt Reaction",
		};
		const own = { image: "art/items/taunt-music-stayin-alive.webp" };
		expect(itemGapFix(track)).toEqual(own);
		expect(
			itemGapFix({
				...track,
				name: `Holy Chemistry Set: ${track.name}`,
				type: "Chemistry Set",
			})
		).toEqual(own);
		const uploaded = "https://media.titan.tf/uploads/disco.webp";
		expect(itemGapFix({ ...track, image: uploaded })).toBeNull();
	});

	test("an uploaded picture and a written text are kept", () => {
		expect(
			itemGapFix({
				description: "By staff.",
				image: "https://media.titan.tf/uploads/tag.webp",
				name: "Jun",
				type: "Name Tag",
			})
		).toBeNull();
	});

	test("an item no rule covers is left alone", () => {
		const bubble = { image: "", name: "Hi", type: "Chat Bubble" };
		expect(itemGapFix(bubble)).toBeNull();
	});
});

describe("fillItemGaps", () => {
	test("fills the gaps once and leaves the rest alone", async () => {
		await StoreItemModel.collection.insertMany([
			{
				description: "A medal.",
				image: "",
				medalKey: "years-1",
				name: "1 Year with Titan",
				type: "Medal",
			},
			{ name: "Jun", type: "Name Tag" },
			{
				description: "Worn on your back.",
				function: "gargoyle",
				image: "art/tf2/store-package.webp",
				name: "Backbling: Gargoyle",
				price: 14_999,
				type: "Backbling",
			},
			{
				description: "Changes the sound clip of your taunt.",
				function: "143",
				image: "images/items/taunt_effect_3.png",
				name: "Explosion",
				price: 3999,
				type: "Taunt Reaction",
			},
			{
				description: "",
				image: "images/items/purpleorb.png",
				name: "Battle Pass XP",
				type: "Display",
			},
			{
				description: "By staff.",
				image: "images/items/hat.png",
				name: "Hat",
				type: "Miscellaneous",
			},
		]);
		expect(await fillItemGaps()).toEqual({ updated: 5 });
		const read = async (name: string) => {
			const item = await StoreItemModel.findOne({ name }).lean();
			return { description: item?.description, image: item?.image };
		};
		expect(await read("1 Year with Titan")).toEqual({
			description: "A medal.",
			image: "art/medals/years-1.webp",
		});
		expect(await read("Jun")).toEqual({
			description:
				'Shows "Jun" next to your name in game chat and on the site.',
			image: "images/items/name_tag.png",
		});
		expect(await read("Backbling: Gargoyle")).toEqual({
			description: "Worn on your back.",
			image: "art/items/backbling-gargoyle.webp",
		});
		expect(await read("Explosion")).toEqual({
			description: "Changes the sound clip of your taunt.",
			image: "art/items/taunt-music-explosion.webp",
		});
		expect(await read("Battle Pass XP")).toEqual({
			description: "Used to level up your battle pass.",
			image: "images/items/purpleorb.png",
		});
		expect(await read("Hat")).toEqual({
			description: "By staff.",
			image: "images/items/hat.png",
		});
		expect(await fillItemGaps()).toEqual({ updated: 0 });
	});
});
