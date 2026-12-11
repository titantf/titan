import { describe, expect, test } from "bun:test";

import { GAZE_PITCH, GAZE_YAW } from "../src/gaze";
import {
	addMerc,
	frontMarks,
	MARK_SPACING,
	nextMercId,
	normalizeFacing,
	placeMerc,
	removeMerc,
	setCameraPath,
	setMap,
	setMercClass,
	setMercClip,
	setMercGaze,
	setMercHeld,
	setMercLoadout,
	setMercPose,
	setMercTeam,
	setShot,
	zoomShot,
} from "../src/scene-edit";
import type { SceneInput } from "../src/scene-schema";
import {
	MAX_SCENE_MERCS,
	MAX_ZOOM,
	MIN_ZOOM,
	parseScene,
	SCENE_SCHEMA_VERSION,
	STAGE_EXTENT,
} from "../src/scene-schema";

const one: SceneInput = {
	camera: {
		path: [
			{ preset: "wide", t: 0 },
			{ preset: "close-up", subject: "heavy", t: 4 },
		],
	},
	duration: 8,
	mercs: [{ clip: "idle", cls: "heavy", id: "heavy" }],
	schemaVersion: SCENE_SCHEMA_VERSION,
};

function distance(a: readonly number[], b: readonly number[]) {
	return Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
}

describe("nextMercId", () => {
	test("the class's name, then numbered", () => {
		expect(nextMercId(one, "scout")).toBe("scout");
		expect(nextMercId(one, "heavy")).toBe("heavy-2");
		const two = addMerc(one, { cls: "heavy" });
		expect(nextMercId(two, "heavy")).toBe("heavy-3");
	});
});

describe("addMerc", () => {
	test("puts the new merc on a free mark in front, RED, idle", () => {
		const scene = addMerc(one, { cls: "soldier" });
		expect(scene.mercs).toHaveLength(2);
		const [, added] = scene.mercs;
		expect(added).toMatchObject({
			clip: "idle",
			cls: "soldier",
			id: "soldier",
			team: "red",
		});
		expect(distance(added?.position ?? [], [0, 0, 0])).toBeCloseTo(
			MARK_SPACING,
			2
		);
		// In front of the heavy: the half towards the camera.
		expect(added?.position[2]).toBeGreaterThanOrEqual(0);
	});

	test("fills a scene to six, never two on one mark", () => {
		let scene = parseScene(one);
		for (const cls of ["scout", "pyro", "medic", "spy", "sniper"] as const) {
			scene = addMerc(scene, { clip: "proud", cls, team: "blu" });
		}
		expect(scene.mercs).toHaveLength(MAX_SCENE_MERCS);
		for (const [i, a] of scene.mercs.entries()) {
			for (const b of scene.mercs.slice(i + 1)) {
				expect(distance(a.position, b.position)).toBeGreaterThanOrEqual(
					MARK_SPACING - 1e-3
				);
			}
		}
		expect(scene.mercs[5]).toMatchObject({ clip: "proud", team: "blu" });
		expect(() => addMerc(scene, { cls: "engineer" })).toThrow(RangeError);
	});

	test("leaves the scene it was given as it was", () => {
		const before = JSON.stringify(one);
		addMerc(one, { cls: "pyro" });
		expect(JSON.stringify(one)).toBe(before);
	});

	test("front marks go round the subject, 1.1 m apart along each ring", () => {
		const marks = frontMarks([2, -1]);
		expect(marks[0]).toEqual([2, -1]);
		expect(marks[1]?.[0]).toBeCloseTo(2, 5);
		expect(marks[1]?.[1]).toBeCloseTo(-1 + MARK_SPACING, 5);
		for (const mark of marks) {
			expect(mark[1]).toBeGreaterThanOrEqual(-1 - 1e-9);
		}
	});
});

describe("removeMerc", () => {
	test("takes him off and his camera keys frame the whole cast", () => {
		const two = addMerc(one, { cls: "soldier" });
		const scene = removeMerc(two, "heavy");
		expect(scene.mercs.map((merc) => merc.id)).toEqual(["soldier"]);
		expect(scene.camera.path[1]?.subject).toBeUndefined();
		expect(scene.camera.path[1]?.preset).toBe("close-up");
	});

	test("keeps the last merc, and refuses one who is not there", () => {
		expect(removeMerc(one, "heavy").mercs).toHaveLength(1);
		expect(() => removeMerc(one, "nobody")).toThrow();
	});
});

