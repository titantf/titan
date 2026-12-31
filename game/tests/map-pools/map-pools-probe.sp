// A test-only plugin for game/tests/map-pools/map-pools.sh (titantf/titan#6320). It is never on a live server. It fills a
// map with bots, ends a round and prints what happens. Every line it prints starts with "MPP ".
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <tf2_stocks>

#define STILL 0.100 // two frames are 15 ms apart; a wait this long is a hitch that players feel

int g_iWant;          // players that the map must have
int g_iFrames;        // since mpp_measure
int g_iStill;
float g_flFrom;
float g_flLast;
float g_flLongest;
int g_iEnding;          // seconds that mpp_end still waits for the round
float g_flChange;     // when the change to this map was asked for

public Plugin myinfo = { name = "map-pools-probe", author = "Titan", description = "Reports what a map of the vote does", version = "1.0", url = "https://titan.tf" };

public void OnPluginStart()
{
	RegServerCmd("mpp_change", Command_Change);
	RegServerCmd("mpp_fill", Command_Fill);
	RegServerCmd("mpp_measure", Command_Measure);
	RegServerCmd("mpp_say", Command_Say);
	RegServerCmd("mpp_end", Command_End);
	RegServerCmd("mpp_note", Command_Note);
	HookEvent("teamplay_round_start", Event_Start, EventHookMode_PostNoCopy);
	HookEvent("arena_round_start", Event_Arena, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_win", Event_Win);
	HookEvent("arena_win_panel", Event_ArenaWin);
	HookEvent("teamplay_round_stalemate", Event_Stalemate, EventHookMode_PostNoCopy);
}

public void OnMapStart()
{
	g_iWant = 0;
	CreateTimer(1.0, Timer_Fill, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public void OnMapEnd()
{
	PrintToServer("MPP END");
}

public void OnConfigsExecuted()
{
	char map[PLATFORM_MAX_PATH], display[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	GetMapDisplayName(map, display, sizeof(display));
	PrintToServer("MPP MAP %s DISPLAY %s after %.1f s", map, display, g_flChange > 0.0 ? GetEngineTime() - g_flChange : 0.0);
}

void Event_Start(Event event, const char[] name, bool dontBroadcast)
{
	PrintToServer("MPP ROUND start");
}

void Event_Arena(Event event, const char[] name, bool dontBroadcast)
{
	PrintToServer("MPP ROUND arena");
}

void Event_Win(Event event, const char[] name, bool dontBroadcast)
{
	PrintToServer("MPP WIN team %d reason %d", event.GetInt("team"), event.GetInt("winreason"));
}

void Event_ArenaWin(Event event, const char[] name, bool dontBroadcast)
{
	PrintToServer("MPP WIN panel team %d reason %d", event.GetInt("winning_team"), event.GetInt("winreason"));
}

void Event_Stalemate(Event event, const char[] name, bool dontBroadcast)
{
	PrintToServer("MPP WIN stalemate");
}

Action Command_Change(int args)
{
	g_flChange = GetEngineTime();
	return Plugin_Handled;
}

Action Command_Note(int args)
{
	char text[64];
	GetCmdArgString(text, sizeof(text));
	PrintToServer("MPP NOTE %s", text);
	return Plugin_Handled;
}

Action Command_Fill(int args)
{
	g_iWant = GetCmdArgInt(1);
	return Plugin_Handled;
}

// On a map without a navigation mesh the game adds no bots of its own: these stand still. One without a team or a class
// gets one, the rest is up to the mode.
Action Timer_Fill(Handle timer)
{
	int count, teams[4];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsFakeClient(client) || IsClientSourceTV(client))
		{
			continue;
		}
		count++;
		if (g_iWant && GetClientTeam(client) < 2)
		{
			ChangeClientTeam(client, teams[3] < teams[2] ? 3 : 2);
		}
		int team = GetClientTeam(client);
		if (g_iWant && team > 1 && TF2_GetPlayerClass(client) == TFClass_Unknown)
		{
			TF2_SetPlayerClass(client, TFClass_Soldier);
			TF2_RespawnPlayer(client);
		}
		if (team >= 0 && team < 4)
		{
			teams[team]++;
		}
	}
	for (; count < g_iWant; count++)
	{
		char name[16];
		FormatEx(name, sizeof(name), "Stand%d", count + 1);
		CreateFakeClient(name);
	}
	return Plugin_Continue;
}

Action Command_Measure(int args)
{
	g_iFrames = g_iStill = 0;
	g_flLongest = 0.0;
	g_flFrom = g_flLast = GetEngineTime();
	return Plugin_Handled;
}

public void OnGameFrame()
{
	if (g_flFrom == 0.0)
	{
		return;
	}
	float now = GetEngineTime();
	float still = now - g_flLast;
	g_flLast = now;
	g_iFrames++;
	g_iStill += still >= STILL ? 1 : 0;
	g_flLongest = still > g_flLongest ? still : g_flLongest;
}

bool IsArena()
{
	return FindEntityByClassname(-1, "tf_logic_arena") != -1;
}

Action Command_Say(int args)
{
	char tag[16], file[PLATFORM_MAX_PATH], list[900];
	GetCmdArg(1, tag, sizeof(tag));
	int players[4], alive[4];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientTeam(client) >= 0 && GetClientTeam(client) < 4)
		{
			players[GetClientTeam(client)]++;
			alive[GetClientTeam(client)] += IsPlayerAlive(client) ? 1 : 0;
		}
	}
	Handle all = GetPluginIterator();
	while (MorePlugins(all))
	{
		Handle plugin = ReadPlugin(all);
		GetPluginFilename(plugin, file, sizeof(file));
		if (ReplaceString(file, sizeof(file), "disabled/", ""))
		{
			ReplaceString(file, sizeof(file), ".smx", "");
			Format(list, sizeof(list), "%s %s%s", list, GetPluginStatus(plugin) == Plugin_Running ? "" : "!", file);
		}
	}
	delete all;
	float seconds = GetEngineTime() - g_flFrom;
	PrintToServer("MPP SAY %s state %d waiting %d arena %d red %d/%d blue %d/%d none %d edicts %d fps %.0f longest %.0f ms still %d", tag,
		view_as<int>(GameRules_GetRoundState()), GameRules_GetProp("m_bInWaitingForPlayers"), IsArena(), alive[2], players[2], alive[3], players[3],
		players[0] + players[1], GetEntityCount(), seconds > 0.0 ? g_iFrames / seconds : 0.0, g_flLongest * 1000.0, g_iStill);
	PrintToServer("MPP PLUGINS%s", list);
	return Plugin_Handled;
}

