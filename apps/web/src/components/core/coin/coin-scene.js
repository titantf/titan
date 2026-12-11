// The titan.tf coin: a struck gold coin built in code (no model file). A
// lathed body with a raised, reeded rim, a recessed field on both faces and
// the titan mark embossed from a height map drawn at run time. Polished gold
// (metalness 1) lit by a room environment, a warm key light and a sweep
// light that slides across the metal.
//
// One CoinStage (one WebGL context) draws every live coin on a page: each
// coin is a 2D canvas the stage copies its frame into. The same scene makes
// the still and sprite-sheet pictures (apps/web/scripts/coin/render-coin.ts), so the
// small coins match the live ones.
import {
	ACESFilmicToneMapping,
	CanvasTexture,
	CircleGeometry,
	DirectionalLight,
	Group,
	LatheGeometry,
	Mesh,
	MeshPhysicalMaterial,
	NoColorSpace,
	PerspectiveCamera,
	PMREMGenerator,
	Scene,
	SRGBColorSpace,
	Vector2,
	Vector3,
	WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

import { drawLogo } from "./coin-logo.js";

/** Coin proportions (radius 1). */
const FIELD_R = 0.79;
const FIELD_Y = 0.062;
const RIM_Y = 0.1;
const REEDS = 96;
const REED_DEPTH = 0.011;
const SEGMENTS = REEDS * 4;

/** Rest pose: a three-quarter view that shows the rim's thickness. */
export const REST_YAW = -0.42;
export const REST_TILT = 0.16;

/** Gold looks (body colour, field and mark finish). */
export const GOLD = {
	color: 0xff_c2_3c,
	emboss: 0.035,
	fieldRoughness: 0.42,
	markRoughness: 0.1,
	rimRoughness: 0.2,
};

function bodyGeometry() {
	// Half profile from the field edge over the rim to the equator; mirrored.
	const top = [
		[FIELD_R, FIELD_Y],
		[FIELD_R + 0.012, FIELD_Y + 0.006],
		[FIELD_R + 0.03, RIM_Y - 0.008],
		[FIELD_R + 0.05, RIM_Y],
		[0.95, RIM_Y],
		[0.975, RIM_Y - 0.006],
		[0.992, RIM_Y - 0.02],
		[1, RIM_Y - 0.042],
		[1, 0.035],
		[1, 0.012],
	];
	const half = top.map(([r, y]) => new Vector2(r, y));
	const profile = [
		...half,
		...half
			.slice()
			.reverse()
			.map((p) => new Vector2(p.x, -p.y)),
	];
	const geo = new LatheGeometry(profile, SEGMENTS);
	// Reeding: ridges cut into the edge band.
	const pos = geo.getAttribute("position");
	const v = new Vector3();
	for (let i = 0; i < pos.count; i += 1) {
		v.fromBufferAttribute(pos, i);
		const r = Math.hypot(v.x, v.z);
		if (r > 0.999 && Math.abs(v.y) < RIM_Y - 0.03) {
			const phi = Math.atan2(v.x, v.z);
			const groove = 0.5 - 0.5 * Math.cos(phi * REEDS);
			const k = (r - REED_DEPTH * groove ** 2) / r;
			pos.setXYZ(i, v.x * k, v.y, v.z * k);
		}
	}
	geo.deleteAttribute("normal");
	geo.deleteAttribute("uv");
	const merged = mergeVertices(geo, 1e-5);
	merged.computeVertexNormals();
	return merged;
}

/**
 * The face maps: a height map of the mark (blurred so the emboss has
 * shoulders) turned into a normal map, and a roughness map with a polished
 * mark on a frosted field. Drawn once per stage.
 */
function faceMaps(size) {
	const height = document.createElement("canvas");
	height.width = size;
	height.height = size;
	const h = height.getContext("2d", { willReadFrequently: true });
	h.fillStyle = "#000";
	h.fillRect(0, 0, size, size);
	// Wide soft shoulders, then the crisp top of the mark.
	h.filter = `blur(${size / 90}px)`;
	h.globalAlpha = 0.55;
	drawLogo(h, size, 0.98, 30);
	h.filter = `blur(${size / 400}px)`;
	h.globalAlpha = 1;
	drawLogo(h, size, 0.98, 0);
	h.filter = "none";
	// A fine ring just inside the field edge, as struck coins have.
	h.strokeStyle = "rgba(255,255,255,0.5)";
	h.lineWidth = size / 260;
	h.beginPath();
	h.arc(size / 2, size / 2, size * 0.455, 0, Math.PI * 2);
	h.stroke();
	const src = h.getImageData(0, 0, size, size).data;

	const normal = document.createElement("canvas");
	normal.width = size;
	normal.height = size;
	const n = normal.getContext("2d");
	const out = n.createImageData(size, size);
	const rough = document.createElement("canvas");
	rough.width = size;
	rough.height = size;
	const r = rough.getContext("2d");
	const ro = r.createImageData(size, size);
	const at = (x, y) =>
		src[
			(Math.min(size - 1, Math.max(0, y)) * size +
				Math.min(size - 1, Math.max(0, x))) *
				4
		] / 255;
	const strength = (size / 512) * 5.5;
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
			const mark = Math.min(1, at(x, y) * 1.6);
			const g =
				(GOLD.fieldRoughness +
					(GOLD.markRoughness - GOLD.fieldRoughness) * mark) *
				255;
			ro.data[o] = g;
			ro.data[o + 1] = g;
			ro.data[o + 2] = g;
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
	return { normalMap, roughnessMap };
}

/** The coin as a group facing +Z (turn it with rotation.y). */
export function buildCoin(mapSize = 512) {
	const { normalMap, roughnessMap } = faceMaps(mapSize);
	const gold = {
		clearcoat: 0.35,
		clearcoatRoughness: 0.18,
		color: GOLD.color,
		metalness: 1,
	};
	const body = new Mesh(
		bodyGeometry(),
		new MeshPhysicalMaterial({ ...gold, roughness: GOLD.rimRoughness })
	);
	const faceMat = new MeshPhysicalMaterial({
		...gold,
		normalMap,
		normalScale: new Vector2(1, 1),
		roughness: 1,
		roughnessMap,
	});
	const faceGeo = new CircleGeometry(FIELD_R + 0.002, 128);
	const front = new Mesh(faceGeo, faceMat);
	front.rotation.x = -Math.PI / 2;
	front.position.y = FIELD_Y;
	const back = new Mesh(faceGeo, faceMat);
	back.rotation.x = Math.PI / 2;
	back.rotation.z = Math.PI;
	back.position.y = -FIELD_Y;
	const disc = new Group();
	disc.add(body, front, back);
	// Lay the coin on its edge, faces towards +Z / -Z.
	disc.rotation.x = Math.PI / 2;
	const coin = new Group();
	coin.add(disc);
	return coin;
}

/**
 * One WebGL context that draws coins. `draw` renders the coin at a turn
 * angle and copies the frame into a 2D canvas of any size.
 */
export class CoinStage {
	constructor({ mapSize = 512, preserve = false } = {}) {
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
		this.coin = buildCoin(mapSize);
		this.scene.add(this.coin);
		this.size = 0;
	}

	/**
	 * Poses the coin: `yaw` turns it about its upright axis (radians),
	 * `sweep` (0..1) runs the sweep light across the face once.
	 */
	pose(yaw, sweep = -1, tilt = REST_TILT) {
		this.coin.rotation.set(tilt, yaw, 0);
		if (sweep >= 0 && sweep <= 1) {
			const s = sweep * 2 - 1;
			this.sweep.position.set(s * 5, 1.2 - s * 1.5, 3);
			this.sweep.intensity = 3.2 * Math.sin(sweep * Math.PI);
		} else {
			this.sweep.intensity = 0;
		}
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
		this.coin.traverse((o) => {
			if (o.isMesh) {
				o.geometry.dispose();
				for (const key of ["normalMap", "roughnessMap"]) {
					o.material[key]?.dispose();
				}
				o.material.dispose();
			}
		});
		this.envMap.dispose();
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

/** The still picture of the coin (the inline icon), `px` square. */
export function renderStill(stage, px, yaw = REST_YAW, sweep = 0.38) {
	stage.pose(yaw, sweep);
	return supersampled(stage, px);
}

/**
 * One full turn as a horizontal strip of `frames` square frames of `px`,
 * starting and ending at the rest pose (the small coins' CSS spin).
 */
export function renderSpinStrip(stage, px, frames) {
	const strip = document.createElement("canvas");
	strip.width = px * frames;
	strip.height = px;
	const ctx = strip.getContext("2d");
	for (let i = 0; i < frames; i += 1) {
		const t = i / frames;
		stage.pose(REST_YAW + t * Math.PI * 2, t);
		ctx.drawImage(supersampled(stage, px), i * px, 0);
	}
	return strip;
}
