// The cook's camp in the jungle (#1836), an act of living-stage.ts. Light
// comes down through the leaves by day, fireflies drift by night, and the fire
// burns. Every half minute the bush shakes: the fruit thief looks out, the cook
// walks up and bangs the pan, leaves and feathers fly, and the thief runs off.
import {
	artOf,
	between,
	type Cell,
	DOT,
	dotOf,
	lightsOf,
	motes,
	part,
	pick,
	type Range,
	repeat,
	type Spot,
	soft,
	stamp,
	swell,
	wipe,
} from "./living-parts";
import { createStage, type LivingShow, present } from "./living-stage";

/** A place of the scene in the pixels of the layers, and what a unit is there. */
type Stand = readonly [x: number, y: number, unit: number];

interface View {
	bowl: Stand;
	bush: Stand;
	/** Where the cook rests. */
	cook: Stand;
	/** Where the deck ends on the left. */
	edge: number;
	/** The size of the layers. */
	tall: number;
	thief: Stand;
	wide: number;
}

const VIEWS: Readonly<Record<"banner" | "page", View>> = {
	banner: {
		bowl: [1099.9, 304.2, 1.372],
		bush: [732.8, 362, 1.338],
		cook: [974.1, 358.5, 1.296],
		edge: 414,
		tall: 432,
		thief: [735.2, 360.1, 1.315],
		wide: 1728,
	},
	page: {
		bowl: [1431, 860.2, 2.293],
		bush: [816.6, 957.5, 2.244],
		cook: [1221.1, 951.7, 2.172],
		edge: 283,
		tall: 1296,
		thief: [820.5, 954.3, 2.204],
		wide: 2073,
	},
};

/** The sheets: a cell's size, how many stand in a row, how many units wide one
 * is, and how far its foot is over its lower edge (arts/lantern_creek.py). */
const COOK = { across: 4, foot: 7, size: 308, wide: 140 };
const THIEF = { across: 3, foot: 10, size: 340, wide: 170 };
const BUSH_WIDE = 180;
const BUSH_FOOT = 16;
const BUSH: Cell = [0, 0, 440, 360];
const SHADOW: Cell = [0, 0, 256, 64];
const RAISED = 5;
const STRUCK = 6;
const CHEERS = 7;

/** Seconds from one visit to the next, and until the first. */
const ROUND = 32;
const FIRST = 4;
/** Seconds into a visit. */
const STEPS_IN = 2.4;
const STANDS = 4.4;
const CLANGS = [5.1, 5.75, 6.4] as const;
const RUNS = 5.7;
const RUN = 1.5;
const LEAVES = 9.4;
const BACK = 11.6;
const PEEKS = 21;
/** How far the cook walks up, in units. */
const WALK = 48;

const GREENS = ["#4f9f4d", "#9ccb52", "#2f7f63", "#c8a43c"];
const FEATHERS = ["#fbeecb", "#ee6a4d", "#2fb3a6"];

/** The act's own pictures, by day or by night. */
export const lanternCreekArt = (night: boolean) => {
	const mode = night ? "night" : "day";
	return {
		bush: `/themes/lantern-creek/bush-${mode}.webp`,
		cook: `/themes/lantern-creek/cook-${mode}.webp`,
		shadow: "/themes/lantern-creek/shadow.webp",
		thief: `/themes/lantern-creek/thief-${mode}.webp`,
	};
};

interface Bit {
	born: number;
	colour: string;
	feather: boolean;
	from: Spot;
	life: number;
	long: number;
	turn: number;
	way: Spot;
}

const cellOf = (
	{ across, size }: { across: number; size: number },
	number: number
): Cell => [
	(number % across) * size,
	Math.floor(number / across) * size,
	size,
	size,
];

/** The cook's picture, place (0 at rest, 1 at the bush) and side. */
function cookAt(age: number): { flat: number; pose: number; way: number } {
	const stride = 1 + (Math.floor(age * 5.5) % 4);
	if (age < STEPS_IN || age >= BACK) {
		return { flat: 1, pose: 0, way: 0 };
	}
	if (age < STANDS) {
		const way = part((age - STEPS_IN) / (STANDS - STEPS_IN));
		return { flat: 1, pose: stride, way };
	}
	if (age < LEAVES) {
		const hit = CLANGS.some((at) => age >= at && age < at + 0.24);
		const cheers = age > CLANGS[2] + 0.5;
		const waits = cheers ? CHEERS : RAISED;
		return { flat: 1, pose: hit ? STRUCK : waits, way: 1 };
	}
	const way = 1 - part((age - LEAVES) / (BACK - LEAVES));
	return { flat: -1, pose: stride, way };
}

