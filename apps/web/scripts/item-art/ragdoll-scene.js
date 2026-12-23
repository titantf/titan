// The Death Ragdoll items (titan#1485): what a body looks like when a player
// dies. Each picture is one of TF2's own mercenaries (the TF2 Wiki's class
// renders, merc-render.js) painted the way the game shows that death. Every
// item has its own class, so they are easy to tell apart in a list.
import { canvas2d, noise } from "./item-art-stage.js";
import { place, wikiRender } from "./merc-render.js";
import { blast, bolt, flames } from "./ragdoll-effects.js";

const clamp = (v) => Math.min(1, Math.max(0, v));
const light = (px, i) =>
	(px[i] * 0.35 + px[i + 1] * 0.5 + px[i + 2] * 0.15) / 255;

/** The colour at `t` (0 to 1) on a ramp of [r, g, b] stops. */
function ramp(stops, t) {
	const at = clamp(t) * (stops.length - 1);
	const k = Math.min(stops.length - 2, Math.floor(at));
	return stops[k].map((v, c) => v + (stops[k + 1][c] - v) * (at - k));
}

/** `render` with each pixel changed by paint(px, i, x, y), x and y 0 to 1. */
function painted(render, paint) {
	const [out, ctx] = canvas2d(render.width, render.height);
	ctx.drawImage(render, 0, 0);
	const image = ctx.getImageData(0, 0, out.width, out.height);
	for (let i = 0; i < image.data.length; i += 4) {
		const n = i / 4;
		const x = (n % out.width) / out.width;
		paint(image.data, i, x, Math.floor(n / out.width) / out.height);
	}
	ctx.putImageData(image, 0, 0);
	return out;
}

/** The render in the shades of `stops`; `bright` lifts its dark parts. */
const tinted = (render, stops, bright = 1, keep = 0) =>
	painted(render, (px, i) => {
		const to = ramp(stops, light(px, i) ** 0.7 * bright);
		for (let k = 0; k < 3; k += 1) {
			px[i + k] = px[i + k] * keep + to[k] * (1 - keep);
		}
	});

/** A body in the box, turned by `turn` radians round the box's middle. */
function turned(ctx, size, render, box, turn, options = {}) {
	const cx = (box.x + box.w / 2) * size;
	const cy = (box.y + box.h / 2) * size;
	ctx.save();
	ctx.translate(cx, cy);
	ctx.rotate(turn);
	ctx.translate(-cx, -cy);
	place(ctx, size, render, box, options);
	ctx.restore();
}

/** A picture of one class render: `paint` makes its look once, `draw` it. */
function body(file, paint, draw) {
	let render = null;
	return {
		draw: (ctx, size) => draw(ctx, size, render),
		async load() {
			render = paint(await wikiRender(file));
		},
	};
}

const FULL = { h: 0.94, w: 0.94, x: 0.03, y: 0.03 };
const standing = (ctx, size, render) =>
	place(ctx, size, render, FULL, { shadow: true });

const GOLD = [
	[52, 28, 4],
	[134, 82, 14],
	[214, 150, 34],
	[250, 208, 84],
	[255, 246, 200],
];
const ICE = [
	[38, 78, 122],
	[84, 146, 196],
	[146, 204, 236],
	[208, 238, 252],
	[255, 255, 255],
];
const CHAR = [
	[14, 10, 9],
	[52, 34, 26],
	[120, 66, 34],
	[214, 120, 48],
];
const SHOCK = [
	[8, 20, 58],
	[22, 66, 150],
	[80, 160, 240],
	[214, 244, 255],
];
const ASH = [
	[38, 36, 36],
	[86, 83, 81],
	[140, 136, 132],
	[196, 192, 186],
];
const PLASMA = [
	[96, 24, 4],
	[214, 82, 12],
	[255, 160, 52],
	[255, 240, 190],
];

/**
 * The body eaten away in grains from the line `edge` (share of its height) on
 * down; the grains near the line are `glow`. `reach` is how far it frays.
 */
