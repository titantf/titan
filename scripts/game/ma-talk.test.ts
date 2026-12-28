// Machine Attacks talk timing (titantf/titan#715): titan-matalk, its files in
// game/custom/mvm/ma-talk and how setup.sh installs them. Source pins.
// The music tracks it plays from our own files (#1882).
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { readPulled } from "./gen-missions";
import { kvBlock, kvString, parseKeyValues } from "./keyvalues";

const GAME = join(import.meta.dir, "..", "..", "game");
const FOLDER = "custom/mvm/ma-talk";
const SECTION = /^\d+$/u;
const DELAY = /^\d+(?:\.\d+)?$/u;
// A sound started or stopped by an output: target, input, delay.
const SOUND_STEP = /^([^,]+),(PlaySound|StopSound),[^,]*,([\d.]+),/u;
const BLOB = /^[\da-f]{40}$/u;
const MAP_TRACK =
	/^ma_music_ep(?:9|14|15)\/ma_music_ep(?:9|14|15)[\d_]*\.wav$/u;
// "ma_music" in the name: the plugin knows our copy as a track.
const OWN_TRACK = /^titan\/ma_music_ep15\/ma_music_ep15_[\d_]+\.mp3$/u;
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");
const plugin = read("server/plugins/titan-matalk.sp");
const machineAttacks = read("server/rotations/mvm.txt")
	.split("\n")
	.map((line) => line.split("//")[0].trim())
	.filter((map) => map.startsWith("mvm_ma_"));
// A map out of play (missions-pulled.txt, #936, #1453) keeps its file for a
// fixed map: the list names its mission, mvm_<map>_<difficulty>_<mission>.
const pulled = [...readPulled(read("custom/mvm/missions-pulled.txt"))];
const isPulled = (map: string) =>
	pulled.some((name) => name === map || name.startsWith(`${map}_`));
const files = readdirSync(join(GAME, FOLDER)).filter((name) =>
	name.endsWith(".cfg")
);