export function createLivingShow(
	root: HTMLElement,
	{ banner }: { banner: boolean }
): LivingShow {
	const stage = createStage(root);
	const view = VIEWS[banner ? "banner" : "page"];
	const { bowl, bush, cook, edge, tall, thief, wide } = view;
	const [, , unit] = bush;
	const art = artOf(stage, lanternCreekArt);
	const lights = lightsOf(root, ["lamp-a", "lamp-b"]);
	const flame = dotOf("#ff9a3c");
	const falls = repeat([1.6, 3.4], 1);
	let bits: Bit[] = [];
	let burst = -1;
	const flies = motes({
		by: () => [between([-90, 90]) * unit, between([-70, 40]) * unit],
		colour: "#d8f56a",
		every: [0.25, 0.6],
		from: () => [Math.random() * wide, between([0.3, 0.95]) * tall],
		life: [4, 8],
		sway: 16 * unit,
		wide: [6 * unit, 13 * unit] as Range,
	});
	const gnats = motes({
		by: () => [between([-120, 120]) * unit, between([-60, 30]) * unit],
		colour: "#fff6cf",
		every: [0.35, 0.8],
		from: () => [between([0.4, 0.8]) * wide, between([0.25, 0.7]) * tall],
		life: [3, 6],
		sway: 12 * unit,
		wide: [3 * unit, 6 * unit] as Range,
	});
	const sparks = motes({
		by: () => [between([-22, 22]) * unit, between([-120, -60]) * unit],
		colour: "#ffb35a",
		every: [0.25, 0.7],
		from: () => [bowl[0] + between([-22, 22]) * unit, bowl[1]],
		life: [1.2, 2.4],
		sway: 5 * unit,
		wide: [4 * unit, 8 * unit] as Range,
	});

	/** Seconds into this visit; less than 0 before the first. */
	const since = () =>
		stage.clock < FIRST ? stage.clock - FIRST : (stage.clock - FIRST) % ROUND;

	const scatter = () => {
		for (let i = 0; i < 34; i += 1) {
			const feather = i % 4 === 0;
			bits.push({
				born: stage.clock,
				colour: pick(feather ? FEATHERS : GREENS),
				feather,
				from: [
					bush[0] + between([-60, 60]) * unit,
					bush[1] - between([20, 80]) * unit,
				],
				life: between([1.8, 3.6]),
				long: between(feather ? [13, 19] : [9, 16]) * unit,
				turn: Math.random() * 6.3,
				way: [between([-130, 130]) * unit, between([-230, -90]) * unit],
			});
		}
	};

	/** One leaf that comes down from the canopy. */
	const drop = () => {
		bits.push({
			born: stage.clock,
			colour: pick(GREENS),
			feather: false,
			from: [between([0.1, 0.9]) * wide, 0.2 * tall],
			life: between([5, 8]),
			long: between([9, 14]) * unit,
			turn: Math.random() * 6.3,
			way: [between([-60, 60]) * unit, 0],
		});
	};

	const drawShafts = (pen: CanvasRenderingContext2D) => {
		const { clock, night } = stage;
		pen.save();
		pen.globalCompositeOperation = "lighter";
		for (let i = 0; i < 4; i += 1) {
			const top = (0.42 + i * 0.09 + 0.008 * Math.sin(clock * 0.17 + i)) * wide;
			const half = (0.012 + 0.007 * (i % 3)) * wide;
			const lean = 0.16 * tall;
			const power =
				(night ? 0.035 : 0.13) * (0.65 + 0.35 * Math.sin(clock * 0.31 + i * 2));
			const light = pen.createLinearGradient(0, 0, 0, tall * 0.86);
			const tint = night ? "150, 220, 220" : "255, 240, 180";
			light.addColorStop(0, `rgba(${tint}, 0)`);
			light.addColorStop(0.3, `rgba(${tint}, ${power.toFixed(3)})`);
			light.addColorStop(1, `rgba(${tint}, 0)`);
			pen.fillStyle = light;
			// Three widths on each other, so its sides are soft.
			for (const share of [1, 0.66, 0.36]) {
				pen.beginPath();
				pen.moveTo(top - half * share, 0);
				pen.lineTo(top + half * share, 0);
				pen.lineTo(top + lean + half * 2.2 * share, tall * 0.86);
				pen.lineTo(top + lean - half * 2.2 * share, tall * 0.86);
				pen.fill();
			}
		}
		pen.restore();
	};

	const drawFire = (pen: CanvasRenderingContext2D) => {
		const { clock, night } = stage;
		pen.save();
		pen.globalCompositeOperation = "lighter";
		for (let i = 0; i < 9; i += 1) {
			const gone = (clock * 0.9 + i / 9) % 1;
			const side = Math.sin(i * 2.4) * 20 * (1 - gone);
			stamp(pen, flame, DOT, {
				alpha: (night ? 0.75 : 0.6) * soft(gone * 5) * (1 - gone),
				flat: 0.62,
				wide: (34 - 20 * gone) * unit,
				x: bowl[0] + (side + Math.sin(clock * 5 + i * 2) * 3 * gone) * unit,
				y: bowl[1] - gone * 40 * unit,
			});
		}
		pen.restore();
	};

	const drawFigure = (
		pen: CanvasRenderingContext2D,
		sheet: HTMLImageElement,
		kind: typeof COOK,
		[x, y, size]: Stand,
		pose: number,
		look: { flat?: number; turn?: number } = {}
	) => {
		stamp(pen, sheet, cellOf(kind, pose), {
			...look,
			wide: kind.wide * size,
			x,
			y: y + (kind.foot - kind.wide / 2) * size,
		});
	};

	const drawCook = (
		pen: CanvasRenderingContext2D,
		{ cook: sheet, shadow }: Record<"cook" | "shadow", HTMLImageElement>,
		age: number
	) => {
		const { flat, pose, way } = cookAt(age);
		const [restX, y, size] = cook;
		const x = restX - way * WALK * size;
		stamp(pen, shadow, SHADOW, { wide: 84 * size, x, y: y - 0.5 * size });
		// It breathes while it stands.
		const nod = pose === 0 ? 0.012 * Math.sin(stage.clock * 1.6) : 0;
		drawFigure(pen, sheet, COOK, [x, y, size], pose, { flat, turn: nod });
		for (const at of CLANGS) {
			const old = age - at;
			if (old < 0 || old > 0.6) {
				continue;
			}
			// The sound of the pan, as rings.
			pen.save();
			pen.globalAlpha = 0.7 * (1 - old / 0.6);
			pen.strokeStyle = "#fff1c4";
			pen.lineWidth = 3.4 * size * (1 - old);
			pen.beginPath();
			const round = (20 + 70 * soft(old / 0.6)) * size;
			pen.arc(x - 30 * size, y - 96 * size, round, 0, 7);
			pen.stroke();
			pen.restore();
		}
	};

	const drawThief = (
		pen: CanvasRenderingContext2D,
		sheet: HTMLImageElement,
		age: number
	) => {
		const [x, y, size] = thief;
		const ran = age - RUNS;
		if (ran >= 0 && ran < RUN) {
			const gone = ran / RUN;
			const jump = part((gone - 0.72) / 0.28);
			const pose = 2 + (Math.floor(ran * 13) % 4);
			drawFigure(
				pen,
				sheet,
				THIEF,
				[
					x + (edge - 130 * size - x) * gone,
					// It hops along, then leaps off the deck into the leaves.
					y -
						Math.abs(Math.sin(ran * 10)) * 9 * size -
						Math.sin(jump * Math.PI) * 60 * size +
						jump ** 2 * 230 * size,
					size,
				],
				pose,
				{ turn: -0.5 * jump }
			);
			return;
		}
		if (ran >= RUN && age < PEEKS) {
			return;
		}
		// It comes up out of the bush, and ducks a little before it looks.
		const up =
			age >= PEEKS
				? soft((age - PEEKS) / 1.6)
				: 1 - 0.55 * swell(age, 1.6, 0.4, 0.5);
		const shock = age >= CLANGS[0] && age < RUNS;
		pen.save();
		pen.beginPath();
		pen.rect(x - 110 * size, y - 190 * size, 220 * size, 186 * size);
		pen.clip();
		drawFigure(
			pen,
			sheet,
			THIEF,
			[x, y + (1 - up) * 105 * size - (shock ? 7 * size : 0), size],
			shock ? 1 : 0,
			{ turn: 0.03 * Math.sin(stage.clock * 1.1) }
		);
		pen.restore();
	};

	const drawBush = (
		pen: CanvasRenderingContext2D,
		{ bush: sheet, shadow }: Record<"bush" | "shadow", HTMLImageElement>,
		age: number,
		front: boolean
	) => {
		const [x, y, size] = bush;
		if (!front) {
			stamp(pen, shadow, SHADOW, { wide: 156 * size, x, y: y - 2 * size });
			return;
		}
		const shake =
			swell(age, 1.9, 0.3) * 0.5 +
			swell(age - PEEKS, 1.8, 0.4) * 0.4 +
			swell(age - RUNS + 0.1, 1.1, 0.1, 0.9);
		const high = (BUSH_WIDE * BUSH[3]) / BUSH[2];
		// It turns on its foot, so it never leaves the deck.
		pen.save();
		pen.translate(x, y);
		pen.rotate(
			0.008 * Math.sin(stage.clock * 1.2) +
				shake * 0.045 * Math.sin(stage.clock * 21)
		);
		stamp(pen, sheet, BUSH, {
			wide: BUSH_WIDE * size,
			x: 0,
			y: (BUSH_FOOT - high / 2) * size,
		});
		pen.restore();
	};

	const drawBits = (pen: CanvasRenderingContext2D) => {
		for (const { born, colour, feather, from, life, long, turn, way } of bits) {
			const age = stage.clock - born;
			const slow = 1 - Math.exp(-age * 2);
			const sink = (feather ? 34 : 62) * unit;
			pen.save();
			pen.globalAlpha = (stage.night ? 0.6 : 0.95) * swell(age, life, 0.1, 0.7);
			pen.translate(
				from[0] + way[0] * slow + Math.sin(age * 2.2 + turn) * 9 * unit,
				from[1] + way[1] * slow * 0.6 + sink * age
			);
			pen.rotate(turn + Math.sin(age * 2.2 + turn) * 0.9);
			pen.scale(1, 0.45 + 0.4 * Math.sin(age * 3.1 + turn));
			pen.fillStyle = colour;
			pen.beginPath();
			pen.moveTo(-long / 2, 0);
			pen.quadraticCurveTo(0, -long * (feather ? 0.28 : 0.5), long / 2, 0);
			pen.quadraticCurveTo(0, long * (feather ? 0.28 : 0.5), -long / 2, 0);
			pen.fill();
			pen.restore();
		}
	};

	return present(root, stage, {
		draw: () => {
			const { clock, night } = stage;
			const age = since();
			lights([
				0.86 + 0.06 * Math.sin(clock * 0.9),
				0.8 + 0.08 * Math.sin(clock * 3.1) + 0.05 * Math.sin(clock * 7.3),
			]);
			const pictures = art.now();
			const pen = wipe(stage, tall);
			if (!(pen && pictures)) {
				return;
			}
			drawShafts(pen);
			drawFire(pen);
			sparks.draw(pen, clock, night ? 0.9 : 0.5);
			drawCook(pen, pictures, age);
			drawBush(pen, pictures, age, false);
			drawThief(pen, pictures.thief, age);
			drawBush(pen, pictures, age, true);
			drawBits(pen);
			(night ? flies : gnats).draw(pen, clock, night ? 0.85 : 0.6);
		},
		load: art.load,
		move: () => {
			const { clock, night } = stage;
			const round = Math.floor((clock - FIRST) / ROUND);
			if (since() >= RUNS && burst < round) {
				burst = round;
				// Not when the page comes back long after the moment.
				if (since() < RUNS + 1) {
					scatter();
				}
			}
			if (falls.due(clock)) {
				drop();
			}
			bits = bits.filter(({ born, life }) => clock - born < life);
			sparks.move(clock);
			(night ? flies : gnats).move(clock);
		},
		open: () => undefined,
		// The fire always burns, so there is no moment to rest in.
		rest: () => 0,
	});
}
