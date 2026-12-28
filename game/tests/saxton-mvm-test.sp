// Runs the Saxton Hale Egg of titan-consumables in a real MvM wave, for game/tests/saxton-mvm.sh (titantf/titan#288).
// Never on a live server. He is the plugin's own files; the slots, the shop and the chat are stand-ins that the test
// drives, and the player who uses the egg is a bot on RED.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <tf2attributes>
#undef REQUIRE_PLUGIN
#include <titan/legends>
#include <titan/robot-kind>
#include <titan/common/aot-side>
#include <titan/common/entity>
#include <titan/common/tf2>

#define SAXTON_FUNCTION "Item_SaxtonHaleEgg"
#define SPECTACLE_EVENT_LEN 80
#define SUMMON_FREE_SLOTS 2
#define TITAN_CHAT_NAME_BYTES 200

bool g_bAttrib = true;
int g_iRobot;             // userid of the robot he took
char g_sRobotIcon[64];
bool g_bKill;
bool g_bRuns;

int Spectacle_WaitLeft(int at, int wait) { return at + wait < 0 ? 1 : 0; } // the wait is not tested here
void Cons_PrintCooldown(int client, const char[] name, int left) { LogMessage("Saxton test: told %d: %s waits %d", client, name, left); }
void Cons_Particle(const float pos[3], const char[] name, float lifetime) { LogMessage("Saxton test: particle %s %.0f %.0f", name, pos[0], lifetime); }
bool Cons_HasRoom() { return true; }
float World_HealthMultiplierBonus() { return 0.0; }
bool Gamemode_PlayingMvM() { return GameRules_GetProp("m_bPlayingMannVsMachine") != 0; }
bool Summon_HasNative(const char[] nativeName) { return GetFeatureStatus(FeatureType_Native, nativeName) == FeatureStatus_Available; }
bool Summon_HasRoom(int client, int bots) { return client + bots < 0; }
int Summon_FreeSlots() { return 0; } // a full server: in MvM he needs no slot
void Summon_Refund(int userid, const char[] eventId, const char[] fn, const char[] item, const char[] why)
{
	LogMessage("Saxton test: refund to %d, %s %s %s: %s", userid, eventId, fn, item, why);
}
void TitanChat_StyledName(int client, char[] buffer, int maxlen) { GetClientName(client, buffer, maxlen); }
void Titan_PrintPlain(int client, const char[] format, any ...)
{
	char text[254];
	VFormat(text, sizeof(text), format, 3);
	LogMessage("Saxton test: told %d: %s", client, text);
}
void Titan_PrintPlainAll(const char[] format, any ...)
{
	char text[254];
	VFormat(text, sizeof(text), format, 2);
	LogMessage("Saxton test: told all: %s", text);
}
public Action World_OnBossDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype,
	int &weapon, float damageForce[3], float damagePosition[3], int damagecustom)
{
	return Plugin_Continue;
}

#include "titan-consumables/saxton.sp"
#include "titan-consumables/saxton_mvm.sp"

public Plugin myinfo = { name = "saxton mvm test", author = "Titan", description = "", version = "1", url = "https://titan.tf" };

public APLRes AskPluginLoad2(Handle self, bool late, char[] error, int length)
{
	Titan_MarkAotOptional(); // the test server has no Attack on Teufort
	return APLRes_Success;
}

public void OnPluginStart()
{
	Saxton_Init();
	RegServerCmd("sx_use", Command_Use);
	RegServerCmd("sx_state", Command_State);
	RegServerCmd("sx_kill", Command_Kill);
	RegServerCmd("sx_bots", Command_Bots);
	RegServerCmd("sx_wave", Command_Wave);
	RegServerCmd("sx_robots", Command_Robots);
	RegServerCmd("sx_end", Command_End);
	RegServerCmd("sx_mini", Command_Mini);
}

public void OnMapStart()
{
	Saxton_Precache();
	PrecacheScriptSound("Halloween.HeadlessBossSpawnRumble");
	CreateTimer(1.0, Timer_Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public void OnConfigsExecuted()
{
	LogMessage("Saxton test: ready.");
}

public void OnClientDisconnect(int client)
{
	Saxton_ResetClient(client);
}

int Red()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && TF2_GetClientTeam(client) == TFTeam_Red && IsPlayerAlive(client))
		{
			return client;
		}
	}
	LogMessage("Saxton test: nobody on RED");
	return 0;
}

/** Robots that the wave bar still counts, over all its icons. */
int WaveLeft()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource"), left = 0;
	for (int i = 0; resource != -1 && i < GetEntPropArraySize(resource, Prop_Send, "m_nMannVsMachineWaveClassCounts"); i++)
	{
		left += GetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveClassCounts", _, i);
	}
	return left;
}

/** sx_use: a RED bot uses the egg, as after a consume that went through. */
public Action Command_Use(int args)
{
	int client = Red();
	if (!client)
	{
		return Plugin_Handled;
	}
	int robot = SaxtonMvm_Pick(client);
	char icon[64];
	if (robot)
	{
		GetEntPropString(robot, Prop_Send, "m_iszClassIcon", icon, sizeof(icon));
	}
	bool usable = Saxton_CheckUsable(client);
	bool started = usable && Saxton_Start(client, "event");
	if (started) // a refused egg leaves the robot that sx_state looks at
	{
		g_iRobot = GetClientUserId(robot);
		strcopy(g_sRobotIcon, sizeof(g_sRobotIcon), icon);
	}
	LogMessage("Saxton test: use: robot %d, usable %d, started %d, icon %s.", robot != 0, usable, started, icon);
	return Plugin_Handled;
}

