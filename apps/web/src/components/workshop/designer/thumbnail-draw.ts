/**
 * The picture on a workshop card, drawn from the finished item: its quality
 * colour as the light, the item itself in the middle (a tag's coloured
 * letters, a title in its gradient, a can of paint, a dead body's look, the
 * two team colours of a Name Dye, a chat line on TF2's chat box, a sound's own
 * waveform), then its name and kind underneath. Drawn on
 * a canvas in the player's browser, so it needs no image model; the PNG it
 * makes is uploaded like any other picture when the item is submitted.
 *
 * Everything that is not pixels (what to write, how wide a line may be, the
 * waveform's bars) is a plain function so it can be tested.
 */
import { QUALITY_RGB } from "@hype/contracts/items";
import { parseTitleGradient } from "@hype/contracts/title-gradient";
import type { DesignerKind } from "@hype/contracts/workshop-designer";
import { decodeTagText, hex6 } from "@hype/contracts/workshop-tags";

import { CALLOUT_EDGE, CALLOUT_RED } from "@/components/items/bubble-art";
import { qualityColor } from "@/lib/items";

import {
	TF2_BLU,
	TF2_CHAT_BACKGROUND,
	TF2_RED,
	TF2_WHITE,
} from "./chat-colors";
import { footerName } from "./footer-name";
import { drawPaintCan, paintAcross } from "./thumbnail-paint";
import { drawPiece } from "./thumbnail-piece";

/** Side of the drawn square, in pixels (the stored picture's own size). */
export const EDGE = 400;
/** Bars of a sound's waveform. */
export const WAVE_BARS = 28;
/** What the game puts in a line's `{name}` and `{team}` (the preview's own). */
const SAMPLE_NAME = "Player";
const SAMPLE_TEAM = "RED";
const SPACES = /\s+/;

/** What the picture is drawn from. */
export interface ThumbnailSpec {
	/** One hex (6 digits, no `#`), `red,blu` for a Name Dye, or a gradient spec. */
	color: string;
	kind: DesignerKind;
	/** A look of the website: its id, which is the whole design. */
	look?: string;
	name: string;
	/** Address of the picture in the middle (a Death Ragdoll, a Badge), if any. */
	picture?: string | null;
	/** Item quality (the workshop's rarity). */
	quality: string;
	/** A sound kind: the cut's samples (any rate), else nothing is drawn. */
	samples?: Float32Array | null;
	/** A text kind's line, a title, or a Name Tag's text with its codes. */
	text: string;
}

const RGB = /rgb\((\d+) (\d+) (\d+)\)/;

/** A quality's colour as `[r, g, b]`, 0 to 255 (Common grey when unknown). */
export function qualityChannels(quality: string): [number, number, number] {
	const match = RGB.exec(qualityColor(quality)) ?? RGB.exec(QUALITY_RGB.Common);
	return [
		Number(match?.[1] ?? 126),
		Number(match?.[2] ?? 126),
		Number(match?.[3] ?? 126),
	];
}

export const rgba = (channels: [number, number, number], alpha: number) =>
	`rgb(${channels[0]} ${channels[1]} ${channels[2]} / ${alpha})`;

/** The line of a text item as the game prints it for a player. */
export function sampleLine(kind: DesignerKind, text: string): string {
	const line = text
		.replaceAll("{name}", SAMPLE_NAME)
		.replaceAll("{team}", SAMPLE_TEAM)
		.trim();
	if (kind.id === "prefix-divider") {
		return `${SAMPLE_NAME} ${line} hello`.replace(/\s+/g, " ");
	}
	return line;
}

/** A title's colours across its words, first to last (`#rrggbb`). */
export function titleColors(color: string): string[] {
	const stops = parseTitleGradient(color)?.stops ?? [hex6(color) ?? TF2_WHITE];
	return stops.map((stop) => `#${stop.toLowerCase()}`);
}

/** `bars` peaks (0..1) of a sound, each the loudest sample of its slice. */
export function waveBars(samples: Float32Array, bars = WAVE_BARS): number[] {
	if (samples.length === 0 || bars <= 0) {
		return [];
	}
	const size = Math.max(1, Math.floor(samples.length / bars));
	const peaks: number[] = [];
	let loudest = 0;
	for (let bar = 0; bar < bars; bar += 1) {
		let peak = 0;
		const end = Math.min(samples.length, (bar + 1) * size);
		for (let i = bar * size; i < end; i += 1) {
			peak = Math.max(peak, Math.abs(samples[i] ?? 0));
		}
		peaks.push(peak);
		loudest = Math.max(loudest, peak);
	}
	// Scaled so the loudest bar fills the height, however quiet the clip is.
	return loudest > 0 ? peaks.map((peak) => peak / loudest) : peaks;
}

