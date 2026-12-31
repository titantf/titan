// What the current map is (titantf/titan#776): its MvM mission and wave, the
// mode it is played as and what it is played for, read from the map itself and
// not from its name. Part of the law interface, included by <titan/law>.
//
// Objective: Attack on Teufort's `aot_objective` when AOT runs the map (a
// payload map played by robots is "payload", never "bomb"), else the TF2 game
// rules (m_nGameType, m_bPlayingKoth, m_bPlayingMannVsMachine) and the map's
// logic entities. Names as AOT_Objective: bomb, flag, payload, points, hill,
// players, none. 5CP and attack/defend come from the control points' owners.
// A Jump map is "none": its control points are the ends of courses.
//
// Mode prefixes in map rules ("*pl_", "koth_", "*cp_") are this mode, so a map
// counts what it really plays; any other rule names maps. Codes that need an
// objective (Law_CodeFitsObjective) are the API's CODE_OBJECTIVES
// (packages/game-contract/src/law/objectives.ts): keep both equal.
#if defined _titan_law_map_included
 #endinput
#endif
#define _titan_law_map_included

#include <titan/common/mapname>
#include <titan/nopay>

enum LawMapMode
{
	LawMapMode_Unknown = 0,
	LawMapMode_MvM,
	LawMapMode_Payload,
	LawMapMode_PayloadRace,
	LawMapMode_CTF,
	LawMapMode_SD,
	LawMapMode_5CP,
	LawMapMode_AD,
	LawMapMode_KOTH,
	LawMapMode_Arena,
	LawMapMode_PD,
	LawMapMode_Passtime,
	LawMapMode_RD,
};

/** Mode names, the map prefix that names each mode in rules, and what each is played for. */
stock char g_sLawMapMode[][] = { "unknown", "MvM", "Payload", "Payload Race", "CTF", "Special Delivery", "5CP", "Attack/Defend", "KOTH", "Arena", "Player Destruction", "PASS Time", "Robot Destruction" };
stock char g_sLawMapModePrefix[][] = { "", "mvm_", "pl_", "plr_", "ctf_", "sd_", "cp_", "cp_", "koth_", "arena_", "pd_", "pass_", "rd_" };
stock char g_sLawMapModeObjective[][] = { "none", "bomb", "payload", "payload", "flag", "flag", "points", "points", "hill", "players", "players", "players", "players" };

#define LAW_MAP_REREAD 2.0
#define LAW_OBJECTIVE_LEN 16

stock LawMapMode g_LawMapMode = LawMapMode_Unknown;
stock char g_sLawMapObjective[LAW_OBJECTIVE_LEN];
stock char g_sLawMapReadFor[LAW_NAME_LEN];
stock float g_fLawMapReadAt = -1000.0;

/** Running MvM mission: the popfile name without path and extension ("mvm_decoy_advanced"), "" when none. */
stock void Law_CurrentMission(char[] out, int maxlen)
{
	out[0] = '\0';
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource == -1 || !HasEntProp(resource, Prop_Send, "m_iszMvMPopfileName"))
	{
		return;
	}
	char path[PLATFORM_MAX_PATH];
	GetEntPropString(resource, Prop_Send, "m_iszMvMPopfileName", path, sizeof(path));
	strcopy(out, maxlen, path[FindCharInString(path, '/', true) + 1]);
	int dot = FindCharInString(out, '.', true);
	if (dot != -1)
	{
		out[dot] = '\0';
	}
}

/** Current MvM wave (0 when not MvM). */
stock int Law_CurrentWave()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource == -1)
	{
		return 0;
	}
	return GetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveCount");
}

stock static bool Law_HasEntity(const char[] classname)
{
	return FindEntityByClassname(-1, classname) != -1;
}

/** 5CP when both teams own points at the start, attack/defend when one team does. */
stock static LawMapMode Law_PointsMode()
{
	int owned[4];
	int point = -1;
	while ((point = FindEntityByClassname(point, "team_control_point")) != -1)
	{
		int owner = HasEntProp(point, Prop_Data, "m_iDefaultOwner") ? GetEntProp(point, Prop_Data, "m_iDefaultOwner") : 0;
		if (owner >= 0 && owner < sizeof(owned))
		{
			owned[owner]++;
		}
	}
	return (owned[2] > 0) != (owned[3] > 0) ? LawMapMode_AD : LawMapMode_5CP;
}

