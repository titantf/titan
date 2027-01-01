// The call sheet of Easy SFM as data: how long the film runs, and the step
// from its choices to the scene document the stage plays (@hype/tf-stage).
// No React here.

import {
	type ClassCatalog,
	type ClipInfo,
	catalogItem,
	type LoadoutItem,
	type LookId,
	loadoutItemSchema,
	SCENE_SCHEMA_VERSION,
	type SceneGaze,
	type SceneInput,
	type TeamId,
	type TfClass,
	type UnusualEffectId,
} from "@hype/tf-stage";

import {
	crownedKit,
	type Kit,
	kitPicks,
	type WeaponSlot,
} from "../loadout-kit";
import { type FilmLight, lightOn } from "./sfm-light";
import { LEAD, type Mark } from "./sfm-mark";
import type { Stand } from "./sfm-sets";
import { type ReelShot, shotKey } from "./sfm-shots";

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

/** A kit as the scene stores it: each pick with its catalog slot and all the
 * stage can draw on it, and a cosmetic with its unusual effect. An older
 * link's effect goes on the first cosmetic, as TF2 keeps it on the hat. */
function sceneLoadout(
	catalog: ClassCatalog,
	kit: Kit,
	effect: UnusualEffectId | ""
): LoadoutItem[] {
	const items: LoadoutItem[] = [];
	for (const pick of kitPicks(crownedKit(kit, effect))) {
		const slot = catalogItem(catalog, pick.defindex)?.s;
		const item = loadoutItemSchema.safeParse({
			australium: pick.australium,
			defindex: pick.defindex,
			festive: pick.festive,
			killstreaker: pick.killstreaker,
			paint: pick.paint,
			sheen: pick.sheen,
			skin: pick.skin,
			slot,
			style: pick.style,
			unusual: slot === "cosmetic" ? pick.unusual : undefined,
			wear: pick.wear,
		});
		if (item.success) {
			items.push(item.data);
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
	light: FilmLight;
	look: LookId;
	/** Where on the stand he was put, and which way he was turned. */
	mark: Mark;
	reel: readonly ReelShot[];
	/** Where it is shot: a map spot or a studio set. */
	stand: Stand;
	/** The team he is filmed in; RED when left out. */
	team?: TeamId;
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
		lighting: lightOn(sheet.stand, sheet.light),
		look: sheet.look,
		map: sheet.stand.map,
		mercs: [
			{
				// The film opens on the moment itself, as the camera frames it:
				// a poster is second 0, and a loop starts over without a jolt.
				blend: 0,
				clip: sheet.clip?.name ?? "idle",
				cls: sheet.cls,
				facing: sheet.mark.facing,
				gaze: sheet.gaze,
				held: sheet.held,
				id: LEAD,
				loadout: sceneLoadout(catalog, sheet.kit, sheet.effect),
				position: sheet.mark.position,
				team: sheet.team,
			},
		],
		schemaVersion: SCENE_SCHEMA_VERSION,
		title: `${sheet.stand.name}, ${sheet.clip?.title ?? "Idle"}`,
	};
}
