// Test plugin of game/tests/ff2-boss-afk.sh (titantf/titan#3268): the boss of the real Freak Fortress 2 goes AFK or
// leaves, with the real titan-players/arena_afk.sp. Never on a live server.
//
// Eight players without a mind join and stand still. The plugin plays one round for each of Case_*, and looks at the
// boss in the round after it. It starts by itself and logs one "FB ok: <check>" or "FB FAILED: <check>" for each check,
// "FB look: <fact>" for what is only written down, and "FB done" at the end.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <titan/slender>

#define PLAYERS 8
#define TEAM_SPECTATOR 1
#define TEAM_RED 2
#define TEAM_BLU 3
#define FF2_SETUP 0
#define FF2_RUNS 1
#define ROUND_WAIT 90.0 // the longest wait for the next round
#define END_WAIT 25.0   // the longest wait for a round to end
#define FIRST_WAIT 240.0 // the map, the players and the wait for players

native int FF2_GetBossUserId(int boss = 0);
native int FF2_GetRoundState();
native int FF2_GetQueuePoints(int client);

// What arena_afk.sp needs of titan-players: the test's players count as people, and the test says who is AFK.
bool g_bAfk[MAXPLAYERS + 1];
bool Players_IsHuman(int client) { return IsClientInGame(client); }
bool Players_IsNormalMode() { return false; }
bool Players_ServerTypeContains(const char[] text) { return text[0] == '\0'; }
bool Idle_IsIdle(int client) { return g_bAfk[client]; }
bool ArenaAfk_OneLife(bool arena, const char[] mode) { return arena && mode[0] == '\0'; }
void Idle_Return(int client) { g_bAfk[client] = false; }
bool TitanAutoplay_Will(int client) { return client < 0; }
void Titan_PrintToChat(int client, const char[] text) { LogMessage("FB told %d: %s", client, text); }
#include "titan-players/arena_afk.sp"

enum
{
	Case_Bare = 0, // the fault: only the change of team, after the boss lost
	Case_Lost,     // the boss lost and goes AFK before the next round
	Case_Won,      // the boss won, lives, and goes AFK before the next round
	Case_Round,    // the boss goes AFK in the round
	Case_Setup,    // the boss goes AFK before the round starts
	Case_Leaves,   // the boss leaves the server
	Case_Count
}

enum
{
	Phase_Play = 0, // wait for a round with a boss, look at it, and begin the case
	Phase_End,      // wait for the end of the round
	Phase_Gone,     // the round is over: the boss goes AFK here in the first three cases
	Phase_Setup,    // Case_Setup: wait for the next boss
	Phase_Back,     // look whether the player who came back has a team
	Phase_Done
}

char g_sCase[Case_Count][] = {
	"only moved to spectator after the round",
	"AFK after a lost round",
	"AFK after a won round",
	"AFK in the round",
	"AFK before the round starts",
	"the boss leaves"
};

int g_iCase = -1;
int g_iPhase;
int g_iWins;       // round ends so far
int g_iWinsBefore;
int g_iWinner;
int g_iBoss;       // userid of the case's boss
int g_iReturned;   // userid of an old boss who is back since the last round
int g_iWitness;    // userid of a player of the other team, and their queue points
int g_iPoints;
float g_flSince;
bool g_bDied[MAXPLAYERS + 1];

public Plugin myinfo =
{
	name = "Titan test: an AFK boss",
	author = "Titan",
	description = "The Freak Fortress 2 boss goes AFK or leaves",
	version = "1.0.0",
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	ArenaAfk_MarkOptional();
	TitanSlender_MarkOptional(); // arena_afk.sp, no Slender Fortress here
	MarkNativeAsOptional("FF2_GetBossUserId");
	MarkNativeAsOptional("FF2_GetRoundState");
	MarkNativeAsOptional("FF2_GetQueuePoints");
	return APLRes_Success;
}

