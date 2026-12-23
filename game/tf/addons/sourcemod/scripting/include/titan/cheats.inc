// Natives of titan-cheats (cheat code effects, docs/game/ARCHITECTURE.md §10.1).
// Optional dependency: include with REQUIRE_PLUGIN undefined and guard calls
// with LibraryExists(TITAN_CHEATS_LIBRARY).
#if defined _titan_cheats_included
 #endinput
#endif
#define _titan_cheats_included

#define TITAN_CHEATS_LIBRARY "titan-cheats"

/**
 * True while the client's Midas Touch code is on: the players they kill turn
 * into golden statues, so no other plugin restyles those bodies (titantf/titan#1485).
 */
native bool TitanCheats_GoldenBodies(int client);

public SharedPlugin __pl_titan_cheats =
{
	name = TITAN_CHEATS_LIBRARY,
	file = "titan-cheats.smx",
#if defined REQUIRE_PLUGIN
	required = 1,
#else
	required = 0,
#endif
};

#if !defined REQUIRE_PLUGIN
public void __pl_titan_cheats_SetNTVOptional()
{
	MarkNativeAsOptional("TitanCheats_GoldenBodies");
}
#endif
