import { describe, expect, test } from "bun:test";

import type { Shot } from "../src/camera";
import { GAZE_PITCH } from "../src/gaze";
import { placeMerc, setMercGaze } from "../src/scene-edit";
import type { SceneEditorOptions } from "../src/scene-editor";
import { createSceneEditor } from "../src/scene-editor";
import type { SceneDoc, SceneGaze } from "../src/scene-schema";
import { parseScene, SCENE_SCHEMA_VERSION } from "../src/scene-schema";
import type { SfmStage } from "../src/sfm-stage";

/** A canvas that only hears events: 100 pixels are a metre of floor, and
 * the heavy is under every point left of x = 100. */
function fakeCanvas() {
	const canvas = new EventTarget() as EventTarget & Record<string, unknown>;
	const captured = new Set<number>();
	Object.assign(canvas, {
		focus: () => undefined,
		hasPointerCapture: (id: number) => captured.has(id),
		releasePointerCapture: (id: number) => captured.delete(id),
		setPointerCapture: (id: number) => captured.add(id),
		style: { touchAction: "" },
		tabIndex: -1,
	});
	return canvas as unknown as HTMLCanvasElement;
}

/** The stage as the editor uses it, on a scene of one heavy. */
function fakeStage(cameraZ = 5) {
	let scene: SceneDoc = parseScene({
		camera: { path: [{ preset: "front", t: 0 }] },
		duration: 5,
		mercs: [{ clip: "idle", cls: "heavy", id: "heavy" }],
		schemaVersion: SCENE_SCHEMA_VERSION,
	});
	const watchers = new Set<(shot: Shot) => void>();
	const shot: Shot = { fov: 30, position: [0, 1, cameraZ], target: [0, 1, 0] };
	const state = {
		selected: null as string | null,
		view: "shot" as SfmStage["view"],
	};
	const stage = {
		gaze(id: string, gaze: SceneGaze | null) {
			scene = setMercGaze(scene, id, gaze);
		},
		groundAt: (x: number, y: number) => [x / 100, 0, y / 100],
		screenAt: (point: readonly [number, number, number]) => [
			point[0] * 100,
			point[2] * 100,
		],
		pick: (x: number) => (x < 100 ? "heavy" : null),
		place(id: string, place: Parameters<typeof placeMerc>[2]) {
			scene = placeMerc(scene, id, place);
		},
		get scene() {
			return scene;
		},
		select(id: string | null) {
			state.selected = id;
		},
		get selected() {
			return state.selected;
		},
		setView(view: SfmStage["view"]) {
			state.view = view;
		},
		shot: () => shot,
		get view() {
			return state.view;
		},
		watchCamera(listener: (moved: Shot) => void) {
			watchers.add(listener);
			return () => watchers.delete(listener);
		},
	};
	return {
		moveCamera: (moved: Shot) => {
			for (const listener of watchers) {
				listener(moved);
			}
		},
		stage: stage as unknown as SfmStage,
		watchers,
	};
}

function setUp(options?: SceneEditorOptions, cameraZ?: number) {
	const canvas = fakeCanvas();
	const fake = fakeStage(cameraZ);
	const heard = {
		gazes: [] as SceneGaze[],
		places: [] as { facing: number; position: number[] }[],
		selects: [] as (string | null)[],
		shots: [] as Shot[],
	};
	const editor = createSceneEditor(
		fake.stage,
		canvas,
		{
			onGaze: (_id, gaze) => heard.gazes.push(gaze),
			onPlace: (_id, position, facing) =>
				heard.places.push({ facing, position }),
			onRemove: () => undefined,
			onSelect: (id) => heard.selects.push(id),
			onShot: (shot) => heard.shots.push(shot),
		},
		options
	);
	const send = (type: string, fields: Record<string, unknown> = {}) => {
		const event = new Event(type, { cancelable: true });
		Object.assign(event, {
			altKey: false,
			button: 0,
			clientX: 0,
			clientY: 0,
			pointerId: 1,
			pointerType: "mouse",
			shiftKey: false,
			...fields,
		});
		canvas.dispatchEvent(event);
	};
	const heavy = () => fake.stage.scene?.mercs[0];
	return { canvas, editor, ...fake, heard, heavy, send };
}

