// Which 3D model, clip and effect shows a Wardrobe item. SAMPLE mapping onto
// the test conversion (components/worn-look/sample-looks.ts), like the
// catalog itself; the real catalog will name clips and effect ids.

import type { WardrobeItemDto } from "@hype/contracts/wardrobe";
import type { WornModels } from "@/components/worn-look/look";
import {
	type SampleClip,
	sampleLook,
	samplePose,
} from "@/components/worn-look/sample-looks";
import type { TfClass } from "@/lib/class-avatar";

/**
 * A stance is one held moment of a clip; a taunt or avatar plays it. At Ease
 * holds the idle loop at 0.1: both hands hang at the hips from 0 to 0.18,
 * and from 0.19 the right hand comes up to the head.
 */
const POSES: Record<string, { clip: SampleClip; hold?: number }> = {
	"avatar-laugh": { clip: "laugh" },
	"stance-1": { clip: "idle", hold: 0.1 },
	"stance-2": { clip: "laugh", hold: 0.45 },
	"stance-3": { clip: "conga", hold: 0.3 },
	"stance-4": { clip: "kazotsky", hold: 0.3 },
	"stance-5": { clip: "clap", hold: 0.4 },
	"stance-6": { clip: "salute", hold: 0.5 },
	"stance-7": { clip: "rage", hold: 0.5 },
	"stance-8": { clip: "highfive", hold: 0.5 },
	"taunt-kazotsky": { clip: "kazotsky" },
};

const EFFECTS: Record<string, number> = {
	"unusual-blizzardy-storm": 30,
	"unusual-burning-flames": 13,
	"unusual-circling-heart": 19,
};

/** Only an effect can be tried on every class; the clips are the Soldier's. */
export const wardrobeFitsEveryClass = (item: WardrobeItemDto): boolean =>
	item.id in EFFECTS;

/**
 * How the figure moves when left alone. It opens facing the viewer and sways
 * a little; a drag turns it and it eases back. A taunt plays its clip without
 * turning.
 */
export const wardrobeTurn = (item: WardrobeItemDto): "sway" | "none" =>
	item.kind === "taunt" ? "none" : "sway";

/** The live figure for an item, or null when it has no model: keep the picture. */
export function wardrobeModels(
	item: WardrobeItemDto,
	tfClass: TfClass,
	team: "red" | "blu"
): WornModels | null {
	const effect = EFFECTS[item.id];
	if (effect !== undefined) {
		return sampleLook(tfClass, team, true, effect);
	}
	const pose = POSES[item.id];
	return pose ? samplePose(team, pose.clip, pose.hold) : null;
}
