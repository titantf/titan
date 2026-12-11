import { describe, expect, test } from "bun:test";
import type { SceneInput } from "../src/scene-schema";
import {
	isSameOriginPath,
	parseScene,
	SCENE_SCHEMA_VERSION,
	sceneSchema,
} from "../src/scene-schema";

const minimal: SceneInput = {
	camera: { path: [{ preset: "three-quarter", t: 0 }] },
	duration: 6,
	mercs: [{ clip: "kazotsky_kick", cls: "heavy", id: "heavy" }],
	schemaVersion: SCENE_SCHEMA_VERSION,
};

describe("sceneSchema", () => {
	test("fills in good defaults", () => {
		const scene = parseScene(minimal);
		expect(scene.lighting).toBe("studio");
		expect(scene.look).toBe("team");
		expect(scene.background.kind).toBe("gradient");
		expect(scene.props).toEqual([]);
		const [merc] = scene.mercs;
		expect(merc).toMatchObject({
			blend: 0.3,
			facing: 0,
			freezeAt: null,
			loadout: [],
			position: [0, 0, 0],
			speed: 1,
			start: 0,
		});
		expect(scene.camera.path[0]?.ease).toBe("smooth");
	});

	test("takes a merc in a saved loadout", () => {
		const scene = parseScene({
			...minimal,
			mercs: [
				{
					clip: "taunt01",
					cls: "soldier",
					held: "melee",
					id: "s1",
					loadout: [
						{ defindex: 18, slot: "primary" },
						{ defindex: 378, paint: 0xb8_38_3b, slot: "cosmetic", unusual: 13 },
					],
				},
			],
		});
		expect(scene.mercs[0]?.loadout).toHaveLength(2);
	});

	test("refuses what is not a scene", () => {
		const bad: unknown[] = [
			{ ...minimal, schemaVersion: 2 },
			{ ...minimal, duration: 0 },
			{ ...minimal, duration: 600 },
			{ ...minimal, mercs: [] },
			{
				...minimal,
				mercs: [{ clip: "Kazotsky Kick!", cls: "heavy", id: "h" }],
			},
			{ ...minimal, mercs: [{ clip: "idle", cls: "civilian", id: "c" }] },
			{
				...minimal,
				mercs: [
					{ clip: "idle", cls: "heavy", id: "same" },
					{ clip: "idle", cls: "scout", id: "same" },
				],
			},
			{ ...minimal, camera: { path: [{ t: 0 }] } },
			{
				...minimal,
				camera: { path: [{ preset: "close-up", subject: "nobody", t: 0 }] },
			},
			{ ...minimal, camera: { path: [] } },
			{
				...minimal,
				camera: {
					path: [
						{ preset: "wide", t: 3 },
						{ preset: "front", t: 1 },
					],
				},
			},
			{ ...minimal, background: { color: "red", kind: "color" } },
			{
				...minimal,
				mercs: [
					{
						clip: "idle",
						cls: "heavy",
						id: "h",
						loadout: [{ defindex: 1, slot: "hat" }],
					},
				],
			},
			{
				...minimal,
				mercs: [{ clip: "idle", cls: "heavy", extra: 1, id: "h" }],
			},
			{
				...minimal,
				props: [{ id: "p", model: "../../etc/passwd x", position: [0, 0, 0] }],
			},
		];
		for (const input of bad) {
			expect(sceneSchema.safeParse(input).success).toBe(false);
		}
	});

	test("a camera key may frame one merc", () => {
		const scene = parseScene({
			...minimal,
			camera: { path: [{ preset: "close-up", subject: "heavy", t: 0 }] },
		});
		expect(scene.camera.path[0]?.subject).toBe("heavy");
	});

	test("a camera key may be placed by hand", () => {
		const scene = parseScene({
			...minimal,
			camera: { path: [{ position: [0, 1.5, 4], t: 0, target: [0, 1, 0] }] },
		});
		expect(scene.camera.path[0]?.position).toEqual([0, 1.5, 4]);
	});

	test("round-trips through JSON", () => {
		const scene = parseScene(minimal);
		expect(parseScene(JSON.parse(JSON.stringify(scene)))).toEqual(scene);
	});
});

