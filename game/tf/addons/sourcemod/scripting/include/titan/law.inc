// titan-law interface (docs/game/ARCHITECTURE.md §10.3). FROZEN: implemented by
// titan-law; consumed by titan-quests, titan-challenges, titan-contracts, titan-missions
// (required) and titan-economy, titan-supply, titan-seasonal, titan-bounty,
// goomba (optional, Law_Progress).
//
// Filters are the server-normalised `LawFilter` (packages/game-contract/src/law/filter-schema.ts),
// read from the snapshot (`TitanAPI_GetJSON(client, "quests.items.0.filter")`).
// Compile them ONCE (Law_CompileFilter) in OnPlayerLoaded / OnPlayerSectionUpdated and
// evaluate the compiled form on hot paths (Law_CompiledMatches): no JSON, no string
// parsing per event. A filter that is missing or can't be read in full never matches.
// Stateful parts (timer, startTimer, streak) are in <titan/lawextra>.
#if defined _titan_law_included
 #endinput
#endif
#define _titan_law_included

#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/giant>  // Titan_IsGiant (the `target.giant` filter)
#include <titan/law/round>  // who is in the round, per game mode

/**
 * A law module progressed for `client` (code = LAW_*). `client2` is the other
 * player involved (victim, healer target, …) or 0; `extra` is the module's
 * additional value or -1: the custom kill/damage type, or on complete_mission
 * the seconds since wave 1 started (-1 when that start is unknown).
 */
forward void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra);

/** Legacy-compatible entry point (external plugins such as goomba call it). */
native bool Law_Progress(int client, int client2, const char[] code, int points = 1, int additional = -1);

/**
 * The weapon `client` did the damage with, inside Titan_OnLaw for a damage or
 * kill event: also when they have switched weapons since (a projectile in the
 * air, afterburn) or never held it (a sentry gun: "obj_sentrygun", index -1).
 *
 * @param index       Item definition index, -1 when it has none.
 * @param classname   Entity classname ("tf_weapon_rocketlauncher").
 * @return            False when this event has no such weapon: use the held one.
 */
native bool Law_GetEventWeapon(int client, int &index, char[] classname, int maxlen);

/**
 * Was the hit of this event a critical hit of `client`? Answers inside
 * Titan_OnLaw for a damage or kill event; false in every other event.
 */
native bool Law_GetEventCrit(int client);

/**
 * Where `client` stands in the round: in it, on the other side (the boss, a
 * robot, a proxy) or out of it. Inside Titan_OnLaw it answers for that event.
 * Law_WhyNot asks it, so every task counts by the same rule.
 *
 * @return            A LawSide of titan/law/round.inc.
 */
native LawSide Law_GetSide(int client);

/**
 * The team `client` counts on for a task (#5206). For a kill or an assist by an
 * infection it is the one the victim was on: they are a zombie by then.
 *
 * @param named       The task names a game mode. Its RED and BLU are then those
 *                    of that mode: zombies are RED and humans BLU in Zombie Mod,
 *                    and the other way round in our own infection events.
 * @return            A TFTeam, 0 when `client` is not in the game.
 */
native int Law_GetTeam(int client, bool named = false);

// The interface, one concern per file under include/titan/law/:
#include <titan/law/codes>      // LAW_* module codes
#include <titan/law/filter>     // compiled filter types
#include <titan/law/compile>    // Law_CompileFilter (JSON -> compiled, once per load)
#include <titan/law/map>        // the map's mission, wave, mode and objective (read from the map)
#include <titan/law/gamemode>   // game mode names (Law_GamemodeSetMatches)
#include <titan/law/model>      // the target's model and size
#include <titan/law/killtype>   // kill types (every kind of headshot is one)
#include <titan/law/match>      // Law_CompiledMatches / Law_FilterMatches (per event)
#include <titan/law/trace>      // Law_TaskMatches (Law_CompiledMatches + titan_law_trace)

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
	MarkNativeAsOptional("Law_GetEventWeapon");
	MarkNativeAsOptional("Law_GetEventCrit");
	MarkNativeAsOptional("Law_GetSide");
	MarkNativeAsOptional("Law_GetTeam");
}
#endif
