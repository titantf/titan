// titan-hud interface (docs/game/ARCHITECTURE.md §10.3). FROZEN: implemented by
// titan-hud; used optionally by titan-supply, titan-challenges, titan-contracts,
// titan-quests and titan-missions to contribute panel lines, and by
// titan-economy to show XP gains on the level HUD.
#if defined _titan_hud_included
 #endinput
#endif
#define _titan_hud_included

/**
 * Set (or replace) the line `order` contributed by `owner` (the calling plugin's
 * short name, e.g. "contracts") on the client's side panel. Lines are sorted by
 * order, then owner. Text is printed as-is (sanitise remote text first).
 */
native void TitanHud_SetPanelLine(int client, const char[] owner, int order, const char[] text);

/** Remove every line of `owner` from the client's panel. */
native void TitanHud_ClearPanel(int client, const char[] owner);

/**
 * Whether the client's side panel is on Auto (setting `sidePanel`): titan-hud
 * orders the blocks by itself, live events first, then the closest to complete.
 * False on Manual, and while the setting is not known. A titan-hud built before
 * Auto lacks this native: check it with GetFeatureStatus first.
 */
native bool TitanHud_IsPanelAuto(int client);

/**
 * Offer one tracked contract, quest or challenge (`id`) of `owner` to an Auto
 * panel, for the next redraw only: call it from TitanHud_OnPanelRefresh. `rank`
 * is its place in the player's tracked list; one with -1 (not tracked) never
 * shows. `percent` is how far it is (0 to 100), `here` whether it can progress
 * in this mode and on this map, else it is left out. `text` is one block that
 * ends in a blank line. Does nothing on Manual.
 */
native void TitanHud_OfferPanelLine(int client, const char[] owner, const char[] id, int rank, int percent, bool here, const char[] text);

/**
 * Show an XP gain of `milliXp` (XP x 1000, the display estimate) as "+N" on the
 * client's level HUD. Gains add up until the HUD's 3.5 s reset. Called by
 * titan-economy on each award, with the total of its XP message.
 */
native void TitanHud_AddLevelXp(int client, int milliXp);

/** The panel of `client` is about to be redrawn: refresh your lines now if needed. */
forward void TitanHud_OnPanelRefresh(int client);

public SharedPlugin __pl_titan_hud = { name = "titan-hud", file = "titan-hud.smx",
#if defined REQUIRE_PLUGIN
	required = 1,
#else
	required = 0,
#endif
};

#if !defined REQUIRE_PLUGIN
public void __pl_titan_hud_SetNTVOptional()
{
	MarkNativeAsOptional("TitanHud_SetPanelLine");
	MarkNativeAsOptional("TitanHud_ClearPanel");
	MarkNativeAsOptional("TitanHud_IsPanelAuto");
	MarkNativeAsOptional("TitanHud_OfferPanelLine");
	MarkNativeAsOptional("TitanHud_AddLevelXp");
}
#endif
