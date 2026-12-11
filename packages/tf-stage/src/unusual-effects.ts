// Six TF2 unusual effects drawn with the 2D canvas. Each effect draws in a
// 260 x 260 box with the head at (55, 80) to (205, 230), so the top edge,
// where the hat sits, is at y = 80. An effect has a back layer (behind the
// head) and a front layer (over the head and hat), so things can circle the
// hat the way TF2 unusuals do. unusual-sprite.ts puts them over a 3D merc's
// head; a flat avatar can draw them directly, stepped by ticker.ts.

import type { UnusualEffectId } from "./unusual-ids";
import type { Particle } from "./unusual-paint";
import {
	blob,
	drawBlob,
	emitter,
	glowing,
	logoSprite,
	seededBetween,
	TAU,
} from "./unusual-paint";

/** The size of an effect's square box. */
export const UNUSUAL_BOX = 260;
/** The avatar inside the box, in box units. */
export const AVATAR_IN_BOX = { left: 55, size: 150, top: 80 } as const;

/** The crown of the head in the box, where the effects centre. */
export const UNUSUAL_HEAD = { x: 130, y: 82 } as const;

export interface UnusualEffect {
	back: (ctx: CanvasRenderingContext2D) => void;
	front: (ctx: CanvasRenderingContext2D) => void;
	step: (dt: number) => void;
}

/** An effect that draws only behind the head and hat. */
function behindHat(
	back: UnusualEffect["back"],
	step: UnusualEffect["step"]
): UnusualEffect {
	return {
		back,
		front() {
			// Nothing in front of the hat.
		},
		step,
	};
}

/** An effect that circles the hat: `draw` paints the part behind the head,
 * then the part in front. */
function aroundHat(
	draw: (ctx: CanvasRenderingContext2D, front: boolean) => void,
	step: UnusualEffect["step"]
): UnusualEffect {
	return {
		back: (ctx) => draw(ctx, false),
		front: (ctx) => draw(ctx, true),
		step,
	};
}

/** Burning Flames sprite for a flame's age, from hot to cool. */
function flameSprite<T>(age: number, hot: T, mid: T, cool: T): T {
	if (age < 0.35) {
		return hot;
	}
	return age < 0.7 ? mid : cool;
}

interface Ember extends Particle {
	r: number;
	vx: number;
	vy: number;
	x: number;
	y: number;
}

/** Burning Flames: flames licking up both sides of the hat. */
function burningFlames(seed: number): UnusualEffect {
	const between = seededBetween(seed);
	const hot = blob(
		"rgba(255,236,160,1)",
		"rgba(255,170,60,0.75)",
		"rgba(200,40,0,0)"
	);
	const mid = blob(
		"rgba(255,190,90,1)",
		"rgba(240,110,30,0.7)",
		"rgba(180,30,0,0)"
	);
	const cool = blob(
		"rgba(240,110,40,0.9)",
		"rgba(190,50,10,0.55)",
		"rgba(120,20,0,0)"
	);
	const embers = emitter<Ember>(190, () => {
		const side = between(-1, 1);
		return {
			life: 0,
			max: between(0.7, 1.3),
			r: between(14, 28),
			vx: side * between(4, 18),
			vy: between(-95, -55),
			x: UNUSUAL_HEAD.x + side * 80,
			y: UNUSUAL_HEAD.y + 12 + Math.abs(side) * between(0, 60),
		};
	});
	return behindHat(
		(ctx) =>
			glowing(ctx, () => {
				for (const p of embers.parts) {
					const age = p.life / p.max;
					const sprite = flameSprite(age, hot, mid, cool);
					drawBlob(
						ctx,
						sprite,
						p.x,
						p.y,
						p.r * (1 - age * 0.6),
						(1 - age) * 0.75
					);
				}
			}),
		(dt) =>
			embers.step(dt, (p, step) => {
				p.x += p.vx * step + Math.sin(p.life * 9 + p.r) * 0.4;
				p.y += p.vy * step;
			})
	);
}

