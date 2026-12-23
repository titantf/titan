// The shared stage for the shop item pictures (titan#1048-#1051, #1428). Every
// picture has to sit next to TF2's own backpack icons and the shop's older
// items, so they all share one look: a single object seen three-quarters on,
// matte paint, one soft warm light from the upper left and a clear
// background. No glow behind it, no sparkles, no confetti or drawn effects.
// Only the Legend Eggs keep an older look (legend-egg-stage.js, titan#1492).
//
// Each item is a small scene file that hands renderItem() a model and a pose.
// Items that are real game models (titan#1130) fetch them in load() first and
// keep their own textures; items made of finished renders (TF2 Wiki) use
// composeItem(). render-item-art.ts draws them in headless Chromium.
import {
	ACESFilmicToneMapping,
	Box3,
	CanvasTexture,
	DirectionalLight,
	Group,
	HemisphereLight,
	NoColorSpace,
	PerspectiveCamera,
	PMREMGenerator,
	Scene,
	SRGBColorSpace,
	Vector3,
	WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

/** A stable 0..1 noise, so every render looks the same. */
export function noise(seed) {
	const M = 4_294_967_296;
	let s = ((seed % M) + M) % M;
	return () => {
		s = (s * 1_664_525 + 1_013_904_223) % M;
		return s / M;
	};
}

/** A 2D canvas and its context. */
export function canvas2d(w, h) {
	const c = document.createElement("canvas");
	c.width = w;
	c.height = h;
	return [c, c.getContext("2d", { willReadFrequently: true })];
}

/** A colour texture from a canvas. */
export function colorTexture(canvas) {
	const t = new CanvasTexture(canvas);
	t.colorSpace = SRGBColorSpace;
	t.anisotropy = 8;
	return t;
}

/**
 * A normal map from a grey height canvas (white is high). `strength` scales
 * the slopes; `wrapX` treats the left and right edges as joined (for maps
 * that wrap around a lathe).
 */
export function normalFromHeight(heightCanvas, strength, wrapX = false) {
	const w = heightCanvas.width;
	const h = heightCanvas.height;
	const height = heightCanvas
		.getContext("2d", { willReadFrequently: true })
		.getImageData(0, 0, w, h).data;
	const at = (x, y) => {
		const xx = wrapX ? (x + w) % w : Math.min(w - 1, Math.max(0, x));
		const yy = Math.min(h - 1, Math.max(0, y));
		return height[(yy * w + xx) * 4] / 255;
	};
	const [normal, n] = canvas2d(w, h);
	const no = n.createImageData(w, h);
	for (let y = 0; y < h; y += 1) {
		for (let x = 0; x < w; x += 1) {
			const o = (y * w + x) * 4;
			const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
			const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
			const len = Math.hypot(dx, dy, 1);
			no.data[o] = ((-dx / len) * 0.5 + 0.5) * 255;
			no.data[o + 1] = ((dy / len) * 0.5 + 0.5) * 255;
			no.data[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
			no.data[o + 3] = 255;
		}
	}
	n.putImageData(no, 0, 0);
	const t = new CanvasTexture(normal);
	t.colorSpace = NoColorSpace;
	t.anisotropy = 8;
	return t;
}

/** A render or icon fetched through render-item-art.ts (/remote/<host>/...). */
export async function remoteImage(path) {
	const image = new Image();
	image.src = `/remote/${path}`;
	await image.decode();
	return image;
}

/** A TF2 Wiki image ("6/69/Scout.png", its address there) for remoteImage(). */
export const wikiFile = (path) => `wiki.teamfortress.com/w/images/${path}`;

/** An image cut to its visible pixels, as a canvas. */
export function trimmed(image) {
	const w = image.naturalWidth ?? image.width;
	const h = image.naturalHeight ?? image.height;
	const [full, f] = canvas2d(w, h);
	f.drawImage(image, 0, 0);
	const { data } = f.getImageData(0, 0, w, h);
	const box = [w, h, 0, 0];
	for (let i = 3; i < data.length; i += 4) {
		if (data[i] > 12) {
			const x = ((i - 3) / 4) % w;
			const y = Math.floor((i - 3) / 4 / w);
			box[0] = Math.min(box[0], x);
			box[1] = Math.min(box[1], y);
			box[2] = Math.max(box[2], x + 1);
			box[3] = Math.max(box[3], y + 1);
		}
	}
	const [out, o] = canvas2d(box[2] - box[0], box[3] - box[1]);
	o.drawImage(full, -box[0], -box[1]);
	return out;
}

/** Halves a canvas down to `px` square with high quality smoothing. */
export function shrink(src, px) {
	let out = src;
	let size = src.width;
	while (size > px) {
		const next = Math.max(px, size / 2);
		const [dst, c] = canvas2d(next, next);
		c.imageSmoothingQuality = "high";
		c.drawImage(out, 0, 0, next, next);
		out = dst;
		size = next;
	}
	return out;
}

/**
 * TF2 paints its props matte: no lacquer, little mirror shine, metal that
 * reads by its colour. Glass (transparent) keeps its own finish.
 */
function matte(model) {
	const seen = new Set();
	model.traverse((o) => {
		for (const m of [o.material ?? []].flat()) {
			if (!(seen.has(m) || m.transparent)) {
				seen.add(m);
				m.clearcoat = 0;
				m.metalness = Math.min(m.metalness, 0.4);
				m.roughness = Math.max(m.roughness, 0.62);
			}
		}
	});
}

/**
 * Draws one item into a `px` square canvas (supersampled 4x). `item`:
 *   build(font)       the model, any Object3D
 *   pose              { x, y, z } rotation in radians (XYZ)
 *   fit               share of the frame the model's longest side fills
 *   shift             [x, y] move off the centre, as shares of the frame
 *   real              a game model with its own textures: left as it is
 *   overlay(ctx, size)  optional finished renders laid over the model
 */
export function renderItem(px, font, item) {
	const big = px * 4;
	const canvas = document.createElement("canvas");
	const renderer = new WebGLRenderer({
		alpha: true,
		antialias: true,
		canvas,
		premultipliedAlpha: true,
		preserveDrawingBuffer: true,
	});
	renderer.setPixelRatio(1);
	renderer.setSize(big, big, false);
	renderer.setClearColor(0x00_00_00, 0);
	renderer.outputColorSpace = SRGBColorSpace;
	renderer.toneMapping = ACESFilmicToneMapping;
	renderer.toneMappingExposure = 0.95;
	const scene = new Scene();
	const pmrem = new PMREMGenerator(renderer);
	scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
	pmrem.dispose();
	scene.environmentIntensity = 0.4;
	const camera = new PerspectiveCamera(24, 1, 0.1, 20);
	camera.position.set(0, 0, 6.2);
	const key = new DirectionalLight(0xff_ec_d2, 2.4);
	key.position.set(-2.5, 3.2, 4);
	const fill = new DirectionalLight(0xc8_d8_ff, 0.45);
	fill.position.set(3, -1.5, 2);
	const rim = new DirectionalLight(0xff_e6_c0, 1.2);
	rim.position.set(2.5, 2.5, -3);
	// Lighter from above, darker underneath, as TF2 paints its textures.
	scene.add(key, fill, rim, new HemisphereLight(0xff_f4_e4, 0x3a_30_2c, 0.7));

	// Pose the model, then scale and centre it so its longest side on
	// screen fills `fit` of the frame.
	const model = item.build(font);
	if (!item.real) {
		matte(model);
	}
	model.rotation.set(item.pose.x, item.pose.y, item.pose.z, "XYZ");
	const holder = new Group();
	holder.add(model);
	scene.add(holder);
	holder.updateMatrixWorld(true);
	const box = new Box3().setFromObject(holder, true);
	const span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y);
	const view = 2 * 6.2 * Math.tan((12 * Math.PI) / 180);
	const scale = (view * (item.fit ?? 0.84)) / span;
	const centre = box.getCenter(new Vector3());
	const [sx, sy] = item.shift ?? [0, 0];
	holder.scale.setScalar(scale);
	holder.position.set(
		-centre.x * scale + sx * view,
		-centre.y * scale - sy * view,
		-centre.z * scale
	);
	holder.updateMatrixWorld(true);
	renderer.render(scene, camera);

	const [out, ctx] = canvas2d(big, big);
	ctx.imageSmoothingQuality = "high";
	// The game's paints are a step duller than pure sRGB ones.
	ctx.filter = item.real ? "none" : "saturate(0.88)";
	ctx.drawImage(canvas, 0, 0);
	ctx.filter = "none";
	item.overlay?.(ctx, big);
	renderer.dispose();
	renderer.forceContextLoss();
	return shrink(out, px);
}

/**
 * Draws an item made of finished renders (no 3D model to light) into a `px`
 * square canvas. `item.draw(ctx, size)` draws them onto the size x size
 * canvas.
 */
export function composeItem(px, item) {
	const big = px * 4;
	const [out, ctx] = canvas2d(big, big);
	ctx.imageSmoothingQuality = "high";
	item.draw(ctx, big);
	return shrink(out, px);
}
