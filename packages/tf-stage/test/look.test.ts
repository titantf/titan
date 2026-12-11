import { describe, expect, test } from "bun:test";

import { isLookId, LOOK_IDS, LOOKS } from "../src/look";
import { fullFor, roomGain, STUDIO_LEVEL, seenLight } from "../src/look-level";
import type { LookStyle } from "../src/look-styles";
import { STYLES } from "../src/look-styles";
import { parseScene, SCENE_SCHEMA_VERSION } from "../src/scene-schema";

const THREE = await import("three");

describe("looks", () => {
	test("every look has a name and a note for a picker", () => {
		for (const id of LOOK_IDS) {
			expect(LOOKS[id].name.length).toBeGreaterThan(0);
			expect(LOOKS[id].note.length).toBeGreaterThan(0);
			expect(LOOKS[id].note).not.toContain("—");
		}
	});

	test("every painted style is a look a scene can ask for", () => {
		for (const id of Object.keys(STYLES)) {
			expect(isLookId(id)).toBe(true);
			const scene = parseScene({
				camera: { path: [{ preset: "three-quarter", t: 0 }] },
				duration: 4,
				look: id,
				mercs: [{ clip: "stand", cls: "heavy", id: "heavy" }],
				schemaVersion: SCENE_SCHEMA_VERSION,
			});
			expect<string>(scene.look).toBe(id);
		}
	});

	test("styles keep their tones and effects in range", () => {
		for (const style of Object.values(STYLES)) {
			expect(style.bands).toBeGreaterThanOrEqual(1);
			expect(style.lit).toBeGreaterThan(0);
			expect(style.soft).toBeGreaterThanOrEqual(0);
			expect(style.soft).toBeLessThanOrEqual(0.5);
			expect(style.saturation).toBeGreaterThanOrEqual(0);
			const tint: LookStyle["tint"] = style.tint;
			if (tint) {
				expect(tint.amount).toBeGreaterThan(0);
				expect(tint.amount).toBeLessThanOrEqual(1);
			}
			if (style.ink) {
				expect(style.ink.thickness).toBeGreaterThan(0);
				expect(style.ink.thickness).toBeLessThan(0.02);
			}
		}
	});
});

describe("the scene's full light", () => {
	const rig = (key: number, sky: number) => {
		const scene = new THREE.Scene();
		const lamp = new THREE.DirectionalLight(0xff_ff_ff, key);
		lamp.position.set(-2, 3, 4);
		const back = new THREE.DirectionalLight(0xff_ff_ff, key / 2);
		back.position.set(2, 3, -4);
		scene.add(lamp, back, new THREE.HemisphereLight(0xff_ff_ff, 0, sky));
		return scene;
	};

	const fromKey = new THREE.Vector3(-2, 3, 4);

	test("is about what a surface facing the best lamp gets", () => {
		const up = 3 / Math.hypot(2, 3, 4);
		// The key square on, the back lamp a little, the sky by how far up
		// the surface faces: the most any facing gets.
		const cross = (-4 + 9 - 16) / (2 * 2 + 3 * 3 + 4 * 4);
		const most = (2 + Math.max(0, cross) + (0.5 + 0.5 * up)) / Math.PI;
		const seen = seenLight(THREE, rig(2, 1), fromKey);
		// The brightest 5 % of the picture, so a little under the very top.
		expect(seen.full).toBeLessThanOrEqual(most + 1e-9);
		expect(seen.full).toBeGreaterThan(most * 0.9);
		expect(seen.half).toBeLessThan(seen.full);
	});

	test("counts a light probe, and falls back to nothing with no light", () => {
		const scene = new THREE.Scene();
		const probe = new THREE.LightProbe();
		probe.sh.coefficients[0]?.set(1, 1, 1);
		scene.add(probe);
		// An even probe lights every facing the same.
		const seen = seenLight(THREE, scene, fromKey);
		expect(seen.full).toBeCloseTo(0.886_227 / Math.PI, 4);
		expect(seen.half).toBeCloseTo(0.886_227 / Math.PI, 4);
		expect(seenLight(THREE, new THREE.Scene(), fromKey)).toEqual({
			full: 0,
			half: 0,
		});
	});

	test("full light drops where under half the picture would be lit", () => {
		// Lamp behind the merc: the bright rim is far above what half gets.
		expect(fullFor({ full: 2, half: 0.5 }, 0.5)).toBeCloseTo(0.98, 5);
		// Even light: the scene's own full level stands.
		expect(fullFor({ full: 1, half: 0.9 }, 0.5)).toBe(1);
		expect(fullFor({ full: 0, half: 0 }, 0.5)).toBe(1e-3);
	});

	test("a dark room dims a styled merc only so far", () => {
		expect(roomGain(STUDIO_LEVEL)).toBeCloseTo(1, 5);
		expect(
			roomGain(seenLight(THREE, rig(0.05, 0.05), fromKey).full)
		).toBeGreaterThan(0.6);
		expect(roomGain(0)).toBeGreaterThan(0.6);
		expect(roomGain(40)).toBeLessThan(1.2);
		expect(roomGain(0.4)).toBeLessThan(roomGain(1));
	});
});
