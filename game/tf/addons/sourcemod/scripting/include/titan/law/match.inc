// Law_CompiledMatches: evaluates the stateless part of a LawCompiledFilter
// (law/filter.inc) for one law event: players, kill/damage types, gamemode,
// map or MvM mission and wave, team counts, placement. No JSON and no string
// parsing per event. Part of the frozen law interface, included by <titan/law>.
// Law_WhyNot says which part didn't match (Law_Trace logs it).
//
// Meaning of the parts, as in the 2019 plugins (titantf/titan#776):
//   weapon   the one that did the damage when titan-law knows it
//            (Law_GetEventWeapon: hits, projectiles, afterburn, sentries), else
//            the one in the player's hands. Listed ids and classnames are one
//            list: a weapon on either counts.
//   robot    any bot, in every mode (a bot on an x1000 server is one too)
//   human    a real player
//   Uber     condition 5 is a Medic's or a canteen's (Law_HasCondition)
//   alive    not dead and not the player whose death this event is; who is out
//            of the round is not counted (law/round.inc, titantf/titan#1747)
//   the boss, a robot or a proxy counts only for a rule on exactly their team
//   team     the one the player counts on (Law_TeamOf, titantf/titan#5206)
#if defined _titan_law_match_included
 #endinput
#endif
#define _titan_law_match_included

/** The part of a filter that didn't match (Law_WhyNot). Same order as g_sLawMiss. */
enum LawMiss
{
	LawMiss_None = 0,
	LawMiss_Unreadable,
	LawMiss_Yourself,
	LawMiss_Class,
	LawMiss_Team,
	LawMiss_Alive,
	LawMiss_Condition,
	LawMiss_Weapon,
	LawMiss_Target,
	LawMiss_KillType,
	LawMiss_DamageType,
	LawMiss_Crit,
	LawMiss_Duration,
	LawMiss_Gamemode,
	LawMiss_Map,
	LawMiss_Counts,
	LawMiss_Placement,
	LawMiss_Side,
};

stock char g_sLawMiss[][] = { "counts", "rule can't be read", "done to yourself", "class", "team", "alive or dead", "condition", "weapon", "other player", "kill type", "damage type", "not a critical hit", "mission time", "game mode", "map", "players on the teams", "players alive", "not in the round" };

stock static bool Law_CompareValue(LawCompare op, float actual, float wanted)
{
	switch (op)
	{
		case LawCompare_Eq: return actual == wanted;
		case LawCompare_Gte: return actual >= wanted;
		case LawCompare_Lte: return actual <= wanted;
	}
	return true;
}

stock static bool Law_HasId(const int[] ids, int count, int value)
{
	for (int i = 0; i < count; i++)
	{
		if (ids[i] == value)
		{
			return true;
		}
	}
	return false;
}

stock static bool Law_IdSetMatches(LawIdSet set, int value)
{
	return (set.anyCount == 0 || Law_HasId(set.any, set.anyCount, value)) && !Law_HasId(set.none, set.noneCount, value);
}

/** Is `value` (any case) one of a "|a|b|" lower-case list? */
stock static bool Law_HasName(const char[] list, int count, const char[] value)
{
	if (count == 0)
	{
		return false;
	}
	char needle[LAW_NAME_LEN + 2];
	Format(needle, sizeof(needle), "|%s|", value);
	Law_Lower(needle);
	return StrContains(list, needle) != -1;
}

/** `weapon`: item index and classname of the weapon `client` used in this event, else of the one in their hands. */
stock void Law_UsedWeapon(int client, int &index, char[] classname, int maxlen)
{
	index = -1;
	classname[0] = '\0';
	if (GetFeatureStatus(FeatureType_Native, "Law_GetEventWeapon") == FeatureStatus_Available
		&& Law_GetEventWeapon(client, index, classname, maxlen))
	{
		return;
	}
	int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	if (weapon > MaxClients && IsValidEntity(weapon))
	{
		index = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
		GetEntityClassname(weapon, classname, maxlen);
	}
}

/** Ids and classnames are one list, as in the old plugin: on either `any` list is enough, on neither `none` list. */
stock static bool Law_WeaponMatches(LawPlayerFilter p, int client)
{
	if (p.weapons.anyCount + p.weapons.noneCount + p.weaponClasses.anyCount + p.weaponClasses.noneCount == 0)
	{
		return true;
	}
	int index;
	char classname[LAW_NAME_LEN];
	Law_UsedWeapon(client, index, classname, sizeof(classname));
	if (p.weapons.anyCount + p.weaponClasses.anyCount > 0
		&& !Law_HasId(p.weapons.any, p.weapons.anyCount, index)
		&& !Law_HasName(p.weaponClasses.any, p.weaponClasses.anyCount, classname))
	{
		return false;
	}
	return !Law_HasId(p.weapons.none, p.weapons.noneCount, index)
		&& !Law_HasName(p.weaponClasses.none, p.weaponClasses.noneCount, classname);
}

