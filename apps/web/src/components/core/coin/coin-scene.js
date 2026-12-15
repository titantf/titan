// The titan.tf currencies in 3D, built in code (no model files):
//
//   credits     a struck gold coin with the titan mark embossed on its face
//   luckycoins  the same gold coin with green enamel in the field and a
//               raised gold four-leaf clover
//   gems        a round brilliant cut gem, cyan, polished facets
//
// The coins are one solid lathed body (coin-body.js: thick reeded edge,
// raised rim, polished channel) with a face on each side, the mark struck
// into it from a height map drawn at run time. The coins are lit by a dark
// studio, the gem by a bright room, and all of them by a warm key light and
// a sweep light that slides across the metal and the facets.
//
// One CoinStage (one WebGL context) draws every live currency on a page:
// each one is a 2D canvas the stage copies its frame into. The same scene
// makes the still and sprite-sheet pictures (apps/web/scripts/coin/render-coin.ts),
// so the small icons match the live ones.
import {
	ACESFilmicToneMapping,
	CanvasTexture,
	CircleGeometry,
	DirectionalLight,
	Group,
	Mesh,
	MeshPhysicalMaterial,
	NoColorSpace,
	PerspectiveCamera,
	PMREMGenerator,
	Scene,
	SRGBColorSpace,
	Vector2,
	WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

import { bodyGeometry, COIN, FACE_Y, studioEnvironment } from "./coin-body.js";
import { drawClover } from "./coin-clover.js";
import { buildGem, GEM_FACETS } from "./coin-gem.js";
import { drawLogo } from "./coin-logo.js";

export { drawClover } from "./coin-clover.js";
export { buildGem, GEM, GEM_FACETS } from "./coin-gem.js";

/** The currencies the stage can draw. */
export const KINDS = ["credits", "luckycoins", "gems"];

/** Rest pose: a three-quarter view that shows the edge's thickness. */
export const REST_YAW = -0.42;
export const REST_TILT = 0.16;

/** The gem rests tipped towards the viewer so the table shows. */
const GEM_TILT = 0.34;

/** Per kind: the rest pose and how far one sprite loop turns. */
export const POSES = {
	credits: { span: Math.PI * 2, tilt: REST_TILT, yaw: REST_YAW },
	gems: { span: (Math.PI * 2 * 2) / GEM_FACETS, tilt: GEM_TILT, yaw: 0.12 },
	luckycoins: { span: Math.PI * 2, tilt: REST_TILT, yaw: REST_YAW },
};

/**
 * Gold looks: body colour, the satin face, the polished rim, and the mark,
 * which is struck dark (`markTone` of the gold's own colour) and polished.
 */
export const GOLD = {
	color: 0xff_b4_2e,
	emboss: 0.035,
	fieldRoughness: 0.4,
	markRoughness: 0.12,
	markTone: 0.14,
	rimRoughness: 0.1,
};

/** How strongly the coins reflect their studio. */
const STUDIO_POWER = 1;

/** The lucky coin's enamel. */
export const ENAMEL = {
	/** The colour as 0..255 channels, for the colour map. */
	rgb: [0x05, 0x4a, 0x1c],
	color: 0x05_4a_1c,
	markRoughness: 0.28,
	roughness: 0.3,
	/** How much of the studio the enamel mirrors; more and it glares white. */
	gloss: 0.15,
};

function canvas2d(size) {
	const c = document.createElement("canvas");
	c.width = size;
	c.height = size;
	return [c, c.getContext("2d", { willReadFrequently: true })];
}

/**
 * The face maps: a height map of the mark (blurred so the emboss has
 * shoulders) turned into a normal map, a roughness map with a polished
 * mark on a satin field, and a colour map: a dark mark on gold, or with
 * `enamel` a gold mark on green enamel, which also gets a metalness map
 * (enamel is not metal). Drawn once per stage and kind.
 */
function faceMaps(size, drawMark, enamel = false) {
	const [, h] = canvas2d(size);
	h.fillStyle = "#000";
	h.fillRect(0, 0, size, size);
	// Wide soft shoulders, then the crisp top of the mark.
	h.filter = `blur(${size / 90}px)`;
	h.globalAlpha = 0.55;
	drawMark(h, size, 30);
	h.filter = `blur(${size / 400}px)`;
	h.globalAlpha = 1;
	drawMark(h, size, 0);
	h.filter = "none";
	// A fine ring just inside the field edge, as struck coins have.
	h.strokeStyle = "rgba(255,255,255,0.5)";
	h.lineWidth = size / 260;
	h.beginPath();
	h.arc(size / 2, size / 2, size * 0.455, 0, Math.PI * 2);
	h.stroke();
	const src = h.getImageData(0, 0, size, size).data;

	// A crisp mask of the mark (with a hair of its shoulder) for the colours.
	const [, mk] = canvas2d(size);
	mk.fillStyle = "#000";
	mk.fillRect(0, 0, size, size);
	mk.filter = `blur(${size / 700}px)`;
	drawMark(mk, size, enamel ? 10 : 0);
	if (enamel) {
		mk.strokeStyle = "#fff";
		mk.lineWidth = size / 200;
		mk.beginPath();
		mk.arc(size / 2, size / 2, size * 0.455, 0, Math.PI * 2);
		mk.stroke();
	}
	const mask = mk.getImageData(0, 0, size, size).data;

	const [normal, n] = canvas2d(size);
	const out = n.createImageData(size, size);
	const [rough, r] = canvas2d(size);
	const ro = r.createImageData(size, size);
	const [color, c] = canvas2d(size);
	const co = c.createImageData(size, size);
	const at = (x, y) =>
		src[
			(Math.min(size - 1, Math.max(0, y)) * size +
				Math.min(size - 1, Math.max(0, x))) *
				4
		] / 255;
	const strength = (size / 512) * 5.5;
	const gold = [0xff, 0xc2, 0x3c];
	const green = ENAMEL.rgb;
	for (let y = 0; y < size; y += 1) {
		for (let x = 0; x < size; x += 1) {
			const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
			const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
			const len = Math.hypot(dx, dy, 1);
			const o = (y * size + x) * 4;
			out.data[o] = ((-dx / len) * 0.5 + 0.5) * 255;
			out.data[o + 1] = ((dy / len) * 0.5 + 0.5) * 255;
			out.data[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
			out.data[o + 3] = 255;
			const m = mask[o] / 255;
			if (enamel) {
				// G: roughness, B: metalness (three.js reads those channels).
				const g =
					(ENAMEL.roughness + (ENAMEL.markRoughness - ENAMEL.roughness) * m) *
					255;
				ro.data[o] = 0;
				ro.data[o + 1] = g;
				ro.data[o + 2] = m * 255;
				// Enamel pools darker towards the mark and the rim.
				const dr = Math.hypot(x - size / 2, y - size / 2) / (size / 2);
				const shade =
					1 - (0.25 * Math.max(0, dr - 0.7)) / 0.3 - 0.18 * at(x, y) * (1 - m);
				for (let i = 0; i < 3; i += 1) {
					co.data[o + i] = gold[i] * m + green[i] * shade * (1 - m);
				}
			} else {
				const g =
					(GOLD.fieldRoughness +
						(GOLD.markRoughness - GOLD.fieldRoughness) * m) *
					255;
				ro.data[o] = g;
				ro.data[o + 1] = g;
				ro.data[o + 2] = g;
				// The material's gold tints this: white field, dark mark.
				const tone = (1 - (1 - GOLD.markTone) * m) * 255;
				co.data[o] = tone;
				co.data[o + 1] = tone;
				co.data[o + 2] = tone;
			}
			co.data[o + 3] = 255;
			ro.data[o + 3] = 255;
		}
	}
	n.putImageData(out, 0, 0);
	r.putImageData(ro, 0, 0);
	const normalMap = new CanvasTexture(normal);
	const roughnessMap = new CanvasTexture(rough);
	for (const t of [normalMap, roughnessMap]) {
		t.colorSpace = NoColorSpace;
		t.anisotropy = 4;
	}
	c.putImageData(co, 0, 0);
	const map = new CanvasTexture(color);
	map.colorSpace = SRGBColorSpace;
	map.anisotropy = 4;
	if (!enamel) {
		return { map, normalMap, roughnessMap };
	}
	return { map, metalnessMap: roughnessMap, normalMap, roughnessMap };
}

/**
 * A coin as a group facing +Z (turn it with rotation.y), reflecting the
 * environment map `studio` (else the scene's own).
 */
function buildCoinOf(mapSize, drawMark, enamel, studio) {
	const maps = faceMaps(mapSize, drawMark, enamel);
	const gold = {
		color: GOLD.color,
		envMap: studio ?? null,
		envMapIntensity: STUDIO_POWER,
		metalness: 1,
	};
	const body = new Mesh(
		bodyGeometry(),
		new MeshPhysicalMaterial({
			...gold,
			roughness: GOLD.rimRoughness,
			vertexColors: true,
		})
	);
	const faceMat = new MeshPhysicalMaterial({
		...gold,
		...(enamel
			? {
					clearcoat: 0.12,
					clearcoatRoughness: 0.1,
					color: 0xff_ff_ff,
					specularIntensity: ENAMEL.gloss,
				}
			: {}),
		...maps,
		normalScale: new Vector2(1, 1),
		roughness: 1,
	});
	const faceGeo = new CircleGeometry(COIN.faceR + 0.002, 128);
	const front = new Mesh(faceGeo, faceMat);
	front.rotation.x = -Math.PI / 2;
	front.position.y = FACE_Y;
	const back = new Mesh(faceGeo, faceMat);
	back.rotation.x = Math.PI / 2;
	back.rotation.z = Math.PI;
	back.position.y = -FACE_Y;
	const disc = new Group();
	disc.add(body, front, back);
	// Lay the coin on its edge, faces towards +Z / -Z.
	disc.rotation.x = Math.PI / 2;
	const coin = new Group();
	coin.add(disc);
	return coin;
}

/** The credits coin as a group facing +Z (turn it with rotation.y). */
export function buildCoin(mapSize = 512, studio = null) {
	return buildCoinOf(
		mapSize,
		(ctx, size, grow) => drawLogo(ctx, size, 1.2, grow),
		false,
		studio
	);
}

/** The lucky coin: gold rim, green enamel field, raised gold clover. */
export function buildLuckyCoin(mapSize = 512, studio = null) {
	return buildCoinOf(
		mapSize,
		(ctx, size, grow) => drawClover(ctx, size, 0.66, grow),
		true,
		studio
	);
}

function buildKind(kind, mapSize, studio) {
	if (kind === "gems") {
		return buildGem();
	}
	if (kind === "luckycoins") {
		return buildLuckyCoin(mapSize, studio);
	}
	return buildCoin(mapSize, studio);
}

/**
 * One WebGL context that draws the currencies. `use` picks the currency,
 * `pose` turns it, `draw` renders and copies the frame into a 2D canvas of
 * any size.
 */
export class CoinStage {
	constructor({ mapSize = 512, preserve = false, kind = "credits" } = {}) {
		this.canvas = document.createElement("canvas");
		this.renderer = new WebGLRenderer({
			alpha: true,
			antialias: true,
			canvas: this.canvas,
			powerPreference: "low-power",
			premultipliedAlpha: true,
			preserveDrawingBuffer: preserve,
		});
		this.renderer.setClearColor(0x00_00_00, 0);
		this.renderer.outputColorSpace = SRGBColorSpace;
		this.renderer.toneMapping = ACESFilmicToneMapping;
		this.renderer.toneMappingExposure = 1.15;
		this.scene = new Scene();
		const pmrem = new PMREMGenerator(this.renderer);
		this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
		pmrem.dispose();
		this.studio = studioEnvironment(this.renderer);
		this.scene.environment = this.envMap;
		this.scene.environmentIntensity = 1.25;
		this.camera = new PerspectiveCamera(24, 1, 0.1, 20);
		this.camera.position.set(0, 0, 5.15);
		const key = new DirectionalLight(0xff_f1_d6, 2.2);
		key.position.set(-2.5, 3, 4);
		const fill = new DirectionalLight(0xff_d0_8a, 0.6);
		fill.position.set(3, -1.5, 2);
		this.sweep = new DirectionalLight(0xff_ff_ff, 0);
		this.sweep.position.set(0, 0, 4);
		this.scene.add(key, fill, this.sweep);
		this.mapSize = mapSize;
		this.models = {};
		this.kind = "";
		this.use(kind);
		this.size = 0;
	}

	/** Shows the currency `kind` (built the first time it is used). */
	use(kind) {
		const next = KINDS.includes(kind) ? kind : "credits";
		if (next === this.kind) {
			return;
		}
		if (!this.models[next]) {
			const model = buildKind(next, this.mapSize, this.studio);
			// A material's own envMapIntensity only counts with its own envMap
			// (the scene's environment uses scene.environmentIntensity).
			model.traverse((o) => {
				const mat = o.isMesh ? o.material : null;
				if (mat && !mat.envMap && mat.envMapIntensity !== 1) {
					o.material.envMap = this.envMap;
				}
			});
			this.models[next] = model;
			this.scene.add(model);
		}
		for (const [name, model] of Object.entries(this.models)) {
			model.visible = name === next;
		}
		this.kind = next;
		this.coin = this.models[next];
	}

	/**
	 * Poses the current currency: `yaw` turns it about its upright axis
	 * (radians), `sweep` (0..1) runs the sweep light across the face once.
	 */
	pose(yaw, sweep = -1, tilt = POSES[this.kind].tilt) {
		this.coin.rotation.set(tilt, yaw, 0);
		if (sweep >= 0 && sweep <= 1) {
			const s = sweep * 2 - 1;
			this.sweep.position.set(s * 5, 1.2 - s * 1.5, 3);
			this.sweep.intensity = 3.2 * Math.sin(sweep * Math.PI);
		} else {
			this.sweep.intensity = 0;
		}
	}

	/** Poses the current currency `angle` radians past its rest pose. */
	turn(angle, sweep = -1) {
		this.pose(POSES[this.kind].yaw + angle, sweep);
	}

	/** Renders a `px` square frame; returns the WebGL canvas. */
	render(px) {
		if (px !== this.size) {
			this.renderer.setPixelRatio(1);
			this.renderer.setSize(px, px, false);
			this.size = px;
		}
		this.renderer.render(this.scene, this.camera);
		return this.canvas;
	}

	/** Renders and copies the frame into a 2D canvas context. */
	draw(ctx, px) {
		const frame = this.render(px);
		ctx.clearRect(0, 0, px, px);
		ctx.drawImage(frame, 0, 0, px, px);
	}

	dispose() {
		for (const model of Object.values(this.models)) {
			model.traverse((o) => {
				if (o.isMesh) {
					o.geometry.dispose();
					for (const key of ["map", "normalMap", "roughnessMap"]) {
						o.material[key]?.dispose();
					}
					o.material.dispose();
				}
			});
		}
		this.envMap.dispose();
		this.studio.dispose();
		this.renderer.dispose();
		this.renderer.forceContextLoss();
	}
}

/** A 2D canvas of `px` square, drawn 4x larger and halved down for clean edges. */
function supersampled(stage, px) {
	let size = px * 4;
	let src = document.createElement("canvas");
	src.width = size;
	src.height = size;
	stage.draw(src.getContext("2d"), size);
	while (size > px) {
		const next = Math.max(px, size / 2);
		const dst = document.createElement("canvas");
		dst.width = next;
		dst.height = next;
		const ctx = dst.getContext("2d");
		ctx.imageSmoothingQuality = "high";
		ctx.drawImage(src, 0, 0, next, next);
		src = dst;
		size = next;
	}
	return src;
}

/** The still picture of the current currency (the inline icon), `px` square. */
export function renderStill(
	stage,
	px,
	yaw = POSES[stage.kind].yaw,
	sweep = 0.38
) {
	stage.pose(yaw, sweep);
	return supersampled(stage, px);
}

/**
 * One sprite loop of the current currency as a horizontal strip of `frames`
 * square frames of `px`, starting at the rest pose and ending one frame
 * before it comes round again (the small icons' CSS spin). Coins make a
 * full turn; the gem turns two facets, which looks the same and stays
 * smooth.
 */
export function renderSpinStrip(stage, px, frames) {
	const { span, yaw } = POSES[stage.kind];
	const strip = document.createElement("canvas");
	strip.width = px * frames;
	strip.height = px;
	const ctx = strip.getContext("2d");
	for (let i = 0; i < frames; i += 1) {
		const t = i / frames;
		stage.pose(yaw + t * span, t);
		ctx.drawImage(supersampled(stage, px), i * px, 0);
	}
	return strip;
}
