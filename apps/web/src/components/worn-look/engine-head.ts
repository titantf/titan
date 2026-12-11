// The head view of the worn look viewer (engine.ts): the head alone, cut off
// below the jaw with everything worn on it (the bounty trophy). Keeps only
// what moves with the head, frames it and gives the renderer its cut.

import {
	type Bone,
	Box3,
	BufferAttribute,
	type Group,
	type Object3D,
	type PerspectiveCamera,
	Plane,
	ShaderMaterial,
	type SkinnedMesh,
	Vector3,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { WornView } from "./engine";
import { isMesh } from "./engine-materials";
import { findBone, isSkinned } from "./engine-rig";
import { REST_YAW } from "./engine-turn";

/**
 * The head view's flat cut, this share of the way from the neck bone up to
 * the head bone. The real edge is where the skin stops moving with the head
 * (keepHeadOnly); the flat cut only trims what is left of the neck.
 */
const HEAD_CUT = 0.3;
const HEAD_FOV = 22;
/** Room around the head in its square, so a sway does not touch the edge. */
const HEAD_MARGIN = 1.14;

/** The camera's field of view per view, in degrees. */
export const VIEW_FOV: Record<WornView, number> = {
	bust: 24,
	full: 30,
	head: HEAD_FOV,
};

/** Drawn: neither it nor a parent is hidden (bodygroups hide a parent). */
function isShown(o: Object3D): boolean {
	for (let at: Object3D | null = o; at; at = at.parent) {
		if (!at.visible) {
			return false;
		}
	}
	return true;
}

function isInside(o: Object3D, root: Object3D): boolean {
	for (let at: Object3D | null = o; at; at = at.parent) {
		if (at === root) {
			return true;
		}
	}
	return false;
}

/** Per vertex: the share of its skin weight on the head's bones (0 to 1). */
function headShares(
	mesh: SkinnedMesh,
	onHead: Set<Object3D>
): Float32Array | null {
	const index = mesh.geometry.getAttribute("skinIndex");
	const weight = mesh.geometry.getAttribute("skinWeight");
	if (!(index && weight)) {
		return null;
	}
	const share = new Float32Array(index.count);
	for (let i = 0; i < index.count; i += 1) {
		let onIt = 0;
		let total = 0;
		for (let k = 0; k < 4; k += 1) {
			const w = weight.getComponent(i, k);
			total += w;
			const bone = mesh.skeleton.bones[index.getComponent(i, k)];
			onIt += bone && onHead.has(bone) ? w : 0;
		}
		share[i] = total > 0 ? onIt / total : 0;
	}
	return share;
}

/**
 * Only what is worn on the head goes with the head: a cosmetic part that
 * mostly moves with the head bone (hats, glasses, masks, beards) stays, and
 * one that moves with the neck or body (wings, hoods, collars, coats) is
 * hidden, even where it reaches above the cut. On the class model itself
 * the shader drops each bit that does not move with the head. Gives each
 * skinned mesh's per-vertex head share, for the framing.
 */
function keepHeadOnly(
	group: Group,
	player: GLTF,
	head: Bone
): Map<Object3D, Float32Array> {
	const onHead = new Set<Object3D>();
	head.traverse((o) => {
		onHead.add(o);
	});
	const shares = new Map<Object3D, Float32Array>();
	group.traverse((o) => {
		const share = isSkinned(o) ? headShares(o, onHead) : null;
		if (!(isSkinned(o) && share)) {
			return;
		}
		shares.set(o, share);
		if (!isInside(o, player.scene)) {
			// A cosmetic part goes or stays whole.
			const mean = share.reduce((a, b) => a + b, 0) / (share.length || 1);
			if (mean < 0.5) {
				o.visible = false;
			}
			return;
		}
		// The class model: the shader drops shoulders, straps and backpacks
		// that reach above the cut.
		o.geometry.setAttribute("headShare", new BufferAttribute(share, 1));
		for (const material of [o.material].flat()) {
			if (material instanceof ShaderMaterial) {
				material.defines.HEAD_ONLY = 1;
				material.needsUpdate = true;
			}
		}
	});
	return shares;
}

/** What is left above the cut, as the camera sees it at the rest angle. */
function boxAboveCut(
	group: Group,
	shares: Map<Object3D, Float32Array>,
	cutY: number
): Box3 {
	// x across, z toward the camera: the still picture is framed on that.
	const box = new Box3();
	const v = new Vector3();
	const cos = Math.cos(REST_YAW);
	const sin = Math.sin(REST_YAW);
	group.traverse((o) => {
		const positions = isMesh(o) ? o.geometry.getAttribute("position") : null;
		if (!(isMesh(o) && positions && isShown(o))) {
			return;
		}
		const share = o.geometry.getAttribute("headShare")
			? shares.get(o)
			: undefined;
		for (let i = 0; i < positions.count; i += 1) {
			if (share && (share[i] ?? 0) < 0.5) {
				continue;
			}
			o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
			if (v.y >= cutY) {
				box.expandByPoint(
					v.set(v.x * cos + v.z * sin, v.y, -v.x * sin + v.z * cos)
				);
			}
		}
	});
	return box;
}

/**
 * The head view: everything below a level cut under the jaw is clipped
 * away, the figure turns around the head instead of the body, and the camera
 * frames what is left (head, hats, glasses, beard), so a tall hat still
 * fits. Returns the cut for the renderer, or null when the model has no
 * head bone.
 */
export function aimHead(
	camera: PerspectiveCamera,
	group: Group,
	player: GLTF,
	headroom: boolean
): Plane | null {
	const head = findBone(player.scene, "bip_head");
	if (!head) {
		return null;
	}
	group.updateMatrixWorld(true);
	const top = head.getWorldPosition(new Vector3());
	const neck = findBone(player.scene, "bip_neck")?.getWorldPosition(
		new Vector3()
	);
	const cutY = neck ? neck.y + (top.y - neck.y) * HEAD_CUT : top.y - 0.06;
	const shares = keepHeadOnly(group, player, head);
	for (const child of group.children) {
		child.position.x -= top.x;
		child.position.z -= top.z;
	}
	group.updateMatrixWorld(true);

	const box = boxAboveCut(group, shares, cutY);
	if (box.isEmpty()) {
		return null;
	}
	const lift = headroom ? 0.1 : 0;
	const height = box.max.y + lift - cutY;
	const centerX = (box.min.x + box.max.x) / 2;
	const centerY = cutY + height / 2;
	const half = Math.max(height / 2, (box.max.x - box.min.x) / 2) * HEAD_MARGIN;
	const distance =
		half / Math.tan(((HEAD_FOV / 2) * Math.PI) / 180) + box.max.z;
	// Level with the middle of the head: the cut sits below eye level, so it
	// is seen from above and never shows.
	camera.position.set(centerX, centerY, distance);
	camera.lookAt(centerX, centerY, 0);
	return new Plane(new Vector3(0, 1, 0), -cutY);
}
