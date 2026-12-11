import { afterEach, describe, expect, test } from "bun:test";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import { createClipLibrary, holdsWeapon } from "../src/clips";

const { AnimationClip } = await import("three");

/** A loaded GLB with these clips, as the loader hands it over. */
function glb(...names: string[]): GLTF {
	return {
		animations: names.map((name) => new AnimationClip(name, 2, [])),
	} as unknown as GLTF;
}

const index = {
	class: "soldier",
	clips: [
		{
			category: "taunt",
			length: 11.7,
			loop: true,
			name: "kazotsky_kick",
			title: "Kazotsky Kick",
		},
	],
	fps: 30,
	v: 1,
};

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

/** Serves the clip index at `<base>/anims/soldier.json`, or nothing. */
function serveIndex(base: string, body: unknown) {
	globalThis.fetch = ((url: string) =>
		Promise.resolve(
			url === `${base}/anims/soldier.json` && body !== null
				? Response.json(body)
				: new Response("missing", { status: 404 })
		)) as typeof fetch;
}

describe("holdsWeapon", () => {
	test("taunt items, partner taunts and the loser idle put the weapon away", () => {
		for (const name of ["kazotsky_kick", "conga", "replay", "box_trot"]) {
			expect(holdsWeapon("spy", { name })).toBe(false);
		}
		expect(holdsWeapon("heavy", { name: "high_five_wait" })).toBe(false);
		expect(holdsWeapon("heavy", { name: "idle" })).toBe(false);
		expect(holdsWeapon("heavy", { name: "loser" })).toBe(false);
	});

	test("stances, weapon taunts and the winner keep one", () => {
		expect(holdsWeapon("scout", { name: "taunt02" })).toBe(true);
		expect(holdsWeapon("soldier", { name: "taunt06" })).toBe(true);
		expect(holdsWeapon("heavy", { name: "proud" })).toBe(true);
		expect(holdsWeapon("sniper", { name: "stand_melee" })).toBe(true);
	});
});

describe("createClipLibrary", () => {
	test("lists the extracted clips, then the class model's own", async () => {
		serveIndex("/a", index);
		const library = createClipLibrary(
			"/a",
			() => Promise.resolve(glb("kazotsky_kick")),
			() => Promise.resolve(glb("idle", "proud", "ref"))
		);
		const names = (await library.list("soldier")).map((info) => info.name);
		expect(names).toEqual(["kazotsky_kick", "idle", "proud"]);
	});

	test("plays an extracted clip from the class's clip file", async () => {
		serveIndex("/b", index);
		const loaded: string[] = [];
		const library = createClipLibrary(
			"/b",
			(url) => {
				loaded.push(url);
				return Promise.resolve(glb("kazotsky_kick"));
			},
			() => Promise.resolve(glb("idle"))
		);
		const clip = await library.clip("soldier", "kazotsky_kick");
		expect(clip?.clip.name).toBe("kazotsky_kick");
		expect(clip?.info).toMatchObject({ category: "taunt", loop: true });
		expect(loaded).toEqual(["/b/anims/soldier.glb"]);
	});

	test("without extracted clips the class model's own still play", async () => {
		serveIndex("/c", null);
		const library = createClipLibrary(
			"/c",
			() => Promise.reject(new Error("no clip file")),
			() => Promise.resolve(glb("idle", "proud"))
		);
		expect((await library.list("soldier")).map((info) => info.name)).toEqual([
			"idle",
			"proud",
		]);
		const proud = await library.clip("soldier", "proud");
		expect(proud?.info).toMatchObject({
			category: "pose",
			length: 2,
			title: "Proud",
		});
		expect(await library.clip("soldier", "kazotsky_kick")).toBeNull();
	});

	test("an index that is not the tool's is left out", async () => {
		serveIndex("/d", { ...index, v: 9 });
		const library = createClipLibrary(
			"/d",
			() => Promise.resolve(glb("kazotsky_kick")),
			() => Promise.resolve(glb("idle"))
		);
		expect((await library.list("soldier")).map((info) => info.name)).toEqual([
			"idle",
		]);
	});
});
