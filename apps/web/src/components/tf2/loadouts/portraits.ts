// Stills of dressed mercs for a wall of loadout cards. One hidden stage draws
// them one after another and hands each back as a picture, so a wall of
// fifty loadouts costs one 3D canvas, not fifty. The stage closes itself when
// the queue runs dry and opens again when a new card asks.

import {
	createMercStage,
	hasWebGL,
	type LightId,
	type MercSpec,
	type MercStage,
} from "@hype/tf-stage";

/** The still, in CSS pixels; the stage draws it at the screen's density. */
export const PORTRAIT_WIDTH = 300;
export const PORTRAIT_HEIGHT = 400;
/** The still of a head alone (`view: "head"`): a square. */
export const HEAD_SIZE = 256;
/** How long the idle stage keeps its place before it is put away. */
const CLOSE_AFTER_MS = 4000;

interface Booth {
	canvas: HTMLCanvasElement;
	stage: MercStage;
}

const stills = new Map<string, Promise<string | null>>();
let booth: Promise<Booth | null> | null = null;
let line: Promise<unknown> = Promise.resolve();
let waiting = 0;
let closing: number | undefined;

function openBooth(): Promise<Booth | null> {
	if (booth) {
		return booth;
	}
	const canvas = document.createElement("canvas");
	// On the page and in view, so the stage draws; behind it and see-through,
	// so nobody sees it or clicks it.
	canvas.setAttribute("aria-hidden", "true");
	canvas.style.cssText = `position:fixed;left:0;top:0;width:${PORTRAIT_WIDTH}px;height:${PORTRAIT_HEIGHT}px;opacity:0;pointer-events:none;z-index:-1`;
	document.body.append(canvas);
	booth = createMercStage(canvas, {
		interactive: false,
		preserveDrawingBuffer: true,
		reducedMotion: true,
	})
		.then((stage): Booth => ({ canvas, stage }))
		.catch(() => {
			canvas.remove();
			return null;
		});
	return booth;
}

function closeBooth() {
	const open = booth;
	booth = null;
	open?.then((entry) => {
		entry?.stage.dispose();
		entry?.canvas.remove();
	});
}

const nextFrame = () =>
	new Promise<void>((resolve) => {
		requestAnimationFrame(() => resolve());
	});

async function shoot(
	spec: MercSpec,
	light: LightId,
	scale: number
): Promise<string | null> {
	const open = await openBooth();
	if (!open) {
		return null;
	}
	const [width, height] =
		spec.view === "head"
			? [HEAD_SIZE, HEAD_SIZE]
			: [PORTRAIT_WIDTH, PORTRAIT_HEIGHT];
	open.canvas.style.width = `${width * scale}px`;
	open.canvas.style.height = `${height * scale}px`;
	open.stage.setLight(light);
	if (!(await open.stage.setMerc(spec))) {
		return null;
	}
	// The stage draws on the next frame; one more makes sure it is on canvas.
	await nextFrame();
	await nextFrame();
	const blob = await new Promise<Blob | null>((resolve) => {
		open.canvas.toBlob(resolve, "image/webp", 0.9);
	});
	return blob ? URL.createObjectURL(blob) : null;
}

/**
 * A still of this merc in this light, as an address an img can show. The
 * same merc is drawn once a visit. `scale` draws a larger picture, for a part
 * cut out of it. Answers null where 3D cannot be drawn.
 */
export function portraitOf(
	spec: MercSpec,
	light: LightId = "studio",
	scale = 1
): Promise<string | null> {
	const key = JSON.stringify([spec, light, scale]);
	const known = stills.get(key);
	if (known) {
		return known;
	}
	if (!hasWebGL()) {
		return Promise.resolve(null);
	}
	window.clearTimeout(closing);
	waiting += 1;
	const still = line.then(() => shoot(spec, light, scale)).catch(() => null);
	line = still.then(() => {
		waiting -= 1;
		if (waiting === 0) {
			closing = window.setTimeout(closeBooth, CLOSE_AFTER_MS);
		}
	});
	stills.set(key, still);
	return still;
}
