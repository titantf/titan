// The files the spell previews show and play (#7074), all under
// public/art/spells. item-art.yml makes them with `spells`.

import type { LoadoutSpell } from "@hype/contracts/tf2-creations/spells";
import type { TeamId, TfClass } from "@hype/tf-stage";

const FOLDER = "/art/spells";

/** The attribute values of footprints that are no colour: the team's own, and
 * the Headless Horsemann's fire. Every other value is the colour itself. */
export const TEAM_FOOTPRINTS = 1;
export const HORSESHOES = 2;

/** The picture of a pair of footprints on a team's merc. */
export const footprintStill = (
	{ id, value }: Pick<LoadoutSpell, "id" | "value">,
	team: TeamId
): string =>
	`${FOLDER}/${value === TEAM_FOOTPRINTS ? `${id}-${team}` : id}.webp`;

/** The class calling for a Medic, in TF2's own voice and at its own speed. */
export const voiceLine = (cls: TfClass): string => `${FOLDER}/voice/${cls}.mp3`;

/** Voices from Below plays every line at this part of its speed, which makes
 * it as much lower. */
export const VOICE_PITCH = 0.8;
