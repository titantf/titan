import type { BufferGeometry, Texture, WebGLRenderer } from "three";

/** Coin proportions (radius 1). */
export const COIN: {
	beadR: number;
	channelDrop: number;
	channelTone: number;
	faceDrop: number;
	faceR: number;
	half: number;
	reedDepth: number;
	reeds: number;
	rimR: number;
};
/** Height of the face above the coin's middle. */
export const FACE_Y: number;
/** The solid body, upright (faces towards +Y and -Y). */
export function bodyGeometry(): BufferGeometry;
/** The coins' studio (dark room, soft lights) as an environment map. */
export function studioEnvironment(renderer: WebGLRenderer): Texture;