public void OnPluginStart()
{
	ArenaAfk_Init();
	HookEvent("teamplay_round_win", OnRoundWin);
}

public void OnMapStart()
{
	ArenaAfk_OnMapStart();
	CreateTimer(3.0, Timer_Start, _, TIMER_FLAG_NO_MAPCHANGE);
}

public void OnClientDisconnect(int client)
{
	g_bAfk[client] = false;
	ArenaAfk_OnClientReset(client);
}

public void OnRoundWin(Event event, const char[] name, bool dontBroadcast)
{
	g_iWins++;
	g_iWinner = event.GetInt("team");
	LogMessage("FB round %d ends, team %d wins", g_iWins, g_iWinner);
}

Action Timer_Start(Handle timer)
{
	if (GetFeatureStatus(FeatureType_Native, "FF2R_CreateBoss") != FeatureStatus_Available)
	{
		Check(false, "Freak Fortress 2 runs");
		Finish();
		return Plugin_Stop;
	}
	// FF2 sets its own values when the map starts.
	SetCvar("ff2_game_raids", "0");
	SetCvar("mp_waitingforplayers_time", "15");
	char name[16];
	for (int i = 1; i <= PLAYERS; i++)
	{
		FormatEx(name, sizeof(name), "Player %d", i);
		int client = CreateFakeClient(name);
		if (client > 0)
		{
			ChangeClientTeam(client, i % 2 == 0 ? TEAM_RED : TEAM_BLU);
			TF2_SetPlayerClass(client, TFClass_Soldier, _, true);
			SetEntProp(client, Prop_Send, "m_iDesiredPlayerClass", view_as<int>(TFClass_Soldier));
		}
	}
	Go(Phase_Play);
	CreateTimer(0.25, Timer_Step, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

void SetCvar(const char[] name, const char[] value)
{
	ConVar cv = FindConVar(name);
	if (cv != null)
	{
		cv.SetString(value);
	}
}

void Go(int phase)
{
	g_iPhase = phase;
	g_flSince = GetGameTime();
}

float Waited()
{
	return GetGameTime() - g_flSince;
}

void Check(bool good, const char[] format, any ...)
{
	char text[200];
	VFormat(text, sizeof(text), format, 3);
	LogMessage("FB %s: %s", good ? "ok" : "FAILED", text);
}

void Finish()
{
	Go(Phase_Done);
	LogMessage("FB done");
}

/** The living boss on BLU, 0 for none. */
int LivingBoss()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && GetClientTeam(client) == TEAM_BLU && FF2_GetBossIndex(client) >= 0)
		{
			return client;
		}
	}
	return 0;
}

int Bosses()
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && FF2_GetBossIndex(client) >= 0)
		{
			count++;
		}
	}
	return count;
}

bool RoundRuns()
{
	return FF2_GetRoundState() == FF2_RUNS && GameRules_GetRoundState() == RoundState_Stalemate
		&& GameRules_GetProp("m_bInWaitingForPlayers", 1) == 0;
}

void LogState()
{
	char line[512];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Format(line, sizeof(line), "%s %d:%s%d%s", line, client, IsPlayerAlive(client) ? "+" : "-", GetClientTeam(client),
				FF2_GetBossIndex(client) >= 0 ? "B" : "");
		}
	}
	LogMessage("FB state: case %d phase %d, TF2 round state %d, FF2 %d, waiting %d;%s", g_iCase, g_iPhase,
		view_as<int>(GameRules_GetRoundState()), FF2_GetRoundState(), GameRules_GetProp("m_bInWaitingForPlayers", 1), line);
}

