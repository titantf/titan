// How many waves TF2's own MvM missions have. The servers' lists
// (services/servers/map-pools/missions.json) say 0 for them: their files come
// with the game and not with this repo, and that 0 is how the lists know them.
// The numbers are those of apps/web/src/lib/mvm/presets/missions.json, which is
// made from the game's files; the test holds the two together.

/** Waves of each mission that comes with TF2, by its id. */
export const STOCK_WAVES: ReadonlyMap<string, number> = new Map([
	["mvm_bigrock", 6],
	["mvm_bigrock_advanced1", 7],
	["mvm_bigrock_advanced2", 8],
	["mvm_coaltown", 6],
	["mvm_coaltown_advanced", 7],
	["mvm_coaltown_advanced2", 6],
	["mvm_coaltown_expert1", 7],
	["mvm_coaltown_intermediate", 6],
	["mvm_coaltown_intermediate2", 6],
	["mvm_decoy", 8],
	["mvm_decoy_advanced", 8],
	["mvm_decoy_advanced2", 6],
	["mvm_decoy_advanced3", 6],
	["mvm_decoy_expert1", 7],
	["mvm_decoy_intermediate", 7],
	["mvm_decoy_intermediate2", 6],
	["mvm_ghost_town", 1],
	["mvm_ghost_town_666", 1],
	["mvm_mannhattan", 6],
	["mvm_mannhattan_advanced1", 6],
	["mvm_mannhattan_advanced2", 6],
	["mvm_mannworks", 7],
	["mvm_mannworks_advanced", 7],
	["mvm_mannworks_expert1", 5],
	["mvm_mannworks_intermediate", 6],
	["mvm_mannworks_intermediate2", 6],
	["mvm_mannworks_ironman", 3],
	["mvm_rottenburg", 7],
	["mvm_rottenburg_advanced1", 7],
	["mvm_rottenburg_advanced2", 7],
]);