describe("sceneSchema: where a merc looks, and zoom", () => {
	const scout = { clip: "idle", cls: "scout", id: "scout" };
	const looking = (gaze: unknown) => ({
		...minimal,
		mercs: [{ clip: "idle", cls: "heavy", gaze, id: "heavy" }, scout],
	});

	test("a scene saved before gazes opens with heads left to their clips", () => {
		expect(parseScene(minimal).mercs[0]?.gaze).toBeNull();
	});

	test("takes each way of looking", () => {
		for (const gaze of [
			{ at: "camera" },
			{ at: "merc", id: "scout" },
			{ at: "point", point: [1, 1.6, -3] },
			{ at: "turn", pitch: -0.2, yaw: 0.9 },
		]) {
			expect(parseScene(looking(gaze)).mercs[0]?.gaze).toEqual(gaze as never);
		}
	});

	test("refuses a look at himself, at nobody, or past a neck's reach", () => {
		for (const gaze of [
			{ at: "merc", id: "heavy" },
			{ at: "merc", id: "spy" },
			{ at: "turn", pitch: 0, yaw: 2 },
			{ at: "turn", pitch: 1, yaw: 0 },
			{ at: "sky" },
			{ at: "camera", id: "scout" },
		]) {
			expect(sceneSchema.safeParse(looking(gaze)).success).toBe(false);
		}
	});

	test("a camera key takes a zoom within its range", () => {
		const zoomedIn = (zoom: number) => ({
			...minimal,
			camera: { path: [{ preset: "front", t: 0, zoom }] },
		});
		expect(parseScene(zoomedIn(2)).camera.path[0]?.zoom).toBe(2);
		expect(sceneSchema.safeParse(zoomedIn(0.1)).success).toBe(false);
		expect(sceneSchema.safeParse(zoomedIn(9)).success).toBe(false);
	});
});

describe("sceneSchema: teams, maps and pictures", () => {
	/** A scene as version 1 was first saved: no team, map or picture. */
	const saved = {
		background: { bottom: "#17120f", kind: "gradient", top: "#4a3b30" },
		camera: { path: [{ ease: "smooth", preset: "wide", t: 0 }] },
		duration: 8,
		lighting: "noon",
		look: "team",
		mercs: [
			{
				blend: 0.3,
				clip: "proud",
				cls: "soldier",
				facing: -0.35,
				freezeAt: null,
				id: "soldier",
				loadout: [],
				position: [0.75, 0, 0],
				speed: 1,
				start: 0.9,
			},
		],
		props: [],
		schemaVersion: 1,
		title: "Saved before the editor",
	};

	test("a scene saved before teams and maps still opens, RED and in no map", () => {
		const scene = parseScene(saved);
		expect(scene.map).toBeNull();
		expect(scene.mercs[0]?.team).toBe("red");
		expect(scene.mercs[0]?.position).toEqual([0.75, 0, 0]);
	});

	test("a merc may play for BLU", () => {
		const scene = parseScene({
			...minimal,
			mercs: [{ clip: "idle", cls: "spy", id: "spy", team: "blu" }],
		});
		expect(scene.mercs[0]?.team).toBe("blu");
		expect(
			sceneSchema.safeParse({
				...minimal,
				mercs: [{ clip: "idle", cls: "spy", id: "spy", team: "green" }],
			}).success
		).toBe(false);
	});

	test("a scene may stand in a map at a spot", () => {
		const scene = parseScene({
			...minimal,
			lighting: "map",
			map: { id: "ctf_2fort", spot: "red-spawn" },
		});
		expect(scene.map).toEqual({ id: "ctf_2fort", spot: "red-spawn" });
		expect(scene.lighting).toBe("map");
		for (const map of [
			{ id: "ctf_2fort" },
			{ id: "ctf 2fort", spot: "a" },
			{ extra: 1, id: "x", spot: "a" },
		]) {
			expect(sceneSchema.safeParse({ ...minimal, map }).success).toBe(false);
		}
	});

	test("a picture background is a path on this site", () => {
		const scene = parseScene({
			...minimal,
			background: { kind: "image", src: "/assets/art/rec-room-2048.webp" },
		});
		expect(scene.background).toEqual({
			kind: "image",
			src: "/assets/art/rec-room-2048.webp",
		});
		for (const src of [
			"data:image/png;base64,AAAA",
			"https://example.com/a.png",
			"//example.com/a.png",
			"/assets/../secret.png",
			"/assets/..",
			"assets/a.png",
			"/assets\\a.png",
			"javascript:alert(1)",
		]) {
			expect(isSameOriginPath(src)).toBe(false);
			expect(
				sceneSchema.safeParse({
					...minimal,
					background: { kind: "image", src },
				}).success
			).toBe(false);
		}
		expect(isSameOriginPath("/assets/a..b.webp")).toBe(true);
	});
});