function eaten(render, { edge, glow, grain, reach, seed, up = false }) {
	const rand = noise(seed);
	const cols = Math.ceil(render.width / grain);
	const rows = Math.ceil(render.height / grain);
	const field = Array.from({ length: cols * rows }, () => rand());
	return painted(render, (px, i, x, y) => {
		const col = Math.floor((x * render.width) / grain);
		const row = Math.floor((y * render.height) / grain);
		const past = ((up ? edge - y : y - edge) / reach) * 0.5 + 0.5;
		const keep = field[row * cols + col] - clamp(past);
		if (keep < 0 || past >= 1) {
			px[i + 3] = 0;
		} else if (past > 0) {
			const heat = clamp(past * 1.6);
			for (let k = 0; k < 3; k += 1) {
				px[i + k] += (glow[k] - px[i + k]) * heat;
			}
		}
	});
}

/** The part of `render` inside the polygon (shares of its size). */
function piece(render, points) {
	const [out, ctx] = canvas2d(render.width, render.height);
	ctx.beginPath();
	for (const [x, y] of points) {
		ctx.lineTo(x * render.width, y * render.height);
	}
	ctx.closePath();
	ctx.clip();
	ctx.drawImage(render, 0, 0);
	return out;
}

/** Draws pieces apart: each { at, move: [x, y], points, turn }. */
function apart(ctx, size, render, box, pieces) {
	const scale = Math.min(
		(box.w * size) / render.width,
		(box.h * size) / render.height
	);
	const w = render.width * scale;
	const h = render.height * scale;
	const left = (box.x + box.w / 2) * size - w / 2;
	const top = (box.y + box.h / 2) * size - h / 2;
	for (const { move, points, turn } of pieces) {
		const cx = points.reduce((s, p) => s + p[0], 0) / points.length;
		const cy = points.reduce((s, p) => s + p[1], 0) / points.length;
		ctx.save();
		ctx.shadowColor = "rgba(0, 0, 0, 0.4)";
		ctx.shadowBlur = size * 0.015;
		ctx.translate(left + (cx + move[0]) * w, top + (cy + move[1]) * h);
		ctx.rotate(turn);
		ctx.drawImage(piece(render, points), -cx * w, -cy * h, w, h);
		ctx.restore();
	}
}

export const ragdollGold = body(
	"0/08/Heavy.png",
	(r) => tinted(r, GOLD, 1.12),
	standing
);

export const ragdollIce = body(
	"3/36/Spy.png",
	(r) => tinted(r, ICE, 1.1),
	standing
);

export const ragdollBurning = body(
	"6/69/Scout.png",
	(r) => tinted(r, CHAR, 1.05, 0.35),
	(ctx, size, render) => {
		const box = { h: 0.8, w: 0.8, x: 0.08, y: 0.16 };
		flames(ctx, size, { count: 15, height: 0.62, seed: 5, y: 0.93 });
		turned(ctx, size, render, box, 0.5, { shadow: true });
		flames(ctx, size, { count: 11, height: 0.26, seed: 12, y: 0.97 });
	}
);

export const ragdollElectrocuted = body(
	"d/d8/Engineer.png",
	(r) => tinted(r, SHOCK, 1.15, 0.12),
	(ctx, size, render) => {
		bolt(ctx, size, [0.2, 0.1], [0.44, 0.5], 3);
		bolt(ctx, size, [0.86, 0.26], [0.55, 0.62], 8);
		turned(ctx, size, render, FULL, -0.12, { shadow: true });
		bolt(ctx, size, [0.3, 0.36], [0.68, 0.52], 21);
		bolt(ctx, size, [0.36, 0.72], [0.62, 0.9], 34);
	}
);

