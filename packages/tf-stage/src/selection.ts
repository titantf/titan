// The editor's mark of the merc picked: a ring on the floor under him in his
// team's colour. Drawn in the editor's view only: an export hides it.

import type * as Three from "three";

import type { Actor } from "./actor";
import { noInk } from "./look";
import { TEAM_COLORS } from "./team";

const RING_WIDTH = 0.06;
const MIN_RADIUS = 0.35;
/** Just over the floor and the merc's shadow. */
const LIFT = 0.01;

export interface SelectionRing {
	dispose: () => void;
	/** Keeps the ring under its merc as he moves; call before a frame. */
	follow: () => void;
	/** Hides the ring or shows it again (an export hides it). */
	hide: (hidden: boolean) => void;
	/** Rings this merc, or nobody. */
	ring: (actor: Actor | null) => void;
}

export function createSelectionRing(
	THREE: typeof Three,
	scene: Three.Scene
): SelectionRing {
	const geometry = new THREE.RingGeometry(1 - RING_WIDTH, 1, 64);
	geometry.rotateX(-Math.PI / 2);
	const material = new THREE.MeshBasicMaterial({
		depthWrite: false,
		side: THREE.DoubleSide,
		toneMapped: false,
		transparent: true,
	});
	noInk(material);
	const mesh = new THREE.Mesh(geometry, material);
	mesh.name = "selection";
	mesh.renderOrder = 1;
	mesh.visible = false;
	scene.add(mesh);
	let picked: Actor | null = null;
	let hidden = false;

	function follow() {
		mesh.visible = Boolean(picked) && !hidden;
		if (picked) {
			const [x, y, z] = picked.merc.position;
			mesh.position.set(x, y + LIFT, z);
		}
	}

	return {
		dispose() {
			mesh.removeFromParent();
			geometry.dispose();
			material.dispose();
		},
		follow,
		hide(next) {
			hidden = next;
			follow();
		},
		ring(actor) {
			picked = actor;
			if (actor) {
				material.color.set(TEAM_COLORS[actor.merc.team]);
				mesh.scale.setScalar(Math.max(MIN_RADIUS, actor.built.foot * 0.75));
			}
			follow();
		},
	};
}
