/// <reference types="bun" />
// Every sound item has something to play on the site (#7062). A new sound type,
// or a new row in a list of sounds, without a file to play fails here.
import { describe, expect, test } from "bun:test";
import { ITEM_KINDS, SOUND_ITEM_TYPES } from "@hype/contracts/staff-item-kinds";
import {
	STOCK_SOUND_NAMES,
	stockSoundFiles,
	stockSoundFunction,
	stockSoundName,
} from "@hype/contracts/stock-sounds";

import { servableSound } from "@/app/item-sounds/serve";

import { isSoundItemType, itemSound, itemSoundUrls } from "./item-sounds";
import { TF2_SOUNDS, tf2SoundSource } from "./tf2-sounds";

const SLUGS = /^\^\(\?:([a-z0-9_|]+)\)\$$/;
const ITEM_SOUND_URL = /^\/item-sounds\/(\d+)\/(.+)$/;
const TF2_SOUND_URL = /^\/tf2-sounds\/(.+)$/;

/** Whether one of the two sound routes knows the address. */
function served(url: string): boolean {
	const ours = ITEM_SOUND_URL.exec(url);
	if (ours) {
		return servableSound(ours[1] ?? "", ours[2] ?? "") !== null;
	}
	return tf2SoundSource(TF2_SOUND_URL.exec(url)?.[1] ?? "") !== null;
}

const silent = (type: string, fn: string): boolean => {
	const sound = itemSound(type, fn);
	const urls = sound ? itemSoundUrls(sound) : [];
	return urls.length === 0 || !urls.every(served);
};

describe("every sound item has something to play", () => {
	const kinds = ITEM_KINDS.filter(({ group }) => group === "sound");

	test("the site knows every type that plays a sound", () => {
		expect(kinds.length).toBeGreaterThan(15);
		expect(SOUND_ITEM_TYPES.size).toBeGreaterThanOrEqual(kinds.length);
		for (const type of SOUND_ITEM_TYPES) {
			expect(isSoundItemType(type)).toBe(true);
		}
		expect(isSoundItemType("Hat")).toBe(false);
	});

	test.each(
		kinds.flatMap(({ functionFormat, soundDir, types }) =>
			types.map((type) => ({ functionFormat, soundDir, type }))
		)
	)("$type", ({ functionFormat, soundDir, type }) => {
		// A type with a list of its own plays each row of it. Any other type has
		// a folder on FastDL, where any file name can be.
		const slugs = SLUGS.exec(functionFormat?.source ?? "")?.[1]?.split("|");
		if (soundDir === undefined) {
			expect(slugs?.length ?? 0).toBeGreaterThan(0);
		}
		const names = slugs ?? ["a_sound"];
		expect(names.filter((name) => silent(type, name))).toEqual([]);
	});
});

describe("TF2's own sounds", () => {
	test("each copy has a file on FastDL", () => {
		expect(STOCK_SOUND_NAMES.size).toBe(108);
		for (const name of STOCK_SOUND_NAMES) {
			expect(tf2SoundSource(`${name}.mp3`)).toBe(
				`https://zeus.titan.tf/tf/resource/hype-web/sounds/game/${name}.mp3`
			);
		}
	});

	test("no copy has the name of a sound of the site's games", () => {
		const games: readonly string[] = TF2_SOUNDS;
		expect(games.filter((name) => STOCK_SOUND_NAMES.has(name))).toEqual([]);
	});

	test("a file with several lines plays all of them", () => {
		const ducks = itemSound("Battle Call", "82");
		expect(ducks?.clips?.[0]?.urls).toHaveLength(3);
		expect(itemSound("Say Sound", "horn")?.clips?.[0]?.urls).toHaveLength(5);
		expect(itemSound("Say Sound", "nope")).toEqual({
			clips: null,
			loopSeconds: null,
			name: "nope",
			url: "/tf2-sounds/vo-engineer_no01.mp3",
		});
	});

	test("an item is found by its type and its function", () => {
		expect(stockSoundName("passtime/crowd_cheer.wav")).toBe(
			"passtime-crowd_cheer"
		);
		expect(stockSoundFiles(" Taunt Reaction ", "143")).toEqual([
			"weapons/explode3.wav",
		]);
		expect(stockSoundFiles("Battle Call", "143")).toBeNull();
		expect(stockSoundFiles(null, null)).toBeNull();
		expect(itemSound("Entrance Theme", "no_such_theme")).toBeNull();
		expect(
			stockSoundFunction({ function: "conga", type: "Round Start Music" })
		).toBe("conga");
		expect(stockSoundFunction({ type: "Say Sound" })).toBeNull();
	});
});