export const ragdollAsh = body(
	"c/c8/Pyro.png",
	(r) =>
		eaten(tinted(r, ASH, 1), {
			edge: 0.72,
			glow: [70, 66, 64],
			grain: 9,
			reach: 0.22,
			seed: 6,
		}),
	(ctx, size, render) => {
		place(ctx, size, render, { h: 1, w: 0.9, x: 0.05, y: 0.02 }, {});
		ashPile(ctx, size);
	}
);

/** A heap of grey ash along the bottom of the picture. */
function ashPile(ctx, size) {
	const rand = noise(19);
	for (let k = 0; k < 5200; k += 1) {
		const across = (rand() + rand() + rand()) / 1.5 - 1;
		const top = 0.17 * Math.exp(-((across / 0.42) ** 2));
		const down = rand();
		const grey = 176 - down * 104 + rand() * 34 - Math.max(0, across) * 40;
		ctx.fillStyle = `rgb(${grey}, ${grey - 3}, ${grey - 6})`;
		ctx.beginPath();
		ctx.arc(
			(0.5 + across * 0.44) * size,
			(0.95 - top * (1 - down)) * size,
			(0.004 + rand() * 0.007) * size,
			0,
			7
		);
		ctx.fill();
	}
}

export const ragdollDissolve = body(
	"2/26/Medic.png",
	(r) => {
		// Glowing plasma from the feet up, his own colours still at the top.
		const mixed = painted(r, (px, i, _x, y) => {
			const m = clamp((y - 0.22) / 0.4);
			const to = ramp(PLASMA, light(px, i) ** 0.7);
			for (let k = 0; k < 3; k += 1) {
				px[i + k] += (to[k] - px[i + k]) * m;
			}
		});
		return eaten(mixed, {
			edge: 0.74,
			glow: [255, 214, 120],
			grain: 13,
			reach: 0.3,
			seed: 9,
		});
	},
	(ctx, size, render) => {
		place(ctx, size, render, { h: 1, w: 0.94, x: 0.03, y: 0.03 }, {});
	}
);

const CHUNKS = [
	{
		move: [-0.02, -0.07],
		points: [
			[0.2, -0.05],
			[0.9, -0.05],
			[0.8, 0.17],
			[0.3, 0.13],
		],
		turn: -0.16,
	},
	{
		move: [-0.13, -0.01],
		points: [
			[-0.05, 0.1],
			[0.3, 0.13],
			[0.42, 0.42],
			[-0.05, 0.5],
		],
		turn: -0.14,
	},
	{
		move: [0.02, 0],
		points: [
			[0.3, 0.13],
			[0.62, 0.15],
			[0.66, 0.44],
			[0.42, 0.42],
		],
		turn: 0.05,
	},
	{
		move: [0.15, -0.02],
		points: [
			[0.62, 0.15],
			[1.05, 0.1],
			[1.05, 0.56],
			[0.66, 0.44],
		],
		turn: 0.17,
	},
	{
		move: [-0.1, 0.06],
		points: [
			[-0.05, 0.5],
			[0.42, 0.42],
			[0.52, 0.72],
			[-0.05, 0.78],
		],
		turn: 0.1,
	},
	{
		move: [0.1, 0.05],
		points: [
			[0.42, 0.42],
			[0.66, 0.44],
			[1.05, 0.56],
			[1.05, 0.74],
			[0.52, 0.72],
		],
		turn: -0.12,
	},
	{
		move: [-0.14, 0.09],
		points: [
			[-0.05, 0.78],
			[0.52, 0.72],
			[0.5, 1.05],
			[-0.05, 1.05],
		],
		turn: 0.2,
	},
	{
		move: [0.13, 0.09],
		points: [
			[0.52, 0.72],
			[1.05, 0.74],
			[1.05, 1.05],
			[0.5, 1.05],
		],
		turn: -0.2,
	},
];
const CHUNK_BOX = { h: 0.82, w: 0.66, x: 0.17, y: 0.08 };

export const ragdollShatter = body(
	"0/08/Heavy.png",
	(r) => tinted(r, PLASMA, 1.05, 0.25),
	(ctx, size, render) => apart(ctx, size, render, CHUNK_BOX, CHUNKS)
);

