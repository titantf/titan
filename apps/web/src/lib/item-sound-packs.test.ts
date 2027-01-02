/// <reference types="bun" />

/**
 * Voice packs on the site play the files the game plays: every row of the
 * game's voice table (titan-effects/voice.sp) is in lib/item-sound-packs.ts,
 * line for line, and the sound routes serve those files and nothing else.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { publicEffectFunction } from "@hype/contracts/public-item-function";
import { SAY_SOUNDS } from "@hype/contracts/say-sounds";
import { stockSoundName } from "@hype/contracts/stock-sounds";

import { servableSound } from "@/app/item-sounds/serve";

import { isPackFile, voicePack } from "./item-sound-packs";
import { itemSound, itemSoundUrls } from "./item-sounds";

const VOICE_SP = join(
	import.meta.dir,
	"../../../../game/tf/addons/sourcemod/scripting/titan-effects/voice.sp"
);
const FOLDER_OF: Record<string, number> = { battle: 6, death: 15, medic: 7 };
const TYPE_OF: Record<string, string> = {
	battle: "Battle Call",
	death: "Death Cry",
	medic: "Medic Cry",
};
const ROW = /^\s*"(\w+)\|(\w+)\|(\d)\|([^|"]+)\|(\d+)",?\s*$/;
const PREFIX = "Titan2.1/Content/Items/";

const lineFile = (format: string, line: number) =>
	format
		.replace("%02i", String(line).padStart(2, "0"))
		.replace("%i", String(line));

describe("voice packs", () => {
	const rows = readFileSync(VOICE_SP, "utf8")
		.split("\n")
		.map((line) => ROW.exec(line))
		.filter((m): m is RegExpExecArray => m !== null);

	test("the game's table was read", () => {
		expect(rows.length).toBeGreaterThan(100);
	});

	test("the site plays the files the game plays, and no others", () => {
		const played = new Map<string, Set<string>>();
		for (const [, category, fn, cls, format, lines] of rows) {
			const folder = FOLDER_OF[category ?? ""];
			expect(folder).toBeDefined();
			// TF2's own files (Bonus Ducks) have a copy each (#7062). The rest is a
			// pack, or a single "<function>.mp3".
			const ours = format?.startsWith(PREFIX);
			const path = ours
				? (format ?? "").slice(PREFIX.length).split("/").slice(1).join("/")
				: (format ?? "");
			const item = `${TYPE_OF[category ?? ""]}|${fn}`;
			const files = played.get(item) ?? new Set<string>();
			played.set(item, files);
			for (let line = 1; line <= Number(lines); line += 1) {
				// The Sniper's 2nd death cry never plays (Voice_SkipsSecond).
				if (category === "death" && cls === "2" && line === 2) {
					continue;
				}
				const file = lineFile(path, line);
				files.add(
					ours
						? `/item-sounds/${folder}/${file}`
						: `/tf2-sounds/${stockSoundName(file)}.mp3`
				);
			}
		}
		for (const [item, files] of played) {
			const [type, fn] = item.split("|");
			const sound = itemSound(type, fn);
			expect(new Set(sound ? itemSoundUrls(sound) : [])).toEqual(files);
		}
	});

	test("packs are grouped per class in the class menu order", () => {
		const pack = voicePack(7, "750");
		expect(pack?.map((g) => g.label)).toEqual([
			"Scout",
			"Soldier",
			"Pyro",
			"Demoman",
			"Heavy",
			"Engineer",
			"Medic",
			"Sniper",
			"Spy",
		]);
		expect(pack?.[0]?.files).toEqual([
			"750/scout01.wav",
			"750/scout02.wav",
			"750/scout03.wav",
		]);
		expect(voicePack(6, "2085")?.[0]?.files.at(-1)).toBe("2085/trager11.mp3");
		expect(voicePack(6, "748")).toBe(null);
	});

	test("an item of a pack plays its lines", () => {
		const sound = itemSound("Medic Cry", "750");
		expect(sound?.url).toBe("/item-sounds/7/750/scout01.wav");
		expect(sound?.clips?.length).toBe(9);
		expect(itemSoundUrls(sound ?? (null as never))).toHaveLength(23);
		expect(itemSound("Medic Cry", "101")?.clips?.[0]).toEqual({
			label: "Lines",
			urls: ["/item-sounds/7/101_1.mp3", "/item-sounds/7/101_2.mp3"],
		});
		const plain = itemSound("Battle Call", "748");
		expect(plain?.clips).toBe(null);
		expect(itemSoundUrls(plain ?? (null as never))).toEqual([
			"/item-sounds/6/748.mp3",
		]);
	});
});

describe("stock sounds", () => {
	test("TF2's own upgrade station track plays from its copy (#1448)", () => {
		const fn = "tf_music_upgrade_machine";
		expect(itemSound("Upgrade Station Music", `${fn},60.43`)).toMatchObject({
			loopSeconds: 60.43,
			url: "/tf2-sounds/items-tf_music_upgrade_machine.mp3",
		});
		// A custom track of the same type still plays.
		expect(itemSound("Upgrade Station Music", "my_track,30")?.url).toBe(
			"/item-sounds/81/my_track.mp3"
		);
	});

	test("a say sound plays every one of its files (#1697)", () => {
		for (const { files, slug } of SAY_SOUNDS) {
			const sound = itemSound("Say Sound", slug);
			expect(sound ? itemSoundUrls(sound) : []).toEqual(
				files.map((file) => `/tf2-sounds/${stockSoundName(file)}.mp3`)
			);
			expect(publicEffectFunction({ function: slug, type: "Say Sound" })).toBe(
				slug
			);
		}
	});

	test("their tiles are told, so they play without a look-up (#1448)", () => {
		const view = (type: string, fn: string) =>
			publicEffectFunction({ function: fn, type });
		const track = "tf_music_upgrade_machine,60.43";
		expect(view("Upgrade Station Music", track)).toBe(track);
		expect(view("Battle Call", "82")).toBe("82");
		expect(view("Upgrade Station Music", "my_track,30")).toBeNull();
		expect(view("Battle Call", "748")).toBeNull();
	});
});

describe("sound routes", () => {
	test("serve item sounds and pack lines", () => {
		expect(servableSound("6", "748.mp3")).toEqual({
			folder: 6,
			path: "748.mp3",
		});
		expect(servableSound("7", "750/scout01.wav")).toEqual({
			folder: 7,
			path: "750/scout01.wav",
		});
		expect(isPackFile(7, "101_2.mp3")).toBe(true);
	});

	test("refuse anything else", () => {
		expect(servableSound("7", "750/scout09.wav")).toBe(null);
		expect(servableSound("7", "750/../../x.mp3")).toBe(null);
		expect(servableSound("6", "748.wav")).toBe(null);
		expect(servableSound("99", "748.mp3")).toBe(null);
		expect(servableSound("6a", "748.mp3")).toBe(null);
		expect(servableSound("6", "../748.mp3")).toBe(null);
		// A pack line only in its own folder.
		expect(servableSound("6", "750/scout01.wav")).toBe(null);
	});
});
