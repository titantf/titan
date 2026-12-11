import type { Group, WebGLRenderer } from "three";

/** Rest pose: a three-quarter turn that shows the rim. */
export const REST_YAW: number;
export const REST_TILT: number;

/** Gold finish (body colour, field and mark roughness, emboss). */
export const GOLD: {
	color: number;
	emboss: number;
	fieldRoughness: number;
	markRoughness: number;
	rimRoughness: number;
};

/** The coin as a group facing +Z; turn it with rotation.y. */
export function buildCoin(mapSize?: number): Group;

/** One WebGL context that draws coins into 2D canvases. */
export class CoinStage {
	constructor(options?: { mapSize?: number; preserve?: boolean });
	readonly canvas: HTMLCanvasElement;
	readonly renderer: WebGLRenderer;
	/** `yaw` in radians; `sweep` 0..1 runs the sweep light once (else off). */
	pose(yaw: number, sweep?: number, tilt?: number): void;
	render(px: number): HTMLCanvasElement;
	draw(ctx: CanvasRenderingContext2D, px: number): void;
	dispose(): void;
}

/** The still coin, `px` square (supersampled). */
export function renderStill(
	stage: CoinStage,
	px: number,
	yaw?: number,
	sweep?: number
): HTMLCanvasElement;

/** One full turn as a strip of `frames` frames of `px`. */
export function renderSpinStrip(
	stage: CoinStage,
	px: number,
	frames: number
): HTMLCanvasElement;
