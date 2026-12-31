// The louder copies of quiet sound items (#2811): items move over only once
// FastDL has the copy, a staff edit stays, and the game offers each new file.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ITEM_FUNCTION_FORMATS } from "@hype/contracts/staff-item-kinds";
import { StoreItemModel } from "@hype/db";
import { makeItem, setupInventoryDatabase } from "./inventory.fixtures";
import { LOUDER_SOUNDS, moveToLouderSounds, SOUNDS_44K } from "./louder-sounds";

setupInventoryDatabase();

const ROOT = join(import.meta.dir, "..", "..", "..", "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** A FastDL that has only `present` (paths under Content/Items/). */
const fakeFastDl =
	(present: string[], calls: string[] = []) =>
	(url: string) => {
		calls.push(url);
		const ok = present.some((name) => url.endsWith(`/Items/${name}.mp3.bz2`));
		return Promise.resolve(new Response(null, { status: ok ? 200 : 404 }));
	};

const functionOf = async (id: unknown) =>
	(await StoreItemModel.findById(id).lean())?.function;

describe("louder copies of quiet sounds (#2811)", () => {
	test("the game offers each new file and the credits name it", () => {
		const voice = read(
			"game/tf/addons/sourcemod/scripting/titan-effects/voice.sp"
		);
		const credits = read("game/custom/louder-sounds/CREDITS.md");
		const format = ITEM_FUNCTION_FORMATS.sound as RegExp;
		for (const sound of LOUDER_SOUNDS) {
			const folder = sound.type === "Medic Cry" ? 7 : 6;
			const file = `sound/Titan2.1/Content/Items/${folder}/${sound.function}.mp3`;
			expect(format.test(sound.function)).toBe(true);
			expect(voice).toContain(`"${file}"`);
			expect(credits).toContain(file);
			// A file per class (g_VoiceTable) has no single louder copy.
			expect(voice).not.toContain(`|${sound.from}|`);
		}
	});

	test("the 44.1 kHz copies move the same way (#5037)", async () => {
		const voice = read(
			"game/tf/addons/sourcemod/scripting/titan-effects/voice.sp"
		);
		const credits = read("game/custom/sounds-44k/CREDITS.md");
		for (const sound of SOUNDS_44K) {
			const folder = sound.type === "Battle Call" ? 6 : 9;
			const file = `sound/Titan2.1/Content/Items/${folder}/${sound.function}.mp3`;
			expect(voice).toContain(`"${file}"`);
			expect(credits).toContain(file);
			expect(voice).not.toContain(`|${sound.from}|`);
		}
		const uber = await makeItem({
			function: "1418",
			type: "Ubercharge Reaction",
		});
		const death = await makeItem({ function: "1418", type: "Death Cry" });
		expect(await moveToLouderSounds(fakeFastDl([]))).toBe(0);
		expect(await moveToLouderSounds(fakeFastDl(["9/1418_44k"]))).toBe(1);
		expect(await functionOf(uber._id)).toBe("1418_44k");
		expect(await functionOf(death._id)).toBe("1418");
	});

	test("an item moves once its louder file is on FastDL, and only once", async () => {
		const quiet = await makeItem({ function: "747", type: "Battle Call" });
		const waiting = await makeItem({ function: "744", type: "Battle Call" });
		const medic = await makeItem({ function: "1406", type: "Medic Cry" });
		const edited = await makeItem({ function: "staff", type: "Battle Call" });
		// The same number in another folder is another sound.
		const death = await makeItem({ function: "747", type: "Death Cry" });

		expect(await moveToLouderSounds(fakeFastDl([]))).toBe(0);
		const failing = () => Promise.reject(new Error("offline"));
		expect(await moveToLouderSounds(failing)).toBe(0);
		expect(await functionOf(quiet._id)).toBe("747");

		const ready = ["6/747_loud", "7/1406_loud"];
		expect(await moveToLouderSounds(fakeFastDl(ready))).toBe(2);
		expect(await functionOf(quiet._id)).toBe("747_loud");
		expect(await functionOf(medic._id)).toBe("1406_loud");
		expect(await functionOf(waiting._id)).toBe("744");
		expect(await functionOf(edited._id)).toBe("staff");
		expect(await functionOf(death._id)).toBe("747");

		const calls: string[] = [];
		expect(await moveToLouderSounds(fakeFastDl(ready, calls))).toBe(0);
		expect(calls).toHaveLength(1);
	});
});
