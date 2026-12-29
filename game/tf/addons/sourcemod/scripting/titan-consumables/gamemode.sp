// titan-consumables: game mode detection used by the consumable rules
// (legacy titan/stock/gamemode.sp: `sm_servertype` + mod natives).

#include <titan/common/aot-side>
#include <titan/modes>

#include "bossmode_pure.sp"
#include "bowling_pure.sp"
#include "modeclass_pure.sp"
#include "respawn_pure.sp"

// Optional natives of the game-mode plugins (declared here: their vendored
// includes are old-style syntax; Slender Fortress: <titan/slender>).
native bool VSH_IsSaxtonHaleModeEnabled();
native int VSH_GetRoundState();
native bool FF2_IsFF2Enabled();
native int FF2_GetRoundState();

static ConVar s_cvServerType;

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	MarkNativeAsOptional("VSH_IsSaxtonHaleModeEnabled");
	MarkNativeAsOptional("VSH_GetRoundState");
	MarkNativeAsOptional("FF2_IsFF2Enabled");
	MarkNativeAsOptional("FF2_GetRoundState");
	TitanSlender_MarkOptional();
	Titan_MarkAotOptional(); // MvM items: the players' side (#3560)
	MarkNativeAsOptional("RTD2_Force"); // the Grand Finale (finale.sp)
	MarkNativeAsOptional("TitanMvm_RefundUpgrades"); // Change Class (classswap.sp)
	MarkNativeAsOptional("TitanMvm_GiveCash"); // Cash Packs (cashpack.sp)
	MarkNativeAsOptional("TitanMissions_SimonCanStart"); // Simon Says (simon.sp)
	MarkNativeAsOptional("TitanMissions_SimonStart");
	MarkNativeAsOptional("TF2Econ_GetItemDefinitionString"); // paint spells (spells_paint.sp)
	CreateNative("TitanConsumables_LaunchNuke", Native_LaunchNuke);
	CreateNative("TitanConsumables_TakeEncore", Native_TakeEncore); // titan-effects at round end (encore.sp)
	CreateNative("TitanConsumables_IsPlayerBoss", Native_IsPlayerBoss); // <titan/playerboss>, playerboss.sp
	CreateNative("TitanConsumables_WheelFits", Native_WheelFits); // the XP meter of titan-seasonal (spinwheel.sp)
	CreateNative("TitanConsumables_SpinWheel", Native_SpinWheel);
	return APLRes_Success;
}

void Gamemode_Init()
{
	s_cvServerType = FindConVar("sm_servertype");
}

/** `sm_servertype`, "" while no plugin has made it. */
static void Gamemode_Type(char[] type, int maxlen)
{
	type[0] = '\0';
	if (s_cvServerType == null)
	{
		s_cvServerType = FindConVar("sm_servertype");
	}
	if (s_cvServerType != null)
	{
		s_cvServerType.GetString(type, maxlen);
	}
}

static bool Gamemode_TypeContains(const char[] needle)
{
	char type[64];
	Gamemode_Type(type, sizeof(type));
	return StrContains(type, needle) != -1;
}

/** The item respawns a player, and this mode puts who respawns on the other side (#3734). */
bool Gamemode_RespawnChangesSide(const char[] fn)
{
	char type[64];
	Gamemode_Type(type, sizeof(type));
	return Respawn_ChangesSide(type, fn);
}

/** The player is the VIP of a Mobster VIP map, and the item would end that (#3850). */
bool Gamemode_RespawnEndsVip(int client, const char[] fn)
{
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", model, sizeof(model));
	return Respawn_EndsVip(model, fn);
}

/** The player is the giant robot of Stop That Tank, and the item would end that (#3901). */
bool Gamemode_RespawnEndsGiant(int client, const char[] fn)
{
	char type[64];
	Gamemode_Type(type, sizeof(type));
	return Respawn_EndsGiant(type, GetEntProp(client, Prop_Send, "m_bIsMiniBoss") != 0, fn);
}

