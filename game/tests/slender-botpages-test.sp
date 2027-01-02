// Test plugin of slender-pages.sh: how many pages the bots may take while a person is in the round (titantf/titan#7068).
// The server has only bots, so the script builds Slender Fortress with one change: the bot in slender_test_person counts
// as a person. It only logs what Slender Fortress does; the script judges it.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>

public Plugin myinfo = { name = "Slender bot pages test" };

native int SF2_GetRoundState();
native bool SF2_IsClientEliminated(int client);
native void SF2_CollectAsPage(int page, int client);
native void SF2_RemoveBoss(int bossIndex);

#define ROUND_ACTIVE 3
#define MAX_BOSSES 64
#define PAGE_MODEL "models/items/ammopack_small.mdl"

ConVar g_Person;
int g_Step;
int g_Bot;
int g_Taken;
float g_At;

public void OnPluginStart()
{
	g_Person = CreateConVar("slender_test_person", "0", "The bot that counts as a person");
	// Before Slender Fortress reads the map for the new round.
	HookEvent("teamplay_round_start", Event_Start, EventHookMode_Pre);
	CreateTimer(0.5, Look, _, TIMER_REPEAT);
}

public void OnMapStart()
{
	PrecacheModel(PAGE_MODEL);
}

public void OnConfigsExecuted()
{
	Set("nb_player_stop", 1);
	Set("sf2_maxplayers", 3);
	LogMessage("Slender pages test: ready");
}

void Set(const char[] name, int value)
{
	ConVar cvar = FindConVar(name);
	if (cvar != null) cvar.SetInt(value);
	else LogMessage("Slender pages test: no setting %s", name);
}

// The map gets eight pages and no escape, as a Slender map names them.
Action Event_Start(Event event, const char[] name, bool dontBroadcast)
{
	int entity = CreateEntityByName("info_target");
	DispatchKeyValue(entity, "targetname", "sf2_maxpages_8");
	DispatchSpawn(entity);
	int area = -1;
	while ((area = FindEntityByClassname(area, "trigger_capture_area")) != -1) AcceptEntityInput(area, "Disable");
	return Plugin_Continue;
}

public void SF2_OnClientCollectPage(int page, int client)
{
	g_Taken++;
}

/** Tries this many pages and tells how many of them counted. */
int Take(int client, int pages)
{
	g_Taken = 0;
	float at[3];
	GetClientAbsOrigin(client, at);
	for (int i = 0; i < pages; i++)
	{
		int page = CreateEntityByName("prop_dynamic_override");
		DispatchKeyValue(page, "model", PAGE_MODEL);
		DispatchKeyValue(page, "solid", "0");
		DispatchSpawn(page);
		TeleportEntity(page, at, NULL_VECTOR, NULL_VECTOR);
		int before = g_Taken;
		SF2_CollectAsPage(page, client);
		if (g_Taken == before) RemoveEntity(page);
	}
	return g_Taken;
}

Action Look(Handle timer)
{
	// No boss ends the round.
	for (int i = 0; i < MAX_BOSSES; i++) SF2_RemoveBoss(i);
	if (SF2_GetRoundState() != ROUND_ACTIVE || GetGameTime() < g_At) return Plugin_Continue;
	if (g_Step == 0)
	{
		int person;
		g_Bot = 0;
		for (int client = 1; client <= MaxClients; client++)
		{
			if (!IsClientInGame(client) || !IsPlayerAlive(client) || SF2_IsClientEliminated(client)) continue;
			if (person == 0) person = client;
			else g_Bot = client;
		}
		if (g_Bot == 0) return Plugin_Continue;
		g_Person.IntValue = person;
		LogMessage("Slender pages test: cap: the bot tries 3 of 8 pages and gets %d", Take(g_Bot, 3));
		LogMessage("Slender pages test: cap: the person tries 5 and gets %d", Take(person, 5));
		LogMessage("Slender pages test: cap: the bot tries the last one and gets %d", Take(g_Bot, 1));
		ServerCommand("sm_sf2_setplaystate #%d 0", GetClientUserId(person));
		g_Step = 1;
		g_At = GetGameTime() + 3.0;
		return Plugin_Continue;
	}
	bool out = SF2_IsClientEliminated(g_Person.IntValue);
	LogMessage("Slender pages test: cap: the person is out: %d, the bot tries the last one and gets %d", out, Take(g_Bot, 1));
	LogMessage("Slender pages test: done");
	return Plugin_Stop;
}
