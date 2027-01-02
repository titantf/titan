// A pair of Halloween footprints as the game leaves them (#7074): the fire of
// TF2's own particles at two steps, played by the site's effects player.
import {
	type Mesh,
	Object3D,
	OrthographicCamera,
	Scene,
	type ShaderMaterial,
} from "three";

import { dropEffect } from "@/components/worn-look/drop-effect";
import { createRenderer, type Frame } from "@/components/worn-look/fx-frame";
import { type Effect, loadEffect } from "@/components/worn-look/fx-player";
import { turnToGameAxes } from "@/components/worn-look/game-axes";
import { fadeAt, frameOfInk, WIDE } from "../unusual-art/still-frame";
import { pixelsOf, sheet, webpOf } from "./canvas";
import type { PickerPage } from "./picker-page";

/** Where the script serves the effects that spell_fx.py made. */
const FX_BASE = "/footprints/";

/** Two steps: how far to the side, in metres, and how many seconds ago. */
const STEPS = [
	{ ago: 0.75, x: -0.55 },
	{ ago: 0.5, x: 0.55 },
];
/** About what is round the two. The frame of the picture is found from it. */
const ROUND_THEM: Frame = { high: 0.6, x: 0, y: 0.25 };
/** The camera stands as for every still of an effect (worn-look/fx-frame.ts). */
const TILT = 0.2;
const DISTANCE = 50;

/** A glow only adds light, which is nothing in a picture file: its cover rises
 * to its brightest colour, as on an avatar (flair/unusual-particles.ts). */
const COVER = `if (additive > 0.5) gl_FragColor *= 0.5;
gl_FragColor.a = max(gl_FragColor.a, max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)));`;

function dress(effect: Effect) {
	effect.group.traverse((node) => {
		if (!(node as Mesh).isMesh || node.userData.bends) {
			return;
		}
		const material = (node as Mesh).material as ShaderMaterial;
		const end = material.fragmentShader.lastIndexOf("}");
		material.fragmentShader = `${material.fragmentShader.slice(0, end)}${COVER}\n}`;
		material.needsUpdate = true;
	});
}

/** 0xRRGGBB as the game hands it to the fire. */
const partsOf = (colour: number): [number, number, number] => [
	Math.floor(colour / 0x1_00_00) / 255,
	(Math.floor(colour / 0x1_00) % 0x1_00) / 255,
	(colour % 0x1_00) / 255,
];

/** One footprint, burning since its step. */
async function burning(
	scene: Scene,
	effect: number,
	colour: number | null,
	step: number
): Promise<Effect> {
	const { ago, x } = STEPS[step] ?? { ago: 0, x: 0 };
	const anchor = turnToGameAxes(new Object3D());
	anchor.position.x = x;
	scene.add(anchor);
	const fire = await loadEffect(FX_BASE, effect, scene, anchor, {
		body: null,
		seed: 7 + step,
		unseen: true,
		...(colour !== null && { colour: partsOf(colour) }),
	});
	dress(fire);
	fire.update(ago);
	return fire;
}

function camera(): OrthographicCamera {
	const made = new OrthographicCamera(-1, 1, 1, -1, 0.1, DISTANCE * 2);
	made.position.set(0, Math.sin(TILT) * DISTANCE, Math.cos(TILT) * DISTANCE);
	made.lookAt(0, 0, 0);
	return made;
}

/** No picture ends in a line: it fades out towards its sides. */
function soften(canvas: HTMLCanvasElement) {
	const { height, width } = canvas;
	const picture = pixelsOf(canvas);
	const { data } = picture;
	for (let at = 0; at < width * height; at += 1) {
		const cover = data[at * 4 + 3] ?? 0;
		const x = ((at % width) + 0.5) / width;
		const y = (Math.floor(at / width) + 0.5) / height;
		data[at * 4 + 3] = cover * fadeAt(x, y, cover / 255);
	}
	canvas.getContext("2d")?.putImageData(picture, 0, 0);
}

export const drawFootprints: PickerPage["footprints"] = async ({
	colour,
	effect,
	height,
	quality,
	width,
}) => {
	const renderer = createRenderer();
	if (!renderer) {
		throw new Error("no WebGL");
	}
	renderer.setSize(width, height, false);
	const scene = new Scene();
	const fires = await Promise.all(
		STEPS.map((_, step) => burning(scene, effect, colour, step))
	);
	const view = camera();
	const { canvas, ink } = sheet(width, height);
	const draw = ({ high, x, y }: Frame) => {
		const wide = high * (width / height);
		view.left = x - wide;
		view.right = x + wide;
		view.top = y + high;
		view.bottom = y - high;
		view.updateProjectionMatrix();
		renderer.render(scene, view);
		ink.clearRect(0, 0, width, height);
		ink.drawImage(renderer.domElement, 0, 0);
	};
	draw({ ...ROUND_THEM, high: ROUND_THEM.high * WIDE });
	const { data } = pixelsOf(canvas);
	const cover = Uint8Array.from(
		{ length: width * height },
		(_, at) => data[at * 4 + 3] ?? 0
	);
	const empty = cover.every((much) => much === 0);
	draw(frameOfInk(cover, width, height, ROUND_THEM) ?? ROUND_THEM);
	soften(canvas);
	for (const fire of fires) {
		dropEffect(fire);
	}
	renderer.dispose();
	renderer.forceContextLoss();
	return empty ? null : webpOf(canvas, quality);
};