Action Timer_Step(Handle timer)
{
	switch (g_iPhase)
	{
		case Phase_Play:
		{
			if (g_iCase < 0)
			{
				DieOnce();
			}
			if (Waited() > (g_iCase < 0 ? FIRST_WAIT : ROUND_WAIT))
			{
				LogState();
				Check(false, "case %d: the next round has a living boss", g_iCase);
				Finish();
			}
			else if (RoundRuns() && LivingBoss() != 0 && Waited() > 1.0)
			{
				LogState();
				LookAtRound();
			}
		}
		case Phase_End:
		{
			if (g_iWins > g_iWinsBefore)
			{
				Go(Phase_Gone);
			}
			else if (Waited() > END_WAIT)
			{
				LogState();
				Check(false, "%s: the round ends", g_sCase[g_iCase]);
				Finish();
			}
		}
		case Phase_Gone:
		{
			if (Waited() > 2.0)
			{
				AfterRound();
			}
		}
		case Phase_Setup:
		{
			// The boss of the next round is there, and the round has not begun.
			if (FF2_GetRoundState() == FF2_SETUP && LivingBoss() != 0)
			{
				g_iBoss = GetClientUserId(LivingBoss());
				g_iWinsBefore = g_iWins;
				GoAfk(LivingBoss());
				Go(Phase_End);
			}
			else if (Waited() > ROUND_WAIT)
			{
				LogState();
				Check(false, "%s: there is a boss before the round", g_sCase[g_iCase]);
				Finish();
			}
		}
		case Phase_Back:
		{
			if (Waited() > 1.5)
			{
				int client = GetClientOfUserId(g_iBoss);
				int team = client == 0 ? 0 : GetClientTeam(client);
				if (g_iCase == Case_Bare)
				{
					Check(team == TEAM_SPECTATOR, "without the fix the old boss gets no team when they come back (team %d)", team);
				}
				else
				{
					Check(team == TEAM_RED, "%s: they come back to RED (team %d)", g_sCase[g_iCase], team);
					g_iReturned = g_iBoss;
				}
				NextCase();
			}
		}
		case Phase_Done:
		{
			return Plugin_Stop;
		}
	}
	return Plugin_Continue;
}

/**
 * A player without a mind hangs in the dying state when their first death is the walk to the spectators, which no real
 * player does. So each dies once while the server waits for players.
 */
void DieOnce()
{
	if (GameRules_GetProp("m_bInWaitingForPlayers", 1) == 0)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!g_bDied[client] && IsClientInGame(client) && IsPlayerAlive(client))
		{
			g_bDied[client] = true;
			ForcePlayerSuicide(client);
		}
	}
}

/** A round runs: is its boss the only one, and how is it for the boss of the last case? */
void LookAtRound()
{
	if (g_iCase < 0)
	{
		Check(Bosses() == 1 && LivingBoss() == GetClientOfUserId(FF2_GetBossUserId(0)), "Freak Fortress 2 makes one boss");
		NextCase();
		return;
	}
	int old = GetClientOfUserId(g_iBoss);
	int first = FF2_GetBossUserId(0);
	int bosses = Bosses();
	if (g_iCase == Case_Bare)
	{
		Check(bosses == 2 && first == g_iBoss, "without the fix the old boss still is the first of two (%d bosses)", bosses);
	}
	else
	{
		Check(bosses == 1 && first == GetClientUserId(LivingBoss()) && first != g_iBoss,
			"%s: the next round has one boss, and it is another player (%d bosses)", g_sCase[g_iCase], bosses);
	}
	LookAtReturned();
	if (g_iCase == Case_Leaves)
	{
		Finish();
		return;
	}
	if (old == 0)
	{
		Check(false, "%s: the old boss is still on the server", g_sCase[g_iCase]);
		Finish();
		return;
	}
	Check(GetClientTeam(old) == TEAM_SPECTATOR && !IsPlayerAlive(old), "%s: they sit out the next round (team %d)", g_sCase[g_iCase],
		GetClientTeam(old));
	// Back: as Idle_SetBack does it.
	g_bAfk[old] = false;
	if (g_iCase == Case_Bare)
	{
		FakeClientCommandEx(old, "jointeam auto");
	}
	else
	{
		ArenaAfk_OnBack(old);
	}
	Go(Phase_Back);
}