/** Dead players and the one whose death this event is (still "alive" in a player_death pre hook) are not. */
stock bool Law_IsAlive(int client)
{
	return IsPlayerAlive(client) && GetClientHealth(client) > 0;
}

/** Where `client` stands in the round (Law_GetSide); in it when titan-law is older than that native. */
stock LawSide Law_SideOf(int client)
{
	return GetFeatureStatus(FeatureType_Native, "Law_GetSide") == FeatureStatus_Available ? Law_GetSide(client) : LawSide_Round;
}

/**
 * The team `client` counts on (Law_GetTeam); theirs when titan-law is older than that native.
 * `named`: the rule names a game mode, so its RED and BLU are those of the mode.
 */
stock int Law_TeamOf(int client, bool named = false)
{
	return GetFeatureStatus(FeatureType_Native, "Law_GetTeam") == FeatureStatus_Available ? Law_GetTeam(client, named) : GetClientTeam(client);
}

/** Is `client` in this condition? A rule's condition 5 (UberCharged) is also the one a canteen or a team buff gives. */
stock static bool Law_HasCondition(int client, int condition)
{
	return TF2_IsPlayerInCondition(client, view_as<TFCond>(condition))
		|| (view_as<TFCond>(condition) == TFCond_Ubercharged && TF2_IsPlayerInCondition(client, TFCond_UberchargedCanteen));
}

stock static LawMiss Law_PlayerMiss(LawPlayerFilter p, int client, bool named)
{
	if (!p.present)
	{
		return LawMiss_None;
	}
	if (client <= 0 || client > MaxClients || !IsClientInGame(client))
	{
		return LawMiss_Target;
	}
	if (p.classMask != 0 && (p.classMask & (1 << view_as<int>(TF2_GetPlayerClass(client)))) == 0)
	{
		return LawMiss_Class;
	}
	if (p.teamMask != 0 && (p.teamMask & (1 << Law_TeamOf(client, named))) == 0)
	{
		return LawMiss_Team;
	}
	bool alive = IsPlayerAlive(client);
	if ((p.state == 1 && !alive) || (p.state == 2 && alive))
	{
		return LawMiss_Alive;
	}
	for (int i = 0; i < p.condAllCount; i++)
	{
		if (!Law_HasCondition(client, p.condAll[i]))
		{
			return LawMiss_Condition;
		}
	}
	for (int i = 0; i < p.condNoneCount; i++)
	{
		if (Law_HasCondition(client, p.condNone[i]))
		{
			return LawMiss_Condition;
		}
	}
	return Law_WeaponMatches(p, client) ? LawMiss_None : LawMiss_Weapon;
}

/** Is the other player's name on the rule's list? */
stock static bool Law_NameRulesMatch(LawPlayerFilter target, int client2)
{
	char name[MAX_NAME_LENGTH];
	GetClientName(client2, name, sizeof(name));
	for (int i = 0; i < target.nameCount; i++)
	{
		// Same slots and flags as map rules.
		if (Law_MapRuleMatches(target.names, i, target.nameFlags[i], -1, name, 0))
		{
			return true;
		}
	}
	return target.nameCount == 0;
}

/** The other player of a two-player event against the filter's `target` side. */
stock static bool Law_TargetMatches(LawPlayerFilter target, int client, int client2, bool named)
{
	if (Law_PlayerMiss(target, client2, named) != LawMiss_None)
	{
		return false;
	}
	if (client2 == client && !target.allowSelf)
	{
		return false;
	}
	if (!Law_NameRulesMatch(target, client2))
	{
		return false;
	}
	if (client2 != client && (Law_TeamOf(client2) == Law_TeamOf(client)) != target.sameTeam)
	{
		return false;
	}
	if (target.kind != 0 && (IsFakeClient(client2) != (target.kind == 1)))
	{
		return false;
	}
	if (target.giant != 0 && (Titan_IsGiant(client2) != (target.giant == 1)))
	{
		return false;
	}
	if (!Law_TargetModelMatches(target, client2)
		|| (target.scaleOp != LawCompare_None && !Law_CompareValue(target.scaleOp, Law_ModelScale(client2), target.scale)))
	{
		return false;
	}
	if (target.distanceOp != LawCompare_None)
	{
		float a[3], b[3];
		GetClientAbsOrigin(client, a);
		GetClientAbsOrigin(client2, b);
		if (!Law_CompareValue(target.distanceOp, GetVectorDistance(a, b) / 20.0, target.distance))
		{
			return false;
		}
	}
	return true;
}

