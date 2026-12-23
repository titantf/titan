// The head alone, cut off below the jaw with everything worn on it: a bounty
// trophy. Takes a merc the stage built (merc-build.ts), keeps what moves with
// his head, stands the head over the turning axis and measures it for the
// camera. Works in the merc's own units, before he goes on the stage.

import type * as Three from "three";
import { ITEM_MARK } from "./dress";
import { eachMesh, isSkinnedMesh } from "./tree";

/** The level cut, this share of the way from the neck bone up to the head
 * bone. The real edge is where the skin stops moving with the head; the cut
 * only trims what is left of the neck. */
const CUT_SHARE = 0.3;
/** A model without a neck bone is cut this far below the head bone, over
 * his height. */
const CUT_BELOW = 0.033;
/** A vertex is the head's when this much of its skin moves with it. */
const HEAD_SHARE = 0.5;
/** Room around the head, over its size. */
const MARGIN = 1.12;
/** Room over the crown for an unusual effect, over the head's height. */
const EFFECT_ROOM = 0.3;

/** What the head view reads of a built merc. */
export interface HeadSource {
	head: Three.Object3D | null;
	height: number;
	root: Three.Object3D;
}

export interface HeadView {
	/** Where the level cut is, and the top of what is worn. */
	cut: number;
	/** Half as wide as the head gets, any way it turns. */
	reach: number;
	/** Frees the cut meshes; the loaded model's own stay. */
	release: () => void;
	/** The head as seen at the turn it was measured at: its left and right
	 * edge, and how far it comes toward the camera. */
	seen: { front: number; left: number; right: number };
	top: number;
}

/** Per vertex: the share of its skin that moves with the head (0 to 1). */
function headShares(
	mesh: Three.SkinnedMesh,
	onHead: ReadonlySet<Three.Object3D>
): Float32Array {
	const index = mesh.geometry.getAttribute("skinIndex");
	const weight = mesh.geometry.getAttribute("skinWeight");
	const shares = new Float32Array(index?.count ?? 0);
	for (let i = 0; i < shares.length; i += 1) {
		let on = 0;
		let total = 0;
		for (let k = 0; k < 4; k += 1) {
			const part = weight.getComponent(i, k);
			const bone = mesh.skeleton.bones[index.getComponent(i, k)];
			total += part;
			on += bone && onHead.has(bone) ? part : 0;
		}
		shares[i] = total > 0 ? on / total : 0;
	}
	return shares;
}

const isOn = (shares: Float32Array, vertex: number) =>
	(shares[vertex] ?? 0) >= HEAD_SHARE;

/** The mesh's shape with only the triangles of the head; null for none. */
function headShape(
	mesh: Three.SkinnedMesh,
	shares: Float32Array
): Three.BufferGeometry | null {
	const { index } = mesh.geometry;
	const count = index?.count ?? shares.length;
	const kept: number[] = [];
	for (let at = 0; at + 2 < count; at += 3) {
		const corners = [0, 1, 2].map((k) => index?.getX(at + k) ?? at + k);
		if (corners.filter((corner) => isOn(shares, corner)).length >= 2) {
			kept.push(...corners);
		}
	}
	if (kept.length === 0) {
		return null;
	}
	// A copy: the loaded model's own shape serves every merc of the class.
	const shape = mesh.geometry.clone();
	shape.setIndex(kept);
	return shape;
}

/**
 * Only what is on the head stays: a cosmetic that mostly moves with the head
 * (hat, glasses, mask, beard) stays whole and one that moves with the neck or
 * body (wings, collar, coat, the weapon in his hands) goes; the class model
 * itself is cut along the head's skin.
 */
function keepHead(root: Three.Object3D, head: Three.Object3D): () => void {
	const onHead = new Set<Three.Object3D>();
	head.traverse((bone) => {
		onHead.add(bone);
	});
	const made: Three.BufferGeometry[] = [];
	eachMesh(root, (mesh) => {
		if (!(mesh.visible && isSkinnedMesh(mesh))) {
			return;
		}
		const shares = headShares(mesh, onHead);
		if (mesh.userData[ITEM_MARK]) {
			const sum = shares.reduce((total, share) => total + share, 0);
			mesh.visible = sum >= HEAD_SHARE * shares.length;
			return;
		}
		const shape = headShape(mesh, shares);
		if (shape) {
			mesh.geometry = shape;
			made.push(shape);
		} else {
			mesh.visible = false;
		}
	});
	return () => {
		for (const shape of made) {
			shape.dispose();
		}
	};
}