/** Words that fit `maxWidth`, split over at most `maxLines` lines. */
export function wrapWords(
	text: string,
	measure: (line: string) => number,
	maxWidth: number,
	maxLines: number
): string[] {
	const words = text.split(SPACES).filter(Boolean);
	const lines: string[] = [];
	let current = "";
	for (const word of words) {
		const next = current ? `${current} ${word}` : word;
		if (current && measure(next) > maxWidth) {
			lines.push(current);
			current = word;
		} else {
			current = next;
		}
	}
	if (current) {
		lines.push(current);
	}
	if (lines.length <= maxLines) {
		return lines;
	}
	const kept = lines.slice(0, maxLines);
	let last = kept[maxLines - 1] ?? "";
	while (last && measure(`${last}…`) > maxWidth) {
		last = last.slice(0, -1).trimEnd();
	}
	kept[maxLines - 1] = `${last}…`;
	return kept;
}

type Ctx = CanvasRenderingContext2D;

function roundRect(
	ctx: Ctx,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number
) {
	ctx.beginPath();
	ctx.roundRect(x, y, w, h, r);
}

/** The largest font size from `max` down to `min` at which `text` fits. */
function fitSize(
	ctx: Ctx,
	font: (size: number) => string,
	text: string,
	width: number,
	max: number,
	min: number
) {
	let size = max;
	ctx.font = font(size);
	while (size > min && ctx.measureText(text).width > width) {
		size -= 2;
		ctx.font = font(size);
	}
	return size;
}

function drawBackground(ctx: Ctx, channels: [number, number, number]) {
	const base = ctx.createLinearGradient(0, 0, EDGE, EDGE);
	base.addColorStop(0, "#1b2230");
	base.addColorStop(1, "#0d1117");
	ctx.fillStyle = base;
	ctx.fillRect(0, 0, EDGE, EDGE);

	// The quality's light, high on the left, and Titan's blue, low on the right.
	const glow = ctx.createRadialGradient(
		EDGE * 0.28,
		EDGE * 0.22,
		0,
		EDGE * 0.28,
		EDGE * 0.22,
		EDGE * 0.85
	);
	glow.addColorStop(0, rgba(channels, 0.62));
	glow.addColorStop(1, rgba(channels, 0));
	ctx.fillStyle = glow;
	ctx.fillRect(0, 0, EDGE, EDGE);

	const cool = ctx.createRadialGradient(
		EDGE * 0.9,
		EDGE * 0.95,
		0,
		EDGE * 0.9,
		EDGE * 0.95,
		EDGE * 0.7
	);
	cool.addColorStop(0, "rgb(75 222 255 / 0.28)");
	cool.addColorStop(1, "rgb(75 222 255 / 0)");
	ctx.fillStyle = cool;
	ctx.fillRect(0, 0, EDGE, EDGE);
}

/** A Name Tag or a coloured text: each run in its own colour, centred. */
function drawRuns(
	ctx: Ctx,
	runs: { color: string; text: string }[],
	family: string,
	centreX: number,
	centreY: number,
	width: number
) {
	const whole = runs.map((run) => run.text).join("");
	const face = (px: number) => `800 ${px}px ${family}`;
	const size = fitSize(ctx, face, whole, width, 64, 22);
	ctx.font = face(size);
	let x = centreX - ctx.measureText(whole).width / 2;
	ctx.textAlign = "left";
	ctx.textBaseline = "middle";
	for (const run of runs) {
		ctx.fillStyle = `#${hex6(run.color) ?? TF2_WHITE}`;
		ctx.fillText(run.text, x, centreY);
		x += ctx.measureText(run.text).width;
	}
}

/** The dark plate behind a Name Tag and a title. */
const PLATE = { height: 112, middle: 170, textWidth: EDGE - 104, y: 112 };

function drawPlate(ctx: Ctx) {
	ctx.fillStyle = "rgb(8 10 15 / 0.62)";
	roundRect(ctx, 28, PLATE.y, EDGE - 56, PLATE.height, 28);
	ctx.fill();
}