stock static int Law_TeamCount(int team, bool aliveOnly)
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && (team == 0 ? GetClientTeam(i) > 1 : GetClientTeam(i) == team)
			&& (!aliveOnly || Law_StillIn(Law_SideOf(i), Law_IsAlive(i))))
		{
			count++;
		}
	}
	return count;
}

/** Map rule `slot` of `patterns` (LAW_NAME_LEN per slot) against `map`; `wave` < 0 matches every wave. */
stock bool Law_MapRuleMatches(const char[] patterns, int slot, int flags, int wave, const char[] map, int currentWave)
{
	char pattern[LAW_NAME_LEN];
	for (int c = 0; c < LAW_NAME_LEN; c++)
	{
		pattern[c] = patterns[slot * LAW_NAME_LEN + c];
	}
	pattern[LAW_NAME_LEN - 1] = '\0';
	bool caseSensitive = (flags & 2) != 0;
	bool matched = (flags & 1) != 0 ? StrContains(map, pattern, caseSensitive) != -1 : StrEqual(map, pattern, caseSensitive);
	return matched && (wave < 0 || wave == currentWave);
}

/** Is exact map rule `slot` the name of a mission of `map` ("<map>_...")? */
stock bool Law_MapRuleNamesMission(const char[] patterns, int slot, int flags, const char[] map)
{
	if ((flags & 1) != 0)
	{
		return false;
	}
	char pattern[LAW_NAME_LEN];
	for (int c = 0; c < LAW_NAME_LEN; c++)
	{
		pattern[c] = patterns[slot * LAW_NAME_LEN + c];
	}
	pattern[LAW_NAME_LEN - 1] = '\0';
	int len = strlen(map);
	return len > 0 && len < LAW_NAME_LEN - 1 && pattern[len] == '_' && strncmp(pattern, map, len, (flags & 2) != 0) == 0;
}

/**
 * Map rule `slot` against the map or the running MvM mission (`mission`, ""
 * when none), so a rule may name a mission ("mvm_decoy_advanced"). A mode
 * prefix ("*pl_") is the mode read from the map (law/map.inc) when it is known.
 */
stock bool Law_MapOrMissionRuleMatches(const char[] patterns, int slot, int flags, int wave, const char[] map, const char[] mission, int currentWave)
{
	int byMode = Law_MapModeRule(patterns, slot);
	if (byMode != -1)
	{
		return byMode == 1 && (wave < 0 || wave == currentWave);
	}
	return Law_MapRuleMatches(patterns, slot, flags, wave, map, currentWave)
		|| (mission[0] != '\0' && Law_MapRuleMatches(patterns, slot, flags, wave, mission, currentWave));
}

/** Does any of the `count` map rules match `map` or `mission` at `currentWave`? */
stock static bool Law_AnyMapRule(const char[] patterns, const int[] flags, const int[] waves, int count, const char[] map, const char[] mission, int currentWave)
{
	for (int i = 0; i < count; i++)
	{
		if (Law_MapOrMissionRuleMatches(patterns, i, flags[i], waves[i], map, mission, currentWave))
		{
			return true;
		}
	}
	return false;
}

/** Team counts of LawCompiledFilter.countOp (team, enemy team, red, blue, total; alive on odd slots). */
stock static bool Law_CountsMatch(LawCompiledFilter f, int client)
{
	int team = Law_TeamOf(client);
	int enemy = team == 2 ? 3 : (team == 3 ? 2 : 0);
	// Where the mode of the rule has its teams the other way round, its RED is BLU here.
	int red = f.gamemodes.anyCount > 0 && Law_TeamOf(client, true) != team ? 3 : 2;
	int teams[10];
	teams[0] = team; teams[1] = team; teams[2] = enemy; teams[3] = enemy;
	teams[4] = red; teams[5] = red; teams[6] = 5 - red; teams[7] = 5 - red; teams[8] = 0; teams[9] = 0;
	for (int i = 0; i < 10; i++)
	{
		if (f.countOp[i] != LawCompare_None
			&& !Law_CompareValue(f.countOp[i], float(Law_TeamCount(teams[i], (i % 2) == 1)), float(f.countValue[i])))
		{
			return false;
		}
	}
	return true;
}