// The round has to run first: in arena rules nobody can die for good before the gates open.
Action Command_End(int args)
{
	g_iEnding = 40;
	CreateTimer(1.0, Timer_End, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

// Arena rules: the mode must see that a team is dead. Other rules: the round is won for BLU, as the last capture does it.
Action Timer_End(Handle timer)
{
	RoundState state = GameRules_GetRoundState();
	bool arena = IsArena();
	g_iEnding--;
	if (g_iEnding > 0 && state != (arena ? RoundState_Stalemate : RoundState_RoundRunning))
	{
		return Plugin_Continue;
	}
	if (arena)
	{
		for (int client = 1; client <= MaxClients; client++)
		{
			if (IsClientInGame(client) && IsPlayerAlive(client) && GetClientTeam(client) == 2)
			{
				ForcePlayerSuicide(client);
			}
		}
	}
	else
	{
		int win = CreateEntityByName("game_round_win");
		DispatchKeyValue(win, "TeamNum", "3");
		DispatchKeyValue(win, "force_map_reset", "1");
		DispatchSpawn(win);
		SetVariantInt(3);
		AcceptEntityInput(win, "SetTeam");
		AcceptEntityInput(win, "RoundWin");
	}
	PrintToServer("MPP ENDING %s in state %d", arena ? "red" : "win", view_as<int>(state));
	return Plugin_Stop;
}
