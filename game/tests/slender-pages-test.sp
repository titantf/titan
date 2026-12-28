// Test plugin of slender-pages.sh: the last page with Escape Tickets (titantf/titan#3384), and an admin who takes the last
// player out of the round (#3385). It only logs what Slender Fortress does; the script judges it.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>

public Plugin myinfo = { name = "Slender pages test" };

native int SF2_GetRoundState();
native bool SF2_IsClientEliminated(int client);
native bool SF2_DidClientEscape(int client);
native void SF2_CollectAsPage(int page, int client);
native void SF2_RemoveBoss(int bossIndex);

#define ROUND_ACTIVE 3
#define MAX_BOSSES 64
#define ESCAPE_TICKETS 20 // SPECIALROUND_ESCAPETICKETS of sf2.inc
#define INSANE 3          // the difficulty that Escape Tickets sets when it starts
#define PAGE_MODEL "models/items/ammopack_small.mdl"

enum Step
{
	Step_Tickets,      // a round with Escape Tickets, until the last page is taken
	Step_TicketsAfter,
	Step_Plain,        // a round without a special round, until the last page is taken
	Step_PlainEscape,
	Step_PlainOut,
	Step_Done
}

Step g_Step;
int g_Player;
float g_At;

public void OnPluginStart()
{
	// Before Slender Fortress reads the map for the new round.
	HookEvent("teamplay_round_start", Event_Start, EventHookMode_Pre);
	HookEvent("teamplay_round_win", Event_Win);
	CreateTimer(0.5, Look, _, TIMER_REPEAT);
}

public void OnMapStart()
{
	PrecacheModel(PAGE_MODEL);
}

public void OnConfigsExecuted()
{
	Set("nb_player_stop", 1);
	LogMessage("Slender pages test: ready");
}

void Set(const char[] name, int value)
{
	ConVar cvar = FindConVar(name);
	if (cvar != null) cvar.SetInt(value);
	else LogMessage("Slender pages test: no setting %s", name);
}

// The map gets one page and an escape, as a Slender map has them.
Action Event_Start(Event event, const char[] name, bool dontBroadcast)
{
	Target("sf2_maxpages_1");
	Target("sf2_logic_escape");
	Set("sf2_specialround_forceenable", g_Step == Step_Tickets ? 1 : 0);
	Set("sf2_specialround_forcetype", g_Step == Step_Tickets ? ESCAPE_TICKETS : -1);
	g_At = 0.0;
	int area = -1;
	while ((area = FindEntityByClassname(area, "trigger_capture_area")) != -1) AcceptEntityInput(area, "Disable");
	return Plugin_Continue;
}

void Target(const char[] name)
{
	int entity = CreateEntityByName("info_target");
	DispatchKeyValue(entity, "targetname", name);
	DispatchSpawn(entity);
}

void Event_Win(Event event, const char[] name, bool dontBroadcast)
{
	Say("team %d wins", event.GetInt("team"));
}

public void SF2_OnRoundStateChange(int before, int after)
{
	Say("round from %d to %d", before, after);
}

// A line in the log, with the round it is about.
void Say(const char[] format, any ...)
{
	char line[192];
	VFormat(line, sizeof(line), format, 2);
	if (g_Step <= Step_TicketsAfter) LogMessage("Slender pages test: tickets: %s", line);
	else LogMessage("Slender pages test: plain: %s", line);
}

/** The only player of the round, 0 when there is none or more than one. */
int OnlyPlayer()
{
	int found;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client) || SF2_IsClientEliminated(client)) continue;
		if (found != 0) return 0;
		found = client;
	}
	return found;
}

void TakePage(int client)
{
	float at[3];
	GetClientAbsOrigin(client, at);
	int page = CreateEntityByName("prop_dynamic_override");
	DispatchKeyValue(page, "model", PAGE_MODEL);
	DispatchKeyValue(page, "solid", "0");
	DispatchSpawn(page);
	TeleportEntity(page, at, NULL_VECTOR, NULL_VECTOR);
	SF2_CollectAsPage(page, client);
}

Action Look(Handle timer)
{
	if (g_Step == Step_Done) return Plugin_Stop;
	int state = SF2_GetRoundState();
	// No boss ends the round.
	for (int i = 0; i < MAX_BOSSES; i++) SF2_RemoveBoss(i);
	float now = GetGameTime();
	switch (g_Step)
	{
		case Step_Tickets:
		{
			ConVar difficulty = FindConVar("sf2_difficulty");
			g_Player = OnlyPlayer();
			if (state != ROUND_ACTIVE || g_Player == 0 || difficulty == null || difficulty.IntValue < INSANE) return Plugin_Continue;
			TakePage(g_Player);
			Say("the last page is taken, escaped: %d", SF2_DidClientEscape(g_Player));
			Next(Step_TicketsAfter, 3.0);
		}
		case Step_TicketsAfter:
		{
			if (now < g_At) return Plugin_Continue;
			Say("3 seconds later the round is at %d", state);
			Next(Step_Plain, 0.0);
		}
		case Step_Plain:
		{
			g_Player = OnlyPlayer();
			if (state != ROUND_ACTIVE || g_Player == 0) return Plugin_Continue;
			TakePage(g_Player);
			Say("the last page is taken, escaped: %d", SF2_DidClientEscape(g_Player));
			Next(Step_PlainEscape, 3.0); // longer than the look for a winner that a page starts
		}
		case Step_PlainEscape:
		{
			if (now < g_At) return Plugin_Continue;
			Say("3 seconds later the round is at %d", state);
			if (!IsClientInGame(g_Player))
			{
				Say("the player is gone");
				Next(Step_Done, 0.0);
				return Plugin_Stop;
			}
			ServerCommand("sm_sf2_setplaystate #%d 0", GetClientUserId(g_Player));
			Next(Step_PlainOut, 5.0);
		}
		case Step_PlainOut:
		{
			if (now < g_At) return Plugin_Continue;
			Say("out of the round: %d, 5 seconds later the round is at %d",
				!IsClientInGame(g_Player) || SF2_IsClientEliminated(g_Player), state);
			Next(Step_Done, 0.0);
			LogMessage("Slender pages test: done");
			return Plugin_Stop;
		}
	}
	return Plugin_Continue;
}

void Next(Step step, float wait)
{
	g_Step = step;
	g_At = GetGameTime() + wait;
}