describe("placeMerc", () => {
	test("moves and turns one merc, keeping the rest", () => {
		const two = addMerc(one, { cls: "soldier" });
		const scene = placeMerc(two, "soldier", {
			facing: 1,
			position: [2, 0, -3],
		});
		expect(scene.mercs[1]).toMatchObject({ facing: 1, position: [2, 0, -3] });
		expect(scene.mercs[0]).toEqual(two.mercs[0]);
		const turned = placeMerc(scene, "soldier", { facing: 0.5 });
		expect(turned.mercs[1]?.position).toEqual([2, 0, -3]);
	});

	test("keeps him on the stage and his turn within a circle", () => {
		const scene = placeMerc(one, "heavy", {
			facing: 7,
			position: [STAGE_EXTENT + 20, 0, -STAGE_EXTENT - 1],
		});
		expect(scene.mercs[0]?.position).toEqual([STAGE_EXTENT, 0, -STAGE_EXTENT]);
		expect(scene.mercs[0]?.facing).toBeCloseTo(7 - 2 * Math.PI, 3);
		expect(normalizeFacing(-Math.PI)).toBeCloseTo(Math.PI, 9);
		expect(normalizeFacing(3 * Math.PI)).toBeCloseTo(Math.PI, 9);
	});
});

describe("setMercClip, setMercTeam, setMap", () => {
	test("change one merc's clip or team", () => {
		expect(setMercClip(one, "heavy", "taunt01").mercs[0]?.clip).toBe("taunt01");
		expect(setMercTeam(one, "heavy", "blu").mercs[0]?.team).toBe("blu");
		expect(() => setMercTeam(one, "medic", "blu")).toThrow();
	});

	test("stand the scene in a map and take it out again, marks unchanged", () => {
		const placed = placeMerc(one, "heavy", { position: [1, 0, 2] });
		const inMap = setMap(placed, { id: "ctf_2fort", spot: "bridge" });
		expect(inMap.map).toEqual({ id: "ctf_2fort", spot: "bridge" });
		expect(inMap.mercs[0]?.position).toEqual([1, 0, 2]);
		expect(setMap(inMap, null).map).toBeNull();
	});
});

describe("setMercClass, setMercLoadout, setMercHeld, setMercPose", () => {
	test("another class: new id, stock, idle; camera keys follow him", () => {
		const dressed = setMercPose(
			setMercHeld(
				setMercLoadout(one, "heavy", [{ defindex: 97, slot: "cosmetic" }]),
				"heavy",
				"melee"
			),
			"heavy",
			1.5
		);
		const moved = placeMerc(setMercTeam(dressed, "heavy", "blu"), "heavy", {
			position: [1, 0, 2],
		});
		const scene = setMercClass(moved, "heavy", "medic");
		expect(scene.mercs[0]).toMatchObject({
			clip: "idle",
			cls: "medic",
			freezeAt: null,
			id: "medic",
			loadout: [],
			position: [1, 0, 2],
			team: "blu",
		});
		expect(scene.mercs[0]?.held).toBeUndefined();
		expect(scene.camera.path[1]?.subject).toBe("medic");
		expect(setMercClass(scene, "medic", "medic")).toEqual(scene);
	});

	test("a class already in the cast gets a numbered id", () => {
		const two = addMerc(one, { cls: "soldier" });
		expect(setMercClass(two, "soldier", "heavy").mercs[1]?.id).toBe("heavy-2");
	});

	test("loadout, held weapon and pose of one merc", () => {
		const worn = setMercLoadout(one, "heavy", [
			{ defindex: 424, slot: "primary" },
			{ defindex: 97, paint: 0xb8_38_3b, slot: "cosmetic" },
		]);
		expect(worn.mercs[0]?.loadout).toHaveLength(2);
		expect(setMercHeld(worn, "heavy", "secondary").mercs[0]?.held).toBe(
			"secondary"
		);
		const back = setMercHeld(
			setMercHeld(worn, "heavy", "melee"),
			"heavy",
			null
		);
		expect(back.mercs[0]?.held).toBeUndefined();
		expect(setMercPose(one, "heavy", 1.234_56).mercs[0]?.freezeAt).toBe(1.235);
		expect(setMercPose(one, "heavy", -2).mercs[0]?.freezeAt).toBe(0);
		expect(
			setMercPose(setMercPose(one, "heavy", 2), "heavy", null).mercs[0]
				?.freezeAt
		).toBeNull();
	});
});

describe("setCameraPath", () => {
	test("replaces the path, refusing a subject who is not in the cast", () => {
		const scene = setCameraPath(one, [{ preset: "low-hero", t: 0 }]);
		expect(scene.camera.path).toHaveLength(1);
		expect(scene.camera.path[0]?.preset).toBe("low-hero");
		expect(() =>
			setCameraPath(one, [{ preset: "close-up", subject: "nobody", t: 0 }])
		).toThrow();
	});
});

