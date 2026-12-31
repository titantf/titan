// Test plugin of game/tests/law.sh: players, rounds and waves around the real titan-law and titan-api, and a book of
// every objective event and notice the game sends. Never on a live server.
//
//   lt_in                    PvP: Person 1, 2 (RED), 3 (BLU), 4 (spectator) and two Dummies (BLU); MvM: Person 1, 2, 4
//   lt_ask                   logs "LT runs=<0 | 1> people=<Persons on a team and alive> enemies=<alive>"
//   lt_team <person> <team>  moves a Person: 1 = spectators, 2 = RED, 3 = BLU
//   lt_round <2 | 3>         RED or BLU wins the round (in MvM 3 = the wave is lost)
//   lt_wave                  MvM: the next wave starts
//   lt_clean <0 | 1>         MvM: every robot dies within a second (1)
//   lt_fire <event>          only the event, as titan-mvm does for a won Machine Attacks episode
//   lt_kill <person>         they kill Dummy 1; 0: Dummy 2 kills themself
//   lt_assist                Dummy 2, a bot, kills Dummy 1 with the help of Person 1 (only the event)
//   lt_building              Dummy 2, a bot, destroys a building of Dummy 1 with the help of Person 1 (only the event)
//   lt_stab <health>         Person 1 stabs Dummy 1, who has that health, in the back, and a boss mode makes it 500 damage;
//                            logs "LT stab <health lost>"
//   lt_infect                Zombie Mod: Person 2 hurts Dummy 1, then Person 1 infects them: RED now, and nobody died
//   lt_points <person> <counter> <points>
//   lt_leave <person> <counter> <points>   the points, and they leave in the same tick
//   lt_flush                 every waiting point goes out now
//
// Lines: "LT map <map>", "LT event <name>", "LT law <person> <code> <points> <kept>" (kept 1: titan-api took the points as
// counter law:<code>), "LT notice <person> <kind> <id or level>" and, for an infection, "LT rule <person> <code> <0 | 1>":
// does a rule on RED against BLU count it.
// Persons and Dummies stand still and never shoot, and nobody hurts the Persons.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/law>

#define TEAM_SPECTATOR 1
#define TEAM_RED 2
#define TEAM_BLU 3
#define PERSONS 4

bool g_bIn;
bool g_bClean;
bool g_bSetupCut;
int g_iKept;
int g_iTeam[PERSONS + 1];
bool g_bInfects;
GlobalForward g_hInfected;
LawCompiledFilter g_Rule; // RED against BLU: a zombie against a human

#include "law-test-hits.inc"

public Plugin myinfo =
{
	name = "Titan test: objectives count once",
	author = "Titan",
	description = "Players, rounds and waves for the objective test",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	RegServerCmd("lt_in", Command_In);
	RegServerCmd("lt_ask", Command_Ask);
	RegServerCmd("lt_team", Command_Team);
	RegServerCmd("lt_round", Command_Round);
	RegServerCmd("lt_wave", Command_Wave);
	RegServerCmd("lt_clean", Command_Clean);
	RegServerCmd("lt_fire", Command_Fire);
	RegServerCmd("lt_kill", Command_Kill);
	RegServerCmd("lt_assist", Command_Assist);
	RegServerCmd("lt_building", Command_Building);
	RegServerCmd("lt_stab", Command_Stab);
	RegServerCmd("lt_infect", Command_Infect);
	RegServerCmd("lt_points", Command_Points);
	RegServerCmd("lt_leave", Command_Leave);
	RegServerCmd("lt_flush", Command_Flush);
	HookEvent("teamplay_round_start", OnGameEvent);
	HookEvent("teamplay_round_win", OnGameEvent);
	HookEvent("mvm_begin_wave", OnGameEvent);
	HookEvent("mvm_wave_complete", OnGameEvent);
	HookEvent("mvm_wave_failed", OnGameEvent);
	HookEvent("mvm_mission_complete", OnGameEvent);
	g_hInfected = new GlobalForward("ZM_OnInfected", ET_Ignore, Param_Cell, Param_Cell); // as zombiemod.smx has it
	JSONObject rule = JSONObject.FromString("{\"v\":1,\"self\":{\"teams\":[\"red\"]},\"target\":{\"teams\":[\"blue\"],\"sameTeam\":false,\"self\":false}}");
	if (!Law_CompileFilter(rule, g_Rule))
	{
		LogMessage("LT the rule can't be read");
	}
	delete rule;
}

