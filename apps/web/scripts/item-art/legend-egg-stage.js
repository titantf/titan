// The stage of the seven Legend Eggs (titan#1075, #1492): the light, soft glow
// and sparkle their pictures were first made with. Every other item is drawn
// on the matte stage in item-art-stage.js; keep changes to that look out of
// here, or the eggs no longer come out as they are in the shop.
import {
	ACESFilmicToneMapping,
	Box3,
	DirectionalLight,
	Group,
	PerspectiveCamera,
	PMREMGenerator,
	Scene,
	SRGBColorSpace,
	Vector3,
	WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { canvas2d, shrink } from "./item-art-stage.js";

/** A four-point sparkle of radius r at (x, y), drawn additively. */
export function sparkle(ctx, x, y, r, color = "255, 244, 200") {
	ctx.save();
	ctx.globalCompositeOperation = "lighter";
	const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 0.7);
	glow.addColorStop(0, `rgba(${color}, 0.9)`);
	glow.addColorStop(1, `rgba(${color}, 0)`);
	ctx.fillStyle = glow;
	ctx.fillRect(x - r, y - r, r * 2, r * 2);
	ctx.fillStyle = `rgba(${color}, 1)`;
	ctx.beginPath();
	const w = r * 0.13;
	ctx.moveTo(x, y - r);
	ctx.quadraticCurveTo(x + w, y - w, x + r, y);
	ctx.quadraticCurveTo(x + w, y + w, x, y + r);
	ctx.quadraticCurveTo(x - w, y + w, x - r, y);
	ctx.quadraticCurveTo(x - w, y - w, x, y - r);
	ctx.fill();
	ctx.restore();
}

/**
 * Draws one item into a `px` square canvas (supersampled 4x). `item`:
 *   build(font)       the model, any Object3D
 *   pose              { x, y, z } rotation in radians (XYZ)
 *   fit               share of the frame the model's longest side fills
 *   glow              [r, g, b] of the soft glow behind it
 *   overlay(ctx, at, size)  optional 2D touches over the render; at(v)
 *                     maps a model-space Vector3 to canvas pixels
 */
export function renderGlowItem(px, font, item) {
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
	scene.environmentIntensity = 0.6;
	const camera = new PerspectiveCamera(24, 1, 0.1, 20);
	camera.position.set(0, 0, 6.2);
	const key = new DirectionalLight(0xff_e6_c4, 2.6);
	key.position.set(-2.5, 3.2, 4);
	const fill = new DirectionalLight(0xc8_d8_ff, 0.5);
	fill.position.set(3, -1.5, 2);
	const rim = new DirectionalLight(0xff_e6_c0, 1.4);
	rim.position.set(2.5, 2.5, -3);
	scene.add(key, fill, rim);

	// Pose the model, then scale and centre it so its longest side on
	// screen fills `fit` of the frame.
	const model = item.build(font);
	model.rotation.set(item.pose.x, item.pose.y, item.pose.z, "XYZ");
	const holder = new Group();
	holder.add(model);
	scene.add(holder);
	holder.updateMatrixWorld(true);
	const box = new Box3().setFromObject(holder, true);
	const span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y);
	const view = 2 * 6.2 * Math.tan((12 * Math.PI) / 180);
	const scale = (view * (item.fit ?? 0.78)) / span;
	const centre = box.getCenter(new Vector3());
	holder.scale.setScalar(scale);
	holder.position.set(-centre.x * scale, -centre.y * scale, -centre.z * scale);
	holder.updateMatrixWorld(true);
	renderer.render(scene, camera);
	const at = (v) => {
		const p = v.clone().applyMatrix4(model.matrixWorld).project(camera);
		return [(p.x * 0.5 + 0.5) * big, (0.5 - p.y * 0.5) * big];
	};

	const [out, ctx] = canvas2d(big, big);
	halo(ctx, big, item.glow);
	ctx.drawImage(canvas, 0, 0);
	item.overlay?.(ctx, at, big);
	renderer.dispose();
	renderer.forceContextLoss();
	return shrink(out, px);
}

/** The soft glow behind an egg, `glow` as [r, g, b]. */
function halo(ctx, size, glow) {
	const [r, g, b] = glow;
	const fill = ctx.createRadialGradient(
		size / 2,
		size / 2,
		0,
		size / 2,
		size / 2,
		size * 0.5
	);
	fill.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.34)`);
	fill.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, 0.12)`);
	fill.addColorStop(0.85, `rgba(${r}, ${g}, ${b}, 0)`);
	ctx.fillStyle = fill;
	ctx.fillRect(0, 0, size, size);
}
