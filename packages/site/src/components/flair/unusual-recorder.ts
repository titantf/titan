// The films of the worn Unusual effects in a list (#1996). An effect playing
// live costs a canvas and a drawing 30 times a second for every avatar; here
// the browser plays it once, unseen and a little at a time, and keeps what it
// saw as one picture: a sheet of moments, eight in a row, like the sheet of a
// moving avatar (packages/contracts/src/avatar-look.ts). Every wearer of the
// effect on the page shows that same picture, which the stylesheet moves
// (flair-avatar.css). One effect is filmed at a time, the first asked first,
// and none while the player goes to another page.
import { SHEET_COLUMNS } from "@hype/contracts/avatar-look";
import type { DrawnEffect } from "@hype/contracts/drawn-effects";
import { isLeaving, untilStaying } from "@hype/tf-stage";

type EffectId = DrawnEffect | number;

export interface EffectFilm {
	/** Address of the sheet, in this browser's memory. */
	address: string;
	frames: number;
	/** Once through, in milliseconds. */
	ms: number;
}

/** An effect ready to be filmed on a canvas. */
interface Take {
	close: () => void;
	/** Draws the effect `second` seconds on; never earlier than the last time. */
	draw: (second: number) => void;
}

/** One moment, in pixels: the box of the effect on an avatar of 50 on a sharp
 * screen (.flair-unusual, 140% by 80% of the avatar). */
const CELL = { height: 80, width: 140 };
const FRAMES = 64;
const PER_SECOND = 20;
/** The film goes on this many moments past its end, and they fade into its
 * first ones: the end runs into the start. */
const FADE = 12;
/** What is left of a quiet moment of the browser must be longer, in ms. */
const LEAST_LEFT = 5;
const QUALITY = 0.85;

/** Null: the effect cannot be filmed here, its still stays. */
const films = new Map<EffectId, EffectFilm | null>();
const asked = new Map<EffectId, Set<(film: EffectFilm) => void>>();
let filming = false;

function canvasOf(width: number, height: number) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	return { canvas, ink: canvas.getContext("2d") };
}

/** Waits for a quiet moment; the answer tells how much of it is left. None
 * comes while the next page is on its way. */
const quiet = async () => {
	await untilStaying();
	return await new Promise<() => number>((resolve) => {
		if (typeof window.requestIdleCallback === "function") {
			window.requestIdleCallback(
				(moment) => resolve(() => moment.timeRemaining()),
				{ timeout: 200 }
			);
		} else {
			window.setTimeout(() => resolve(() => 0), 20);
		}
	});
};

async function open(canvas: HTMLCanvasElement, id: EffectId) {
	if (typeof id === "string") {
		const { openDrawn } = await import("./unusual-drawn");
		return openDrawn(canvas, id);
	}
	const { openParticles } = await import("./unusual-particles");
	const playing = await openParticles(canvas, id);
	return (
		playing && {
			close: playing.close,
			draw: (second: number) => {
				playing.effect.update(playing.time + second);
				playing.draw();
			},
		}
	);
}

/** The edges of the box fade, as .flair-unusual in flair-avatar.css does it. */
function fadeEdges(sheet: CanvasRenderingContext2D) {
	const { height, width } = CELL;
	const { canvas, ink } = canvasOf(width, height);
	if (!ink) {
		return;
	}
	const down = ink.createLinearGradient(0, 0, 0, height);
	down.addColorStop(0.52, "#000");
	down.addColorStop(0.95, "rgb(0 0 0 / 0.2)");
	ink.fillStyle = down;
	ink.fillRect(0, 0, width, height);
	const round = ink.createRadialGradient(0, 0, 0, 0, 0, 1);
	round.addColorStop(0.78, "#000");
	round.addColorStop(1, "transparent");
	ink.globalCompositeOperation = "destination-in";
	ink.fillStyle = round;
	ink.setTransform(width / 2, 0, 0, height / 2, width / 2, height / 2);
	ink.fillRect(-1, -1, 2, 2);
	const edges = sheet.createPattern(canvas, "repeat");
	if (edges) {
		sheet.globalAlpha = 1;
		sheet.globalCompositeOperation = "destination-in";
		sheet.fillStyle = edges;
		sheet.fillRect(0, 0, sheet.canvas.width, sheet.canvas.height);
	}
}

/** Draws every moment of `take` in its place on `sheet`. */
async function shoot(
	take: Take,
	from: HTMLCanvasElement,
	sheet: CanvasRenderingContext2D
) {
	const { height, width } = CELL;
	let left = () => 0;
	sheet.globalCompositeOperation = "lighter";
	for (let i = 0; i < FRAMES + FADE; i += 1) {
		if (isLeaving() || left() < LEAST_LEFT) {
			// biome-ignore lint/performance/noAwaitInLoops: one moment after another, only while the page has nothing to do
			left = await quiet();
		}
		take.draw(i / PER_SECOND);
		const place = i % FRAMES;
		sheet.globalAlpha = Math.min(1, i / FADE, (FRAMES + FADE - i) / FADE);
		sheet.drawImage(
			from,
			(place % SHEET_COLUMNS) * width,
			Math.floor(place / SHEET_COLUMNS) * height
		);
	}
}

/** The film of effect `id`, or null when it draws nothing here. */
async function film(id: EffectId): Promise<EffectFilm | null> {
	const cell = canvasOf(CELL.width, CELL.height);
	const sheet = canvasOf(
		CELL.width * SHEET_COLUMNS,
		(CELL.height * FRAMES) / SHEET_COLUMNS
	);
	const take = sheet.ink ? await open(cell.canvas, id) : null;
	if (!(take && sheet.ink)) {
		return null;
	}
	try {
		await shoot(take, cell.canvas, sheet.ink);
	} finally {
		take.close();
	}
	fadeEdges(sheet.ink);
	const file = await new Promise<Blob | null>((resolve) =>
		sheet.canvas.toBlob(resolve, "image/webp", QUALITY)
	);
	if (!file) {
		return null;
	}
	const address = URL.createObjectURL(file);
	const image = new Image();
	image.src = address;
	await image.decode();
	return { address, frames: FRAMES, ms: (FRAMES / PER_SECOND) * 1000 };
}

/** Films what is asked for, also what is asked for meanwhile. */
async function filmAll() {
	filming = true;
	for (const [id] of asked) {
		// biome-ignore lint/performance/noAwaitInLoops: one effect at a time, so a page full of them stays smooth
		const made = await film(id).catch(() => null);
		films.set(id, made);
		const wearers = asked.get(id);
		asked.delete(id);
		if (made) {
			for (const show of wearers ?? []) {
				show(made);
			}
		}
	}
	filming = false;
}

/**
 * Calls `show` with the film of effect `id` as soon as there is one, until the
 * returned function is called. An effect that nobody waits for any more when
 * its turn comes is not filmed.
 */
export function watchFilm(
	id: EffectId,
	show: (film: EffectFilm) => void
): () => void {
	const made = films.get(id);
	if (made !== undefined) {
		if (made) {
			show(made);
		}
		return () => undefined;
	}
	const wearers = asked.get(id) ?? new Set<(film: EffectFilm) => void>();
	asked.set(id, wearers);
	wearers.add(show);
	if (!filming) {
		filmAll();
	}
	return () => {
		wearers.delete(show);
		if (wearers.size === 0 && asked.get(id) === wearers) {
			asked.delete(id);
		}
	};
}
