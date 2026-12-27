// The difficulty of an MvM mission, for every plugin that scales by it (titantf/titan#1464):
// titan-legends (a legend's health) and titan-mvm (robots and tanks on x1000, the mission menu).
// One place reads the mission's name and one set of ConVars holds the factors, so a legend and the
// robots around it always fight at the same difficulty.
// titan-mvm creates the ConVars titan_mvm_difficulty_* (scale-x1000.sp); a plugin without it
// (Attack on Teufort, a normal server) gets the defaults here. Needs <sourcemod>.
#if defined _titan_difficulty_included
 #endinput
#endif
#define _titan_difficulty_included

enum
{
	TitanTier_Normal = 0,
	TitanTier_Intermediate,
	TitanTier_Advanced,
	TitanTier_Expert,
	TitanTier_666,
	TitanTier_Count
}

/** The ConVar of each tier's health factor (created by titan-mvm/scale-x1000.sp). */
stock const char g_sTitanTierConVars[][] =
{
	"titan_mvm_difficulty_normal", "titan_mvm_difficulty_intermediate", "titan_mvm_difficulty_advanced",
	"titan_mvm_difficulty_expert", "titan_mvm_difficulty_666"
};

/** The factor of a tier while its ConVar does not exist: the ConVar's default. */
stock const float g_fTitanTierDefaults[] = { 1.0, 1.15, 1.3, 1.5, 2.0 };

stock const char g_sTitanTierNames[][] = { "normal", "intermediate", "advanced", "expert", "666" };

// TF2's own missions whose file name does not say their difficulty, as TF2 and the mission menu show it.
stock const char g_sTitanStockTierMissions[][] =
{
	"mvm_mannhattan", "mvm_rottenburg", "mvm_mannworks_ironman", "mvm_ghost_town"
};
stock const int g_iTitanStockTiers[] =
{
	TitanTier_Intermediate, TitanTier_Intermediate, TitanTier_Advanced, TitanTier_666
};

/** "normal", "intermediate", "advanced", "expert" or "666" (server logs). */
stock void Titan_TierName(int tier, char[] out, int maxlen)
{
	strcopy(out, maxlen, tier < 0 || tier >= TitanTier_Count ? "none" : g_sTitanTierNames[tier]);
}

/**
 * The difficulty a word of a mission name says: digits around it do not count ("adv1" and "2int"
 * work); "666" only as the first word (`index` 0). -1 when the word names no difficulty.
 */
stock int Titan_TierOfWord(const char[] word, int index)
{
	int len = strlen(word);
	int first = 0, last = len - 1;
	while (first < len && IsCharNumeric(word[first]))
	{
		first++;
	}
	while (last >= first && IsCharNumeric(word[last]))
	{
		last--;
	}
	if (first > last)
	{
		return index == 0 && StrEqual(word, "666") ? TitanTier_666 : -1;
	}
	char core[32];
	int n = 0;
	for (int i = first; i <= last && n < sizeof(core) - 1; i++)
	{
		core[n++] = word[i];
	}
	core[n] = '\0';
	if (StrEqual(core, "nor", false) || StrEqual(core, "norm", false) || StrEqual(core, "normal", false) || StrEqual(core, "easy", false))
	{
		return TitanTier_Normal;
	}
	if (StrEqual(core, "int", false) || StrEqual(core, "intermediate", false))
	{
		return TitanTier_Intermediate;
	}
	if (StrEqual(core, "adv", false) || StrEqual(core, "advanced", false))
	{
		return TitanTier_Advanced;
	}
	if (StrEqual(core, "exp", false) || StrEqual(core, "expert", false))
	{
		return TitanTier_Expert;
	}
	return -1;
}

/**
 * The difficulty (TitanTier_*) of a mission (popfile name without path or extension) on `map`: the
 * words (split on "_" and spaces, since community missions write a title like "Int Anomalous
 * Materials") after the map name (else after "mvm_"), the first that names a difficulty. A mission
 * that names none is Normal, except TF2's own ones in g_sTitanStockTierMissions.
 */
stock int Titan_MissionTier(const char[] mission, const char[] map)
{
	int start = 0;
	int mapLen = strlen(map);
	if (mapLen > 0 && strncmp(mission, map, mapLen, false) == 0)
	{
		start = mapLen;
	}
	else if (strncmp(mission, "mvm_", 4, false) == 0)
	{
		start = 4;
	}
	char word[32];
	int len = 0, index = 0;
	int total = strlen(mission);
	for (int i = start; i <= total; i++)
	{
		if (i < total && mission[i] != '_' && mission[i] != ' ')
		{
			if (len < sizeof(word) - 1)
			{
				word[len++] = mission[i];
			}
			continue;
		}
		word[len] = '\0';
		if (len > 0)
		{
			int tier = Titan_TierOfWord(word, index);
			if (tier != -1)
			{
				return tier;
			}
			index++;
		}
		len = 0;
	}
	for (int i = 0; i < sizeof(g_sTitanStockTierMissions); i++)
	{
		if (StrEqual(mission, g_sTitanStockTierMissions[i], false))
		{
			return g_iTitanStockTiers[i];
		}
	}
	return TitanTier_Normal;
}

/** The health factor of a tier: its ConVar, the default without titan-mvm. */
stock float Titan_TierFactor(int tier)
{
	if (tier < 0 || tier >= TitanTier_Count)
	{
		return 1.0;
	}
	ConVar cv = FindConVar(g_sTitanTierConVars[tier]);
	return cv != null ? cv.FloatValue : g_fTitanTierDefaults[tier];
}

/** The difficulty of the running MvM mission, Normal when there is none. */
stock int Titan_CurrentTier()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource == -1 || !HasEntProp(resource, Prop_Send, "m_iszMvMPopfileName"))
	{
		return TitanTier_Normal;
	}
	char path[PLATFORM_MAX_PATH], mission[PLATFORM_MAX_PATH], map[PLATFORM_MAX_PATH];
	GetEntPropString(resource, Prop_Send, "m_iszMvMPopfileName", path, sizeof(path));
	strcopy(mission, sizeof(mission), path[FindCharInString(path, '/', true) + 1]);
	int dot = FindCharInString(mission, '.', true);
	if (dot != -1)
	{
		mission[dot] = '\0';
	}
	GetCurrentMap(path, sizeof(path));
	GetMapDisplayName(path, map, sizeof(map));
	return Titan_MissionTier(mission, map);
}
