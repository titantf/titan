// The Item Designer's kinds registry and the `function` string of every
// kind. (The WAV bytes: ./wav.test.ts. Name tags and the text kinds:
// ./workshop-text.test.ts.)
import { describe, expect, test } from "bun:test";

import { parseEffectFunction } from "./item-effect-functions";
import { wavByteLength } from "./wav";
import {
	AUDIO_UPLOAD_BODY_LIMIT,
	AUDIO_UPLOAD_MAX_BYTES,
	DESIGNER_KINDS,
	designerKind,
	designerKindForItemType,
	designFunction,
	gameSoundFile,
	isSoundKind,
	isTextKind,
	outputSampleRate,
	SOUND_MAX_SECONDS,
	SOUND_TOLERANCE_MS,
	soundFunctionName,
} from "./workshop-designer";

/** A sound file name the game accepts. */
const SAFE_SOUND_NAME = /^ws_[a-z0-9_]{1,61}$/u;

describe("the kinds registry", () => {
	test("ids and workshop item types are unique; the names are exact", () => {
		expect(new Set(DESIGNER_KINDS.map((k) => k.id)).size).toBe(
			DESIGNER_KINDS.length
		);
		expect(DESIGNER_KINDS.map((k) => k.itemType).sort()).toEqual(
			[
				"Battle Call",
				"Chat Dye",
				"Dead Tag",
				"Death Card",
				"Death Cry",
				"Dispenser Theme",
				"Hud Title",
				"Join Message",
				"Join Team Message",
				"Leave Message",
				"Medic Cry",
				"Name Dye",
				"Name Tag",
				"Prefix Divider",
				"REM",
				"Spectator Tag",
				"Taunt Reaction",
				"Ubercharge Reaction",
			].sort()
		);
		expect(designerKindForItemType("Hud Title")?.id).toBe("hud-title");
		expect(designerKindForItemType("Others")).toBeNull();
	});

	test("every sound kind has its limits and a slot; text kinds have a rule", () => {
		const sounds = DESIGNER_KINDS.filter(isSoundKind);
		expect(sounds.map((k) => [k.id, k.maxSeconds, k.slot])).toEqual([
			["battle-call", 5, 6],
			["death-cry", 4, 15],
			["medic-cry", 3, 7],
			["taunt-reaction", 6, 8],
			["ubercharge-reaction", 10, 9],
			["rem", 20, 24],
			["dispenser-theme", 30, 22],
		]);
		for (const kind of sounds) {
			expect(kind.limitReason).toBeTruthy();
			expect(kind.minSeconds).toBeGreaterThan(0);
		}
		// The game's text item types, in its order, on its loadout slots.
		const texts = DESIGNER_KINDS.filter(isTextKind);
		expect(texts.map((k) => [k.itemType, k.text?.maxLength, k.slot])).toEqual([
			["Prefix Divider", 3, 61],
			["Hud Title", 24, 62],
			["Join Message", 64, 63],
			["Join Team Message", 64, 64],
			["Leave Message", 64, 65],
			["Death Card", 80, 66],
			["Spectator Tag", 10, 67],
			["Dead Tag", 10, 68],
		]);
	});

	test("the longest clip fits the upload cap at its sample rate", () => {
		expect(SOUND_MAX_SECONDS).toBe(30);
		expect(outputSampleRate(10)).toBe(44_100);
		expect(outputSampleRate(10.01)).toBe(22_050);
		for (const kind of DESIGNER_KINDS.filter(isSoundKind)) {
			const seconds = (kind.maxSeconds ?? 0) + SOUND_TOLERANCE_MS / 1000;
			const samples = Math.ceil(
				seconds * outputSampleRate(kind.maxSeconds ?? 0)
			);
			expect(wavByteLength(samples)).toBeLessThanOrEqual(
				AUDIO_UPLOAD_MAX_BYTES
			);
		}
		expect(AUDIO_UPLOAD_BODY_LIMIT).toBeGreaterThan(AUDIO_UPLOAD_MAX_BYTES);
		expect(AUDIO_UPLOAD_BODY_LIMIT).toBeLessThan(2 * 1024 * 1024);
	});
});

describe("designFunction: one format per kind", () => {
	test("colours", () => {
		expect(designFunction(designerKind("name-tag"), { color: "ff0000" })).toBe(
			"ff0000"
		);
		expect(designFunction(designerKind("chat-dye"), { color: "00ff00" })).toBe(
			"00ff00"
		);
		// RED first: the order the game reads.
		expect(
			designFunction(designerKind("name-dye"), {
				dyeBlu: "5885a2",
				dyeRed: "b8383b",
			})
		).toBe("b8383b,5885a2");
	});

	test("the eight text kinds: the game's #RRGGBB|<text>", () => {
		const cases: [Parameters<typeof designerKind>[0], string][] = [
			["prefix-divider", "»"],
			["prefix-divider", "|"],
			["hud-title", "Rocket Man"],
			["join-message", "{name} is here"],
			["leave-message", "{name} is gone"],
			["join-team-message", "{name} joins {team}"],
			["death-card", "Nice shot."],
			["spectator-tag", "GHOST"],
			["dead-tag", "RIP"],
		];
		for (const [id, text] of cases) {
			const kind = designerKind(id);
			const fn = designFunction(kind, { color: "ffd700", text });
			expect(fn).toBe(`#FFD700|${text}`);
			// The game reads it back as the same colour and text.
			expect(kind.text && parseEffectFunction(kind.text, fn)).toEqual({
				ok: true,
				value: { color: "#FFD700", text },
			});
		}
	});

	test("sounds, and the loop seconds of a Dispenser Theme", () => {
		const name = soundFunctionName(
			"Victory Fanfare!",
			"65f0aa11bb22cc33dd44ee55"
		);
		expect(name).toBe("ws_victory_fanfare_44ee55");
		expect(designFunction(designerKind("rem"), { soundName: name })).toBe(name);
		expect(
			designFunction(designerKind("dispenser-theme"), {
				durationMs: 12_480,
				soundName: name,
			})
		).toBe(`${name},12.48`);
		expect(designFunction(designerKind("battle-call"), {})).toBe("");
		expect(gameSoundFile(designerKind("rem"), name)).toEqual({
			fileName: `${name}.mp3`,
			folder: "Titan2.1/Content/Items/24/",
		});
	});

	test("a sound's name is safe for the game, whatever the item is called", () => {
		for (const itemName of [
			"1425",
			"../../etc/passwd",
			"Crème Brûlée 🎵",
			"   ",
			"x".repeat(300),
			"名前",
		]) {
			const name = soundFunctionName(itemName, "65f0aa11bb22cc33dd44ee55");
			expect(name).toMatch(SAFE_SOUND_NAME);
			expect(name.length).toBeLessThanOrEqual(64);
			// Never a number: the taunt code reads 1425 to 1427 as the disco items.
			expect(Number.parseInt(name, 10)).toBeNaN();
		}
		expect(soundFunctionName("Crème Brûlée", "abcdef")).toBe(
			"ws_creme_brulee_abcdef"
		);
	});
});