/** Scorching Flames: three fireballs orbiting the hat, trailing fire. */
function scorchingFlames(): UnusualEffect {
	let t = 0;
	const trail: { x: number; y: number; z: number }[][] = [[], [], []];
	const fire = blob(
		"rgba(255,240,170,1)",
		"rgba(255,130,20,0.65)",
		"rgba(180,30,0,0)"
	);
	const at = (k: number, time: number) => {
		const a = time * 2.4 + (k * TAU) / 3;
		return {
			x: UNUSUAL_HEAD.x + Math.cos(a) * 82,
			y: UNUSUAL_HEAD.y + 6 + Math.sin(a) * 20,
			z: Math.sin(a),
		};
	};
	const draw = (ctx: CanvasRenderingContext2D, front: boolean) =>
		glowing(ctx, () => {
			for (const points of trail) {
				points.forEach((p, i) => {
					if (p.z > 0 !== front) {
						return;
					}
					const s = (i + 1) / points.length;
					drawBlob(ctx, fire, p.x, p.y, 4 + s * 15, 0.95 * s);
				});
			}
		});
	return aroundHat(draw, (dt) => {
		// Trails sample the orbit at a fixed rate, so their length does not
		// change with the frame rate.
		const samples = Math.max(1, Math.round(dt * 60));
		for (let n = samples; n > 0; n -= 1) {
			const time = t + dt - (n - 1) / 60;
			trail.forEach((points, k) => {
				points.push(at(k, time));
				if (points.length > 16) {
					points.shift();
				}
			});
		}
		t += dt;
	});
}

/** Circling TF Logo: TF2 logos orbiting the hat, turning as they go. */
function circlingLogo(): UnusualEffect {
	let t = 0;
	const logo = logoSprite();
	const count = 2;
	const draw = (ctx: CanvasRenderingContext2D, front: boolean) => {
		for (let k = 0; k < count; k += 1) {
			const a = t * 1.5 + (k * TAU) / count;
			const z = Math.sin(a);
			if (z > 0 !== front) {
				continue;
			}
			const x = UNUSUAL_HEAD.x + Math.cos(a) * 92;
			const y = UNUSUAL_HEAD.y - 4 + z * 22;
			const size = 30 + z * 7;
			// The face turns toward us at the front and away at the sides.
			const turn = Math.max(0.18, Math.abs(Math.cos(a * 0.5 + t)));
			ctx.globalAlpha = front ? 1 : 0.8;
			ctx.save();
			ctx.translate(x, y);
			ctx.scale(turn, 1);
			ctx.drawImage(logo, -size / 2, -size / 2, size, size);
			ctx.restore();
		}
		ctx.globalAlpha = 1;
	};
	return aroundHat(draw, (dt) => {
		t += dt;
	});
}

/** Sunbeams: warm rays turning slowly behind the hat. */
function sunbeams(): UnusualEffect {
	let t = 0;
	const core = blob(
		"rgba(255,246,200,0.95)",
		"rgba(255,214,120,0.45)",
		"rgba(255,180,60,0)"
	);
	let rayFill: CanvasGradient | null = null;
	const rays = 12;
	return behindHat(
		(ctx) => {
			if (!rayFill) {
				rayFill = ctx.createRadialGradient(0, 0, 8, 0, 0, 128);
				rayFill.addColorStop(0, "rgba(255,240,190,0.75)");
				rayFill.addColorStop(0.6, "rgba(255,210,110,0.28)");
				rayFill.addColorStop(1, "rgba(255,190,80,0)");
			}
			const pulse = 0.75 + Math.sin(t * 1.7) * 0.25;
			ctx.save();
			ctx.globalCompositeOperation = "lighter";
			ctx.translate(UNUSUAL_HEAD.x, UNUSUAL_HEAD.y + 6);
			ctx.rotate(t * 0.22);
			ctx.fillStyle = rayFill;
			ctx.globalAlpha = pulse;
			for (let k = 0; k < rays; k += 1) {
				const a = (k * TAU) / rays;
				const wide = k % 2 === 0 ? 0.12 : 0.07;
				ctx.beginPath();
				ctx.moveTo(0, 0);
				ctx.lineTo(Math.cos(a - wide) * 128, Math.sin(a - wide) * 128);
				ctx.lineTo(Math.cos(a + wide) * 128, Math.sin(a + wide) * 128);
				ctx.closePath();
				ctx.fill();
			}
			ctx.restore();
			drawBlob(
				ctx,
				core,
				UNUSUAL_HEAD.x,
				UNUSUAL_HEAD.y + 6,
				58,
				0.55 + pulse * 0.3
			);
			ctx.globalAlpha = 1;
			ctx.globalCompositeOperation = "source-over";
		},
		(dt) => {
			t += dt;
		}
	);
}

