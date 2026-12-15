import type { Group, Texture, WebGLRenderer } from "three";

/** The currencies the stage can draw. */
export type CoinKind = "credits" | "luckycoins" | "gems";
export const KINDS: CoinKind[];

/** Rest pose: a three-quarter turn that shows the edge. */
export const REST_YAW: number;
export const REST_TILT: number;
/** Facets around the gem. */
export const GEM_FACETS: number;

/** Per kind: rest yaw and tilt, and how far one sprite loop turns. */
export const POSES: Record<
	CoinKind,
	{ span: number; tilt: number; yaw: number }
>;

/** Gold finish (body colour, field and mark roughness, the dark mark). */
export const GOLD: {
	color: number;
	emboss: number;
	fieldRoughness: number;
	markRoughness: number;
	markTone: number;
	rimRoughness: number;
};
/** The lucky coin's green enamel. */
export const ENAMEL: {
	color: number;
	gloss: number;
	markRoughness: number;
	rgb: [number, number, number];
	roughness: number;
};
/** The gem's stone. */
export const GEM: { color: number; emissive: number };

/** The lucky coin's clover mark, white, centred in a `size` square. */
export function drawClover(
	ctx: CanvasRenderingContext2D,
	size: number,
	fill?: number,
	grow?: number
): void;

/**
 * The credits coin as a group facing +Z; turn it with rotation.y. `studio`
 * is the environment map it reflects (else the scene's own).
 */
export function buildCoin(mapSize?: number, studio?: Texture | null): Group;
/** The lucky coin as a group facing +Z. */
export function buildLuckyCoin(
	mapSize?: number,
	studio?: Texture | null
): Group;
/** The gem as an upright group. */
export function buildGem(): Group;

/** One WebGL context that draws the currencies into 2D canvases. */
export class CoinStage {
	constructor(options?: {
		kind?: CoinKind;
		mapSize?: number;
		preserve?: boolean;
	});
	readonly canvas: HTMLCanvasElement;
	readonly renderer: WebGLRenderer;
	/** The currency on stage. */
	readonly kind: CoinKind;
	/** Shows `kind` (built the first time it is used). */
	use(kind: CoinKind): void;
	/** `yaw` in radians; `sweep` 0..1 runs the sweep light once (else off). */
	pose(yaw: number, sweep?: number, tilt?: number): void;
	/** `angle` radians past the current currency's rest pose. */
	turn(angle: number, sweep?: number): void;
	render(px: number): HTMLCanvasElement;
	draw(ctx: CanvasRenderingContext2D, px: number): void;
	dispose(): void;
}

/** The still of the current currency, `px` square (supersampled). */
export function renderStill(
	stage: CoinStage,
	px: number,
	yaw?: number,
	sweep?: number
): HTMLCanvasElement;

/** One sprite loop of the current currency as a strip of `frames` frames of `px`. */
export function renderSpinStrip(
	stage: CoinStage,
	px: number,
	frames: number
): HTMLCanvasElement;
