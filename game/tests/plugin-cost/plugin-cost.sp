#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>

// For game/tests/plugin-cost.sh: says every second who plays, starts the MvM wave with only bots on RED (as
// mvm-invalid-test.sp does), and puts a Slender Fortress boss that is in the round but not on the map near a player:
// bots collect no pages, which is what brings a boss out. In the MvM case the bomb goes back every 40 s: the robots go
// for it and fight, and the wave is never lost. After pc_rounds BLU wins each Slender Fortress round ROUND_SECONDS after it
// begins, so that one round start follows the other.

native bool SF2_IsRunning();
native int SF2_GetRoundState();
native bool SF2_IsClientEliminated(int client);
native int SF2_GetMaxBossCount();
native int SF2_BossIndexToBossID(int bossIndex);
native int SF2_BossIndexToEntIndex(int bossIndex);
native void SF2_SpawnBoss(int bossIndex, const float position[3]);

#define SF2_ACTIVE 3 // SF2RoundState_Active
#define ROUND_SECONDS 12

bool g_bWave;
bool g_bRounds;
int g_iActive;
int g_iWait;
int g_iDeaths;
int g_iBombTicks;

public Plugin myinfo = { name = "Titan test: cost of plugins", author = "Titan", description = "Counts players, starts the game", version = "1.0.0", url = "https://titan.tf" };

public APLRes AskPluginLoad2(Handle self, bool late, char[] error, int length)
{
	MarkNativeAsOptional("SF2_IsRunning");
	MarkNativeAsOptional("SF2_GetRoundState");
	MarkNativeAsOptional("SF2_IsClientEliminated");
	MarkNativeAsOptional("SF2_GetMaxBossCount");
	MarkNativeAsOptional("SF2_BossIndexToBossID");
	MarkNativeAsOptional("SF2_BossIndexToEntIndex");
	MarkNativeAsOptional("SF2_SpawnBoss");
	return APLRes_Success;
}

public void OnPluginStart()
{
	RegServerCmd("pc_wave", Command_Wave);
	RegServerCmd("pc_say", Command_Say);
	RegServerCmd("pc_rounds", Command_Rounds);
	HookEvent("player_death", Event_Death);
}

public void OnMapStart()
{
	char map[64];
	GetCurrentMap(map, sizeof(map));
	g_bWave = false;
	g_iWait = 10;
	CreateTimer(1.0, Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	PrintToServer("PC map up %s", map);
}

Action Command_Wave(int args)
{
	g_bWave = true;
	g_iWait = 0;
	return Plugin_Handled;
}

Action Command_Rounds(int args)
{
	g_bRounds = true;
	return Plugin_Handled;
}

// As ForceTeamWin of Slender Fortress does it.
void EndRound()
{
	int master = FindEntityByClassname(-1, "team_control_point_master");
	if (master == -1)
	{
		master = CreateEntityByName("team_control_point_master");
		DispatchSpawn(master);
		AcceptEntityInput(master, "Enable");
	}
	SetVariantInt(3);
	AcceptEntityInput(master, "SetWinner");
	PrintToServer("PC the round is ended");
}

Action Command_Say(int args)
{
	char text[64];
	GetCmdArgString(text, sizeof(text));
	PrintToServer("PC mark %s", text);
	return Plugin_Handled;
}

void Event_Death(Event event, const char[] name, bool dontBroadcast)
{
	g_iDeaths++;
}

void ReturnBomb()
{
	char pop[PLATFORM_MAX_PATH];
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (++g_iBombTicks % 40 != 0 || resource == -1)
	{
		return;
	}
	GetEntPropString(resource, Prop_Send, "m_iszMvMPopfileName", pop, sizeof(pop));
	if (StrContains(pop, "plugincost") == -1)
	{
		return;
	}
	int flag = -1;
	while ((flag = FindEntityByClassname(flag, "item_teamflag")) != -1)
	{
		AcceptEntityInput(flag, "ForceReset");
	}
}

bool WaveRuns()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return resource != -1 && GameRules_GetRoundState() == RoundState_RoundRunning
		&& !GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves");
}

void StartWave()
{
	if (--g_iWait >= 0)
	{
		return;
	}
	g_iWait = 8;
	FindConVar("tf_mvm_min_players_to_start").IntValue = 0;
	GameRules_SetProp("m_bAwaitingReadyRestart", 0);
	GameRules_SetPropFloat("m_flRestartRoundTime", GetGameTime() + 1.0);
	char pop[PLATFORM_MAX_PATH];
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource != -1)
	{
		GetEntPropString(resource, Prop_Send, "m_iszMvMPopfileName", pop, sizeof(pop));
	}
	PrintToServer("PC the wave is asked to start, mission '%s'", pop);
}

// How many bosses walk the map. One that is in the round and not on the map for ten seconds comes near a player.
int Bosses()
{
	int walking, waiting = -1;
	for (int i = 0, max = SF2_GetMaxBossCount(); i < max; i++)
	{
		if (SF2_BossIndexToBossID(i) == -1)
		{
			continue;
		}
		if (SF2_BossIndexToEntIndex(i) > MaxClients)
		{
			walking++;
		}
		else
		{
			waiting = i;
		}
	}
	if (walking || waiting == -1)
	{
		g_iWait = 10;
		return walking;
	}
	if (--g_iWait > 0)
	{
		return 0;
	}
	g_iWait = 10;
	int near = -1, seen;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && !SF2_IsClientEliminated(client) && GetRandomInt(0, seen++) == 0)
		{
			near = client;
		}
	}
	if (near != -1)
	{
		float where[3];
		GetClientAbsOrigin(near, where);
		where[0] += 150.0;
		SF2_SpawnBoss(waiting, where);
		PrintToServer("PC boss %d is put on the map", waiting);
	}
	return 0;
}

Action Tick(Handle timer)
{
	int teams[4], alive;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || IsClientSourceTV(client))
		{
			continue;
		}
		teams[GetClientTeam(client) & 3]++;
		if (IsPlayerAlive(client))
		{
			alive++;
		}
	}
	bool on;
	int bosses;
	if (GetFeatureStatus(FeatureType_Native, "SF2_SpawnBoss") == FeatureStatus_Available && SF2_IsRunning())
	{
		on = SF2_GetRoundState() == SF2_ACTIVE;
		bosses = on ? Bosses() : 0;
		g_iActive = on ? g_iActive + 1 : 0;
		if (g_bRounds && g_iActive >= ROUND_SECONDS)
		{
			g_iActive = 0;
			EndRound();
		}
	}
	else if (g_bWave)
	{
		on = WaveRuns();
		if (!on)
		{
			StartWave();
		}
		else
		{
			ReturnBomb();
		}
	}
	else
	{
		on = GameRules_GetRoundState() == RoundState_RoundRunning;
	}
	PrintToServer("PC state red=%d blu=%d other=%d alive=%d on=%d boss=%d max=%d deaths=%d", teams[2], teams[3], teams[0] + teams[1], alive, on, bosses, MaxClients, g_iDeaths);
	return Plugin_Continue;
}
