// Natives of titan-effects (items domain, docs/game/ARCHITECTURE.md §10.1, §15.2).
// Item effects that other plugins trigger: the inventory's "Use"/"Draw"
// buttons (titan-items) and the spray consumable (titan-consumables).
// Optional dependency: include with REQUIRE_PLUGIN undefined and guard calls
// with LibraryExists(TITAN_EFFECTS_LIBRARY).
#if defined _titan_effects_included
 #endinput
#endif
#define _titan_effects_included

#define TITAN_EFFECTS_LIBRARY "titan-effects"

/**
 * Show an emote (item function = sprite name under
 * materials/Titan2/Content/Items/emote/) above the client's head, or on the
 * next spawn when dead. Returns false when the function is not a valid name.
 */
native bool TitanEffects_Emote(int client, const char[] itemFunction);

/**
 * Draw a weapon item (function "<TFClassType>:<weapon>", e.g. "1:sandman")
 * through `sm_gi` when the client plays that class. Returns false when the
 * function is invalid or the class does not match (the client is told why).
 */
native bool TitanEffects_DrawWeapon(int client, const char[] itemFunction);

/** Open the spray menu (equipped spray slots 1–8). */
native void TitanEffects_ShowSprayMenu(int client);

public SharedPlugin __pl_titan_effects =
{
	name = TITAN_EFFECTS_LIBRARY,
	file = "titan-effects.smx",
#if defined REQUIRE_PLUGIN
	required = 1,
#else
	required = 0,
#endif
};

#if !defined REQUIRE_PLUGIN
public void __pl_titan_effects_SetNTVOptional()
{
	MarkNativeAsOptional("TitanEffects_Emote");
	MarkNativeAsOptional("TitanEffects_DrawWeapon");
	MarkNativeAsOptional("TitanEffects_ShowSprayMenu");
}
#endif
