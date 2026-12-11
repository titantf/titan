// titan-economy interface (docs/game/ARCHITECTURE.md §10.3). FROZEN: implemented
// by titan-economy; used optionally by titan-supply, titan-seasonal and
// titan-minigames. The SERVER computes every real value (§1.7): these natives
// only add base amounts to counters and return display estimates.
#if defined _titan_economy_included
 #endinput
#endif
#define _titan_economy_included

/**
 * Add `baseMilliXp` (base XP × 1000) to the `xp:<reason>` counter. `reason` must be
 * a registered XP reason (contract `defineXpReason`). Returns a DISPLAY-ONLY
 * estimate of the boosted amount (milli-XP) from the bootstrap `boosts` section.
 */
native int TitanEconomy_AwardXP(int client, int baseMilliXp, const char[] reason);

/** Current level (snapshot `profile.level`, plus pending XP for display). */
native int TitanEconomy_GetLevel(int client);

/** Display-only XP multiplier currently in force for the client. */
native float TitanEconomy_GetMultiplier(int client);

/** Fired from the server's `economy.levelUp` notice. */
forward void TitanEconomy_OnLevelUp(int client, int newLevel);

public SharedPlugin __pl_titan_economy = { name = "titan-economy", file = "titan-economy.smx",
#if defined REQUIRE_PLUGIN
	required = 1,
#else
	required = 0,
#endif
};

#if !defined REQUIRE_PLUGIN
public void __pl_titan_economy_SetNTVOptional()
{
	MarkNativeAsOptional("TitanEconomy_AwardXP");
	MarkNativeAsOptional("TitanEconomy_GetLevel");
	MarkNativeAsOptional("TitanEconomy_GetMultiplier");
}
#endif
