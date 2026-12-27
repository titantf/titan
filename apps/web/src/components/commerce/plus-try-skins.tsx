// The Titan+ player skins (titan-cosmetics/skin_data.sp, g_sSkinPlus): the
// model your class turns into with !skins. In 3D, in the worn look viewer of
// the Play page: the skin's own game model (tools/tf-assets/mdl_glb.py,
// served from /assets/tf2/skins/) playing the picked class's standing loop,
// as the game plays your class's animations on it (m_bUseClassAnimations).
// It keeps your team's skin: the Skeletons turn blue on BLU and Merasmus
// spectral. The still pictures (TF2 Wiki renders of the same models,
// public/art/tf2/CREDITS.md) show while it loads and without WebGL. The two
// props have no converted model: their picture is all there is.
"use client";

import Image from "next/image";

import { lobbyModels } from "@/components/servers/lobby/lobby-look";
import { CLASSES, classTitle } from "@/components/tf2/classes";
import type { Team } from "@/components/tf2-scene/screen/lines";
import type { WornModels } from "@/components/worn-look/look";
import {
	WornStageRoom,
	WornStageScene,
} from "@/components/worn-look/worn-look-stage";
import type { TfClass } from "@/lib/class-avatar";

import { PLUS_SKINS, type PlusSkin, SKIN_MODEL_DIR } from "./plus-skins";
import "@/tf2-scene.css";

export const SKIN_OPTIONS = PLUS_SKINS.map(({ name }) => ({
	label: name,
	value: name,
}));

export const SKIN_CLASS_OPTIONS = CLASSES.map(({ id, name }) => ({
	label: name,
	value: id,
}));

/** The class a first look shows: the Skeletons are built on the Sniper. */
export const SKIN_START_CLASS: TfClass = "sniper";

const entryOf = (skin: PlusSkin) =>
	PLUS_SKINS.find((entry) => entry.name === skin) ?? PLUS_SKINS[0];

/** Whether the skin looks different on BLU (it has a skin per team). */
export const skinHasTeams = (skin: PlusSkin): boolean => entryOf(skin).teamed;

/** Whether the skin is a prop in place of the class, not a character. */
export const skinIsProp = (skin: PlusSkin): boolean =>
	entryOf(skin).model === null;

function pictureOf(skin: PlusSkin, team: Team): string {
	const { file } = entryOf(skin);
	const teamed = file === "skeleton" ? `skeleton-${team}` : file;
	return `/art/tf2/skins/${teamed}.webp`;
}

/** The model files of a skin worn by a class: the skin, moving as the class. */
function skinModels(model: string, tfClass: TfClass, team: Team): WornModels {
	return {
		bodygroups: {},
		items: [],
		motion: lobbyModels({ class: tfClass, items: [], team })?.player,
		player: `${SKIN_MODEL_DIR}${model}`,
		team,
	};
}

/**
 * The skin in the wardrobe's lit room (worn-look-stage.tsx): a 3D figure
 * that stands on the floor and that you can drag to turn.
 */
export function SkinStage({
	skin,
	team,
	tfClass,
}: {
	skin: PlusSkin;
	team: Team;
	tfClass: TfClass;
}) {
	const { model } = entryOf(skin);
	const picture = (
		<Image
			alt=""
			height={480}
			key={skin}
			src={pictureOf(skin, team)}
			unoptimized
			width={400}
		/>
	);
	if (!model) {
		return (
			<figure aria-label={`${skin} skin`} className="tf2-skin-stage">
				<WornStageRoom
					figure={<span className="worn-look-fallback">{picture}</span>}
					fill
					hint="Picture"
					team={team}
				/>
			</figure>
		);
	}
	const label = `${skin} skin on the ${classTitle(tfClass)}`;
	return (
		<figure aria-label={label} className="tf2-skin-stage">
			<WornStageScene
				fallback={picture}
				fill
				label={`${label}, drag to turn`}
				models={skinModels(model, tfClass, team)}
				turn="sway"
			/>
		</figure>
	);
}
