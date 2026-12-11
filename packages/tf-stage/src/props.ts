// Items standing in the world on their own: a hat on a crate, a rocket
// launcher on the floor. Each loads from the same GLB a merc would wear it
// from, painted the same way, and is set down with its lowest point on its
// mark.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import { itemModelUrl } from "./assets";
import type { StageKit } from "./kit";
import { paintItem, tameMetal } from "./materials";
import type { SceneProp } from "./scene-schema";
import { disposeTree, drawnBounds, eachMesh } from "./tree";

export interface PlacedProp {
	dispose: () => void;
	group: Three.Group;
}

export async function placeProp(
	kit: StageKit,
	load: (url: string) => Promise<GLTF>,
	base: string,
	prop: SceneProp
): Promise<PlacedProp> {
	const { THREE } = kit;
	const gltf = await load(itemModelUrl(base, prop.model));
	const model = gltf.scene;
	paintItem(THREE, model, prop.paint);
	tameMetal(model);

	const turned = new THREE.Group();
	turned.add(model);
	turned.rotation.set(...prop.rotation);
	turned.scale.setScalar(prop.scale);
	turned.updateMatrixWorld(true);
	const bounds = new THREE.Box3();
	eachMesh(model, (mesh) => {
		bounds.union(drawnBounds(THREE, mesh));
	});
	const middle = bounds.getCenter(new THREE.Vector3());

	const group = new THREE.Group();
	group.name = prop.id;
	group.add(turned);
	turned.position.set(-middle.x, -bounds.min.y, -middle.z);
	group.position.set(...prop.position);

	return {
		dispose() {
			group.removeFromParent();
			disposeTree(THREE, model);
		},
		group,
	};
}
