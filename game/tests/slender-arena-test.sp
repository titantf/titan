// Test plugin of slender-arena.sh: who is in the PvP arena when the waiting time ends (titantf/titan#3451). It gives the
// map an arena and keeps the bots in it until the first round starts. It only logs what Slender Fortress does; the script
// judges it.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>

public Plugin myinfo = { name = "Slender arena test" };

native int SF2_GetRoundState();
native bool SF2_IsClientEliminated(int client);
native bool SF2_IsClientInPvP(int client);
native void SF2_RemoveBoss(int bossIndex);

#define ROUND_WAITING 0
#define ROUND_ACTIVE 3
#define MAX_BOSSES 64

enum Step
{
	Step_Waiting, // everybody in the arena, until the first round
	Step_Round,   // who is still in PvP, without having been in an arena of this round
	Step_Kill,    // one of them types kill
	Step_Enter,   // the arena of this round lets somebody in
	Step_Leave,   // and out again
	Step_Done
}

Step g_Step;
int g_Arena = INVALID_ENT_REFERENCE;
int g_InArena; // at the last look before the round
int g_Bot;     // user id
bool g_Died;   // the bot, since it typed kill
float g_At;
float g_Center[3];
float g_Home[3];

public void OnPluginStart()
{
	HookEvent("teamplay_round_start", Event_Start);
	HookEvent("player_death", Event_Death);
	CreateTimer(0.5, Look, _, TIMER_REPEAT);
}

public void OnConfigsExecuted()
{
	ConVar stop = FindConVar("nb_player_stop");
	if (stop != null) stop.SetInt(1);
	LogMessage("Slender arena test: ready");
}

void Event_Start(Event event, const char[] name, bool dontBroadcast)
{
	int area = -1;
	while ((area = FindEntityByClassname(area, "trigger_capture_area")) != -1) AcceptEntityInput(area, "Disable");
}

void Event_Death(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetInt("userid") == g_Bot) g_Died = true;
}

/** An arena where the control point is. The game takes it away at each new round, as it does with the one of a map. */
bool MakeArena()
{
	if (EntRefToEntIndex(g_Arena) > 0) return true;
	int area = FindEntityByClassname(-1, "trigger_capture_area");
	if (area == -1) return false;
	char model[64];
	float at[3], mins[3], maxs[3];
	GetEntPropString(area, Prop_Data, "m_ModelName", model, sizeof(model));
	GetEntPropVector(area, Prop_Data, "m_vecAbsOrigin", at);
	GetEntPropVector(area, Prop_Send, "m_vecMins", mins);
	GetEntPropVector(area, Prop_Send, "m_vecMaxs", maxs);
	int arena = CreateEntityByName("sf2_trigger_pvp");
	if (arena == -1) return false;
	DispatchKeyValue(arena, "model", model);
	DispatchKeyValue(arena, "spawnflags", "1");
	DispatchKeyValueVector(arena, "origin", at);
	DispatchSpawn(arena);
	ActivateEntity(arena);
	for (int i = 0; i < 3; i++) g_Center[i] = at[i] + (mins[i] + maxs[i]) / 2.0;
	g_Arena = EntIndexToEntRef(arena);
	return true;
}

void ToArena(int client, int place)
{
	float to[3];
	to = g_Center;
	to[0] += (float(place % 4) - 1.5) * 40.0;
	TeleportEntity(client, to, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
}

/** Players who wait for the next round, in PvP or all of them. */
int Waiting(bool inPvP)
{
	int count;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsWaiting(client) && (!inPvP || SF2_IsClientInPvP(client))) count++;
	}
	return count;
}

bool IsWaiting(int client)
{
	return IsClientInGame(client) && IsPlayerAlive(client) && SF2_IsClientEliminated(client);
}

/** Somebody who waits, best somebody in PvP. 0 when there is none. */
int PickWaiting()
{
	int found;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsWaiting(client)) continue;
		if (SF2_IsClientInPvP(client)) return client;
		found = client;
	}
	return found;
}

Action Look(Handle timer)
{
	int state = SF2_GetRoundState();
	for (int i = 0; i < MAX_BOSSES; i++) SF2_RemoveBoss(i); // no boss ends the round
	float now = GetGameTime();
	if (g_Step != Step_Waiting && now < g_At) return Plugin_Continue;
	switch (g_Step)
	{
		case Step_Waiting:
		{
			if (state > ROUND_WAITING)
			{
				if (g_InArena == 0) return Plugin_Continue; // the script stops the test
				LogMessage("Slender arena test: before the round in the arena: %d", g_InArena);
				Next(Step_Round, 8.0); // longer than sf2_player_pvparena_leavetime
				return Plugin_Continue;
			}
			if (!MakeArena()) return Plugin_Continue;
			g_InArena = Waiting(true);
			for (int client = 1; client <= MaxClients; client++)
			{
				if (IsWaiting(client) && !SF2_IsClientInPvP(client)) ToArena(client, client);
			}
		}
		case Step_Round:
		{
			if (state != ROUND_ACTIVE || Waiting(false) == 0) return Plugin_Continue;
			LogMessage("Slender arena test: in the round %d wait, arena there: %d", Waiting(false), EntRefToEntIndex(g_Arena) > 0);
			LogMessage("Slender arena test: still in PvP: %d", Waiting(true));
			int client = PickWaiting();
			g_Bot = GetClientUserId(client);
			g_Died = false;
			FakeClientCommand(client, "kill");
			Next(Step_Kill, 1.0);
		}
		case Step_Kill:
		{
			int client = GetClientOfUserId(g_Bot);
			LogMessage("Slender arena test: kill works: %d", g_Died || (client > 0 && !IsPlayerAlive(client)));
			Next(Step_Enter, 0.0);
		}
		case Step_Enter:
		{
			int client = PickWaiting();
			if (client == 0 || !MakeArena()) return Plugin_Continue;
			g_Bot = GetClientUserId(client);
			GetClientAbsOrigin(client, g_Home);
			ToArena(client, client);
			Next(Step_Leave, 2.0);
		}
		case Step_Leave:
		{
			int client = GetClientOfUserId(g_Bot);
			if (client == 0) return Done("the bot is gone");
			LogMessage("Slender arena test: in the arena of the round, in PvP: %d", SF2_IsClientInPvP(client));
			TeleportEntity(client, g_Home, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
			Next(Step_Done, 8.0);
		}
		case Step_Done:
		{
			int client = GetClientOfUserId(g_Bot);
			if (client == 0) return Done("the bot is gone");
			LogMessage("Slender arena test: 8 seconds after leaving it, alive: %d, in PvP: %d", IsPlayerAlive(client), SF2_IsClientInPvP(client));
			return Done("the end");
		}
	}
	return Plugin_Continue;
}

Action Done(const char[] why)
{
	LogMessage("Slender arena test: done, %s", why);
	return Plugin_Stop;
}

void Next(Step step, float wait)
{
	g_Step = step;
	g_At = GetGameTime() + wait;
}
