// The call sheet of Easy SFM as data: how long the film runs, and the step
// from its choices to the scene document the stage plays (@hype/tf-stage).
// No React here.

import type {
	ClassCatalog,
	ClipInfo,
	LoadoutItem,
	LookId,
	SceneGaze,
	SceneInput,
	TfClass,
	UnusualEffectId,
} from "@hype/tf-stage";
import {
	catalogItem,
	loadoutItemSchema,
	SCENE_SCHEMA_VERSION,
	UNUSUAL_BY_TF_ID,
} from "@hype/tf-stage";
import type { Kit, WeaponSlot } from "../loadout-kit";
import { kitPicks } from "../loadout-kit";
import type { Mark } from "./sfm-mark";
import { LEAD } from "./sfm-mark";
import type { Stand } from "./sfm-sets";
import type { ReelShot } from "./sfm-shots";
import { shotKey } from "./sfm-shots";

const LOOP_SECONDS = 5;
const MIN_SECONDS = 2;
const MAX_SECONDS = 15;
const SECONDS_PER_SHOT = 2;

/**
 * How long the film runs: a looping clip or a pose gets five seconds, a
 * taunt its own length, and never less than two seconds a shot.
 */
export function filmSeconds(clip: ClipInfo | undefined, shots: number): number {
	const own =
		clip && !clip.loop
			? Math.min(Math.max(clip.length, MIN_SECONDS), MAX_SECONDS)
			: LOOP_SECONDS;
	return Math.max(own, shots * SECONDS_PER_SHOT);
}

/** The second of the film a shot of the reel starts at. */
export function shotStart(
	index: number,
	shots: number,
	seconds: number
): number {
	return (index * seconds) / shots;
}

/** "4 s", or "Loop" for a clip that repeats. */
export function clipLength(clip: ClipInfo): string {
	return clip.loop ? "Loop" : `${Math.max(1, Math.round(clip.length))} s`;
}

/** TF2's particle id of an effect the stage draws. */
function tfEffectId(effect: UnusualEffectId | ""): number | undefined {
	const found = Object.entries(UNUSUAL_BY_TF_ID).find(
		([, id]) => id === effect
	);
	return found ? Number(found[0]) : undefined;
}

/** A kit as the scene stores it: each pick with its catalog slot. The
 * unusual effect goes on the first cosmetic, as TF2 keeps it on the hat. */
function sceneLoadout(
	catalog: ClassCatalog,
	kit: Kit,
	effect: UnusualEffectId | ""
): LoadoutItem[] {
	const items: LoadoutItem[] = [];
	let unusual = tfEffectId(effect);
	for (const pick of kitPicks(kit)) {
		const slot = catalogItem(catalog, pick.defindex)?.s;
		const item = loadoutItemSchema.safeParse({
			...pick,
			slot,
			...(slot === "cosmetic" && unusual ? { unusual } : {}),
		});
		if (item.success) {
			items.push(item.data);
			unusual = item.data.unusual ? undefined : unusual;
		}
	}
	return items;
}

interface CallSheet {
	/** The clip the merc plays; the class model's idle while none is known. */
	clip: ClipInfo | undefined;
	cls: TfClass;
	effect: UnusualEffectId | "";
	/** Where he looks; null leaves his head to his clip. */
	gaze: SceneGaze | null;
	held: WeaponSlot;
	kit: Kit;
	look: LookId;
	/** Where on the stand he was put, and which way he was turned. */
	mark: Mark;
	reel: readonly ReelShot[];
	/** Where it is shot: a map spot or a studio set. */
	stand: Stand;
}

/** The scene a call sheet makes: one merc on his mark on the stand, and
 * the camera gliding through the reel's shots. */
export function sheetScene(
	sheet: CallSheet,
	catalog: ClassCatalog
): SceneInput {
	const seconds = filmSeconds(sheet.clip, sheet.reel.length);
	return {
		background: sheet.stand.background,
		camera: {
			path: sheet.reel.map((shot, index) =>
				shotKey(
					shot,
					sheet.stand.id,
					sheet.mark,
					shotStart(index, sheet.reel.length, seconds)
				)
			),
		},
		duration: seconds,
		lighting: sheet.stand.light,
		look: sheet.look,
		map: sheet.stand.map,
		mercs: [
			{
				clip: sheet.clip?.name ?? "idle",
				cls: sheet.cls,
				facing: sheet.mark.facing,
				gaze: sheet.gaze,
				held: sheet.held,
				id: LEAD,
				loadout: sceneLoadout(catalog, sheet.kit, sheet.effect),
				position: sheet.mark.position,
			},
		],
		schemaVersion: SCENE_SCHEMA_VERSION,
		title: `${sheet.stand.name}, ${sheet.clip?.title ?? "Idle"}`,
	};
}