/** Special Delivery has one neutral flag; CTF flags belong to a team. */
stock static LawMapMode Law_FlagMode()
{
	int flag = FindEntityByClassname(-1, "item_teamflag");
	return flag != -1 && GetEntProp(flag, Prop_Send, "m_iTeamNum") == 0 ? LawMapMode_SD : LawMapMode_CTF;
}

stock static LawMapMode Law_PayloadMode()
{
	return Law_HasEntity("tf_logic_multiple_escort") ? LawMapMode_PayloadRace : LawMapMode_Payload;
}

/** The mode of an AOT objective name. */
stock static LawMapMode Law_ModeOfObjective(const char[] objective)
{
	if (StrEqual(objective, "bomb"))
	{
		return LawMapMode_MvM;
	}
	if (StrEqual(objective, "flag"))
	{
		return Law_FlagMode();
	}
	if (StrEqual(objective, "payload"))
	{
		return Law_PayloadMode();
	}
	if (StrEqual(objective, "points"))
	{
		return Law_PointsMode();
	}
	if (StrEqual(objective, "hill"))
	{
		return LawMapMode_KOTH;
	}
	if (Law_HasEntity("tf_logic_player_destruction"))
	{
		return LawMapMode_PD;
	}
	return Law_HasEntity("tf_logic_arena") ? LawMapMode_Arena : LawMapMode_Unknown;
}

/** The mode of the TF2 game rules and logic entities (no AOT). */
stock static LawMapMode Law_ModeOfGameRules()
{
	if (GameRules_GetProp("m_bPlayingMannVsMachine") != 0)
	{
		return LawMapMode_MvM;
	}
	if (GameRules_GetProp("m_bPlayingKoth") != 0 || Law_HasEntity("tf_logic_koth"))
	{
		return LawMapMode_KOTH;
	}
	if (Law_HasEntity("tf_logic_player_destruction"))
	{
		return LawMapMode_PD;
	}
	if (Law_HasEntity("passtime_logic"))
	{
		return LawMapMode_Passtime;
	}
	if (Law_HasEntity("tf_logic_robot_destruction"))
	{
		return LawMapMode_RD;
	}
	if (Law_HasEntity("tf_logic_arena"))
	{
		return LawMapMode_Arena;
	}
	switch (GameRules_GetProp("m_nGameType"))
	{
		case 1: return Law_FlagMode();
		case 2: return Law_PointsMode();
		case 3: return Law_PayloadMode();
		case 4: return LawMapMode_Arena;
		case 6: return LawMapMode_RD;
		case 7: return LawMapMode_Passtime;
		case 8: return LawMapMode_PD;
	}
	if (Law_HasEntity("team_train_watcher"))
	{
		return Law_PayloadMode();
	}
	if (Law_HasEntity("item_teamflag"))
	{
		return Law_FlagMode();
	}
	return Law_HasEntity("team_control_point") ? Law_PointsMode() : LawMapMode_Unknown;
}

/** Reads the map now. `objective` is "" while it is not known (no game rules, AOT not ready). */
stock LawMapMode Law_ReadMapMode(char[] objective, int maxlen)
{
	if (Titan_MapStarts("jump_"))
	{
		// The points are the ends of a course: nobody captures, defends or blocks one (jse_core).
		strcopy(objective, maxlen, "none");
		return LawMapMode_Unknown;
	}
	objective[0] = '\0';
	if (!Law_HasEntity("tf_gamerules"))
	{
		return LawMapMode_Unknown;
	}
	char aot[LAW_OBJECTIVE_LEN];
	ConVar cv = FindConVar("aot_objective");
	if (cv != null)
	{
		cv.GetString(aot, sizeof(aot));
	}
	if (aot[0] != '\0' && !StrEqual(aot, "none"))
	{
		strcopy(objective, maxlen, aot);
		return Law_ModeOfObjective(aot);
	}
	bool mvm = GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
	if (cv != null && mvm)
	{
		return LawMapMode_Unknown;   // AOT runs the map but has not said what for yet
	}
	LawMapMode mode = Law_ModeOfGameRules();
	strcopy(objective, maxlen, g_sLawMapModeObjective[view_as<int>(mode)]);
	return mode;
}

