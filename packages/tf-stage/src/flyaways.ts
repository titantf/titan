// The conversion of a few class animations moves a bone hundreds of units
// from its parent: the Scout's idle loop throws both dog tags 500 to 660
// units (13 to 17 m) away. The figure then "reaches" that far, the camera
// backs off to fit it, and the Scout stands a few pixels tall in the corner
// of its frame (titantf/titan#454). A bone's distance from its parent is its
// length, which a real animation hardly changes; such a move is dropped and
// the bone keeps its rest place.

import type { AnimationClip, Object3D } from "three";

/**
 * How far past its rest length (model units, about an inch each) a bone may
 * move. Real moves stay under 36 (a prop handed from hip to hand); the broken
 * ones go past 500.
 */
export const MAX_STRETCH = 100;

const MOVE = ".position";

/** The longest a move track makes its bone, in model units. */
function farthest(values: ArrayLike<number>): number {
	let far = 0;
	for (let i = 0; i + 2 < values.length; i += 3) {
		far = Math.max(
			far,
			Math.hypot(values[i] ?? 0, values[i + 1] ?? 0, values[i + 2] ?? 0)
		);
	}
	return far;
}

/**
 * Drops the move (position) tracks of `clip` that stretch a bone of `root`,
 * standing at rest, more than MAX_STRETCH past its rest length. Changes
 * `clip` in place (a second call finds nothing) and returns it.
 */
export function dropFlyaways(
	clip: AnimationClip,
	root: Object3D
): AnimationClip {
	clip.tracks = clip.tracks.filter((track) => {
		if (!track.name.endsWith(MOVE)) {
			return true;
		}
		const bone = root.getObjectByName(track.name.slice(0, -MOVE.length));
		return (
			!bone || farthest(track.values) <= bone.position.length() + MAX_STRETCH
		);
	});
	return clip;
}
