// Test plugin of game/tests/ff2-abilities.sh (titantf/titan#7058): which rounds are boss vs boss, and who has the x10
// weapons in them. Never on a live server.
//
// It loads when ff2-abilities-test.sp is done, with that one's four bots on the teams. Each step sets the rule while a
// round runs, kills a team to end that round, and looks at the next one. "AB ok: <check>", "AB FAILED: <check>", and
// "AB bvb done" at the end.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <tf2attributes>

#define FF2_RUNS 1
#define SETTLE 6.0    // seconds of a round before the look, for the weapons
#define KEEPS 2.0     // and of the round before, after the rule changed
#define ROUND_WAIT 90.0

native int FF2_GetBossIndex(int client);
native int FF2_GetRoundState();
native int FF2_GetQueuePoints(int client);

enum struct Step
{
	char Name[64];
	int Always;
	float Chance;
	int Bots;   // on the teams
	int Counts; // whether they count as people
	int Bosses; // on each team, 0: one boss in all
}

enum
{
	Phase_Rule = 0, // the rule is set, the round before still runs
	Phase_End,      // kill, until the round is over
	Phase_Next,     // until the next one runs
	Phase_Look,
	Phase_BotsLast  // after all steps: the bots' queue points (titantf/titan#7080)
}

Step g_Steps[6];
int g_iStep;
int g_iPhase;
float g_flSince;
int g_iBefore; // ff2_game_bvb in the round before
ConVar g_cvBvb;

public Plugin myinfo =
{
	name = "Titan test: boss vs boss",
	author = "Titan",
	description = "The rule of titan-ff2-abilities for boss vs boss",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	g_cvBvb = FindConVar("ff2_game_bvb");
	Add(0, "both settings 0", 0, 0.0, 4, 1, 0);
	Add(1, "fewer than 6", 6, 0.0, 4, 1, 1);
	Add(2, "enough people and no chance", 3, 0.0, 4, 1, 0);
	Add(3, "enough people and the chance", 3, 1.0, 4, 1, 1);
	Add(4, "two people", 6, 0.0, 2, 1, 1);
	Add(5, "nobody but bots", 6, 1.0, 2, 0, 0);
	float chance = FindConVar("titan_ff2_bvb_chance").FloatValue;
	Check(FindConVar("titan_ff2_bvb_always").IntValue == 6 && FloatAbs(chance - 0.33) < 0.001, "the settings of the server are read (%d and %.2f)",
		FindConVar("titan_ff2_bvb_always").IntValue, chance);
	ServerCommand("tf2x10_enabled 1");
	ServerCommand("tf2x10_includebots 1");
	ServerCommand("sm_tf2x10_setmod vshff2");
	Rule();
	CreateTimer(0.5, Timer_Step, _, TIMER_REPEAT);
}

void Add(int i, const char[] name, int always, float chance, int bots, int counts, int bosses)
{
	strcopy(g_Steps[i].Name, sizeof(Step::Name), name);
	g_Steps[i].Always = always;
	g_Steps[i].Chance = chance;
	g_Steps[i].Bots = bots;
	g_Steps[i].Counts = counts;
	g_Steps[i].Bosses = bosses;
}

void Go(int phase)
{
	g_iPhase = phase;
	g_flSince = GetGameTime();
}

void Check(bool good, const char[] format, any ...)
{
	char text[220];
	VFormat(text, sizeof(text), format, 3);
	LogMessage("AB %s: boss vs boss, %s: %s", good ? "ok" : "FAILED", g_Steps[g_iStep].Name, text);
}

void Rule()
{
	g_iBefore = g_cvBvb.IntValue;
	ServerCommand("titan_ff2_bvb_always %d; titan_ff2_bvb_chance %.1f; titan_ff2_bvb_bots %d", g_Steps[g_iStep].Always,
		g_Steps[g_iStep].Chance, g_Steps[g_iStep].Counts);
	Go(Phase_Rule);
}

bool RoundRuns()
{
	return GameRules_GetRoundState() == RoundState_Stalemate && GameRules_GetProp("m_bInWaitingForPlayers", 1) == 0
		&& FF2_GetRoundState() == FF2_RUNS;
}

