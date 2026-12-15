// titan-hud interface (docs/game/ARCHITECTURE.md §10.3). FROZEN: implemented by
// titan-hud; used optionally by titan-economy, titan-supply, titan-challenges,
// titan-contracts and titan-missions to contribute panel lines, and by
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
 * Show an XP gain of `milliXp` (XP x 1000, the display estimate) as "+N" on the
 * client's level HUD. Gains add up until the HUD's 3.5 s reset, like the "+N"
 * on titan-economy's panel line. Called by titan-economy on each award.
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
	MarkNativeAsOptional("TitanHud_AddLevelXp");
}
#endif