function drawTag(ctx: Ctx, spec: ThumbnailSpec, family: string) {
	const base = hex6(spec.color) ?? TF2_WHITE;
	const runs = decodeTagText(spec.text, base);
	const plain = runs.map((run) => run.text).join("");
	if (!plain.trim()) {
		return;
	}
	drawPlate(ctx);
	drawRuns(ctx, runs, family, EDGE / 2, PLATE.middle, PLATE.textWidth);
}

/** Side of the picture in the middle, and its top. */
const PICTURE = { side: 220, y: 32 };

/** A Title or a Building Title: its words, painted across in its colours. */
function drawTitle(ctx: Ctx, spec: ThumbnailSpec, family: string) {
	const words = spec.text.trim();
	if (!words) {
		return;
	}
	drawPlate(ctx);
	const face = (px: number) => `800 ${px}px ${family}`;
	ctx.font = face(fitSize(ctx, face, words, PLATE.textWidth, 64, 22));
	ctx.fillStyle = paintAcross(
		ctx,
		titleColors(spec.color),
		EDGE / 2,
		ctx.measureText(words).width / 2
	);
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.fillText(words, EDGE / 2, PLATE.middle);
}

function drawNameDye(ctx: Ctx, spec: ThumbnailSpec, family: string) {
	const [red, blu] = spec.color.split(",");
	const sides = [
		{ colour: hex6(red) ?? TF2_RED, label: "RED", x: 30 },
		{ colour: hex6(blu) ?? TF2_BLU, label: "BLU", x: EDGE / 2 + 6 },
	];
	for (const side of sides) {
		const w = EDGE / 2 - 36;
		ctx.fillStyle = "rgb(8 10 15 / 0.62)";
		roundRect(ctx, side.x, 100, w, 128, 26);
		ctx.fill();
		const orb = ctx.createRadialGradient(
			side.x + w / 2 - 10,
			150,
			2,
			side.x + w / 2,
			164,
			44
		);
		orb.addColorStop(0, `#${side.colour}`);
		orb.addColorStop(1, `#${side.colour}aa`);
		ctx.fillStyle = orb;
		ctx.beginPath();
		ctx.arc(side.x + w / 2, 156, 38, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = `#${side.colour}`;
		ctx.font = `800 20px ${family}`;
		ctx.textAlign = "center";
		ctx.textBaseline = "alphabetic";
		ctx.fillText(side.label, side.x + w / 2, 214);
	}
}

function drawChatDye(ctx: Ctx, spec: ThumbnailSpec, family: string) {
	const colour = `#${hex6(spec.color) ?? TF2_WHITE}`;
	ctx.fillStyle = "rgb(8 10 15 / 0.62)";
	roundRect(ctx, 36, 96, EDGE - 72, 140, 30);
	ctx.fill();
	ctx.fillStyle = colour;
	ctx.font = `800 30px ${family}`;
	ctx.textAlign = "left";
	ctx.textBaseline = "middle";
	ctx.fillText("Great game, all", 62, 148);
	ctx.globalAlpha = 0.7;
	ctx.fillText("see you next round", 62, 190);
	ctx.globalAlpha = 1;
}

function drawTextKind(ctx: Ctx, spec: ThumbnailSpec, family: string) {
	const line = sampleLine(spec.kind, spec.text);
	if (!line) {
		return;
	}
	// A chat line on TF2's chat box, a callout in the game's own red bubble.
	const callout = Boolean(spec.kind.fixedColor);
	ctx.fillStyle = callout ? CALLOUT_RED : TF2_CHAT_BACKGROUND;
	ctx.globalAlpha = callout ? 1 : 0.9;
	roundRect(ctx, 24, 104, EDGE - 48, 120, 24);
	ctx.fill();
	ctx.globalAlpha = 1;
	if (callout) {
		ctx.strokeStyle = CALLOUT_EDGE;
		ctx.lineWidth = 5;
		ctx.stroke();
	}
	const colour = hex6(spec.color) ?? TF2_WHITE;
	const face = (px: number) => `700 ${px}px ${family}`;
	ctx.fillStyle = `#${colour}`;
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	const width = EDGE - 96;
	const size = fitSize(ctx, face, line, width, 34, 20);
	ctx.font = face(size);
	const lines = wrapWords(line, (t) => ctx.measureText(t).width, width, 2);
	const step = size * 1.25;
	const top = 164 - ((lines.length - 1) * step) / 2;
	lines.forEach((text, i) => {
		ctx.fillText(text, EDGE / 2, top + i * step);
	});
}

function drawSound(
	ctx: Ctx,
	spec: ThumbnailSpec,
	channels: [number, number, number]
) {
	const bars =
		spec.samples && spec.samples.length > 0 ? waveBars(spec.samples) : null;
	const count = WAVE_BARS;
	const gap = 5;
	const barW = (EDGE - 72 - gap * (count - 1)) / count;
	const mid = 166;
	const tall = 120;
	const gradient = ctx.createLinearGradient(
		0,
		mid - tall / 2,
		0,
		mid + tall / 2
	);
	gradient.addColorStop(0, "rgb(255 255 255 / 0.95)");
	gradient.addColorStop(1, rgba(channels, 0.95));
	ctx.fillStyle = gradient;
	for (let i = 0; i < count; i += 1) {
		// Without a cut, a calm rise and fall: still a waveform, never a gap.
		const fallback =
			0.22 +
			0.5 *
				Math.abs(Math.sin(i * 0.55 + 0.6)) *
				(0.6 + 0.4 * Math.cos(i * 0.21));
		const height = Math.max(8, (bars?.[i] ?? fallback) * tall);
		roundRect(
			ctx,
			36 + i * (barW + gap),
			mid - height / 2,
			barW,
			height,
			barW / 2
		);
		ctx.fill();
	}
}

function drawFooter(
	ctx: Ctx,
	spec: ThumbnailSpec,
	channels: [number, number, number],
	family: string
) {
	const shown = footerName(spec);
	const face = (px: number) => `800 ${px}px ${family}`;
	ctx.textAlign = "center";
	ctx.textBaseline = "alphabetic";
	const width = EDGE - 64;
	const size = fitSize(ctx, face, shown, width, 34, 24);
	ctx.font = face(size);
	const lines = wrapWords(shown, (t) => ctx.measureText(t).width, width, 2);
	const step = size * 1.15;
	const first = 292;
	ctx.shadowColor = "rgb(0 0 0 / 0.5)";
	ctx.shadowBlur = 10;
	ctx.fillStyle = "#ffffff";
	lines.forEach((line, i) => {
		ctx.fillText(line, EDGE / 2, first + i * step);
	});
	ctx.shadowBlur = 0;
	ctx.shadowColor = "transparent";
	ctx.font = `700 18px ${family}`;
	ctx.fillStyle = rgba(
		[
			Math.min(255, channels[0] + 70),
			Math.min(255, channels[1] + 70),
			Math.min(255, channels[2] + 70),
		],
		1
	);
	ctx.fillText(
		`${spec.quality} ${spec.kind.label}`.toUpperCase(),
		EDGE / 2,
		EDGE - 34
	);
}

/** Draw the picture. `family` is the CSS font-family the site's display text uses. */
export function drawThumbnail(
	canvas: HTMLCanvasElement,
	spec: ThumbnailSpec,
	family: string,
	/** `spec.picture`, loaded. */
	picture: CanvasImageSource | null = null
): void {
	canvas.width = EDGE;
	canvas.height = EDGE;
	const ctx = canvas.getContext("2d");
	if (!ctx) {
		return;
	}
	ctx.clearRect(0, 0, EDGE, EDGE);
	const channels = qualityChannels(spec.quality);
	drawBackground(ctx, channels);
	switch (spec.kind.needs) {
		case "tag":
			drawTag(ctx, spec, family);
			break;
		case "team-colors":
			drawNameDye(ctx, spec, family);
			break;
		case "color":
			drawChatDye(ctx, spec, family);
			break;
		case "text":
			drawTextKind(ctx, spec, family);
			break;
		case "title":
			drawTitle(ctx, spec, family);
			break;
		case "paint":
			drawPaintCan(ctx, titleColors(spec.color), EDGE / 2);
			break;
		case "picture":
		case "ragdoll":
			if (picture) {
				const { side, y } = PICTURE;
				ctx.drawImage(picture, (EDGE - side) / 2, y, side, side);
			}
			break;
		case "piece":
			drawPiece(ctx, { family, look: spec.look ?? "", mid: EDGE / 2 }, picture);
			break;
		default:
			drawSound(ctx, spec, channels);
	}
	drawFooter(ctx, spec, channels, family);
}

/** The canvas as a PNG file, or null when the browser cannot make one. */
export function canvasPng(canvas: HTMLCanvasElement): Promise<Blob | null> {
	return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}