/** Shown: neither it nor a parent is put away. */
function isShown(object: Three.Object3D): boolean {
	for (let at: Three.Object3D | null = object; at; at = at.parent) {
		if (!at.visible) {
			return false;
		}
	}
	return true;
}

/** Calls `visit` with every drawn corner under root, as posed now. */
function eachCorner(
	THREE: typeof Three,
	root: Three.Object3D,
	visit: (corner: Three.Vector3) => void
): void {
	const corner = new THREE.Vector3();
	eachMesh(root, (mesh) => {
		const { index } = mesh.geometry;
		const spots = mesh.geometry.getAttribute("position");
		if (!(spots && isShown(mesh))) {
			return;
		}
		const used = index
			? new Set(Array.from({ length: index.count }, (_, i) => index.getX(i)))
			: Array.from({ length: spots.count }, (_, i) => i);
		for (const vertex of used) {
			visit(
				mesh.getVertexPosition(vertex, corner).applyMatrix4(mesh.matrixWorld)
			);
		}
	});
}

/**
 * Leaves only the head of a merc who is not on a stage yet, over the origin,
 * and measures it as seen after a turn of `yaw`. Null, with the merc as he
 * was, for a model without a head bone.
 */
export function cutHead(
	THREE: typeof Three,
	{ head, height, root }: HeadSource,
	yaw: number
): HeadView | null {
	if (!head) {
		return null;
	}
	root.updateMatrixWorld(true);
	const at = head.getWorldPosition(new THREE.Vector3());
	const neck = root
		.getObjectByName("bip_neck")
		?.getWorldPosition(new THREE.Vector3());
	const cut = neck
		? neck.y + (at.y - neck.y) * CUT_SHARE
		: at.y - height * CUT_BELOW;
	const release = keepHead(root, head);
	root.position.x -= at.x;
	root.position.z -= at.z;
	root.updateMatrixWorld(true);

	const cos = Math.cos(yaw);
	const sin = Math.sin(yaw);
	const seen = { front: 0, left: 0, right: 0 };
	let reach = 0;
	let top = at.y;
	eachCorner(THREE, root, ({ x, y, z }) => {
		if (y < cut) {
			return;
		}
		const across = x * cos + z * sin;
		seen.left = Math.min(seen.left, across);
		seen.right = Math.max(seen.right, across);
		seen.front = Math.max(seen.front, z * cos - x * sin);
		reach = Math.max(reach, Math.hypot(x, z));
		top = Math.max(top, y);
	});
	return { cut, reach, release, seen, top };
}

export interface HeadFrameInput {
	/** The canvas's width over its height. */
	aspect: number;
	/** Room over the head for an unusual effect. */
	effect: boolean;
	/** Vertical field of view, in degrees. */
	fov: number;
	/** World units per unit of the merc. */
	scale: number;
	/** The head can be turned: it fits any way round, and stays centred. */
	turns: boolean;
}

/** Where the camera stands to have the whole head in view. Level with its
 * middle, so the cut is seen from above and never shows. */
export function headFrame(
	{ cut, reach, seen, top }: Omit<HeadView, "release">,
	{ aspect, effect, fov, scale, turns }: HeadFrameInput
): { distance: number; x: number; y: number } {
	const tall = (top - cut) * (effect ? 1 + EFFECT_ROOM : 1);
	const left = turns ? -reach : seen.left;
	const right = turns ? reach : seen.right;
	const half = Math.max(tall / 2, (right - left) / 2 / aspect) * MARGIN;
	const front = turns ? reach : seen.front;
	const away = half / Math.tan((fov * Math.PI) / 360) + front;
	return {
		distance: away * scale,
		x: ((left + right) / 2) * scale,
		y: (cut + tall / 2) * scale,
	};
}