public void OnMapStart()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	g_bIn = false;
	g_bClean = false;
	g_bSetupCut = false;
	CreateTimer(1.0, Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	LogMessage("LT map %s", map);
}

void OnGameEvent(Event event, const char[] name, bool dontBroadcast)
{
	LogMessage("LT event %s", name);
}

/** Every objective event: written down, and its points go the way of a contract's points. */
public void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	int person = PersonOf(client);
	if (person == 0 || strncmp(code, "internal_", 9) == 0)
	{
		return;
	}
	char key[64];
	FormatEx(key, sizeof(key), "law:%s", code);
	LogMessage("LT law %d %s %d %d", person, code, amount, AddPoints(client, key, amount) ? 1 : 0);
	if (g_bInfects)
	{
		LogMessage("LT rule %d %s %d", person, code, Law_CompiledMatches(g_Rule, client, client2, extra) ? 1 : 0);
	}
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	char about[64];
	if (data != null && data.HasKey("playerQuestId"))
	{
		data.GetString("playerQuestId", about, sizeof(about));
	}
	else if (data != null && data.HasKey("level"))
	{
		IntToString(data.GetInt("level"), about, sizeof(about));
	}
	LogMessage("LT notice %d %s %s", client > 0 ? PersonOf(client) : 0, kind, about);
}

bool AddPoints(int client, const char[] key, int points)
{
	int before = TitanAPI_GetPendingCounter(client, key);
	TitanAPI_AddCounter(client, key, points);
	return TitanAPI_GetPendingCounter(client, key) == before + points;
}

bool IsMvM()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

/** 1 to 4 for "Person <n>", 0 for anyone else. */
int PersonOf(int client)
{
	char name[16];
	if (!IsClientConnected(client) || !GetClientName(client, name, sizeof(name)) || strncmp(name, "Person ", 7) != 0)
	{
		return 0;
	}
	int person = name[7] - '0';
	return person >= 1 && person <= PERSONS ? person : 0;
}

bool IsDummy(int client)
{
	char name[16];
	return GetClientName(client, name, sizeof(name)) && strncmp(name, "Dummy ", 6) == 0;
}

int Find(const char[] want)
{
	char name[16];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientName(client, name, sizeof(name)) && StrEqual(name, want))
		{
			return client;
		}
	}
	return 0;
}

/** The Person of the command's first argument, 0 (and a line) when they are not here. */
int ArgPerson()
{
	char name[16];
	FormatEx(name, sizeof(name), "Person %d", GetCmdArgInt(1));
	int client = Find(name);
	if (client == 0)
	{
		LogMessage("LT %s is not here", name);
	}
	return client;
}

void Bring(const char[] want)
{
	if (Find(want) == 0 && CreateFakeClient(want) == 0)
	{
		LogMessage("LT %s did not come", want);
	}
}

Action Command_In(int args)
{
	g_iTeam[1] = TEAM_RED;
	g_iTeam[2] = TEAM_RED;
	g_iTeam[3] = TEAM_BLU;
	g_iTeam[4] = TEAM_SPECTATOR;
	Bring("Person 1");
	Bring("Person 2");
	Bring("Person 4");
	if (!IsMvM())
	{
		Bring("Person 3");
		Bring("Dummy 1");
		Bring("Dummy 2");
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
		if (PersonOf(client) != 0)
		{
			people++;
		}
		else if (GetClientTeam(client) == TEAM_BLU)
		{
			enemies++;
		}
	}
	LogMessage("LT runs=%d people=%d enemies=%d", Runs() ? 1 : 0, people, enemies);
	return Plugin_Handled;
}

Action Command_Team(int args)
{
	int client = ArgPerson();
	if (client != 0)
	{
		g_iTeam[PersonOf(client)] = GetCmdArgInt(2);
		KeepTeam(client, GetCmdArgInt(2));
	}
	return Plugin_Handled;
}