/** The boss of the case before this one came back in the last round, so now they play as anyone. */
void LookAtReturned()
{
	int client = GetClientOfUserId(g_iReturned);
	bool gone = g_iReturned == g_iBoss; // they were the boss of this case too, so they are AFK again
	g_iReturned = 0;
	if (client == 0 || gone)
	{
		return;
	}
	if (FF2_GetBossIndex(client) >= 0)
	{
		LogMessage("FB look: player %d came back and is the boss again", client);
		return;
	}
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", model, sizeof(model));
	int health = GetClientHealth(client);
	Check(IsPlayerAlive(client) && GetClientTeam(client) == TEAM_RED && model[0] == '\0' && health > 0 && health <= 400,
		"a boss who came back plays the round after it as a normal Soldier (alive %d, team %d, health %d, model \"%s\")",
		IsPlayerAlive(client), GetClientTeam(client), health, model);
}

void GoAfk(int client)
{
	g_bAfk[client] = true;
	ArenaAfk_OnAway(client);
}

/** The next case begins in the round that runs. */
void NextCase()
{
	g_iCase++;
	int boss = LivingBoss();
	if (g_iCase >= Case_Count || boss == 0)
	{
		Check(g_iCase >= Case_Count, "there is a boss for the next case");
		Finish();
		return;
	}
	LogMessage("FB case %d: %s", g_iCase, g_sCase[g_iCase]);
	g_iBoss = GetClientUserId(boss);
	g_iWinsBefore = g_iWins;
	g_iWitness = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && GetClientTeam(client) == TEAM_RED)
		{
			if (g_iWitness == 0)
			{
				g_iWitness = GetClientUserId(client);
				g_iPoints = FF2_GetQueuePoints(client);
			}
			if (g_iCase == Case_Won)
			{
				ForcePlayerSuicide(client);
			}
		}
	}
	switch (g_iCase)
	{
		case Case_Round: GoAfk(boss);
		case Case_Leaves: KickClient(boss, "Test");
		case Case_Bare, Case_Lost, Case_Setup: ForcePlayerSuicide(boss);
	}
	Go(Phase_End);
}

/** The round is over, and the next one has not begun. */
void AfterRound()
{
	int winner = g_iCase == Case_Won ? TEAM_BLU : TEAM_RED;
	Check(g_iWinner == winner, "%s: the round ends and %s wins", g_sCase[g_iCase], winner == TEAM_BLU ? "the boss" : "RED");
	int witness = GetClientOfUserId(g_iWitness);
	if (witness != 0)
	{
		LogMessage("FB look: %s: the queue points of another player go from %d to %d", g_sCase[g_iCase], g_iPoints,
			FF2_GetQueuePoints(witness));
	}
	int boss = GetClientOfUserId(g_iBoss);
	bool setup = g_iCase == Case_Setup && !g_bAfk[boss];
	if (g_iCase <= Case_Won)
	{
		if (boss == 0 || FF2_GetRoundState() == FF2_SETUP)
		{
			Check(false, "%s: the boss is there after the round", g_sCase[g_iCase]);
			Finish();
			return;
		}
		if (g_iCase == Case_Bare)
		{
			ChangeClientTeam(boss, TEAM_SPECTATOR);
		}
		else
		{
			GoAfk(boss);
			Check(FF2_GetBossIndex(boss) < 0 && !IsPlayerAlive(boss), "%s: they are no boss at once", g_sCase[g_iCase]);
		}
	}
	else if (g_iCase == Case_Round || (g_iCase == Case_Setup && !setup))
	{
		Check(boss != 0 && FF2_GetBossIndex(boss) < 0 && GetClientTeam(boss) == TEAM_SPECTATOR,
			"%s: they are no boss and stay a spectator after the round", g_sCase[g_iCase]);
	}
	Go(setup ? Phase_Setup : Phase_Play);
}
