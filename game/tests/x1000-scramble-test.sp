// The round end and the team scramble on a full server, for game/tests/x1000-scramble.sh. Never on a live server.
// Everybody is a bot. "Person 1" to "Person 4" count as people in the copies of our plugins that the script builds: 3 is
// put on the spectators and 4 on no team just before each round end.
//
//   scr_people          who is here
//   scr_start           a new round, from which on everything is checked
//   scr_end <team>      the round ends now: 2 RED wins, 3 BLU wins, 0 nobody
//   scr_twice           mp_scrambleteams two times, a second apart
//   scr_join <n> <team> Person <n> joins a team as a player does
//   scr_flag            a RED player takes the flag of BLU
//   scr_gaps            the longest frames so far
//
// Its checks are in x1000-scramble/rounds.sp. Each is one line in the log: "SCR ok: ..." or "SCR FAILED: ...". What could not be set up is "SCR not tried: ...".
#include <sourcemod>
#include <sdktools>
#include <tf2_stocks>
#include <tf2attributes>
#pragma semicolon 1
#pragma newdecls required

#define RED 2
#define BLU 3
#define XP_SECONDS 64.0    // titan-economy pays nothing for a round under 60 seconds
#define SETTLED 1.5        // tf2x1000 fills the health up 0.1 seconds after a spawn
#define PREPARE 3.0        // seconds before the new round
#define FREEZE 1.0         // a frame this long is a frozen server for everybody
#define MAX_ATTRIBUTES 20  // tf2attributes writes this many

enum Phase { Phase_Play, Phase_RoundEnd, Phase_Restart, Phase_Scramble, Phase_Count }

char g_sPhase[Phase_Count][] = { "play", "round end", "new round", "scramble" };
TFCond g_iConds[] = { TFCond_Ubercharged, TFCond_HalloweenGiant, TFCond_HalloweenTiny, TFCond_MarkedForDeath };

bool g_bOn;                       // scr_start was used on this map
bool g_bScrambling;
int g_iRound, g_iScrambles;
int g_iTeamLast[MAXPLAYERS + 1];  // at the start of this frame
int g_iTeamWas[MAXPLAYERS + 1];   // just before the scramble
int g_iMoves[MAXPLAYERS + 1];     // how often the scramble took them off their team
int g_iWinner;
int g_iCarrier;                   // userid of the Engineer who picks up a sentry
StringMap g_health, g_weapons;    // of the first round: class -> full health; class and weapon -> attributes, ammo
StringMap g_fresh;                // class and weapon -> the least ammo of a player who just came in with new weapons
Phase g_phase;
float g_flPhaseUntil, g_flFrame, g_flLongest[Phase_Count];

#include "x1000-scramble/rounds.sp"

public Plugin myinfo = { name = "x1000 scramble test", author = "Titan", description = "", version = "1", url = "https://titan.tf" };

public void OnPluginStart()
{
	g_health = new StringMap();
	g_weapons = new StringMap();
	g_fresh = new StringMap();
	HookEvent("player_spawn", Event_Spawn);
	HookEvent("player_team", Event_Team);
	HookEvent("teamplay_round_win", Event_Win);
	HookEvent("teamplay_round_start", Event_Start);
	RegServerCmd("scr_people", Command_People);
	RegServerCmd("scr_start", Command_Start);
	RegServerCmd("scr_end", Command_End);
	RegServerCmd("scr_twice", Command_Twice);
	RegServerCmd("scr_join", Command_Join);
	RegServerCmd("scr_flag", Command_Flag);
	RegServerCmd("scr_gaps", Command_Gaps);
}

public void OnConfigsExecuted()
{
	char map[64];
	GetCurrentMap(map, sizeof(map));
	g_bOn = false;
	g_bScrambling = false;
	g_flFrame = 0.0;
	LogMessage("SCR loaded %s", map);
}

/** The load of the next map is no frame of a game. */
public void OnMapEnd()
{
	g_bOn = false;
	g_flFrame = 0.0;
}

// ---- helpers

void Verdict(bool good, const char[] format, any ...)
{
	char text[256];
	VFormat(text, sizeof(text), format, 3);
	LogMessage("SCR %s: %s", good ? "ok" : "FAILED", text);
}

bool Plays(int client)
{
	return IsClientInGame(client) && GetClientTeam(client) >= RED;
}

int Person(int number)
{
	char name[MAX_NAME_LENGTH], wanted[16];
	FormatEx(wanted, sizeof(wanted), "Person %d", number);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientName(client, name, sizeof(name)) && StrEqual(name, wanted))
		{
			return client;
		}
	}
	return 0;
}

bool IsPerson(int client)
{
	char name[MAX_NAME_LENGTH];
	return GetClientName(client, name, sizeof(name)) && strncmp(name, "Person ", 7) == 0;
}

int CountTeam(int team)
{
	int count;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientTeam(client) == team)
		{
			count++;
		}
	}
	return count;
}

/** Person 3 on the spectators, Person 4 without a team. */
void Park()
{
	int three = Person(3), four = Person(4);
	if (three && GetClientTeam(three) != 1)
	{
		ChangeClientTeam(three, 1);
	}
	if (four && GetClientTeam(four) != 0)
	{
		ChangeClientTeam(four, 0);
	}
}

