// titan-consumables: game mode detection used by the consumable rules
// (legacy titan/stock/gamemode.sp: `sm_servertype` + mod natives).

// Optional natives of the game-mode plugins (declared here: their vendored
// includes are old-style syntax).
native bool VSH_IsSaxtonHaleModeEnabled();
native int VSH_GetRoundState();
native bool FF2_IsFF2Enabled();
native int FF2_GetRoundState();
native bool SF2_IsRunning();
native int SF2_GetRoundState();

#define SF2_ROUND_ACTIVE 2   // SF2RoundState_Active

static ConVar s_cvServerType;

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	MarkNativeAsOptional("VSH_IsSaxtonHaleModeEnabled");
	MarkNativeAsOptional("VSH_GetRoundState");
	MarkNativeAsOptional("FF2_IsFF2Enabled");
	MarkNativeAsOptional("FF2_GetRoundState");
	MarkNativeAsOptional("SF2_IsRunning");
	MarkNativeAsOptional("SF2_GetRoundState");
	return APLRes_Success;
}

void Gamemode_Init()
{
	s_cvServerType = FindConVar("sm_servertype");
}

static bool Gamemode_TypeContains(const char[] needle)
{
	if (s_cvServerType == null)
	{
		s_cvServerType = FindConVar("sm_servertype");
		if (s_cvServerType == null)
		{
			return false;
		}
	}
	char type[64];
	s_cvServerType.GetString(type, sizeof(type));
	return StrContains(type, needle) != -1;
}

static bool Gamemode_Native(const char[] name)
{
	return GetFeatureStatus(FeatureType_Native, name) == FeatureStatus_Available;
}

static bool Gamemode_MapContains(const char[] needle)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return StrContains(map, needle) != -1;
}

bool Gamemode_IsMvM()
{
	return Gamemode_MapContains("mvm_") || Gamemode_TypeContains("Attack on Teufort");
}

bool Gamemode_IsVSH()
{
	return (Gamemode_TypeContains("Deathrun") || Gamemode_TypeContains("VS Saxton Hale"))
		&& Gamemode_Native("VSH_IsSaxtonHaleModeEnabled") && VSH_IsSaxtonHaleModeEnabled();
}

bool Gamemode_IsFF2()
{
	return Gamemode_TypeContains("Freak Fortress") && Gamemode_Native("FF2_IsFF2Enabled") && FF2_IsFF2Enabled();
}

bool Gamemode_IsSF2()
{
	return Gamemode_TypeContains("Slender Fortress") && Gamemode_Native("SF2_IsRunning") && SF2_IsRunning();
}

bool Gamemode_IsDodgeball()
{
	return Gamemode_TypeContains("Dodgeball");
}

bool Gamemode_IsDeathrun()
{
	return Gamemode_TypeContains("Deathrun");
}

bool Gamemode_IsJailbreak()
{
	return Gamemode_TypeContains("Jailbreak");
}

bool Gamemode_IsNormalMode()
{
	return !Gamemode_TypeContains("VS Saxton Hale") && !Gamemode_TypeContains("Freak Fortress")
		&& !Gamemode_TypeContains("Deathrun") && !Gamemode_TypeContains("Slender Fortress")
		&& !Gamemode_TypeContains("Prop Hunt");
}

/** FF2 / VSH / Dodgeball: the reanimator limit and one-per-round rules apply. */
bool Gamemode_IsBossMode()
{
	return Gamemode_IsFF2() || Gamemode_IsVSH() || Gamemode_IsDodgeball();
}

/** Legacy g_bIsRoundActive(). */
bool Gamemode_IsRoundActive()
{
	if (Gamemode_IsFF2() && Gamemode_Native("FF2_GetRoundState") && FF2_GetRoundState() == 1)
	{
		return true;
	}
	if (Gamemode_IsVSH() && Gamemode_Native("VSH_GetRoundState") && VSH_GetRoundState() == 1)
	{
		return true;
	}
	if (Gamemode_IsSF2() && Gamemode_Native("SF2_GetRoundState") && SF2_GetRoundState() == SF2_ROUND_ACTIVE)
	{
		return true;
	}
	RoundState state = GameRules_GetRoundState();
	return Gamemode_IsNormalMode() && (state == RoundState_RoundRunning || state == RoundState_Stalemate);
}
