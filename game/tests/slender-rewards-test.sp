// Test plugin of slender-maps.sh rewards: two rounds of Slender Fortress with bots that count as players for titan-law and
// titan-economy ("Person..."). It logs what each of them gets, slender-rewards.py judges it.
//
//   round 1  PersonA takes all pages but one, PersonB the last, both get out. PersonC is caught, PersonD joins too late.
//   round 2  PersonA takes a page, then the boss gets everybody.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <sdkhooks>

public Plugin myinfo = { name = "Slender rewards test" };

native int SF2_GetRoundState();
native bool SF2_IsClientEliminated(int client);
native bool SF2_DidClientEscape(int client);
native void SF2_ForceClientEscape(int client);
native int SF2_GetMaxBossCount();
native int SF2_BossIndexToBossID(int bossIndex);
native void SF2_RemoveBoss(int bossIndex);

#define ROUND_ACTIVE 3
#define ROUND_ESCAPE 4
#define ROUND_OUTRO 5
#define LONG_ENOUGH 66.0 // titan-economy pays no round under a minute

int g_Round = 1;
bool g_On;            // the round of g_Round runs
bool g_Caught, g_Out, g_Over, g_Done, g_Ready;
float g_Start, g_Asked;
int g_Taken;

public void OnPluginStart()
{
	HookEvent("teamplay_round_start", Event_Start, EventHookMode_Pre);
	HookEvent("teamplay_round_win", Event_Win, EventHookMode_Pre);
	g_Asked = GetGameTime();
	CreateTimer(0.5, Look, _, TIMER_REPEAT);
}

void Say(const char[] format, any ...)
{
	char line[200];
	VFormat(line, sizeof(line), format, 2);
	LogMessage("Slender maps test: rewards: %s", line);
}

void Set(const char[] name, int value)
{
	ConVar cvar = FindConVar(name);
	if (cvar != null) cvar.SetInt(value);
}

Action Event_Start(Event event, const char[] name, bool dontBroadcast)
{
	g_Start = GetGameTime();
	return Plugin_Continue;
}

/** Before the other plugins: what they pay for this round comes after this line. */
Action Event_Win(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_On) return Plugin_Continue;
	g_On = false;
	g_Over = true;
	Say("round %d won by team %d after %.0f seconds", g_Round, event.GetInt("team"), GetGameTime() - g_Start);
	CreateTimer(3.0, After);
	return Plugin_Continue;
}

Action After(Handle timer)
{
	Say("round %d paid", g_Round);
	if (g_Round == 2)
	{
		g_Done = true;
		Say("done");
	}
	g_Round++;
	g_Over = g_Caught = g_Out = false;
	g_Taken = 0;
	g_Asked = GetGameTime();
	return Plugin_Stop;
}

forward void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra);
public void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	if (!g_On && !g_Over) return;
	if (strncmp(code, "sf_", 3) == 0 || StrEqual(code, "win_round") || StrEqual(code, "play_round")) Say("law %N %s %d", client, code, amount);
}

int Person(const char[] name)
{
	char other[32];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientName(client, other, sizeof(other)) && StrEqual(name, other)) return client;
	}
	return 0;
}

bool InRound(int client)
{
	return client > 0 && IsPlayerAlive(client) && !SF2_IsClientEliminated(client) && !SF2_DidClientEscape(client);
}

void Kill(int client)
{
	SDKHooks_TakeDamage(client, 0, 0, 9999.0, DMG_GENERIC);
	if (IsPlayerAlive(client)) ForcePlayerSuicide(client);
}

/** A page that is still there, and how many are. */
int Pages(int &left)
{
	int entity = -1, page = -1;
	char name[32];
	left = 0;
	while ((entity = FindEntityByClassname(entity, "prop_dynamic*")) != -1)
	{
		GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
		if (strncmp(name, "sf2_page_", 9, false) != 0 || !IsCharNumeric(name[9])) continue;
		page = entity;
		left++;
	}
	return page;
}

Action Look(Handle timer)
{
	if (g_Done) return Plugin_Stop;
	if (!g_Ready)
	{
		g_Ready = true;
		Set("nb_player_stop", 1);
		Say("ready");
	}
	if (g_Over) return Plugin_Continue;
	int most = SF2_GetMaxBossCount(), state = SF2_GetRoundState();
	for (int i = 0; i < most; i++) if (SF2_BossIndexToBossID(i) != -1) SF2_RemoveBoss(i); // only this test catches somebody
	int a = Person("PersonA"), b = Person("PersonB"), c = Person("PersonC"), d = Person("PersonD");
	if (!g_On)
	{
		if (a == 0 || b == 0 || c == 0)
		{
			g_Asked = GetGameTime();
			return Plugin_Continue;
		}
		if (state == ROUND_ACTIVE && InRound(a) && InRound(b) && InRound(c) && (g_Round == 1 || InRound(d)))
		{
			g_On = true;
			Say("round %d starts", g_Round);
			// To BLU, where the late ones wait: TF2 refuses RED when it has more players, and then it stays without a team.
			if (g_Round == 1) ServerCommand("tf_bot_add 1 scout blue normal PersonD noquota");
		}
		else if (GetGameTime() - g_Asked > 40.0)
		{
			Say("no round with everybody in it: state %d, in it %d %d %d %d", state, InRound(a), InRound(b), InRound(c), InRound(d));
			g_Asked = GetGameTime();
			ServerCommand("mp_restartgame_immediate 1");
		}
		return Plugin_Continue;
	}
	float time = GetGameTime() - g_Start;
	int left, page = Pages(left);
	if (g_Round == 2)
	{
		if (g_Taken == 0 && page != -1)
		{
			g_Taken++;
			SDKHooks_TakeDamage(page, a, a, 50.0, DMG_CLUB, _, _, _, false);
			return Plugin_Continue;
		}
		if (time > LONG_ENOUGH) for (int client = 1; client <= MaxClients; client++) if (IsClientInGame(client) && InRound(client)) Kill(client);
		return Plugin_Continue;
	}
	if (!g_Caught && g_Taken > 0)
	{
		g_Caught = true;
		Kill(c);
		return Plugin_Continue;
	}
	if (state == ROUND_ACTIVE && page != -1)
	{
		if (left > 1)
		{
			g_Taken++;
			SDKHooks_TakeDamage(page, a, a, 50.0, DMG_CLUB, _, _, _, false);
		}
		else if (time > LONG_ENOUGH)
		{
			Say("late one: there %d, waits %d", d > 0, d > 0 && SF2_IsClientEliminated(d));
			SDKHooks_TakeDamage(page, b, b, 50.0, DMG_CLUB, _, _, _, false);
		}
		return Plugin_Continue;
	}
	if (state == ROUND_ESCAPE && !g_Out)
	{
		g_Out = true;
		// The bot that is nobody is caught, so that the round ends with the two who get out.
		for (int client = 1; client <= MaxClients; client++) if (IsClientInGame(client) && InRound(client) && client != a && client != b) Kill(client);
		SF2_ForceClientEscape(a);
		SF2_ForceClientEscape(b);
	}
	return Plugin_Continue;
}
