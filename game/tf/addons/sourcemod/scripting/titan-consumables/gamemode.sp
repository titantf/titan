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
	MarkNativeAsOptional("RTD2_Force"); // the Grand Finale (finale.sp)
	MarkNativeAsOptional("TitanMvm_RefundUpgrades"); // Change Class (classswap.sp)
	MarkNativeAsOptional("TitanMvm_GiveCash"); // Cash Packs (cashpack.sp)
	CreateNative("TitanConsumables_LaunchNuke", Native_LaunchNuke);
	CreateNative("TitanConsumables_TakeEncore", Native_TakeEncore); // titan-effects at round end (encore.sp)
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

bool Gamemode_IsJailbreak()
{
	return Gamemode_TypeContains("Jailbreak");
}

/**
 * Not a boss / special mode. A VSH, FF2 or SF2 server type only counts while
 * its plugin runs: the hub's vsh_ map config sets "Freak Fortress x10" even
 * when freak_fortress_2 fails to load (it needs TF2Items), and the map then
 * plays as plain arena, whose rounds must allow consumables.
 */
bool Gamemode_IsNormalMode()
{
	if (Gamemode_IsVSH() || Gamemode_IsFF2() || Gamemode_IsSF2())
	{
		return false;
	}
	return !Gamemode_TypeContains("Deathrun") && !Gamemode_TypeContains("Prop Hunt");
}

/**
 * The shared-cheat rules (#930) of the consumable batch: a normal mode that
 * is not MvM, Attack on Teufort or Dodgeball, detected the way titan-store's
 * Use_SharedCheatsAllowed (use.sp) does: mvm_ / tfdb_ maps (any case),
 * m_bPlayingMannVsMachine, and the "Dodgeball" / "Attack on Teufort" server types.
 */
bool Gamemode_SharedCheatRules()
{
	if (!Gamemode_IsNormalMode() || Gamemode_IsMvM() || Gamemode_IsDodgeball())
	{
		return false;
	}
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (StrContains(map, "mvm_", false) != -1 || StrContains(map, "tfdb_", false) != -1
		|| GameRules_GetProp("m_bPlayingMannVsMachine") != 0)
	{
		return false;
	}
	return !Gamemode_TypeContains("Attack on Teufort");
}

/**
 * A Mann vs. Machine mission is loaded: the normal, Machine Attacks and x1000
 * MvM servers. Attack on Teufort plays rounds on normal maps, so it is not one.
 */
bool Gamemode_PlayingMvM()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

/** The MvM wave as the HUD shows it (1-based, the coming wave during setup); 0 = none. */
int Gamemode_MvMWave()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return resource == -1 ? 0 : GetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveCount");
}

/** An MvM mission is under way: its setup or a running wave (not after the win). */
bool Gamemode_MvMMissionOpen()
{
	if (!Gamemode_PlayingMvM() || Gamemode_MvMWave() <= 0)
	{
		return false;
	}
	// Setup is BetweenRounds (Pregame / Preround on a fresh map); a won mission
	// or a lost wave sits in TeamWin until the next state.
	RoundState state = GameRules_GetRoundState();
	return state == RoundState_RoundRunning || state == RoundState_BetweenRounds
		|| state == RoundState_Pregame || state == RoundState_Preround;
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
