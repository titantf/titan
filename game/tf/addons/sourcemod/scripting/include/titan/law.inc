// titan-law interface (docs/game/ARCHITECTURE.md §10.3). FROZEN: implemented by
// titan-law; consumed by titan-quests, titan-challenges, titan-contracts, titan-missions
// (required) and titan-economy, titan-supply, titan-seasonal, titan-bounty,
// titan-minigames, goomba (optional, Law_Progress).
//
// Filters are the server-normalised `LawFilter` (packages/game-contract/src/law/filter-schema.ts),
// read from the snapshot (`TitanAPI_GetJSON(client, "quests.items.0.filter")`).
// Compile them ONCE (Law_CompileFilter) in OnPlayerLoaded / OnPlayerSectionUpdated and
// evaluate the compiled form on hot paths (Law_CompiledMatches): no JSON, no string
// parsing per event. Stateful parts (timer, startTimer, streak, placement) are kept
// by the law engine (titan-law), not by these stocks.
#if defined _titan_law_included
 #endinput
#endif
#define _titan_law_included

#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>

/**
 * A law module progressed for `client` (code = LAW_*). `client2` is the other
 * player involved (victim, healer target, …) or 0; `extra` is the module's
 * additional value (custom kill/damage type) or -1.
 */
forward void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra);

/** Legacy-compatible entry point (external plugins such as goomba call it). */
native bool Law_Progress(int client, int client2, const char[] code, int points = 1, int additional = -1);

// The interface, one concern per file under include/titan/law/:
#include <titan/law/codes>      // LAW_* module codes
#include <titan/law/filter>     // compiled filter types
#include <titan/law/compile>    // Law_CompileFilter (JSON -> compiled, once per load)
#include <titan/law/match>      // Law_CompiledMatches / Law_FilterMatches (per event)

public SharedPlugin __pl_titan_law = { name = "titan-law", file = "titan-law.smx",
#if defined REQUIRE_PLUGIN
	required = 1,
#else
	required = 0,
#endif
};

#if !defined REQUIRE_PLUGIN
public void __pl_titan_law_SetNTVOptional()
{
	MarkNativeAsOptional("Law_Progress");
}
#endif
