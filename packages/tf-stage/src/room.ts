// The floor a merc stands on: the blob shadow under the feet. The light is
// lighting.ts.

import type * as Three from "three";

import { softDisc } from "./canvas";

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