Action Command_Round(int args)
{
	int win = CreateEntityByName("game_round_win");
	if (win == -1)
	{
		LogMessage("LT no game_round_win");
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

Action Command_Wave(int args)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && PersonOf(client) != 0 && GetClientTeam(client) == TEAM_RED)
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

Action Command_Fire(int args)
{
	char name[64];
	GetCmdArg(1, name, sizeof(name));
	Event event = CreateEvent(name, true);
	if (event == null)
	{
		LogMessage("LT no event %s", name);
		return Plugin_Handled;
	}
	if (StrEqual(name, "mvm_begin_wave"))
	{
		event.SetInt("wave_index", 1);
		event.SetInt("max_waves", 2);
	}
	event.Fire(true);
	return Plugin_Handled;
}

Action Command_Kill(int args)
{
	bool self = GetCmdArgInt(1) == 0;
	int victim = Find(self ? "Dummy 2" : "Dummy 1");
	int attacker = self ? victim : ArgPerson();
	if (victim == 0 || attacker == 0 || !IsPlayerAlive(victim))
	{
		LogMessage("LT nobody to kill");
	}
	else if (self)
	{
		ForcePlayerSuicide(victim);
	}
	else
	{
		SDKHooks_TakeDamage(victim, attacker, attacker, 2000.0, DMG_BULLET);
	}
	return Plugin_Handled;
}

Action Command_Assist(int args)
{
	int victim = Find("Dummy 1");
	int attacker = Find("Dummy 2");
	int helper = Find("Person 1");
	Event event = CreateEvent("player_death", true);
	if (victim == 0 || attacker == 0 || helper == 0 || event == null)
	{
		LogMessage("LT nobody to help");
		return Plugin_Handled;
	}
	event.SetInt("userid", GetClientUserId(victim));
	event.SetInt("attacker", GetClientUserId(attacker));
	event.SetInt("assister", GetClientUserId(helper));
	event.Fire(true);
	return Plugin_Handled;
}

Action Command_Infect(int args)
{
	int victim = Find("Dummy 1");
	int zombie = Find("Person 1");
	int helper = Find("Person 2");
	if (victim == 0 || zombie == 0 || helper == 0 || !IsPlayerAlive(victim))
	{
		LogMessage("LT nobody to infect");
		return Plugin_Handled;
	}
	SDKHooks_TakeDamage(victim, helper, helper, 10.0, DMG_BULLET, _, _, _, false); // with the hooks, as a real hit
	SetEntProp(victim, Prop_Send, "m_iTeamNum", TEAM_RED);
	g_bInfects = true;
	Call_StartForward(g_hInfected);
	Call_PushCell(victim);
	Call_PushCell(zombie);
	Call_Finish();
	g_bInfects = false;
	SetEntProp(victim, Prop_Send, "m_iTeamNum", TEAM_BLU);
	return Plugin_Handled;
}

Action Command_Points(int args)
{
	int client = ArgPerson();
	char key[64];
	GetCmdArg(2, key, sizeof(key));
	if (client != 0 && !AddPoints(client, key, GetCmdArgInt(3)))
	{
		LogMessage("LT titan-api did not take %s", key);
	}
	return Plugin_Handled;
}

Action Command_Leave(int args)
{
	Command_Points(args);
	int client = ArgPerson();
	if (client != 0)
	{
		KickClient(client, "the test is over for you");
	}
	return Plugin_Handled;
}

Action Command_Flush(int args)
{
	TitanAPI_FlushCounters(0, true);
	return Plugin_Handled;
}

void KeepTeam(int client, int team)
{
	if (GetClientTeam(client) == team)
	{
		return;
	}
	ChangeClientTeam(client, team);
	if (team > TEAM_SPECTATOR)
	{
		TF2_SetPlayerClass(client, TFClass_Soldier);
	}
}

Action Tick(Handle timer)
{
	bool mvm = IsMvM();
	if (!mvm)
	{
		KeepRound();
	}
	bool runs = Runs();
	for (int client = 1; client <= MaxClients && g_bIn; client++)
	{
		if (!IsClientInGame(client))
		{
			continue;
		}
		int person = PersonOf(client);
		if (person == 0 && !IsDummy(client))
		{
			if (mvm && g_bClean && runs && IsPlayerAlive(client) && GetClientTeam(client) == TEAM_BLU)
			{
				ForcePlayerSuicide(client); // a robot: nobody gets the kill
			}
			continue;
		}
		int team = person == 0 ? TEAM_BLU : g_iTeam[person];
		KeepTeam(client, team);
		if (team > TEAM_SPECTATOR && !IsPlayerAlive(client))
		{
			TF2_RespawnPlayer(client);
		}
		if (person != 0)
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

/** Only lt_round ends a round: no point is taken and no clock runs out. A setup is cut short. */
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
