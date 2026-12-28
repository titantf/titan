// Test plugin of game/tests/nav-mesh/boss-round.sh (titantf/titan#3707): on a VS Saxton Hale map, do a bot boss and a
// lone bot player find each other? Never on a live server.
//
// The boss is the BLU bot, the lone player the RED one, both with vshbots_move as on the live server. Nobody dies: only the
// way to each other counts. It logs "BR ok: ..." or "BR FAILED: ..." once.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>

#define MEET 400.0
#define ROUND_TIME 120.0
#define START_WAIT 150.0
#define HEALTH 20000

bool g_bDone;
bool g_bRound;
float g_flSince;
float g_flNearest;
float g_flNextLook;

public void OnPluginStart()
{
	HookEvent("arena_round_start", Event_Round);
}

public void OnMapStart()
{
	g_bDone = false;
	g_bRound = false;
	g_flSince = GetGameTime();
	CreateTimer(5.0, Timer_Bots, _, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(0.2, Timer_Step, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

Action Timer_Bots(Handle timer)
{
	ServerCommand("tf_bot_add 1 soldier red noquota \"Lone player\"");
	ServerCommand("tf_bot_add 1 demoman blue noquota \"Boss\"");
	return Plugin_Stop;
}

void Event_Round(Event event, const char[] name, bool dontBroadcast)
{
	if (g_bRound)
	{
		return;
	}
	g_bRound = true;
	g_flSince = GetGameTime();
	g_flNearest = -1.0;
	g_flNextLook = 0.0;
}

int Alive(int team)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && GetClientTeam(client) == team)
		{
			return client;
		}
	}
	return 0;
}

Action Timer_Step(Handle timer)
{
	if (g_bDone)
	{
		return Plugin_Stop;
	}
	float waited = GetGameTime() - g_flSince;
	if (!g_bRound)
	{
		if (waited > START_WAIT)
		{
			LogMessage("BR FAILED: no round starts");
			g_bDone = true;
		}
		return Plugin_Continue;
	}
	int player = Alive(2), boss = Alive(3);
	if (player != 0 && boss != 0)
	{
		SetEntityHealth(player, HEALTH);
		SetEntityHealth(boss, HEALTH);
		float a[3], b[3];
		GetClientAbsOrigin(player, a);
		GetClientAbsOrigin(boss, b);
		float distance = GetVectorDistance(a, b);
		if (g_flNearest < 0.0 || distance < g_flNearest)
		{
			g_flNearest = distance;
		}
		if (waited >= g_flNextLook)
		{
			g_flNextLook = waited + 5.0;
			LogMessage("BR look: %.0f s, player %.0f %.0f %.0f, boss %.0f %.0f %.0f, %.0f apart", waited, a[0], a[1], a[2], b[0], b[1], b[2], distance);
		}
		if (distance < MEET)
		{
			LogMessage("BR ok: the boss and the lone player meet after %.0f seconds", waited);
			g_bDone = true;
			return Plugin_Continue;
		}
	}
	if (waited > ROUND_TIME)
	{
		LogMessage("BR FAILED: the boss and the lone player do not meet, nearest %.0f", g_flNearest);
		g_bDone = true;
	}
	return Plugin_Continue;
}
