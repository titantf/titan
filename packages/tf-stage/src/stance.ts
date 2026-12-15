// TF2's stand poses (stand_PRIMARY and so on, one still frame per weapon
// slot) and the breathing laid over them, since a still frame alone looks
// dead.

import type * as Three from "three";

import { fetchJsonOnce, stanceUrl } from "./assets";
import { eachBone } from "./tree";

/** One stand pose: each bone's local [qx, qy, qz, qw, px, py, pz]. */
export type Stance = Record<string, number[]>;

/** A class's stand poses by slot: primary, secondary, melee, item1, pda... */
export type Stances = Record<string, Stance>;

export function fetchStances(base: string, cls: string): Promise<Stances> {
	return fetchJsonOnce<Stances>(stanceUrl(base, cls));
}

/**
 * The stand pose for the slot of the weapon in the merc's hands, and only
 * that slot's: another slot's pose would put the weapon where a different
 * gun is held (a pistol in the Scattergun's place). Undefined when the
 * class has none for it.
 */
export function stanceFor(
	all: Stances,
	slot: string | undefined
): Stance | undefined {
	return slot && Object.hasOwn(all, slot) ? all[slot] : undefined;
}

export interface PosedBone {
	base: Three.Quaternion;
	bone: Three.Object3D;
}

/**
 * Poses the merc in a stand pose: every bone of the pose takes its rotation
 * and position. Answers the bones it moved, posed, for breathing to start
 * from.
 */
export function applyStance(merc: Three.Object3D, stance: Stance): PosedBone[] {
	const moved: PosedBone[] = [];
	const seen = new Set<string>();
	eachBone(merc, (bone) => {
		const key = stance[bone.name];
		if (!key || seen.has(bone.name)) {
			return;
		}
		seen.add(bone.name);
		const [qx = 0, qy = 0, qz = 0, qw = 1, px, py, pz] = key;
		bone.quaternion.set(qx, qy, qz, qw).normalize();
		if (
			px !== undefined &&
			py !== undefined &&
			pz !== undefined &&
			Number.isFinite(px) &&
			!(px === 0 && py === 0 && pz === 0)
		) {
			bone.position.set(px, py, pz);
		}
		moved.push({ base: bone.quaternion.clone(), bone });
	});
	merc.updateMatrixWorld(true);
	return moved;
}

/** Breathing for a merc in a stand pose: [bone, how far it rocks, in
 * radians]. The chest rises and the head settles. */
const BREATH_BONES: readonly [string, number][] = [
	["bip_spine_2", 0.012],
	["bip_spine_3", 0.018],
	["bip_head", -0.02],
];
/** One breath takes about three and a half seconds. */
const BREATH_SPEED = 1.8;

export interface Breath {
	/** Rocks the bones for this moment, in seconds. */
	step: (seconds: number) => void;
}

export function breathing(
	THREE: typeof Three,
	moved: readonly PosedBone[]
): Breath | null {
	const parts: {
		amount: number;
		base: Three.Quaternion;
		bone: Three.Object3D;
	}[] = [];
	for (const [name, amount] of BREATH_BONES) {
		const part = moved.find((entry) => entry.bone.name === name);
		if (part) {
			parts.push({ amount, base: part.base, bone: part.bone });
		}
	}
	if (parts.length === 0) {
		return null;
	}
	const axis = new THREE.Vector3(1, 0, 0);
	const turn = new THREE.Quaternion();
	const phase = Math.random() * Math.PI * 2;
	return {
		step(seconds) {
			const wave = Math.sin(seconds * BREATH_SPEED + phase);
			for (const part of parts) {
				turn.setFromAxisAngle(axis, part.amount * wave);
				part.bone.quaternion.copy(part.base).multiply(turn);
			}
		},
	};
}