Action Timer_Step(Handle timer)
{
	float waited = GetGameTime() - g_flSince;
	if (waited > ROUND_WAIT)
	{
		Check(false, "part %d ends (TF2 %d, FF2 %d)", g_iPhase, view_as<int>(GameRules_GetRoundState()), FF2_GetRoundState());
		LogMessage("AB bvb done");
		return Plugin_Stop;
	}
	switch (g_iPhase)
	{
		case Phase_Rule:
		{
			if (waited > KEEPS)
			{
				Check(!RoundRuns() || g_cvBvb.IntValue == g_iBefore, "the round before keeps its kind");
				Go(Phase_End);
			}
		}
		case Phase_End:
		{
			if (!RoundRuns())
			{
				Trim();
				Go(Phase_Next);
			}
			else
			{
				KillTeam(TFTeam_Red);
			}
		}
		case Phase_Next:
		{
			if (RoundRuns())
			{
				Go(Phase_Look);
			}
		}
		case Phase_Look:
		{
			if (waited > SETTLE)
			{
				Look();
				if (g_iStep == sizeof(g_Steps) - 1)
				{
					int first = BotsInQueue();
					Check(first > 0, "without titan_ff2_bots_last %d bots are in the queue as people are", first);
					ServerCommand("titan_ff2_bots_last 1");
					Go(Phase_BotsLast);
					return Plugin_Continue;
				}
				g_iStep++;
				Rule();
			}
		}
		case Phase_BotsLast:
		{
			if (waited > KEEPS)
			{
				int first = BotsInQueue();
				Check(first == 0, "with titan_ff2_bots_last %d bots are before a person without points", first);
				LogMessage("AB bvb done");
				return Plugin_Stop;
			}
		}
	}
	return Plugin_Continue;
}

/** Bots with as many queue points as a person who has just joined, or more. */
int BotsInQueue()
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsFakeClient(client) && FF2_GetQueuePoints(client) >= 0)
		{
			count++;
		}
	}
	return count;
}

void KillTeam(TFTeam team)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && TF2_GetClientTeam(client) == team)
		{
			ForcePlayerSuicide(client);
		}
	}
}

/** No more bots than this step plays with. */
void Trim()
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientTeam(client) > view_as<int>(TFTeam_Spectator) && ++count > g_Steps[g_iStep].Bots)
		{
			KickClient(client);
		}
	}
}

void Look()
{
	int bosses[4], players[4], armed[4];
	int bossArmed = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || GetClientTeam(client) <= view_as<int>(TFTeam_Spectator))
		{
			continue;
		}
		int team = GetClientTeam(client);
		if (!IsPlayerAlive(client))
		{
			Check(false, "%N is alive", client);
		}
		else if (FF2_GetBossIndex(client) >= 0)
		{
			bosses[team]++;
			bossArmed += HasX10(client) ? 1 : 0;
		}
		else
		{
			players[team]++;
			armed[team] += HasX10(client) ? 1 : 0;
		}
	}
	int each = g_Steps[g_iStep].Bosses;
	int all = bosses[2] + bosses[3];
	Check(all + players[2] + players[3] == g_Steps[g_iStep].Bots, "%d are on the teams", g_Steps[g_iStep].Bots);
	Check(each > 0 ? (bosses[2] == each && bosses[3] == each) : all == 1, "bosses: RED %d, BLU %d", bosses[2], bosses[3]);
	Check(each > 0 ? players[2] == players[3] : (players[2] == 0 || players[3] == 0), "players: RED %d, BLU %d", players[2], players[3]);
	Check(armed[2] == players[2] && armed[3] == players[3], "every player has x10 weapons (RED %d, BLU %d)", armed[2], armed[3]);
	Check(bossArmed == 0, "no boss has x10 weapons");
	char name[32];
	FindConVar("mp_tournament_blueteamname").GetString(name, sizeof(name));
	Check(StrEqual(name, each > 0 ? "BLU" : "BOSS"), "BLU is called %s", name);
}

/** The x10 list has this value for the melee weapon of every class, and writes it on the weapon itself. */
bool HasX10(int client)
{
	for (int slot = 0; slot < 6; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		if (weapon != -1 && TF2Attrib_GetByName(weapon, "weapon_allow_inspect") != Address_Null)
		{
			return true;
		}
	}
	return false;
}
