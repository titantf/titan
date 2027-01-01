/**
 * The light confetti that falls for as long as the New Year look is on (#6619),
 * drawn by components/new-year/new-year-confetti.tsx. About as much as on the
 * owner's portfolio-dex, fewer on a phone: a slip that leaves at the bottom
 * comes in again at the top. Only the New Year chunk imports this file.
 */
import { COLORS, type Stage } from "@/lib/fireworks";

/** Slips in the air. */
export const SLIPS = { desktop: 50, phone: 22 } as const;

const TAU = Math.PI * 2;
/** After a stall one step moves the slips on by no more than this. */
const MAX_STEP_MS = 100;
/** Text under a slip can still be read. */
const ALPHA = 0.8;
/** How far outside the window a slip is out of sight, in pixels. */
const MARGIN = 12;

type Random = () => number;

interface Slip {
	angle: number;
	color: number;
	height: number;
	/** Pixels a second. */
	speed: number;
	spin: number;
	/** How far it swings to each side, in pixels. */
	sway: number;
	/** The flutter: how far the slip has turned over, and how fast. */
	turn: number;
	turning: number;
	width: number;
	/** Parts of the window (0 to 1), so a new size keeps them spread out. */
	x: number;
	y: number;
}

const between = (random: Random, min: number, max: number) =>
	min + random() * (max - min);

function slip(random: Random, y: number): Slip {
	return {
		angle: random() * TAU,
		color: Math.min(COLORS - 1, Math.floor(random() * COLORS)),
		height: between(random, 7, 11),
		speed: between(random, 45, 110),
		spin: between(random, -1.5, 1.5),
		sway: between(random, 8, 28),
		turn: random() * TAU,
		turning: between(random, 1.5, 4),
		width: between(random, 4, 7),
		x: random(),
		y,
	};
}

/** Confetti without an end, moved on by `step` and painted by `draw`. */
export class ConfettiFall {
	private readonly random: Random;
	private slips: Slip[] = [];
	private stage: Stage;

	constructor(stage: Stage, random: Random = Math.random) {
		this.random = random;
		this.stage = stage;
		this.resize(stage);
	}

	/** Where each slip is, as parts of the window. */
	get places(): { x: number; y: number }[] {
		return this.slips.map(({ x, y }) => ({ x, y }));
	}

	resize(stage: Stage) {
		this.stage = stage;
		const count = stage.phone ? SLIPS.phone : SLIPS.desktop;
		this.slips = this.slips.slice(0, count);
		while (this.slips.length < count) {
			this.slips.push(slip(this.random, this.random()));
		}
	}

	/** Moves the slips on by `ms`, the time since the last picture. */
	step(ms: number) {
		const seconds = Math.min(MAX_STEP_MS, Math.max(0, ms)) / 1000;
		// A page opened in the background can have no size yet.
		const height = Math.max(1, this.stage.height);
		const edge = MARGIN / height;
		this.slips = this.slips.map((one) => {
			const y = one.y + (one.speed * seconds) / height;
			if (y > 1 + edge) {
				return slip(this.random, -edge);
			}
			return {
				...one,
				angle: one.angle + one.spin * seconds,
				turn: one.turn + one.turning * seconds,
				y,
			};
		});
	}

	/** Paints this moment. `palette` holds the COLORS colours of the theme. */
	draw(ctx: CanvasRenderingContext2D, palette: readonly string[]) {
		const { height, width } = this.stage;
		ctx.clearRect(0, 0, width, height);
		ctx.globalAlpha = ALPHA;
		for (const one of this.slips) {
			ctx.save();
			ctx.fillStyle = palette[one.color] ?? "#fff";
			ctx.translate(
				one.x * width + Math.sin(one.turn * 0.5) * one.sway,
				one.y * height
			);
			ctx.rotate(one.angle);
			ctx.scale(1, Math.cos(one.turn));
			ctx.fillRect(-one.width / 2, -one.height / 2, one.width, one.height);
			ctx.restore();
		}
		ctx.globalAlpha = 1;
	}
}