/** sx_state: the robot he took, as the game has it. */
public Action Command_State(int args)
{
	int robot = GetClientOfUserId(g_iRobot);
	if (robot == 0)
	{
		LogMessage("Saxton test: state: no robot, left %d.", WaveLeft());
		return Plugin_Handled;
	}
	char icon[64], model[PLATFORM_MAX_PATH];
	GetEntPropString(robot, Prop_Send, "m_iszClassIcon", icon, sizeof(icon));
	GetEntPropString(robot, Prop_Send, "m_iszCustomModel", model, sizeof(model));
	int masks = 0, entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable")) != -1)
	{
		masks += GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == robot && GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex") == SAXTON_MASK ? 1 : 0;
	}
	LogMessage("Saxton test: state: him %d, alive %d, team %d, heavy %d, health %d, guns %d, melee %d, held %d, masks %d, robot model %d, attribute %d, same icon %d, name %N, left %d.",
		SaxtonMvm_Is(robot), IsPlayerAlive(robot), GetClientTeam(robot), TF2_GetPlayerClass(robot) == TFClass_Heavy, GetClientHealth(robot),
		GetPlayerWeaponSlot(robot, 0) != -1 || GetPlayerWeaponSlot(robot, 1) != -1, GetPlayerWeaponSlot(robot, 2) != -1,
		GetEntPropEnt(robot, Prop_Send, "m_hActiveWeapon") == GetPlayerWeaponSlot(robot, 2), masks, model[0] != '\0',
		TF2Attrib_GetByDefIndex(robot, 26) != Address_Null, StrEqual(icon, g_sRobotIcon), robot, WaveLeft());
	return Plugin_Handled;
}

/** sx_kill: a player beats him. */
public Action Command_Kill(int args)
{
	int robot = GetClientOfUserId(g_iRobot), client = Red();
	if (robot && client)
	{
		float pos[3];
		GetClientAbsOrigin(robot, pos);
		bool shield = TF2_IsPlayerInCondition(robot, TFCond_UberchargedHidden);
		SDKHooks_TakeDamage(robot, client, client, 100000.0);
		LogMessage("Saxton test: kill: spawn shield %d, takes damage %d, alive after %d, health %d, at %.0f %.0f %.0f", shield,
			GetEntProp(robot, Prop_Data, "m_takedamage"), IsPlayerAlive(robot), GetClientHealth(robot), pos[0], pos[1], pos[2]);
	}
	return Plugin_Handled;
}

/** sx_robots 1: every robot in the field but him dies, so the wave ends after him; 0 stops that. */
public Action Command_Robots(int args)
{
	g_bKill = GetCmdArgInt(1) != 0;
	return Plugin_Handled;
}

/** sx_bots: two players for TF2, which counts no bot before a wave (as in mvm-invalid-test.sp). */
public Action Command_Bots(int args)
{
	CreateFakeClient("Test One");
	CreateFakeClient("Test Two");
	CreateTimer(3.0, Timer_BotsIn);
	return Plugin_Handled;
}

public Action Timer_BotsIn(Handle timer)
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		char name[MAX_NAME_LENGTH];
		if (!IsClientInGame(client) || !GetClientName(client, name, sizeof(name)) || StrContains(name, "Test ") != 0)
		{
			continue;
		}
		ChangeClientTeam(client, view_as<int>(TFTeam_Red));
		TF2_SetPlayerClass(client, TFClass_Heavy);
		TF2_RespawnPlayer(client);
		count++;
	}
	if (count == 2)
	{
		LogMessage("Saxton test: bots in");
	}
	return Plugin_Stop;
}

/** sx_wave: the next wave starts. */
public Action Command_Wave(int args)
{
	FindConVar("tf_mvm_min_players_to_start").IntValue = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && TF2_GetClientTeam(client) == TFTeam_Red)
		{
			FakeClientCommand(client, "tournament_player_readystate 1");
		}
	}
	GameRules_SetProp("m_bAwaitingReadyRestart", 0);
	GameRules_SetPropFloat("m_flRestartRoundTime", GetGameTime() + 1.0);
	return Plugin_Handled;
}

public Action Timer_Tick(Handle timer)
{
	bool runs = GameRules_GetRoundState() == RoundState_RoundRunning;
	if (runs != g_bRuns)
	{
		LogMessage(runs ? "Saxton test: wave runs" : "Saxton test: wave won");
	}
	g_bRuns = runs;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client))
		{
			continue;
		}
		if (TF2_GetClientTeam(client) == TFTeam_Red)
		{
			SetEntityFlags(client, GetEntityFlags(client) & ~FL_FAKECLIENT);
			SetEntProp(client, Prop_Data, "m_takedamage", 0);
		}
		else if (runs && g_bKill && IsPlayerAlive(client) && TF2_GetClientTeam(client) == TFTeam_Blue && !SaxtonMvm_Is(client)
			&& !TF2_IsPlayerInCondition(client, TFCond_UberchargedHidden))
		{
			ForcePlayerSuicide(client); // only in the field, so that a state sees each one alive
		}
	}
	return Plugin_Continue;
}

public Action Command_End(int args)
{
	Saxton_End("the test ended it");
	return Plugin_Handled;
}

/** sx_mini: a Legend Egg takes his robot. */
public Action Command_Mini(int args)
{
	int robot = GetClientOfUserId(g_iRobot);
	if (robot)
	{
		SetEntProp(robot, Prop_Send, "m_bIsMiniBoss", 1);
	}
	return Plugin_Handled;
}

/** The RED bots only stand there, so that the test decides who dies. */
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (TF2_GetClientTeam(client) != TFTeam_Red)
	{
		return Plugin_Continue;
	}
	buttons = 0;
	vel[0] = 0.0;
	vel[1] = 0.0;
	return Plugin_Changed;
}
