// Test plugin of game/tests/mvm-invalid.sh (titantf/titan#1831): two bots on RED who stand in for players, next to the
// real titan-mvm. Never on a live server.
//
//   inv_bots              a Scout and a Soldier join RED
//   inv_wave              the next wave starts
//   inv_kill <0 | 1>      robots die as they come, so the wave is won
//   inv_type <command>    the Scout types a command, as a player does
//   inv_count             TF2 sets the Scout's cash from its own count, as at a rejoin: a full refund of the upgrades
//   inv_lose              the wave is lost
//
// Lines: "INV loaded", "INV bots in", "INV wave runs", "INV typed <command>", "INV cash <n>".
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>

int g_iScout;
int g_iSoldier;
bool g_bKill;
bool g_bRuns;

public Plugin myinfo =
{
	name = "Titan test: invalid runs",
	author = "Titan",
	description = "Plays waves with two bots",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	RegServerCmd("inv_bots", Command_Bots);
	RegServerCmd("inv_wave", Command_Wave);
	RegServerCmd("inv_kill", Command_Kill);
	RegServerCmd("inv_type", Command_Type);
	RegServerCmd("inv_count", Command_Count);
	RegServerCmd("inv_lose", Command_Lose);
}

public void OnMapStart()
{
	g_iScout = 0;
	g_iSoldier = 0;
	CreateTimer(1.0, Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	LogMessage("INV loaded");
}

Action Command_Bots(int args)
{
	g_iScout = CreateFakeClient("Test Scout");
	g_iSoldier = CreateFakeClient("Test Soldier");
	CreateTimer(3.0, Timer_Join, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

Action Timer_Join(Handle timer)
{
	Join(g_iScout, TFClass_Scout);
	Join(g_iSoldier, TFClass_Soldier);
	LogMessage("INV bots in");
	return Plugin_Stop;
}

void Join(int bot, TFClassType class)
{
	if (bot < 1)
	{
		return;
	}
	ChangeClientTeam(bot, 2);
	TF2_SetPlayerClass(bot, class);
	TF2_RespawnPlayer(bot);
}

Action Command_Wave(int args)
{
	if (!Here(g_iScout) || !Here(g_iSoldier))
	{
		LogMessage("INV a bot is not in the game");
		return Plugin_Handled;
	}
	FakeClientCommand(g_iScout, "tournament_player_readystate 1");
	FakeClientCommand(g_iSoldier, "tournament_player_readystate 1");
	FindConVar("tf_mvm_min_players_to_start").IntValue = 0;
	GameRules_SetProp("m_bAwaitingReadyRestart", 0);
	GameRules_SetPropFloat("m_flRestartRoundTime", GetGameTime() + 1.0);
	return Plugin_Handled;
}

Action Command_Kill(int args)
{
	char value[8];
	GetCmdArg(1, value, sizeof(value));
	g_bKill = StringToInt(value) != 0;
	return Plugin_Handled;
}

Action Command_Type(int args)
{
	char command[128];
	GetCmdArgString(command, sizeof(command));
	StripQuotes(command);
	FakeClientCommand(g_iScout, "%s", command);
	LogMessage("INV typed %s", command);
	return Plugin_Handled;
}

Action Command_Count(int args)
{
	if (!Here(g_iScout))
	{
		LogMessage("INV the Scout is not in the game");
		return Plugin_Handled;
	}
	SetVariantString("self.GrantOrRemoveAllUpgrades(true, true)");
	AcceptEntityInput(g_iScout, "RunScriptCode", g_iScout, g_iScout);
	LogMessage("INV cash %d", GetEntProp(g_iScout, Prop_Send, "m_nCurrency"));
	return Plugin_Handled;
}

Action Command_Lose(int args)
{
	int win = CreateEntityByName("game_round_win");
	DispatchKeyValue(win, "TeamNum", "3");
	DispatchKeyValue(win, "force_map_reset", "1");
	DispatchSpawn(win);
	AcceptEntityInput(win, "RoundWin");
	return Plugin_Handled;
}

bool Here(int bot)
{
	return bot > 0 && IsClientInGame(bot) && IsPlayerAlive(bot);
}

Action Tick(Handle timer)
{
	Keep(g_iScout);
	Keep(g_iSoldier);
	bool runs = Fighting();
	if (runs && !g_bRuns)
	{
		LogMessage("INV wave runs");
	}
	g_bRuns = runs;
	for (int client = 1; runs && g_bKill && client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientTeam(client) == 3 && IsPlayerAlive(client))
		{
			ForcePlayerSuicide(client);
		}
	}
	return Plugin_Continue;
}

/** TF2 counts no bot before a wave, so for TF2 these two are players. The robots cannot end the test. */
void Keep(int bot)
{
	if (bot < 1 || !IsClientInGame(bot))
	{
		return;
	}
	SetEntityFlags(bot, GetEntityFlags(bot) & ~FL_FAKECLIENT);
	SetEntProp(bot, Prop_Data, "m_takedamage", 0);
}

bool Fighting()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return GameRules_GetRoundState() == RoundState_RoundRunning && resource != -1
		&& !GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves");
}
