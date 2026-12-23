// The Titan+ player skins (titan-cosmetics/skin_data.sp, g_sSkinPlus) and
// where their converted game models are served. Plain data, so the asset
// check (lib/asset-names.ts) can name the files without the 3D viewer.

/** Where the converted skin models are served (TF2_ASSETS_DIR/skins in development). */
export const SKIN_MODEL_DIR = "/assets/tf2/skins/";

export const PLUS_SKINS = [
	{
		file: "horsemann",
		model: "models__bots__headless_hatman.glb",
		name: "Horseless Headless Horsemann",
		teamed: false,
	},
	{
		file: "merasmus",
		model: "models__bots__merasmus__merasmus.glb",
		name: "Merasmus",
		teamed: true,
	},
	{
		file: "skeleton",
		model: "models__bots__skeleton_sniper__skeleton_sniper.glb",
		name: "Skeleton",
		teamed: true,
	},
	{
		file: "skeleton-king",
		model: "models__bots__skeleton_sniper_boss__skeleton_sniper_boss.glb",
		name: "Skeleton King",
		teamed: true,
	},
	// The Yeti is on the in-game menu again (#1591); its model is not converted for the site yet.
] as const;

export type PlusSkin = (typeof PLUS_SKINS)[number]["name"];

/** The served URL of every skin model ("/assets/tf2/skins/…glb"). */
export const plusSkinFiles = (): string[] =>
	PLUS_SKINS.map(({ model }) => `${SKIN_MODEL_DIR}${model}`);