/** Bowling: the item would knock down pins, and they count for whoever bowls (#3900). */
bool Gamemode_BowlingStops(const char[] fn)
{
	char type[64];
	Gamemode_Type(type, sizeof(type));
	return Bowling_Stops(type, fn);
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

/** The VS Saxton Hale plugin runs: only then are its commands and its round state there. */
bool Gamemode_IsVSHPlugin()
{
	return (Gamemode_TypeContains("Deathrun") || Gamemode_TypeContains("VS Saxton Hale"))
		&& Gamemode_Native("VSH_IsSaxtonHaleModeEnabled") && VSH_IsSaxtonHaleModeEnabled();
}

/** Valve's own VS Saxton Hale: its maps bring the mode, no plugin runs (#3806). */
static bool Gamemode_IsOfficialVSH()
{
	char type[64];
	Gamemode_Type(type, sizeof(type));
	return BossMode_IsOfficialVSH(type);
}

bool Gamemode_IsVSH()
{
	return Gamemode_IsVSHPlugin() || Gamemode_IsOfficialVSH();
}

bool Gamemode_IsFF2()
{
	return Gamemode_TypeContains("Freak Fortress") && Gamemode_Native("FF2_IsFF2Enabled") && FF2_IsFF2Enabled();
}

bool Gamemode_IsSF2()
{
	return Gamemode_TypeContains("Slender Fortress") && TitanSlender_IsRunning();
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
 * plays as plain arena, whose rounds must allow consumables. Valve's own VS
 * Saxton Hale has no plugin, so its server type is enough.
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

/** Gun Game, Randomizer, Class Wars, TF2Ware or WarioWare: the mode gives every player a class (modeclass_pure.sp). */
bool Gamemode_PicksClass()
{
	char id[64], type[64], map[PLATFORM_MAX_PATH];
	if (!Gamemode_Native("TitanMode_GetId") || !TitanMode_GetId(id, sizeof(id)))
	{
		id[0] = '\0';
	}
	Gamemode_Type(type, sizeof(type));
	GetCurrentMap(map, sizeof(map));
	return ModeClass_Picks(id, type, map);
}

/** Class Wars: every few minutes, or by !cwvote, both teams get another class in the middle of a life. */
bool Gamemode_ChangesClassMidLife()
{
	return Gamemode_TypeContains("Class Wars");
}

/** The Hidden: the mode takes this class from the player again; `wanted` unknown asks for every class (modeclass_pure.sp). */
bool Gamemode_RefusesClass(int client, TFClassType wanted = TFClass_Unknown)
{
	char type[64];
	Gamemode_Type(type, sizeof(type));
	return ModeClass_Refuses(type, GetClientTeam(client), view_as<int>(wanted));
}

/** FF2 / VSH / Dodgeball: the reanimator limit and one-per-round rules apply. */
bool Gamemode_IsBossMode()
{
	return Gamemode_IsFF2() || Gamemode_IsVSH() || Gamemode_IsDodgeball();
}

/**
 * TF2 waits for players (mp_waitingforplayers_time): the round state already says
 * running, but the round starts over when the wait ends, with everybody respawned
 * and the map cleaned up. Not in MvM, whose setup can carry the flag too.
 */
static bool Gamemode_WaitsForPlayers()
{
	return GameRules_GetProp("m_bInWaitingForPlayers") != 0 && !Gamemode_PlayingMvM();
}

/** TF2's Arena: its rounds run in RoundState_Stalemate, as sudden death does elsewhere. */
bool Gamemode_IsArena()
{
	return GameRules_GetProp("m_nGameType") == 4 || FindEntityByClassname(-1, "tf_logic_arena") != -1; // 4: TF_GAMETYPE_ARENA
}

/** Prop Hunt, and Deathrun without the Saxton Hale plugin: Gamemode_IsRoundActive never says yes here (#4748). */
bool Gamemode_HasNoRounds()
{
	return !Gamemode_IsNormalMode() && !Gamemode_IsVSH() && !Gamemode_IsFF2() && !Gamemode_IsSF2();
}

/** Legacy g_bIsRoundActive(). */
bool Gamemode_IsRoundActive()
{
	if (Gamemode_IsFF2() && Gamemode_Native("FF2_GetRoundState") && FF2_GetRoundState() == 1)
	{
		return true;
	}
	if (Gamemode_IsVSHPlugin() && Gamemode_Native("VSH_GetRoundState") && VSH_GetRoundState() == 1)
	{
		return true;
	}
	if (Gamemode_IsSF2() && TitanSlender_RoundRuns(TitanSlender_Round()))
	{
		return true;
	}
	RoundState state = GameRules_GetRoundState();
	return (Gamemode_IsNormalMode() || Gamemode_IsOfficialVSH())
		&& (state == RoundState_RoundRunning || state == RoundState_Stalemate) && !Gamemode_WaitsForPlayers();
}
