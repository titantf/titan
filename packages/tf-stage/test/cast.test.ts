import { describe, expect, test } from "bun:test";
import { Group } from "three";

import { type Actor, type ActorInput, createMark } from "../src/actor";
import { actorKey, buildCast, type CastInput } from "../src/cast";
import type { LoadedClip } from "../src/clips";
import type { BuiltMerc } from "../src/merc-build";
import {
	addMerc,
	placeMerc,
	removeMerc,
	setMercClip,
	setMercGaze,
} from "../src/scene-edit";
import {
	parseScene,
	SCENE_SCHEMA_VERSION,
	type SceneDoc,
} from "../src/scene-schema";

/** A stand-in for createActor that counts its builds: a group at his mark,
 * no model. */
function counter() {
	const built: string[] = [];
	const freed: string[] = [];
	const build = (wanted: ActorInput): Promise<Actor> => {
		const { merc } = wanted;
		if (merc.cls === "spy" && merc.clip === "broken") {
			return Promise.reject(new Error("no model"));
		}
		built.push(merc.id);
		const group = new Group();
		const mark = createMark(group, merc);
		return Promise.resolve({
			built: { foot: 0.3, height: 1.8 } as BuiltMerc,
			clip: { info: { name: merc.clip } } as LoadedClip,
			dispose: () => freed.push(merc.id),
			eyes: () => null,
			face: () => undefined,
			ground: () => undefined,
			group,
			headPoints: () => [],
			look: mark.look,
			get merc() {
				return mark.merc;
			},
			place: mark.place,
			update: () => undefined,
		});
	};
	// Only the seam is used: no merc here needs a model, a clip or a skin.
	const input = { build } as unknown as CastInput;
	return { built, freed, input };
}

function fiveMercs(): SceneDoc {
	let scene = parseScene({
		camera: { path: [{ preset: "wide", t: 0 }] },
		duration: 5,
		mercs: [{ clip: "idle", cls: "heavy", id: "heavy" }],
		schemaVersion: SCENE_SCHEMA_VERSION,
	});
	for (const cls of ["scout", "soldier", "pyro", "medic"] as const) {
		scene = addMerc(scene, { cls });
	}
	return scene;
}

describe("buildCast, incremental", () => {
	test("a sixth merc added to five builds only him", async () => {
		const { built, input } = counter();
		const five = fiveMercs();
		const first = await buildCast(input, five);
		expect(built).toHaveLength(5);
		const six = addMerc(five, { cls: "spy", team: "blu" });
		const next = await buildCast(input, six, first.cast);
		expect(built).toEqual([
			"heavy",
			"scout",
			"soldier",
			"pyro",
			"medic",
			"spy",
		]);
		expect(next.added).toEqual([next.cast.actors[5] as Actor]);
		expect(next.dropped).toEqual([]);
		for (const [i, actor] of first.cast.actors.entries()) {
			expect(next.cast.actors[i]).toBe(actor);
		}
	});

	test("a merc moved or turned keeps his actor and takes his new mark", async () => {
		const { built, input } = counter();
		const five = fiveMercs();
		const first = await buildCast(input, five);
		const moved = placeMerc(five, "pyro", {
			facing: 1.2,
			position: [3, 0, -2],
		});
		const next = await buildCast(input, moved, first.cast);
		expect(built).toHaveLength(5);
		const pyro = next.cast.actors.find((actor) => actor.merc.id === "pyro");
		expect(pyro).toBe(first.cast.actors[3]);
		expect(pyro?.merc.position).toEqual([3, 0, -2]);
		expect(pyro?.group.position.toArray()).toEqual([3, 0, -2]);
		expect(pyro?.group.rotation.y).toBeCloseTo(1.2, 5);
	});

	test("a merc told where to look keeps his actor and looks there", async () => {
		const { built, input } = counter();
		const five = fiveMercs();
		const first = await buildCast(input, five);
		const looking = setMercGaze(five, "pyro", { at: "merc", id: "heavy" });
		const next = await buildCast(input, looking, first.cast);
		expect(built).toHaveLength(5);
		const pyro = next.cast.actors.find((actor) => actor.merc.id === "pyro");
		expect(pyro).toBe(first.cast.actors[3]);
		expect(pyro?.merc.gaze).toEqual({ at: "merc", id: "heavy" });
		const back = await buildCast(
			input,
			setMercGaze(looking, "pyro", null),
			next.cast
		);
		expect(built).toHaveLength(5);
		expect(back.cast.actors[3]?.merc.gaze).toBeNull();
	});

	test("a changed clip builds him again and hands back the old one", async () => {
		const { built, input } = counter();
		const five = fiveMercs();
		const first = await buildCast(input, five);
		const next = await buildCast(
			input,
			setMercClip(five, "medic", "taunt01"),
			first.cast
		);
		expect(built).toEqual([
			"heavy",
			"scout",
			"soldier",
			"pyro",
			"medic",
			"medic",
		]);
		expect(next.dropped).toEqual([first.cast.actors[4] as Actor]);
		expect(next.added).toHaveLength(1);
	});

	test("a merc taken away is handed back to be freed, nobody built", async () => {
		const { built, input } = counter();
		const five = fiveMercs();
		const first = await buildCast(input, five);
		const next = await buildCast(input, removeMerc(five, "scout"), first.cast);
		expect(built).toHaveLength(5);
		expect(next.dropped).toEqual([first.cast.actors[1] as Actor]);
		expect(next.cast.actors.map((actor) => actor.merc.id)).toEqual([
			"heavy",
			"soldier",
			"pyro",
			"medic",
		]);
	});

	test("a merc who cannot be built is a problem; no merc at all throws", async () => {
		const { freed, input } = counter();
		const five = fiveMercs();
		const withBroken = addMerc(five, { clip: "broken", cls: "spy" });
		const { cast } = await buildCast(input, withBroken);
		expect(cast.actors).toHaveLength(5);
		expect(cast.problems.join()).toContain("spy: could not be built");
		const lone = parseScene({
			...five,
			mercs: [{ clip: "broken", cls: "spy", id: "spy" }],
		});
		await expect(buildCast(input, lone)).rejects.toThrow(
			"No merc could be built"
		);
		expect(freed).toEqual([]);
	});
});

describe("actorKey", () => {
	const soldier = (item: Record<string, unknown>) => {
		const [merc] = parseScene({
			camera: { path: [{ preset: "wide", t: 0 }] },
			duration: 5,
			mercs: [{ clip: "idle", cls: "soldier", id: "one", loadout: [item] }],
			schemaVersion: SCENE_SCHEMA_VERSION,
		}).mercs;
		if (!merc) {
			throw new Error("no merc");
		}
		return merc;
	};
	const rocket = { defindex: 205, slot: "primary" };

	test("another weapon, skin or paint is another actor", () => {
		const keys = [
			rocket,
			{ ...rocket, defindex: 228 },
			{ ...rocket, skin: 1 },
			{ ...rocket, paint: 8_208_497 },
		].map((item) => actorKey(soldier(item)));
		expect(new Set(keys).size).toBe(keys.length);
	});

	test("the same merc on another mark is the same actor", () => {
		const merc = soldier(rocket);
		expect(actorKey({ ...merc, facing: 2, position: [4, 0, 1] })).toBe(
			actorKey(merc)
		);
	});
});
