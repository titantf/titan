// Allow-listed cosmetic values of `cosmetics.set` (legacy skin menu): skin
// models, free and Titan+. The respawn effects (RESPAWN_EFFECTS_FREE,
// RESPAWN_EFFECTS_PLUS) are generated from the game's item schema into
// ./unusual-lists.ts by `bun run game:unusuals`.

/** Menu value meaning "pick one at random on every spawn" (Titan+ only). */
export const COSMETIC_RANDOM = "Random";

/**
 * Skin values of the statue skins (Titan+, every class; #1346, #1487): not a
 * model path but a gold or ice body and hats on the live player and that
 * statue ragdoll on death (titan-cosmetics skin_statue.sp).
 */
export const SKIN_GOLDEN = "Golden";
export const SKIN_ICE = "Ice";

// Same lists as titan-cosmetics/skin_data.sp. The Civilian's and the Yeti's
// path stands for one fitted model per class (skin_fitted.sp, #1591): their own
// model has no animations.

/** Skin models anyone may pick (legacy titan/misc/skin.sp g_sSkinPaths). */
export const SKIN_MODELS_FREE = [
	"models/bots/scout/bot_scout.mdl",
	"models/bots/soldier/bot_soldier.mdl",
	"models/bots/pyro/bot_pyro.mdl",
	"models/bots/demo/bot_demo.mdl",
	"models/bots/heavy/bot_heavy.mdl",
	"models/bots/engineer/bot_engineer.mdl",
	"models/bots/medic/bot_medic.mdl",
	"models/bots/sniper/bot_sniper.mdl",
	"models/bots/spy/bot_spy.mdl",
	"models/bots/scout_boss/bot_scout_boss.mdl",
	"models/bots/soldier_boss/bot_soldier_boss.mdl",
	"models/bots/pyro_boss/bot_pyro_boss.mdl",
	"models/bots/demo_boss/bot_demo_boss.mdl",
	"models/bots/heavy_boss/bot_heavy_boss.mdl",
	"models/bots/demo/bot_sentry_buster.mdl",
	"models/player/scout.mdl",
	"models/player/soldier.mdl",
	"models/player/pyro.mdl",
	"models/player/demo.mdl",
	"models/player/heavy.mdl",
	"models/player/engineer.mdl",
	"models/player/medic.mdl",
	"models/player/sniper.mdl",
	"models/player/spy.mdl",
	"models/player/civilian/civilian.mdl",
] as const;

/** Titan+ skin models (legacy g_sSkinPaths_Plus). */
export const SKIN_MODELS_PLUS = [
	"models/bots/headless_hatman.mdl",
	"models/bots/merasmus/merasmus.mdl",
	"models/bots/skeleton_sniper/skeleton_sniper.mdl",
	"models/bots/skeleton_sniper_boss/skeleton_sniper_boss.mdl",
	"models/player/items/taunts/yeti/yeti.mdl",
] as const;