export const ragdollGibs = body(
	"f/fd/Demoman.png",
	(r) => r,
	(ctx, size, render) => apart(ctx, size, render, CHUNK_BOX, CHUNKS)
);

/** How much of the Sniper the picture shows: down to his hands. */
const BUST = 0.67;
/** The cut under his hat and chin, along his collar (shares of the bust). */
const NECK = [
	[0.55, 0.36],
	[0.64, 0.385],
	[0.655, 0.41],
	[0.672, 0.437],
	[0.7, 0.449],
	[0.722, 0.438],
	[0.745, 0.415],
	[0.765, 0.392],
	[0.773, 0.372],
];
/** Drops between the neck and the head: { x, y, r }, shares of the frame. */
const DROPS = [
	{ r: 0.016, x: 0.685, y: 0.375 },
	{ r: 0.012, x: 0.715, y: 0.335 },
	{ r: 0.009, x: 0.74, y: 0.3 },
];

export const ragdollDecapitated = body(
	"8/8f/Sniper.png",
	(r) => {
		const [out, ctx] = canvas2d(r.width, Math.round(r.height * BUST));
		ctx.drawImage(r, 0, 0);
		return out;
	},
	(ctx, size, render) => {
		const box = { h: 0.97, w: 0.76, x: 0.1, y: 0.03 };
		// The neck, seen where the head was.
		const w = (box.h * render.width) / render.height;
		const left = box.x + (box.w - w) / 2;
		for (const [colour, r] of [
			["#7d1a16", 0.062],
			["#b8322a", 0.048],
			["#eadfc4", 0.018],
		]) {
			ctx.fillStyle = colour;
			ctx.beginPath();
			ctx.ellipse(
				(left + 0.705 * w) * size,
				(box.y + 0.43 * box.h) * size,
				r * size,
				r * 0.55 * size,
				0,
				0,
				7
			);
			ctx.fill();
		}
		apart(ctx, size, render, box, [
			{
				move: [0, 0],
				points: [
					[-0.05, -0.05],
					[0.55, -0.05],
					...NECK,
					[0.787, 0.395],
					[0.805, 0.413],
					[1.05, 0.413],
					[1.05, 1.05],
					[-0.05, 1.05],
				],
				turn: 0,
			},
			{
				move: [0.17, -0.17],
				points: [[0.55, 0.2], ...NECK, [0.8, 0.345], [0.9, 0.33], [0.9, 0.2]],
				turn: 0.3,
			},
		]);
		ctx.fillStyle = "#b8322a";
		for (const { r, x, y } of DROPS) {
			ctx.beginPath();
			ctx.arc(x * size, y * size, r * size, 0, 7);
			ctx.fill();
		}
	}
);

export const ragdollLaunch = body(
	"7/7b/Soldier.png",
	(r) => r,
	(ctx, size, render) => {
		blast(ctx, size);
		const box = { h: 0.74, w: 0.74, x: 0.21, y: 0.07 };
		turned(ctx, size, render, box, 0.8, { shadow: true });
	}
);

export const ragdollRandom = body(
	"6/69/Scout.png",
	(r) =>
		painted(r, (px, i) => {
			const v = 62 + light(px, i) * 78;
			px[i] = v;
			px[i + 1] = v * 0.95;
			px[i + 2] = v * 0.9;
		}),
	(ctx, size, render) => {
		standing(ctx, size, render);
		ctx.save();
		ctx.font = `${size * 0.5}px ItemDisplay`;
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.lineJoin = "round";
		ctx.lineWidth = size * 0.035;
		ctx.strokeStyle = "#3a2410";
		ctx.fillStyle = "#e7b53b";
		ctx.strokeText("?", size * 0.5, size * 0.52);
		ctx.fillText("?", size * 0.5, size * 0.52);
		ctx.restore();
	}
);
