// The seven Legend Eggs (titan#1075), one per legend of Defeat the 7
// Legends, built in code: glossy eggs painted in each legend's team colours.
// They keep their own glow and shine (titan#1492), so they are drawn on
// legend-egg-stage.js and not on the matte stage of the other items.
//
//   shell    a team-coloured egg (RED or BLU) with a painted zigzag band
//            low down and a thin band near the top
//   emblem   the legend's class sign painted big on the front: Medic cross
//            (I), ammo belt (II), rocket (III), flame (IV), crosshair (V),
//            wrench (VI) and a balaclava (VII); the roster itself stays data
//   numeral  the legend's Roman numeral in raised gold under the emblem
//   cracks   hatching cracks at the top, lit from inside
//
// 2D touches: a burst of light and a sparkle where the top crack opens.
import {
	LatheGeometry,
	Mesh,
	MeshPhysicalMaterial,
	Vector2,
	Vector3,
} from "three";
import {
	canvas2d,
	colorTexture,
	noise,
	normalFromHeight,
} from "./item-art-stage.js";
import { EMBLEMS, GOLD, TEAMS } from "./legend-egg-emblems.js";
import { sparkle } from "./legend-egg-stage.js";

/** Egg half height and widest radius. */
const H = 1;
const R = 0.74;
const MW = 2048;
const MH = 1024;
const SX = MW / (2 * Math.PI * R);
const SY = MH / Math.PI;

/** The pose turns the egg a little: shift the front art to face the camera. */
const FX = -0.21;

function profile() {
	const pts = [];
	const n = 120;
	for (let j = 0; j <= n; j += 1) {
		const t = (j / n) * Math.PI;
		const r = R * Math.sin(t) * (1 + 0.13 * Math.cos(t));
		pts.push(new Vector2(Math.max(r, 1e-4), -Math.cos(t) * H));
	}
	return pts;
}

/** Runs `draw` with the canvas set to surface units on the front (y up). */
function onFront(ctx, draw) {
	ctx.save();
	ctx.translate(MW / 2 + FX * SX, MH * 0.45);
	ctx.scale(SX, -SY);
	draw();
	ctx.restore();
}

/** Hatching cracks across the top, in surface units. */
const CRACKS = [
	[
		[-0.42, 0.62],
		[-0.3, 0.7],
		[-0.18, 0.64],
		[-0.06, 0.76],
		[0.06, 0.7],
		[0.18, 0.8],
		[0.3, 0.72],
		[0.44, 0.78],
	],
	[
		[0.06, 0.7],
		[0.1, 0.86],
		[0.04, 0.98],
	],
	[
		[-0.3, 0.7],
		[-0.36, 0.84],
	],
	[
		[0.44, 0.78],
		[0.56, 0.7],
	],
];

function strokeCracks(ctx, width) {
	ctx.lineWidth = width;
	ctx.lineJoin = "miter";
	ctx.lineCap = "round";
	for (const crack of CRACKS) {
		ctx.beginPath();
		for (const [i, [x, y]] of crack.entries()) {
			if (i) {
				ctx.lineTo(x, y);
			} else {
				ctx.moveTo(x, y);
			}
		}
		ctx.stroke();
	}
}

function zigzag(ctx, y, amp, teeth, width) {
	ctx.beginPath();
	for (let i = 0; i <= teeth * 2; i += 1) {
		const x = (i / (teeth * 2)) * MW;
		const yy = y + (i % 2 ? -amp : amp);
		if (i === 0) {
			ctx.moveTo(x, yy);
		} else {
			ctx.lineTo(x, yy);
		}
	}
	ctx.lineWidth = width;
	ctx.lineJoin = "miter";
	ctx.stroke();
}