void SetPhase(Phase phase)
{
	float now = GetEngineTime();
	if (phase > g_phase || now > g_flPhaseUntil)
	{
		g_phase = phase;
	}
	g_flPhaseUntil = now + 1.0;
}

// ---- every frame

public void OnGameFrame()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iTeamLast[client] = IsClientInGame(client) ? GetClientTeam(client) : -1;
	}
	float now = GetEngineTime();
	if (g_bOn && g_flFrame > 0.0 && now - g_flFrame > g_flLongest[g_phase])
	{
		g_flLongest[g_phase] = now - g_flFrame;
		if (now - g_flFrame > FREEZE / 4.0)
		{
			LogMessage("SCR long frame: %.0f ms, %s, round %d", (now - g_flFrame) * 1000.0, g_sPhase[g_phase], g_iRound);
		}
	}
	if (now > g_flPhaseUntil)
	{
		g_phase = Phase_Play;
	}
	g_flFrame = now;
}

/** The Engineer looks at the sentry in front of them and presses the button that picks it up. */
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (!g_iCarrier || GetClientUserId(client) != g_iCarrier || !IsPlayerAlive(client)
		|| GetEntProp(client, Prop_Send, "m_bCarryingObject"))
	{
		return Plugin_Continue;
	}
	angles[0] = 20.0;
	vel[0] = vel[1] = 0.0;
	buttons = GetGameTickCount() % 8 < 4 ? IN_ATTACK2 : 0;
	return Plugin_Changed;
}

// ---- commands

public Action Command_People(int args)
{
	Park();
	int persons, here;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			here++;
			persons += IsPerson(client) ? 1 : 0;
		}
	}
	LogMessage("SCR people: here=%d persons=%d red=%d blu=%d spectator=%d none=%d slots=%d", here, persons, CountTeam(RED), CountTeam(BLU),
		CountTeam(1), CountTeam(0), MaxClients);
	return Plugin_Handled;
}

public Action Command_Start(int args)
{
	Park();
	g_health.Clear();
	g_weapons.Clear();
	g_iRound = 0;
	g_bOn = true;
	g_flFrame = 0.0;
	ServerCommand("mp_restartgame 1");
	return Plugin_Handled;
}

public Action Command_End(int args)
{
	char word[8];
	GetCmdArg(1, word, sizeof(word));
	if (GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		Verdict(false, "no round runs that could end (state %d)", GameRules_GetRoundState());
		return Plugin_Handled;
	}
	Park();
	int three = Person(3), four = Person(4);
	LogMessage("SCR ending: Person 3 is on team %d, Person 4 on team %d", three ? GetClientTeam(three) : -1, four ? GetClientTeam(four) : -1);
	int win = CreateEntityByName("game_round_win");
	DispatchKeyValue(win, "force_map_reset", "1");
	DispatchSpawn(win);
	SetVariantInt(StringToInt(word));
	AcceptEntityInput(win, "SetTeam");
	AcceptEntityInput(win, "RoundWin");
	return Plugin_Handled;
}

public Action Command_Twice(int args)
{
	Park();
	ServerCommand("mp_scrambleteams");
	CreateTimer(1.0, Timer_Second, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

public Action Timer_Second(Handle timer)
{
	ServerCommand("mp_scrambleteams");
	return Plugin_Stop;
}

public Action Command_Join(int args)
{
	char word[8];
	GetCmdArg(1, word, sizeof(word));
	int client = Person(StringToInt(word));
	GetCmdArg(2, word, sizeof(word));
	if (client)
	{
		ChangeClientTeam(client, StringToInt(word));
		LogMessage("SCR joined: %N is on team %d", client, GetClientTeam(client));
	}
	return Plugin_Handled;
}

public Action Command_Gaps(int args)
{
	for (Phase phase = Phase_Play; phase < Phase_Count; phase++)
	{
		Verdict(g_flLongest[phase] < FREEZE, "longest frame, %s: %.0f ms", g_sPhase[phase], g_flLongest[phase] * 1000.0);
	}
	return Plugin_Handled;
}

public Action Command_Flag(int args)
{
	int flag = -1;
	while ((flag = FindEntityByClassname(flag, "item_teamflag")) != -1 && GetEntProp(flag, Prop_Send, "m_iTeamNum") != BLU) {}
	for (int client = 1; client <= MaxClients && flag != -1; client++)
	{
		TFClassType class = IsClientInGame(client) ? TF2_GetPlayerClass(client) : TFClass_Unknown;
		if (Plays(client) && GetClientTeam(client) == RED && IsPlayerAlive(client) && class != TFClass_Spy && class != TFClass_Medic)
		{
			float at[3];
			GetEntPropVector(flag, Prop_Send, "m_vecOrigin", at);
			TeleportEntity(client, at, NULL_VECTOR, NULL_VECTOR);
			break;
		}
	}
	CreateTimer(0.5, Timer_Flag, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

public Action Timer_Flag(Handle timer)
{
	int away = FlagsAway();
	LogMessage("SCR %s: a flag is away from its place before the scramble", away ? "ok" : "not tried");
	return Plugin_Stop;
}

int FlagsAway()
{
	int flag = -1, away;
	while ((flag = FindEntityByClassname(flag, "item_teamflag")) != -1)
	{
		away += GetEntProp(flag, Prop_Send, "m_nFlagStatus") != 0 ? 1 : 0;
	}
	return away;
}
