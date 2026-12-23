// Lends a class's animations to a `!skins` model (borrowClips). The class
// model's own are cleaned before they play by dropFlyaways, which the merc
// stage shares.

import { AnimationClip, type Object3D, PropertyBinding } from "three";

/** Bones whose move tracks a borrowed clip keeps: the figure's root and hips. */
const MOVED = new Set(["source_root", "bip_pelvis"]);

/**
 * The clips of a class model (`from`) for another model with the same bone
 * names (`to`), as TF2 plays the class's animations on a `!skins` model
 * (m_bUseClassAnimations). Turns carry over as they are. Of the moves only
 * the root's and the hips' do, shifted by how far the two models' rest
 * places differ, so the figure sways like the class but keeps its own build
 * and stands on its own feet. Bones the class lacks keep their rest pose.
 */
export function borrowClips(
	clips: AnimationClip[],
	from: Object3D,
	to: Object3D
): AnimationClip[] {
	return clips.map((clip) => {
		const tracks = clip.tracks.flatMap((track) => {
			const { nodeName, propertyName } = PropertyBinding.parseTrackName(
				track.name
			);
			const bone = to.getObjectByName(nodeName);
			if (!bone) {
				return [];
			}
			if (propertyName === "quaternion") {
				return [track.clone()];
			}
			const rest = from.getObjectByName(nodeName);
			if (propertyName !== "position" || !MOVED.has(nodeName) || !rest) {
				return [];
			}
			const moved = track.clone();
			const shift = bone.position.clone().sub(rest.position);
			for (let i = 0; i + 2 < moved.values.length; i += 3) {
				moved.values[i] = (moved.values[i] ?? 0) + shift.x;
				moved.values[i + 1] = (moved.values[i + 1] ?? 0) + shift.y;
				moved.values[i + 2] = (moved.values[i + 2] ?? 0) + shift.z;
			}
			return [moved];
		});
		return new AnimationClip(clip.name, clip.duration, tracks);
	});
}
