// Test plugin of game/tests/contract-pay.sh: the players, the enemies and the round around the real titan-missions.
// Never on a live server.
//
//   cpt_in                 Person 1 and 2 (RED), on PvP also Person 3 and six Dummies (BLU), come in and stay alive
//   cpt_ask                logs "CPT runs=<0 | 1> people=<alive> enemies=<alive>"
//   cpt_round <2 | 3>      RED or BLU wins the round now
//   cpt_stalemate          only the event of a stalemate; the round goes on
//   cpt_wave               MvM: the next wave starts
//   cpt_clean <0 | 1>      MvM: every robot dies within a second (1)
//   cpt_thin               MvM: every robot but one dies now
//
// Lines: "CPT map <map>" when a map is on, and "CPT event <name> team=<n>" for the ends of rounds and waves.
// The Persons and Dummies stand still, never shoot, and nobody hurts the Persons.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>

#define TEAM_RED 2
#define TEAM_BLU 3

bool g_bIn;
bool g_bClean;
bool g_bSetupCut;
int g_iKept;

public Plugin myinfo =
{
	name = "Titan test: team contracts pay once",
	author = "Titan",
	description = "Players, enemies and rounds for the team contract test",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	RegServerCmd("cpt_in", Command_In);
	RegServerCmd("cpt_ask", Command_Ask);
	RegServerCmd("cpt_round", Command_Round);
	RegServerCmd("cpt_stalemate", Command_Stalemate);
	RegServerCmd("cpt_wave", Command_Wave);
	RegServerCmd("cpt_clean", Command_Clean);
	RegServerCmd("cpt_thin", Command_Thin);
	HookEvent("teamplay_round_win", OnEnd);
	HookEvent("teamplay_round_stalemate", OnEnd);
	HookEvent("mvm_wave_complete", OnEnd);
	HookEvent("mvm_wave_failed", OnEnd);
	HookEvent("mvm_mission_complete", OnEnd);
}

public void OnMapStart()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	g_bIn = false;
	g_bClean = false;
	g_bSetupCut = false;
	CreateTimer(1.0, Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	LogMessage("CPT map %s", map);
}

void OnEnd(Event event, const char[] name, bool dontBroadcast)
{
	LogMessage("CPT event %s team=%d", name, event.GetInt("team", -1));
}

bool IsMvM()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

/** The team of a Person or Dummy by its name, 0 for anyone else. */
int TeamOf(int client)
{
	char name[16];
	GetClientName(client, name, sizeof(name));
	if (strncmp(name, "Dummy ", 6) == 0)
	{
		return TEAM_BLU;
	}
	if (strncmp(name, "Person ", 7) != 0)
	{
		return 0;
	}
	return name[7] == '3' ? TEAM_BLU : TEAM_RED;
}

bool IsPerson(int client)
{
	char name[16];
	GetClientName(client, name, sizeof(name));
	return strncmp(name, "Person ", 7) == 0;
}

void Bring(const char[] want)
{
	char name[16];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientConnected(client) && GetClientName(client, name, sizeof(name)) && StrEqual(name, want))
		{
			return;
		}
	}
	if (CreateFakeClient(want) == 0)
	{
		LogMessage("CPT %s did not come", want);
	}
}

Action Command_In(int args)
{
	Bring("Person 1");
	Bring("Person 2");
	if (!IsMvM())
	{
		Bring("Person 3");
		char name[16];
		for (int i = 1; i <= 6; i++)
		{
			FormatEx(name, sizeof(name), "Dummy %d", i);
			Bring(name);
		}
	}
	g_bIn = true;
	return Plugin_Handled;
}

bool Runs()
{
	if (GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		return false;
	}
	if (!IsMvM())
	{
		return GameRules_GetProp("m_bInSetup") == 0 && GameRules_GetProp("m_bInWaitingForPlayers") == 0;
	}
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return resource != -1 && !GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves");
}

