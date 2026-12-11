// SAMPLE looks for the preview pages, by the file names of Engineering's test
// conversion (TF2_ASSETS_DIR/spike). Real looks come from the manifest
// through resolveLook (look.ts). Preview only.

import type { TfClass } from "@/lib/class-avatar";
import type { WornModels } from "./look";

const BASE = "/assets/tf2/spike";
const WORKSHOP = "workshop__player__items__all_class";

const WORN: Record<TfClass, { hat?: boolean; items: string[] }> = {
	demoman: {
		items: [
			"player__items__all_class__summer_deal_demo",
			`${WORKSHOP}__xms_beard__xms_beard_demo`,
		],
	},
	engineer: {
		hat: true,
		items: [
			"player__items__all_class__all_domination_b_engineer",
			"player__items__engineer__summer_shades",
		],
	},
	heavy: {
		items: [
			"player__items__heavy__heavy_officer",
			"player__items__heavy__summer_shades",
		],
	},
	medic: {
		items: [
			"player__items__medic__medic_officer",
			`${WORKSHOP}__xms_beard__xms_beard_medic`,
		],
	},
	pyro: {
		items: [`${WORKSHOP}__dec22_colonel_kringle__dec22_colonel_kringle_pyro`],
	},
	scout: {
		hat: true,
		items: ["player__items__all_class__all_domination_b_scout"],
	},
	sniper: {
		hat: true,
		items: [
			`${WORKSHOP}__dec22_colonel_kringle__dec22_colonel_kringle_sniper`,
			"player__items__sniper__summer_shades",
		],
	},
	soldier: {
		hat: true,
		items: [
			"player__items__soldier__soldier_officer",
			"player__items__soldier__summer_shades",
		],
	},
	spy: { items: ["player__items__all_class__summer_deal_spy"] },
};

/** Unusual effects of the test conversion that play in full. */
export const SAMPLE_EFFECTS = [
	{ id: 13, name: "Burning Flames" },
	{ id: 19, name: "Circling Heart" },
	{ id: 30, name: "Blizzardy Storm" },
	{ id: 10, name: "Purple Energy" },
	{ id: 33, name: "Orbiting Fire" },
	{ id: 38, name: "Cloudy Moon" },
] as const;

export function sampleLook(
	tfClass: TfClass,
	team: "red" | "blu",
	dressed = true,
	effect?: number
): WornModels {
	const worn = WORN[tfClass];
	const file = tfClass === "demoman" ? "demo" : tfClass;
	return {
		bodygroups: dressed && worn.hat ? { hat: 1 } : {},
		effect: effect ? { base: `${BASE}/`, id: effect } : undefined,
		items: dressed
			? worn.items.map((name) => ({ url: `${BASE}/models__${name}.glb` }))
			: [],
		player: `${BASE}/models__player__${file}.glb`,
		team,
	};
}

/** Clips baked into the test conversion's posing Soldier. */
export type SampleClip =
	| "idle"
	| "laugh"
	| "conga"
	| "kazotsky"
	| "clap"
	| "salute"
	| "rage"
	| "highfive";

/**
 * The Soldier of the test conversion that carries the taunt clips, dressed.
 * With `hold` the clip stays at that share of its length: a stance.
 */
export function samplePose(
	team: "red" | "blu",
	clip: SampleClip,
	hold?: number
): WornModels {
	return {
		...sampleLook("soldier", team),
		clip,
		hold,
		player: "/assets/tf2/poses/models__player__soldier.glb",
	};
}