interface Wisp extends Particle {
	ph: number;
	w: number;
	x: number;
	y: number;
}

/** Green or Purple Energy: a glow with wisps of energy rising off the hat. */
function energy(
	seed: number,
	colors: { glow: string; glowOuter: string; core: string; halo: string }
): UnusualEffect {
	const between = seededBetween(seed);
	const glow = blob(colors.glow, colors.glowOuter, "rgba(0,0,0,0)");
	let t = 0;
	const wisps = emitter<Wisp>(120, () => ({
		life: 0,
		max: between(1, 1.8),
		ph: between(0, TAU),
		w: between(1.5, 3.5),
		x: UNUSUAL_HEAD.x + between(-85, 85),
		y: UNUSUAL_HEAD.y + between(0, 120),
	}));
	const path = (ctx: CanvasRenderingContext2D, p: Wisp) => {
		ctx.beginPath();
		for (let i = 0; i < 6; i += 1) {
			const yy = p.y + i * 6;
			const xx = p.x + Math.sin(p.ph + p.life * 5 + i * 0.7) * 7;
			if (i === 0) {
				ctx.moveTo(xx, yy);
			} else {
				ctx.lineTo(xx, yy);
			}
		}
	};
	return behindHat(
		(ctx) =>
			glowing(ctx, () => {
				drawBlob(
					ctx,
					glow,
					UNUSUAL_HEAD.x,
					UNUSUAL_HEAD.y,
					100,
					0.85 + Math.sin(t * 2) * 0.15
				);
				ctx.lineCap = "round";
				for (const p of wisps.parts) {
					const fade = 1 - p.life / p.max;
					const thin = 1 - (1 - fade) * 0.5;
					// A wide faint stroke under a thin bright one stands in for
					// shadowBlur, which is slow.
					path(ctx, p);
					ctx.globalAlpha = fade * 0.35;
					ctx.strokeStyle = colors.halo;
					ctx.lineWidth = (p.w + 5) * thin;
					ctx.stroke();
					ctx.globalAlpha = fade;
					ctx.strokeStyle = colors.core;
					ctx.lineWidth = (p.w + 1) * thin;
					ctx.stroke();
				}
			}),
		(dt) => {
			t += dt;
			wisps.step(dt, (p, step) => {
				p.y -= 38 * step;
			});
		}
	);
}

export function createUnusual(id: UnusualEffectId, seed = 7): UnusualEffect {
	switch (id) {
		case "burning-flames":
			return burningFlames(seed);
		case "scorching-flames":
			return scorchingFlames();
		case "circling-tf-logo":
			return circlingLogo();
		case "sunbeams":
			return sunbeams();
		case "green-energy":
			return energy(seed, {
				core: "rgba(180,255,150,1)",
				glow: "rgba(120,255,140,0.36)",
				glowOuter: "rgba(40,160,60,0.14)",
				halo: "rgba(80,255,90,1)",
			});
		case "purple-energy":
			return energy(seed, {
				core: "rgba(226,190,255,1)",
				glow: "rgba(178,120,255,0.34)",
				glowOuter: "rgba(110,50,170,0.14)",
				halo: "rgba(160,90,255,1)",
			});
		default:
			return sunbeams();
	}
}