describe("createSceneEditor: mercs", () => {
	test("a drag on a merc picks him and moves him over the floor", () => {
		const { heard, heavy, send } = setUp();
		send("pointerdown", { clientX: 50, clientY: 50 });
		send("pointermove", { clientX: 250, clientY: 150 });
		send("pointerup", { clientX: 250, clientY: 150 });
		expect(heard.selects).toEqual(["heavy"]);
		expect(heavy()?.position).toEqual([2, 0, 1]);
		expect(heard.places).toEqual([{ facing: 0, position: [2, 0, 1] }]);
	});

	test("a press on his chest drags his feet, not the floor far behind him", () => {
		const { heavy, send, stage } = setUp();
		// A perspective floor: a pixel higher on screen is farther away and
		// spans more floor, as in a map. His feet stand at (1, 0, 1).
		Object.assign(stage, {
			groundAt: (px: number, py: number) => [(px * py) / 10_000, 0, py / 100],
			pick: () => "heavy",
			screenAt: (point: readonly [number, number, number]) => [
				(point[0] * 100) / point[2],
				point[2] * 100,
			],
		});
		stage.place("heavy", { position: [1, 0, 1] });
		// His chest is 60 px above his feet on screen; the floor there lies
		// elsewhere, and grabbing it used to move him at its depth.
		send("pointerdown", { clientX: 100, clientY: 40 });
		send("pointermove", { clientX: 110, clientY: 40 });
		send("pointerup", { clientX: 110, clientY: 40 });
		const [feetX, , feetZ] = heavy()?.position ?? [0, 0, 0];
		expect(feetX).toBeCloseTo(1.1);
		expect(feetZ).toBeCloseTo(1);
	});

	test("Alt+drag turns his head with the pointer, as far as a neck goes", () => {
		const { heard, heavy, send } = setUp();
		send("pointerdown", { altKey: true, clientX: 50, clientY: 50 });
		send("pointermove", { clientX: 100, clientY: 25 });
		expect(heavy()?.gaze).toEqual({ at: "turn", pitch: 0.2, yaw: 0.4 });
		expect(heavy()?.position).toEqual([0, 0, 0]);
		send("pointermove", { clientX: 100, clientY: -900 });
		send("pointerup", { clientX: 100, clientY: -900 });
		expect(heard.gazes).toEqual([{ at: "turn", pitch: GAZE_PITCH, yaw: 0.4 }]);
		expect(heard.places).toEqual([]);
	});

	test("a head turned again goes on from where it was", () => {
		const { heavy, send } = setUp();
		for (const from of [0, 50]) {
			send("pointerdown", { altKey: true, clientX: from, clientY: 0 });
			send("pointermove", { clientX: from + 25, clientY: 0 });
			send("pointerup", { clientX: from + 25, clientY: 0 });
		}
		expect(heavy()?.gaze).toEqual({ at: "turn", pitch: 0, yaw: 0.4 });
	});

	test("with his back to the camera his head still follows the pointer", () => {
		const { heavy, send } = setUp(undefined, -5);
		send("pointerdown", { altKey: true, clientX: 50, clientY: 50 });
		send("pointermove", { clientX: 100, clientY: 50 });
		expect(heavy()?.gaze).toEqual({ at: "turn", pitch: 0, yaw: -0.4 });
	});

	test("the look tool makes a plain drag turn his head; Escape undoes it", () => {
		const { editor, heard, heavy, send } = setUp({ tool: "look" });
		expect(editor.tool).toBe("look");
		send("pointerdown", { clientX: 50, clientY: 50 });
		send("pointermove", { clientX: 0, clientY: 50 });
		expect(heavy()?.gaze).toEqual({ at: "turn", pitch: 0, yaw: -0.4 });
		send("keydown", { key: "Escape" });
		expect(heavy()?.gaze).toBeNull();
		send("pointerup", { clientX: 0, clientY: 50 });
		expect(heard.gazes).toEqual([]);
		editor.setTool("turn");
		send("pointerdown", { clientX: 50, clientY: 50 });
		send("pointermove", { clientX: 150, clientY: 50 });
		send("pointerup", { clientX: 150, clientY: 50 });
		expect(heavy()?.facing).toBeCloseTo(1.2, 5);
	});
});

describe("createSceneEditor: the camera", () => {
	test("a drag on empty space takes the free view and keeps it", () => {
		const { send, stage } = setUp({ camera: true });
		send("pointerdown", { clientX: 300, clientY: 50 });
		expect(stage.view).toBe("free");
		send("pointerup", { clientX: 380, clientY: 90 });
		expect(stage.view).toBe("free");
	});

	test("a click on empty space drops the pick and moves no camera", () => {
		const { heard, send, stage } = setUp({ camera: true });
		send("pointerdown", { clientX: 50, clientY: 50 });
		send("pointerup", { clientX: 50, clientY: 50 });
		send("pointerdown", { clientX: 300, clientY: 50 });
		send("pointerup", { clientX: 302, clientY: 51 });
		expect(heard.selects).toEqual(["heavy", null]);
		expect(stage.view).toBe("shot");
	});

	test("the wheel and a right drag are the camera's too", () => {
		const wheel = setUp({ camera: true });
		wheel.send("wheel", { clientX: 300, deltaY: -120 });
		expect(wheel.stage.view).toBe("free");
		const right = setUp({ camera: true });
		right.send("pointerdown", { button: 2, clientX: 50, clientY: 50 });
		expect(right.stage.view).toBe("free");
		expect(right.heard.selects).toEqual([]);
	});

	test("unless asked, the editor leaves the view to the screen", () => {
		const { send, stage } = setUp();
		send("pointerdown", { clientX: 300, clientY: 50 });
		send("wheel", { clientX: 300, deltaY: -120 });
		expect(stage.view).toBe("shot");
	});

	test("tells the screen where the camera was moved to, until disposed", () => {
		const { editor, heard, moveCamera, watchers } = setUp();
		const moved: Shot = { fov: 30, position: [2, 1, 4], target: [0, 1, 0] };
		moveCamera(moved);
		expect(heard.shots).toEqual([moved]);
		editor.dispose();
		expect(watchers.size).toBe(0);
	});
});
