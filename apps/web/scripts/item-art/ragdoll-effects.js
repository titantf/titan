// Fire and lightning for the Death Ragdoll pictures (ragdoll-scene.js), drawn
// flat and matte like the fire on TF2's own backpack icons.
import { noise } from "./item-art-stage.js";

const FIRE = ["#a92c10", "#e2601a", "#f59a2c", "#fbd669"];

/** One tongue of fire: its foot at (x, y), `h` high, leaning by `lean`. */
function tongue(ctx, x, y, w, h, lean) {
	ctx.beginPath();
	ctx.moveTo(x - w / 2, y);
	ctx.bezierCurveTo(
		x - w * 0.75,
		y - h * 0.42,
		x - w * 0.05 + lean * 0.3,
		y - h * 0.55,
		x + lean,
		y - h
	);
	ctx.bezierCurveTo(
		x + w * 0.2 + lean * 0.5,
		y - h * 0.62,
		x + w * 0.85,
		y - h * 0.4,
		x + w / 2,
		y
	);
	ctx.quadraticCurveTo(x, y + w * 0.35, x - w / 2, y);
	ctx.fill();
}

/** A fire on the line `y`, `height` high in the middle (shares of the frame). */
export function flames(ctx, size, { count, height, seed, y }) {
	const rand = noise(seed);
	const tongues = Array.from({ length: count }, (_, k) => {
		const across = ((k + 0.5) / count) * 2 - 1;
		const tall = height * (1 - across * across * 0.72) * (0.62 + rand() * 0.42);
		return {
			h: tall * size,
			lean: (rand() - 0.5) * 0.12 * size,
			w: (0.11 + rand() * 0.07) * size,
			x: (0.5 + across * 0.36) * size,
		};
	});
	// Colour by colour, so the tongues melt into one fire.
	FIRE.forEach((colour, layer) => {
		ctx.fillStyle = colour;
		const part = 1 - layer * 0.22;
		const foot = (y - layer * 0.012) * size;
		for (const t of tongues) {
			tongue(ctx, t.x, foot, t.w * part, t.h * part, t.lean * part);
		}
		ctx.beginPath();
		ctx.ellipse(
			size / 2,
			foot,
			size * 0.4 * (1 - layer * 0.09),
			size * 0.03,
			0,
			0,
			7
		);
		ctx.fill();
	});
}

/** A lightning bolt between two points (shares of the frame). */
export function bolt(ctx, size, from, to, seed) {
	const rand = noise(seed);
	const steps = 7;
	const nx = -(to[1] - from[1]);
	const ny = to[0] - from[0];
	const points = Array.from({ length: steps + 1 }, (_, k) => {
		const t = k / steps;
		const off = k % steps === 0 ? 0 : (k % 2 ? 1 : -1) * (0.08 + rand() * 0.14);
		return [
			(from[0] + (to[0] - from[0]) * t + nx * off) * size,
			(from[1] + (to[1] - from[1]) * t + ny * off) * size,
		];
	});
	ctx.save();
	ctx.lineCap = "round";
	ctx.lineJoin = "miter";
	for (const [colour, width] of [
		["#1d5fc4", 0.03],
		["#8fd3ff", 0.018],
		["#ffffff", 0.008],
	]) {
		ctx.strokeStyle = colour;
		ctx.lineWidth = width * size;
		ctx.beginPath();
		for (const [x, yy] of points) {
			ctx.lineTo(x, yy);
		}
		ctx.stroke();
	}
	ctx.restore();
}

/** Round puffs { x, y, r } (shares of the frame) in one matte cloud. */
function cloud(ctx, size, puffs, shades) {
	shades.forEach((shade, layer) => {
		ctx.fillStyle = shade;
		for (const { r, x, y } of puffs) {
			ctx.beginPath();
			ctx.arc(
				(x - layer * r * 0.13) * size,
				(y - layer * r * 0.15) * size,
				r * (1 - layer * 0.24) * size,
				0,
				7
			);
			ctx.fill();
		}
	});
}

/** A blast in the lower left corner and the smoke it leaves up to a body. */
export function blast(ctx, size) {
	cloud(
		ctx,
		size,
		[
			{ r: 0.115, x: 0.3, y: 0.86 },
			{ r: 0.1, x: 0.14, y: 0.68 },
			{ r: 0.095, x: 0.33, y: 0.7 },
			{ r: 0.075, x: 0.43, y: 0.62 },
			{ r: 0.055, x: 0.49, y: 0.54 },
		],
		["#5d5650", "#8b8279", "#b5aca0"]
	);
	cloud(
		ctx,
		size,
		[
			{ r: 0.12, x: 0.19, y: 0.82 },
			{ r: 0.08, x: 0.09, y: 0.88 },
			{ r: 0.075, x: 0.26, y: 0.72 },
			{ r: 0.07, x: 0.29, y: 0.91 },
		],
		FIRE
	);
}
