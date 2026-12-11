import type { Group, Object3D, Scene, Texture } from "three";

/** One unusual effect playing on a figure (the game's own particle data). */
export class Effect {
	/** Holds the sprite meshes; lives in the scene, not on the figure. */
	group: Group;
	readonly particles: number;
	textures: Record<string, Texture>;
	/**
	 * Advances to `t` seconds. Steps are fixed, so a given `t` always gives
	 * the same picture.
	 */
	update(t: number): void;
}

/**
 * Loads `<base>fx/<id>.json` and its sprite sheets and attaches the effect
 * to `anchor` (the head bone). `base` ends with a slash.
 */
export function loadEffect(
	base: string,
	id: number,
	scene: Scene,
	anchor: Object3D,
	options?: { offset?: [number, number, number]; seed?: number }
): Promise<Effect>;