describe("titan-matalk (#715)", () => {
	test("setup.sh builds it for MvM and installs the files with the subtitles", () => {
		const setup = read("server/setup.sh");
		expect(setup).toContain(
			"[[ $TITAN_GAMEMODES == mvm ]] && own+=(mvm_headshots translationhook titan-episodes titan-matalk titan-ma-balance)"
		);
		expect(setup).toContain(
			'"$SM/configs/maps_translation/"; . "$G/server/setup-ma-talk.sh"; }'
		);
	});

	test("setup-ma-talk.sh replaces the folder as a whole and accepts no file", () => {
		const install = read("server/setup-ma-talk.sh");
		expect(install).toContain('for f in "$G"/custom/mvm/ma-talk/*.cfg; do');
		expect(install).toContain("[[ -e $f ]] || continue");
		expect(install).toContain(
			'as_tf2 mv -T "$SM/configs/ma-talk.new" "$SM/configs/ma-talk"'
		);
	});

	test("the plugin edits the lump before entities spawn, behind its kill switch", () => {
		expect(plugin).toContain("public void OnMapInit(const char[] mapName)");
		expect(plugin).toContain('"configs/ma-talk/%s.cfg", mapName');
		expect(plugin).toContain('CreateConVar("titan_matalk_enabled", "1",');
		expect(plugin).toContain(
			'RegAdminCmd("sm_matalk_status", Command_Status, ADMFLAG_GENERIC,'
		);
		expect(plugin).toContain(
			'"titan-matalk: %s applied %d of %d talk timing edits (%d skipped: map changed)"'
		);
	});

	test("the boss health bars of episodes 11 and 14 check that the boss is there (#1579)", () => {
		const guard = (map: string, id: string) => {
			const root = parseKeyValues(read(`${FOLDER}/${map}.cfg`));
			const edits = kvBlock(root, "ma_talk");
			const sections = Object.keys(edits)
				.map((section) => kvBlock(edits, section))
				.filter((block) => kvString(block, "id") === id)
				.filter((block) => kvString(block, "key") === "OnHealthChanged");
			expect(sections).toHaveLength(1);
			return kvString(sections[0], "new");
		};
		expect(guard("mvm_ma_ep11_3_v5", "10823")).toBe(
			"scripthealth,RunScriptCode,if(caller&&caller.IsValid()&&caller.GetHealth()>0)healthshow1(),0,-1"
		);
		expect(guard("mvm_ma_ep11_3_v5", "10831")).toBe(
			"scripthealth,RunScriptCode,if(caller&&caller.IsValid()&&caller.GetHealth()>0)healthshow2(),0,-1"
		);
		expect(guard("mvm_ma_ep14_3_v5", "2426264")).toBe(
			"script,RunScriptCode,if(caller&&caller.IsValid()&&caller.GetHealth()>0)healthShow1(),0,-1"
		);
	});

	test("a sound that a list starts and later stops keeps its length (#4680)", () => {
		let pairs = 0;
		for (const file of files) {
			const root = parseKeyValues(read(`${FOLDER}/${file}`));
			const edits = kvBlock(root, "ma_talk");
			const starts = new Map<string, { now: number; old: number }>();
			const stops: { at: string; now: number; old: number }[] = [];
			for (const section of Object.keys(edits)) {
				const block = kvBlock(edits, section);
				const [, sound, input, old] =
					SOUND_STEP.exec(kvString(block, "old") ?? "") ?? [];
				const delay = kvString(block, "delay");
				if (sound === undefined || delay === undefined) {
					continue;
				}
				const at = `${file} ${kvString(block, "id")} ${kvString(block, "key")} ${sound}`;
				const times = { now: Number(delay), old: Number(old) };
				if (input === "PlaySound") {
					starts.set(at, times);
				} else {
					stops.push({ at, ...times });
				}
			}
			for (const stop of stops) {
				const start = starts.get(stop.at);
				if (start && stop.old > start.old) {
					pairs += 1;
					expect(stop.now - start.now, stop.at).toBeCloseTo(
						stop.old - start.old,
						1
					);
				}
			}
		}
		expect(pairs).toBeGreaterThanOrEqual(3);
	});

	test("the distorted music plays from our own files, which setup-ma-talk.sh installs (#1882)", () => {
		const music = read("server/plugins/titan-matalk/music.sp");
		expect(plugin).toContain('#include "titan-matalk/music.sp"');
		expect(plugin).toContain("Music_ReadMap(mapName);");
		expect(music).toContain('#define MUSIC_LIST "configs/ma-music.txt"');
		expect(read("server/setup-ma-talk.sh")).toContain(
			'. "$G/server/setup-ma-music.sh"'
		);
		expect(read("server/setup-ma-music.sh")).toContain(
			'"$SM/configs/ma-music.txt"'
		);
		const rows = read("server/ma-music-files.txt")
			.split("\n")
			.filter((line) => line !== "" && !line.startsWith("#"))
			.map((line) => line.split("\t"));
		expect(rows).toHaveLength(10);
		for (const row of rows) {
			expect(row).toHaveLength(5);
			const [map, sound, seconds, sha, own] = row;
			expect(machineAttacks.includes(map) || isPulled(map), map).toBe(true);
			expect(sound).toMatch(MAP_TRACK);
			expect(Number(seconds)).toBeGreaterThan(60);
			expect(sha).toMatch(BLOB);
			expect(own).toMatch(OWN_TRACK);
		}
	});

	test("every file is for a Machine Attacks map of the rotation, each edit complete", () => {
		for (const file of files) {
			const map = file.slice(0, -".cfg".length);
			expect(machineAttacks.includes(map) || isPulled(map), file).toBe(true);
			const root = parseKeyValues(read(`${FOLDER}/${file}`));
			expect(Object.keys(root)).toEqual(["ma_talk"]);
			const edits = kvBlock(root, "ma_talk");
			for (const section of Object.keys(edits)) {
				expect(section).toMatch(SECTION);
				expect(typeof edits[section]).toBe("object");
				const block = kvBlock(edits, section);
				for (const key of ["class", "key", "old"]) {
					expect(
						kvString(block, key),
						`${file} ${section} ${key}`
					).toBeTruthy();
				}
				const delay = kvString(block, "delay");
				const value = kvString(block, "new");
				expect(delay === undefined, `${file} ${section}`).not.toBe(
					value === undefined
				);
				if (delay !== undefined) {
					expect(delay).toMatch(DELAY);
				}
			}
		}
	});
});