/** `placement`: exactly N players alive (all / own team / other team) when a two-player event happens. */
stock static bool Law_PlacementMatches(LawCompiledFilter f, int client, int client2)
{
	if (f.placementScope == LAW_PLACEMENT_NONE)
	{
		return true;
	}
	if (client2 <= 0)
	{
		return false;
	}
	int team = Law_TeamOf(client);
	switch (f.placementScope)
	{
		case LAW_PLACEMENT_MY: return Law_TeamCount(team, true) == f.placementAlive;
		case LAW_PLACEMENT_OTHER: return Law_TeamCount(team == 2 ? 3 : 2, true) == f.placementAlive;
	}
	return Law_TeamCount(0, true) == f.placementAlive;
}

/**
 * Evaluate the stateless part of a compiled filter for one law event.
 * `client2` is the other player (target) or 0, `extra` the custom kill/damage
 * type (or a mission's seconds) or -1, `gamemode` the server's gamemode name
 * ("" when unknown). A filter
 * that is missing or couldn't be read never matches.
 */
stock bool Law_CompiledMatches(LawCompiledFilter f, int client, int client2 = 0, int extra = -1, const char[] gamemode = "")
{
	return Law_WhyNot(f, client, client2, extra, gamemode) == LawMiss_None;
}

/** Law_CompiledMatches with the first part that didn't match, LawMiss_None when all do. */
stock LawMiss Law_WhyNot(LawCompiledFilter f, int client, int client2 = 0, int extra = -1, const char[] gamemode = "")
{
	// A player acting on themselves (rocket / sticky jump self-damage, own
	// teleporter, self-heal) never counts, unless the filter's target side
	// opts in with `self: true`.
	if (client2 > 0 && client2 == client && !(f.valid && f.target.present && f.target.allowSelf))
	{
		return LawMiss_Yourself;
	}
	if (!f.valid)
	{
		return LawMiss_Unreadable;
	}
	bool named = f.gamemodes.anyCount > 0;
	LawMiss miss = Law_PlayerMiss(f.self, client, named);
	if (miss != LawMiss_None)
	{
		return miss;
	}
	if (!Law_SideCounts(Law_SideOf(client), f.self.present ? f.self.teamMask : 0, Law_TeamOf(client, named)))
	{
		return LawMiss_Side;
	}
	if (f.target.present && !Law_TargetMatches(f.target, client, client2, named))
	{
		return LawMiss_Target;
	}
	// `extra` is the module's custom kill type (kill modules) or damage type (damage modules).
	if (f.killTypes.anyCount + f.killTypes.noneCount > 0 && !Law_KillTypeMatches(f.killTypes, extra))
	{
		return LawMiss_KillType;
	}
	if (f.damageTypes.anyCount + f.damageTypes.noneCount > 0 && !Law_IdSetMatches(f.damageTypes, extra))
	{
		return LawMiss_DamageType;
	}
	// The hit that did the damage or the kill; no other event has one.
	if (f.crit && !(GetFeatureStatus(FeatureType_Native, "Law_GetEventCrit") == FeatureStatus_Available && Law_GetEventCrit(client)))
	{
		return LawMiss_Crit;
	}
	// On complete_mission `extra` is the mission's duration in seconds; an unknown one (-1) never matches.
	if (f.maxDuration > 0 && (extra <= 0 || extra > f.maxDuration))
	{
		return LawMiss_Duration;
	}
	if (f.gamemodes.anyCount + f.gamemodes.noneCount > 0 && !Law_GamemodeSetMatches(f.gamemodes, gamemode))
	{
		return LawMiss_Gamemode;
	}
	if (f.mapAnyCount + f.mapNoneCount > 0)
	{
		char map[LAW_NAME_LEN];
		GetCurrentMap(map, sizeof(map));
		char mission[LAW_NAME_LEN];
		Law_CurrentMission(mission, sizeof(mission));
		int wave = Law_CurrentWave();
		if (f.mapAnyCount > 0 && !Law_AnyMapRule(f.mapAny, f.mapAnyFlags, f.mapAnyWave, f.mapAnyCount, map, mission, wave))
		{
			return LawMiss_Map;
		}
		if (Law_AnyMapRule(f.mapNone, f.mapNoneFlags, f.mapNoneWave, f.mapNoneCount, map, mission, wave))
		{
			return LawMiss_Map;
		}
	}
	if (!Law_CountsMatch(f, client))
	{
		return LawMiss_Counts;
	}
	return Law_PlacementMatches(f, client, client2) ? LawMiss_None : LawMiss_Placement;
}

/** One-shot convenience (compiles on every call: never use it on hot paths). */
stock bool Law_FilterMatches(int client, JSONObject filter, int client2 = 0, int extra = -1, const char[] gamemode = "")
{
	LawCompiledFilter compiled;
	Law_CompileFilter(filter, compiled);
	return Law_CompiledMatches(compiled, client, client2, extra, gamemode);
}
