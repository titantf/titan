// Music items (#305, #932): the Christmas carols as Spawn and Dispenser Music,
// on sale only once its file is on FastDL, offered for download by the game
// and credited next to the files. The Upgrade Station Music (#1448) is a stock
// TF2 track: nothing to download, so it goes on sale without that check.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ITEM_FUNCTION_FORMATS } from "@hype/contracts/staff-item-kinds";
import { StoreItemModel } from "@hype/db";
import { shopCatalogFilter } from "../commerce/items";
import { RELEASED_CARDS } from "./card-series";
import { setupInventoryDatabase } from "./inventory.fixtures";
import { fastDlUrl, MEME_SOUND_ITEMS } from "./meme-sounds";
import {
	ensureMusicItems,
	JINGLE_BELLS_FUNCTION,
	MUSIC_ITEM_FIRST_ID,
	MUSIC_ITEMS,
	UPGRADE_MACHINE_FUNCTION,
} from "./music-items";
import { RELEASED_ITEMS } from "./released-items";

setupInventoryDatabase();

const ROOT = join(import.meta.dir, "..", "..", "..", "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const DIR = { "Dispenser Theme": 22, "Spawn Music": 78 } as const;
/** The items whose files players download (not the stock TF2 track). */
const CUSTOM = MUSIC_ITEMS.filter(
	(i) => i.function !== UPGRADE_MACHINE_FUNCTION
);
/** The items the FastDL tests use: one file each, without the carols of #932. */
const FIRST_ITEMS = MUSIC_ITEMS.filter((i) =>
	[JINGLE_BELLS_FUNCTION, UPGRADE_MACHINE_FUNCTION].includes(i.function)
);
const filePath = (item: (typeof MUSIC_ITEMS)[number]) => {
	const dir = DIR[item.type as keyof typeof DIR];
	const [name] = item.function.split(",");
	return `sound/Titan2.1/Content/Items/${dir}/${name}.mp3`;
};

/** A FastDL that has only `present` (folder/name without extension). */
const fakeFastDl =
	(present: string[], calls: string[] = []) =>
	(url: string) => {
		calls.push(url);
		const ok = present.some((name) => url.endsWith(`/${name}.mp3.bz2`));
		return Promise.resolve(new Response(null, { status: ok ? 200 : 404 }));
	};

describe("music items (#305)", () => {
	test("eight Spawn, one Dispenser and one Upgrade Station Music, each with its own id", () => {
		const ids = MUSIC_ITEMS.map((i) => i.legacyId);
		expect(new Set(ids).size).toBe(ids.length);
		expect(Math.min(...ids)).toBe(MUSIC_ITEM_FIRST_ID);
		const taken = new Set([
			...RELEASED_CARDS.map((c) => c.legacyId),
			...RELEASED_ITEMS.map((i) => i.legacyId),
			...MEME_SOUND_ITEMS.map((i) => i.legacyId),
		]);
		const music = ITEM_FUNCTION_FORMATS.soundSeconds as RegExp;
		for (const item of MUSIC_ITEMS) {
			expect(taken.has(item.legacyId)).toBe(false);
			expect(item.price).toBeGreaterThan(0);
			expect(music.test(item.function)).toBe(true);
		}
		const typeCount = (type: string) =>
			MUSIC_ITEMS.filter((i) => i.type === type).length;
		expect(typeCount("Spawn Music")).toBe(8);
		expect(typeCount("Dispenser Theme")).toBe(1);
		expect(typeCount("Upgrade Station Music")).toBe(1);
	});

	test("the FastDL file is the packed sound the game plays", () => {
		const urls = FIRST_ITEMS.filter((i) => CUSTOM.includes(i))
			.map((i) => fastDlUrl(i))
			.sort();
		const base = "https://zeus.titan.tf/tf/sound/Titan2.1/Content/Items";
		expect(urls).toEqual([
			`${base}/22/xmas_jingle_bells.mp3.bz2`,
			`${base}/78/xmas_jingle_bells.mp3.bz2`,
		]);
	});

	test("titan-effects offers every file and the credits name each one", () => {
		const voice = read(
			"game/tf/addons/sourcemod/scripting/titan-effects/voice.sp"
		);
		const credits = read("game/custom/christmas-music/CREDITS.md");
		for (const item of CUSTOM) {
			expect(voice).toContain(`"${filePath(item)}"`);
			expect(credits).toContain(filePath(item));
			expect(credits).toContain(item.name);
		}
	});

	test("the stock track plays from the game's own files, with no download", () => {
		const [name] = UPGRADE_MACHINE_FUNCTION.split(",");
		const effects = "game/tf/addons/sourcemod/scripting/titan-effects";
		expect(read(`${effects}/upgrademusic.sp`)).toContain(
			`#define UPGRADEMUSIC_STOCK "${name}"`
		);
		expect(read(`${effects}/voice.sp`)).not.toContain(name);
	});

	test("a Lost Tune with the shared record gets its own picture, a staff picture stays", async () => {
		const lostTune = { function: UPGRADE_MACHINE_FUNCTION };
		const imageAfter = async (image: string) => {
			await StoreItemModel.updateOne(lostTune, { $set: { image } });
			await ensureMusicItems(FIRST_ITEMS, fakeFastDl([]));
			return (await StoreItemModel.findOne(lostTune).lean())?.image;
		};
		await ensureMusicItems(FIRST_ITEMS, fakeFastDl([]));
		const own = "art/items/upgrade-music-lost-tune.webp";
		expect(await imageAfter("images/items/rem.png")).toBe(own);
		expect(await imageAfter("art/items/staff.webp")).toBe(
			"art/items/staff.webp"
		);
	});

	test("ensure adds the stock track at once, the others once their file is on FastDL", async () => {
		const calls: string[] = [];
		expect(await ensureMusicItems(FIRST_ITEMS, fakeFastDl([], calls))).toBe(1);
		expect(
			await StoreItemModel.countDocuments({
				...shopCatalogFilter,
				function: UPGRADE_MACHINE_FUNCTION,
				type: "Upgrade Station Music",
			})
		).toBe(1);
		expect(calls).toHaveLength(2);
		const spawn = fakeFastDl(["78/xmas_jingle_bells"]);
		expect(await ensureMusicItems(FIRST_ITEMS, spawn)).toBe(1);
		const added = await StoreItemModel.findOne({
			legacyId: MUSIC_ITEM_FIRST_ID,
		}).lean();
		expect(added?.type).toBe("Spawn Music");
		expect(
			await StoreItemModel.countDocuments({
				...shopCatalogFilter,
				legacyId: MUSIC_ITEM_FIRST_ID,
			})
		).toBe(1);
		const both = fakeFastDl(["78/xmas_jingle_bells", "22/xmas_jingle_bells"]);
		calls.length = 0;
		expect(await ensureMusicItems(FIRST_ITEMS, both)).toBe(1);
		expect(await ensureMusicItems(FIRST_ITEMS, fakeFastDl([], calls))).toBe(0);
		expect(calls).toHaveLength(0);
	});
});