Action Command_Ask(int args)
{
	int people = 0;
	int enemies = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		people += IsPerson(client) ? 1 : 0;
		enemies += !IsPerson(client) && GetClientTeam(client) == TEAM_BLU ? 1 : 0;
	}
	LogMessage("CPT runs=%d people=%d enemies=%d", Runs() ? 1 : 0, people, enemies);
	return Plugin_Handled;
}

Action Command_Round(int args)
{
	int win = CreateEntityByName("game_round_win");
	if (win == -1)
	{
		LogMessage("CPT no game_round_win");
		return Plugin_Handled;
	}
	DispatchKeyValue(win, "force_map_reset", "1");
	DispatchSpawn(win);
	SetVariantInt(GetCmdArgInt(1));
	AcceptEntityInput(win, "SetTeam");
	AcceptEntityInput(win, "RoundWin");
	RemoveEntity(win);
	return Plugin_Handled;
}

Action Command_Stalemate(int args)
{
	Event event = CreateEvent("teamplay_round_stalemate", true);
	if (event != null)
	{
		event.SetInt("reason", 1);
		event.Fire();
	}
	return Plugin_Handled;
}

Action Command_Wave(int args)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPerson(client))
		{
			FakeClientCommand(client, "tournament_player_readystate 1");
		}
	}
	FindConVar("tf_mvm_min_players_to_start").IntValue = 0;
	GameRules_SetProp("m_bAwaitingReadyRestart", 0);
	GameRules_SetPropFloat("m_flRestartRoundTime", GetGameTime() + 1.0);
	return Plugin_Handled;
}

Action Command_Clean(int args)
{
	g_bClean = GetCmdArgInt(1) != 0;
	return Plugin_Handled;
}

Action Command_Thin(int args)
{
	Thin(1);
	return Plugin_Handled;
}

/** Robots die by themselves, so nobody gets the kill, until `leave` are alive. */
void Thin(int leave)
{
	int alive = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && GetClientTeam(client) == TEAM_BLU && TeamOf(client) == 0 && ++alive > leave)
		{
			ForcePlayerSuicide(client);
		}
	}
}

Action Tick(Handle timer)
{
	bool mvm = IsMvM();
	if (mvm && g_bClean && Runs())
	{
		Thin(0);
	}
	if (!mvm)
	{
		KeepRound();
	}
	for (int client = 1; client <= MaxClients && g_bIn; client++)
	{
		int team = IsClientInGame(client) ? TeamOf(client) : 0;
		if (team == 0)
		{
			continue;
		}
		if (GetClientTeam(client) != team)
		{
			ChangeClientTeam(client, team);
			TF2_SetPlayerClass(client, TFClass_Soldier);
		}
		if (!IsPlayerAlive(client))
		{
			TF2_RespawnPlayer(client);
		}
		if (IsPerson(client))
		{
			SetEntProp(client, Prop_Data, "m_takedamage", 0);
			if (mvm)
			{
				SetEntityFlags(client, GetEntityFlags(client) & ~FL_FAKECLIENT); // TF2 counts no bot before a wave
			}
		}
	}
	return Plugin_Continue;
}

/** Only cpt_round ends a round: no point is taken and no clock runs out. A setup is cut short. */
void KeepRound()
{
	int area = -1;
	while ((area = FindEntityByClassname(area, "trigger_capture_area")) != -1)
	{
		AcceptEntityInput(area, "Disable");
	}
	bool setup = GameRules_GetProp("m_bInSetup") != 0;
	bool cut = setup && !g_bSetupCut;
	g_bSetupCut = setup;
	if (!cut && (setup || ++g_iKept % 20 != 0))
	{
		return;
	}
	int clock = -1;
	while ((clock = FindEntityByClassname(clock, "team_round_timer")) != -1)
	{
		SetVariantInt(cut ? 3 : 170);
		AcceptEntityInput(clock, "SetTime");
	}
}