/** Colour, height and glow maps for one egg. */
function shellMaps(legend, font) {
	const team = TEAMS[legend.team];
	const [color, c] = canvas2d(MW, MH);
	const shade = c.createLinearGradient(0, 0, 0, MH);
	shade.addColorStop(0, team.top);
	shade.addColorStop(0.5, team.mid);
	shade.addColorStop(1, team.deep);
	c.fillStyle = shade;
	c.fillRect(0, 0, MW, MH);
	const rand = noise(1075 + legend.slot);
	for (let i = 0; i < 2600; i += 1) {
		c.fillStyle = `rgba(${rand() < 0.5 ? team.speck[0] : team.speck[1]}, 0.22)`;
		c.beginPath();
		c.arc(rand() * MW, rand() * MH, 2 + rand() * 6, 0, Math.PI * 2);
		c.fill();
	}
	const [height, hm] = canvas2d(MW, MH);
	hm.fillStyle = "#808080";
	hm.fillRect(0, 0, MW, MH);
	const bands = (ctx, band) => {
		ctx.strokeStyle = band;
		zigzag(ctx, MH * 0.8, 24, 9, 32);
		ctx.lineWidth = 10;
		for (const y of [MH * 0.73, MH * 0.87]) {
			ctx.beginPath();
			ctx.moveTo(0, y);
			ctx.lineTo(MW, y);
			ctx.stroke();
		}
		ctx.lineWidth = 12;
		ctx.beginPath();
		ctx.moveTo(0, MH * 0.13);
		ctx.lineTo(MW, MH * 0.13);
		ctx.stroke();
	};
	bands(c, team.band);
	hm.filter = "blur(2px)";
	bands(hm, "#9a9a9a");
	hm.filter = "none";

	// The emblem, centred a little above the middle.
	const draw = EMBLEMS[legend.className];
	onFront(c, () => {
		c.translate(0, 0.2);
		c.save();
		c.filter = "blur(4px)";
		c.translate(0.015, -0.02);
		c.globalAlpha = 0.35;
		draw(c, true);
		c.restore();
		draw(c, false);
	});
	hm.filter = "blur(2px)";
	onFront(hm, () => {
		hm.translate(0, 0.2);
		draw(hm, true);
	});
	hm.filter = "none";

	// The numeral in raised gold under the emblem, kept square on the shell.
	const numeral = (ctx, fill, stroke) => {
		onFront(ctx, () => {
			ctx.translate(0, -0.44);
			const F = 400;
			ctx.scale(1 / F, -1 / F);
			ctx.font = `${0.36 * F}px ${font || "sans-serif"}`;
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			if (stroke) {
				ctx.lineWidth = 0.035 * F;
				ctx.lineJoin = "round";
				ctx.strokeStyle = stroke;
				ctx.strokeText(legend.numeral, 0, 0, 0.8 * F);
			}
			ctx.fillStyle = fill;
			ctx.fillText(legend.numeral, 0, 0, 0.8 * F);
		});
	};
	numeral(c, GOLD, "#2a1208");
	hm.filter = "blur(2px)";
	numeral(hm, "#c8c8c8", "#a8a8a8");
	hm.filter = "none";

	// The cracks, cut in and lit from inside.
	const [glowMap, g] = canvas2d(MW, MH);
	g.fillStyle = "#000";
	g.fillRect(0, 0, MW, MH);
	onFront(c, () => {
		c.strokeStyle = "#160608";
		strokeCracks(c, 0.04);
		c.strokeStyle = team.crack;
		strokeCracks(c, 0.018);
	});
	onFront(hm, () => {
		hm.strokeStyle = "#202020";
		strokeCracks(hm, 0.026);
	});
	onFront(g, () => {
		g.filter = "blur(12px)";
		g.strokeStyle = team.crack;
		g.globalAlpha = 0.8;
		strokeCracks(g, 0.05);
		g.filter = "none";
		g.globalAlpha = 1;
		strokeCracks(g, 0.018);
		if (legend.className === "pyro") {
			g.translate(0, 0.2);
			g.globalAlpha = 0.35;
			EMBLEMS.pyro(g, false);
		}
	});
	return {
		emissiveMap: colorTexture(glowMap),
		map: colorTexture(color),
		normalMap: normalFromHeight(height, 6, true),
	};
}

/** Where the top crack opens, in model space. */
const BURST = new Vector3(-0.08, 0.93, 0.27);

/** The item for one legend: { slot, numeral, team, className }. */
export function legendEgg(legend) {
	const team = TEAMS[legend.team];
	return {
		build(font) {
			return new Mesh(
				new LatheGeometry(profile(), 160, -Math.PI, Math.PI * 2),
				new MeshPhysicalMaterial({
					...shellMaps(legend, font),
					clearcoat: 0.8,
					clearcoatRoughness: 0.2,
					emissive: 0xff_ff_ff,
					emissiveIntensity: 1.2,
					metalness: 0,
					roughness: 0.5,
				})
			);
		},
		fit: 0.78,
		glow: team.glow,
		overlay(ctx, at, size) {
			const s = size / 512;
			const [x, y] = at(BURST);
			const [r, gg, b] = team.glow;
			const light = ctx.createRadialGradient(x, y, 0, x, y, 70 * s);
			light.addColorStop(0, `rgba(${r}, ${gg}, ${b}, 0.55)`);
			light.addColorStop(1, `rgba(${r}, ${gg}, ${b}, 0)`);
			ctx.save();
			ctx.globalCompositeOperation = "lighter";
			ctx.fillStyle = light;
			ctx.fillRect(x - 70 * s, y - 70 * s, 140 * s, 140 * s);
			ctx.restore();
			sparkle(ctx, x, y - 8 * s, 30 * s);
		},
		pose: { x: 0.12, y: 0.3, z: -0.14 },
	};
}

export const legendEgg1 = legendEgg({
	className: "medic",
	numeral: "I",
	slot: 1,
	team: "red",
});
export const legendEgg2 = legendEgg({
	className: "heavy",
	numeral: "II",
	slot: 2,
	team: "blu",
});
export const legendEgg3 = legendEgg({
	className: "soldier",
	numeral: "III",
	slot: 3,
	team: "red",
});
export const legendEgg4 = legendEgg({
	className: "pyro",
	numeral: "IV",
	slot: 4,
	team: "red",
});
export const legendEgg5 = legendEgg({
	className: "sniper",
	numeral: "V",
	slot: 5,
	team: "blu",
});
export const legendEgg6 = legendEgg({
	className: "engineer",
	numeral: "VI",
	slot: 6,
	team: "red",
});
export const legendEgg7 = legendEgg({
	className: "spy",
	numeral: "VII",
	slot: 7,
	team: "blu",
});