describe("setMercGaze", () => {
	const two = addMerc(one, { cls: "scout" });

	test("has a merc look into the camera, at a merc, or nowhere again", () => {
		const looking = setMercGaze(two, "heavy", { at: "camera" });
		expect(looking.mercs[0]?.gaze).toEqual({ at: "camera" });
		expect(looking.mercs[1]?.gaze).toBeNull();
		const at = setMercGaze(looking, "scout", { at: "merc", id: "heavy" });
		expect(at.mercs[1]?.gaze).toEqual({ at: "merc", id: "heavy" });
		expect(setMercGaze(at, "heavy", null).mercs[0]?.gaze).toBeNull();
	});

	test("nobody looks at himself or at a merc who is not there", () => {
		expect(() =>
			setMercGaze(two, "heavy", { at: "merc", id: "heavy" })
		).toThrow();
		expect(() =>
			setMercGaze(two, "heavy", { at: "merc", id: "spy" })
		).toThrow();
	});

	test("a head turned by hand goes no further than a neck does", () => {
		const turned = setMercGaze(one, "heavy", {
			at: "turn",
			pitch: -3,
			yaw: 0.123_456,
		});
		expect(turned.mercs[0]?.gaze).toEqual({
			at: "turn",
			pitch: -GAZE_PITCH,
			yaw: 0.123,
		});
		const far = setMercGaze(one, "heavy", { at: "turn", pitch: 0, yaw: 9 });
		expect(far.mercs[0]?.gaze).toMatchObject({ yaw: GAZE_YAW });
	});

	test("a point to look at stays on the stage", () => {
		const scene = setMercGaze(one, "heavy", {
			at: "point",
			point: [STAGE_EXTENT + 5, 1.234_56, 0],
		});
		expect(scene.mercs[0]?.gaze).toEqual({
			at: "point",
			point: [STAGE_EXTENT, 1.235, 0],
		});
	});

	test("a merc who leaves is no longer looked at", () => {
		const at = setMercGaze(two, "heavy", { at: "merc", id: "scout" });
		expect(removeMerc(at, "scout").mercs[0]?.gaze).toBeNull();
	});

	test("a merc who changes class is still looked at, and still looks", () => {
		let scene = setMercGaze(two, "heavy", { at: "merc", id: "scout" });
		scene = setMercGaze(scene, "scout", { at: "camera" });
		const spy = setMercClass(scene, "scout", "spy");
		expect(spy.mercs[0]?.gaze).toEqual({ at: "merc", id: "spy" });
		expect(spy.mercs[1]).toMatchObject({ gaze: { at: "camera" }, id: "spy" });
	});
});

describe("setShot", () => {
	const shot = {
		fov: 40.123_45,
		position: [1.234_56, 2, STAGE_EXTENT + 9] as const,
		target: [0, 1, 0] as const,
	};

	test("puts the first shot where the camera was moved to", () => {
		const scene = setShot(one, shot);
		expect(scene.camera.path[0]).toEqual({
			ease: "smooth",
			fov: 40.123,
			position: [1.235, 2, STAGE_EXTENT],
			t: 0,
			target: [0, 1, 0],
		});
		// The other shot still frames the heavy by its preset.
		expect(scene.camera.path[1]).toMatchObject({
			preset: "close-up",
			subject: "heavy",
			t: 4,
		});
	});

	test("puts any shot of the path, keeping its second", () => {
		const scene = setShot(one, shot, 1);
		expect(scene.camera.path[0]?.preset).toBe("wide");
		expect(scene.camera.path[1]).toMatchObject({ t: 4, target: [0, 1, 0] });
		expect(scene.camera.path[1]?.preset).toBeUndefined();
		expect(scene.camera.path[1]?.subject).toBeUndefined();
	});

	test("keeps the field of view in what a camera key takes", () => {
		expect(setShot(one, { ...shot, fov: 500 }).camera.path[0]?.fov).toBe(120);
		expect(setShot(one, { ...shot, fov: 0 }).camera.path[0]?.fov).toBe(5);
	});

	test("the path has no such shot", () => {
		expect(() => setShot(one, shot, 2)).toThrow(RangeError);
	});
});

describe("zoomShot", () => {
	test("zooms a shot and keeps what it frames", () => {
		const scene = zoomShot(one, 2, 1);
		expect(scene.camera.path[1]).toMatchObject({
			preset: "close-up",
			subject: "heavy",
			zoom: 2,
		});
		expect(scene.camera.path[0]?.zoom).toBeUndefined();
	});

	test("1 is the shot as framed; the zoom stays in its range", () => {
		const close = zoomShot(one, 3);
		expect(zoomShot(close, 1).camera.path[0]?.zoom).toBeUndefined();
		expect(zoomShot(one, 100).camera.path[0]?.zoom).toBe(MAX_ZOOM);
		expect(zoomShot(one, 0).camera.path[0]?.zoom).toBe(MIN_ZOOM);
	});
});
