// Poses one merc from clips at given seconds, each with a weight: the one
// step under playing, blending, scrubbing and freezing a clip. Nothing moves
// on its own; the caller says where every clip is each frame.

import type * as Three from "three";

export interface PoseLayer {
	clip: Three.AnimationClip;
	/** The clip's own second. */
	time: number;
	/** How much of it shows over the pose under it, from 0 to 1. */
	weight: number;
}

export interface Poser {
	dispose: () => void;
	/** Sets the merc's bones to these clips at their seconds and weights.
	 * Where the weights add up to less than 1, the merc's pose from before
	 * the first clip shows through. */
	pose: (layers: readonly PoseLayer[]) => void;
}

export function createPoser(THREE: typeof Three, root: Three.Object3D): Poser {
	const mixer = new THREE.AnimationMixer(root);
	const actions = new Map<Three.AnimationClip, Three.AnimationAction>();

	function actionFor(clip: Three.AnimationClip): Three.AnimationAction {
		let action = actions.get(clip);
		if (!action) {
			action = mixer.clipAction(clip);
			action.setLoop(THREE.LoopRepeat, Number.POSITIVE_INFINITY);
			actions.set(clip, action);
		}
		return action;
	}

	return {
		dispose() {
			mixer.stopAllAction();
			for (const clip of actions.keys()) {
				mixer.uncacheClip(clip);
			}
			actions.clear();
		},
		pose(layers) {
			const showing = new Set<Three.AnimationAction>();
			for (const { clip, time, weight } of layers) {
				if (weight <= 0) {
					continue;
				}
				const action = actionFor(clip);
				if (!action.isRunning()) {
					action.play();
				}
				action.setEffectiveTimeScale(1);
				action.setEffectiveWeight(Math.min(weight, 1));
				action.time = Math.min(Math.max(time, 0), clip.duration);
				showing.add(action);
			}
			for (const action of actions.values()) {
				if (!showing.has(action) && action.isRunning()) {
					action.stop();
				}
			}
			mixer.update(0);
		},
	};
}
