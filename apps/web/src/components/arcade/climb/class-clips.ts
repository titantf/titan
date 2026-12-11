/**
 * The clips the climber plays, named for each of the nine classes. TF2
 * names a class's stances and moves by the weapon slot in his hands
 * (stand_primary, airwalk_secondary): every class climbs with his primary
 * out, except Spy, who has no primary weapon and holds his revolver, so his
 * are the _secondary ones (models/player/spy_animations.mdl has no
 * ACT_MP_*_PRIMARY sequences).
 */

import type { ClimbClass } from "@hype/contracts/climb";

/** What the climber is doing, and the TF2 clip family it plays. */
export const CLIMB_CLIP_FAMILIES = {
	fall: "airwalk",
	hop: "jump_float",
	land: "jump_land",
	slump: "crouch",
	stand: "stand",
} as const;

export type ClimbClipRole = keyof typeof CLIMB_CLIP_FAMILIES;

export type ClimbClips = Readonly<Record<ClimbClipRole, string>>;

/** The weapon slot whose clips a class climbs in. */
export function climbSlot(cls: ClimbClass): "primary" | "secondary" {
	return cls === "spy" ? "secondary" : "primary";
}

const cache = new Map<ClimbClass, ClimbClips>();

/** Every clip a class plays on the tower, by what he is doing. */
export function climbClips(cls: ClimbClass): ClimbClips {
	let clips = cache.get(cls);
	if (!clips) {
		const slot = climbSlot(cls);
		clips = {
			fall: `${CLIMB_CLIP_FAMILIES.fall}_${slot}`,
			hop: `${CLIMB_CLIP_FAMILIES.hop}_${slot}`,
			land: `${CLIMB_CLIP_FAMILIES.land}_${slot}`,
			slump: `${CLIMB_CLIP_FAMILIES.slump}_${slot}`,
			stand: `${CLIMB_CLIP_FAMILIES.stand}_${slot}`,
		};
		cache.set(cls, clips);
	}
	return clips;
}
