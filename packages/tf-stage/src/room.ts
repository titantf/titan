// The floor a merc stands on: the blob shadow under the feet, and the soft
// light around it that lets the shadow show on a dark page. The light on him
// is lighting.ts.

import type * as Three from "three";

import { softDisc } from "./canvas";
import type { FloorSpot } from "./merc-frame";

/** A soft dark blob for under a merc's feet. */
export function shadowTexture(THREE: typeof Three): Three.Texture {
	const texture = new THREE.CanvasTexture(
		softDisc(128, [
			[0, "rgba(10, 6, 4, 0.7)"],
			[0.5, "rgba(10, 6, 4, 0.35)"],
			[1, "rgba(10, 6, 4, 0)"],
		])
	);
	texture.colorSpace = THREE.SRGBColorSpace;
	return texture;
}

/** A soft pool of light on the floor. Near white, so a light page hides it
 * and a dark page shows a lit floor. */
function lightTexture(THREE: typeof Three): Three.Texture {
	const texture = new THREE.CanvasTexture(
		softDisc(128, [
			[0, "rgba(255, 248, 238, 0.32)"],
			[0.5, "rgba(255, 248, 238, 0.18)"],
			[1, "rgba(255, 248, 238, 0)"],
		])
	);
	texture.colorSpace = THREE.SRGBColorSpace;
	return texture;
}

/** The blob shadow as a flat mesh lying on the floor, one unit across. */
export function blobShadow(THREE: typeof Three, texture: Three.Texture) {
	const geometry = new THREE.PlaneGeometry(1, 1);
	const material = new THREE.MeshBasicMaterial({
		depthWrite: false,
		map: texture,
		transparent: true,
	});
	const mesh = new THREE.Mesh(geometry, material);
	mesh.rotation.x = -Math.PI / 2;
	mesh.renderOrder = -1;
	return {
		dispose() {
			mesh.removeFromParent();
			geometry.dispose();
			material.dispose();
			texture.dispose();
		},
		mesh,
	};
}

/** The shadow across and deep, over his footprint, when the model has no foot
 * bones to say where he stands. */
const SHADOW_WIDE = 1.1;
export const SHADOW_DEEP = 0.7;
/** The light reaches this much further than the shadow. */
const LIGHT_REACH = 1.5;

export interface MercFloor {
	dispose: () => void;
	/** Puts it away, for a view without feet, until the next `place`. */
	hide: () => void;
	/** Lies under his feet; `foot` is used when there is no spot. */
	place: (merc: { floor: FloorSpot | null; foot: number }) => void;
	/** How much of the shadow shows, 0 to 1: less while he is in the air. */
	shade: (strength: number) => void;
}

/**
 * The floor under one merc on a see-through canvas: his shadow with a pool of
 * light around it, both under his feet. On a dark page a black shadow alone
 * cannot be seen and he floats. Put `parent` where he stands and turns, in
 * model units, so the floor turns and scales with him.
 */
export function mercFloor(
	THREE: typeof Three,
	parent: Three.Object3D
): MercFloor {
	const light = blobShadow(THREE, lightTexture(THREE));
	const shadow = blobShadow(THREE, shadowTexture(THREE));
	// Drawn before the shadow, which lies on top of it.
	light.mesh.renderOrder = -2;
	light.mesh.material.toneMapped = false;
	for (const { mesh } of [light, shadow]) {
		mesh.visible = false;
		parent.add(mesh);
	}
	return {
		dispose() {
			light.dispose();
			shadow.dispose();
		},
		hide() {
			light.mesh.visible = false;
			shadow.mesh.visible = false;
		},
		place({ floor, foot }) {
			const spot = floor ?? {
				across: foot * SHADOW_WIDE,
				deep: foot * SHADOW_DEEP,
				x: 0,
				z: 0,
			};
			for (const [{ mesh }, reach] of [
				[light, LIGHT_REACH],
				[shadow, 1],
			] as const) {
				mesh.position.set(spot.x, 0, spot.z);
				mesh.scale.set(spot.across * reach, spot.deep * reach, 1);
				mesh.visible = true;
			}
		},
		shade(strength) {
			shadow.mesh.material.opacity = strength;
		},
	};
}