stock static void Law_MapRefresh()
{
	char map[LAW_NAME_LEN];
	GetCurrentMap(map, sizeof(map));
	float now = GetEngineTime();
	if (StrEqual(map, g_sLawMapReadFor) && now - g_fLawMapReadAt < LAW_MAP_REREAD)
	{
		return;
	}
	g_LawMapMode = Law_ReadMapMode(g_sLawMapObjective, sizeof(g_sLawMapObjective));
	strcopy(g_sLawMapReadFor, sizeof(g_sLawMapReadFor), map);
	g_fLawMapReadAt = now;
}

/** The mode the current map is played as (read at most every 2 seconds). */
stock LawMapMode Law_MapMode()
{
	Law_MapRefresh();
	return g_LawMapMode;
}

/** What the current map is played for ("payload"), "" while not known. */
stock void Law_MapObjective(char[] out, int maxlen)
{
	Law_MapRefresh();
	strcopy(out, maxlen, g_sLawMapObjective);
}

/**
 * Is map rule `slot` of `patterns` a mode prefix ("pl_", "*koth_")? Then 1
 * when the map is played as that mode, else 0. -1 when the rule names maps or
 * the map's mode is not known: the name decides.
 */
stock int Law_MapModeRule(const char[] patterns, int slot)
{
	char pattern[LAW_NAME_LEN];
	for (int c = 0; c < LAW_NAME_LEN; c++)
	{
		pattern[c] = patterns[slot * LAW_NAME_LEN + c];
	}
	pattern[LAW_NAME_LEN - 1] = '\0';
	int found = -1;
	for (int m = 1; m < sizeof(g_sLawMapModePrefix); m++)
	{
		if (StrEqual(pattern, g_sLawMapModePrefix[m], false))
		{
			found = m;
			break;
		}
	}
	LawMapMode mode = found == -1 ? LawMapMode_Unknown : Law_MapMode();
	if (mode == LawMapMode_Unknown)
	{
		return -1;
	}
	return StrEqual(g_sLawMapModePrefix[view_as<int>(mode)], pattern, false) ? 1 : 0;
}

/**
 * Can law `code` happen on a map played for `objective`? "" (not known) and a
 * code that needs no objective always fit. The bomb carrier event fires for a
 * robot carrying any flag in MvM (AOT CTF), and a cart captures points.
 */
stock bool Law_CodeFitsObjective(const char[] code, const char[] objective)
{
	char needs[32];
	if (StrEqual(code, LAW_KILL_DELIVER_BOMB) || StrEqual(code, LAW_RESET_BOMB))
	{
		strcopy(needs, sizeof(needs), " bomb ");
	}
	else if (strncmp(code, LAW_KILL_BOMB_CARRIER, strlen(LAW_KILL_BOMB_CARRIER)) == 0)
	{
		strcopy(needs, sizeof(needs), " bomb flag ");
	}
	else if (StrEqual(code, LAW_CAPTURE_FLAG))
	{
		strcopy(needs, sizeof(needs), " flag ");
	}
	else if (StrEqual(code, LAW_ESCORT_SCORE) || StrEqual(code, LAW_PUSH_PAYLOAD))
	{
		strcopy(needs, sizeof(needs), " payload ");
	}
	else if (StrEqual(code, LAW_CAPTURE_POINT) || StrEqual(code, LAW_KILL_CAPPER) || StrEqual(code, LAW_CAPTURE_BLOCK))
	{
		strcopy(needs, sizeof(needs), " points hill payload ");
	}
	if (needs[0] == '\0' || objective[0] == '\0')
	{
		return true;
	}
	char wanted[LAW_OBJECTIVE_LEN + 2];
	FormatEx(wanted, sizeof(wanted), " %s ", objective);
	return StrContains(needs, wanted) != -1;
}

/** Law_CodeFitsObjective for the current map. On an idle server only the goals that count there (#5948). */
stock bool Law_CodeFitsMap(const char[] code)
{
	if (TitanNoPay_Is() && !TitanNoPay_GoalCounts(code))
	{
		return false;
	}
	char objective[LAW_OBJECTIVE_LEN];
	Law_MapObjective(objective, sizeof(objective));
	return Law_CodeFitsObjective(code, objective);
}
