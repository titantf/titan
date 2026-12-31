// Test plugin of game/tests/ff2-climb.sh (titantf/titan#3475): who climbs a wall with a melee weapon, in the real Freak
// Fortress 2 with tf2x10 and on Valve's own VS Saxton Hale map. Never on a live server.
//
// Bots join and do nothing but what this plugin tells them. When a round runs it looks for a high wall of the map, puts
// one player in front of it for each case, and holds their attack button. It starts by itself and logs one "CL ok:
// <check>" or "CL FAILED: <check>" for each check, "CL look: <fact>" for what is only written down, and "CL done".
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>

#define TEAM_HALE 2 // Valve's script puts Hale on RED and everybody else on BLU
#define FF2_RUNS 1
#define SLOT_PRIMARY 0
#define SLOT_MELEE 2
#define HEALTH 100
#define ROUND_WAIT 240.0  // the map, the bots, the wait for players and the first round
#define BOTS "3 sniper red;3 soldier red;1 sniper blue;1 soldier blue"

native int FF2_GetBossIndex(int client);
native int FF2_GetRoundState();

enum struct Case
{
	char name[64];
	TFClassType class; // of a player who is not the boss
	bool boss;
	int slot;
	float pitch;
	int health;
	float hold;    // seconds with the attack button down
	int climbs[2]; // the least climbs that are right in Freak Fortress and on Valve's map: 0 for none at all, -1 to leave it out
}

enum
{
	Phase_Wait = 0, // for a round
	Phase_Stand,    // in front of the wall
	Phase_Hold,     // with the attack button down
	Phase_Done
}

Case g_Case[8];
int g_iCases;
int g_iCase = -1;
int g_iPhase;
float g_flSince;
bool g_bFF2;
int g_iWho;          // userid of the player at the wall
float g_flSpot[3];   // where they stand
float g_flLook[3];   // at the wall
float g_flStart;     // their height when they begin
float g_flTop;
float g_flSpeed;     // their speed up, one step ago
int g_iClimbs;
float g_flLast;      // time of the last climb
float g_flGap;       // the shortest time between two climbs

#include "ff2-climb-wall.inc"

public Plugin myinfo =
{
	name = "Titan test: walls to climb",
	author = "Titan",
	description = "Who climbs a wall with a melee weapon",
	version = "1.0.0",
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	MarkNativeAsOptional("FF2_GetBossIndex");
	MarkNativeAsOptional("FF2_GetRoundState");
	return APLRes_Success;
}

public void OnPluginStart()
{
	Add("a Sniper with the rifle", TFClass_Sniper, false, SLOT_PRIMARY, 0.0, HEALTH, 2.0, 0, 0);
	Add("a Sniper with the melee weapon", TFClass_Sniper, false, SLOT_MELEE, 0.0, HEALTH, 1.2, 1, 1);
	Add("a Sniper who keeps hitting", TFClass_Sniper, false, SLOT_MELEE, 0.0, HEALTH, 5.0, 2, 2);
	Add("a Sniper who hits the floor", TFClass_Sniper, false, SLOT_MELEE, 89.0, HEALTH, 2.0, 0, -1);
	Add("a Sniper with 15 health", TFClass_Sniper, false, SLOT_MELEE, 0.0, 15, 2.0, 0, -1);
	Add("a Soldier with the melee weapon", TFClass_Soldier, false, SLOT_MELEE, 0.0, HEALTH, 2.0, 0, 1);
	Add("the boss with a Sniper's melee weapon", TFClass_Sniper, true, SLOT_MELEE, 0.0, 0, 2.0, 0, -1);
}

void Add(const char[] name, TFClassType class, bool boss, int slot, float pitch, int health, float hold, int ff2, int valve)
{
	Case c;
	strcopy(c.name, sizeof(c.name), name);
	c.class = class;
	c.boss = boss;
	c.slot = slot;
	c.pitch = pitch;
	c.health = health;
	c.hold = hold;
	c.climbs[0] = ff2;
	c.climbs[1] = valve;
	g_Case[g_iCases++] = c;
}

public void OnMapStart()
{
	CreateTimer(5.0, Timer_Start, _, TIMER_FLAG_NO_MAPCHANGE);
}

Action Timer_Start(Handle timer)
{
	g_bFF2 = GetFeatureStatus(FeatureType_Native, "FF2_GetRoundState") == FeatureStatus_Available;
	char map[64], bots[8][32];
	GetCurrentMap(map, sizeof(map));
	LogMessage("CL look: %s, %s", map, g_bFF2 ? "with Freak Fortress 2" : "without Freak Fortress 2");
	int count = ExplodeString(BOTS, ";", bots, sizeof(bots), sizeof(bots[]));
	for (int i = 0; i < count; i++)
	{
		ServerCommand("tf_bot_add %s noquota", bots[i]);
	}
	Go(Phase_Wait);
	CreateTimer(0.1, Timer_Step, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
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
	char text[220];
	VFormat(text, sizeof(text), format, 3);
	LogMessage("CL %s: %s: %s", good ? "ok" : "FAILED", g_bFF2 ? "Freak Fortress" : "official VSH", text);
}

void Finish()
{
	Go(Phase_Done);
	LogMessage("CL done");
}

bool RoundRuns()
{
	return GameRules_GetRoundState() == RoundState_Stalemate && GameRules_GetProp("m_bInWaitingForPlayers", 1) == 0
		&& (!g_bFF2 || FF2_GetRoundState() == FF2_RUNS);
}

bool IsBoss(int client)
{
	return g_bFF2 ? FF2_GetBossIndex(client) >= 0 : GetClientTeam(client) == TEAM_HALE;
}

/** A living player for this case, 0 for none. Another one takes the class when nobody has it. */
int Player(TFClassType class, bool boss)
{
	int other;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client) || IsBoss(client) != boss)
		{
			continue;
		}
		if (boss || TF2_GetPlayerClass(client) == class)
		{
			return client;
		}
		other = client;
	}
	if (other != 0)
	{
		TF2_SetPlayerClass(other, class, _, true);
		TF2_RespawnPlayer(other);
	}
	return other;
}

void LogState()
{
	char line[512];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Format(line, sizeof(line), "%s %d:%s%d%s/%d", line, client, IsPlayerAlive(client) ? "+" : "-", GetClientTeam(client),
				IsBoss(client) ? "B" : "", TF2_GetPlayerClass(client));
		}
	}
	LogMessage("CL state: TF2 round state %d, FF2 %d, waiting %d;%s", view_as<int>(GameRules_GetRoundState()),
		g_bFF2 ? FF2_GetRoundState() : -1, GameRules_GetProp("m_bInWaitingForPlayers", 1), line);
}

Action Timer_Step(Handle timer)
{
	switch (g_iPhase)
	{
		case Phase_Wait:
		{
			if (Waited() > ROUND_WAIT)
			{
				LogState();
				Check(false, "a round runs");
				Finish();
			}
			else if (RoundRuns() && Player(TFClass_Sniper, false) != 0)
			{
				LogState();
				if (!FindWall())
				{
					Check(false, "the map has a wall for the test");
					Finish();
				}
				else
				{
					Next();
				}
			}
		}
		case Phase_Stand:
		{
			if (Waited() > 1.5)
			{
				Begin();
			}
		}
		case Phase_Hold:
		{
			if (Waited() > g_Case[g_iCase].hold)
			{
				Look();
				Next();
			}
		}
	}
	return g_iPhase == Phase_Done ? Plugin_Stop : Plugin_Continue;
}

/** The next case of this mode: its player goes to the wall with one weapon in the hand. */
void Next()
{
	int mode = g_bFF2 ? 0 : 1;
	do
	{
		g_iCase++;
	}
	while (g_iCase < g_iCases && g_Case[g_iCase].climbs[mode] < 0);
	if (g_iCase >= g_iCases)
	{
		Finish();
		return;
	}
	int client = Player(g_Case[g_iCase].class, g_Case[g_iCase].boss);
	int last = GetClientOfUserId(g_iWho);
	if (last != 0 && last != client && IsPlayerAlive(last))
	{
		ForcePlayerSuicide(last); // out of the way
	}
	if (client == 0 || !RoundRuns())
	{
		LogState();
		Check(false, "%s: there is a player for it, and the round still runs", g_Case[g_iCase].name);
		Finish();
		return;
	}
	g_iWho = GetClientUserId(client);
	g_flLook[0] = g_Case[g_iCase].pitch;
	for (int slot = 0; slot <= 5; slot++)
	{
		// A bot takes the weapon it likes best, so it keeps only this one, and its melee weapon for the next case.
		if (slot != g_Case[g_iCase].slot && slot != SLOT_MELEE)
		{
			TF2_RemoveWeaponSlot(client, slot);
		}
	}
	TeleportEntity(client, g_flSpot, g_flLook, { 0.0, 0.0, 0.0 });
	Go(Phase_Stand);
}

void Begin()
{
	int client = GetClientOfUserId(g_iWho);
	int weapon = client == 0 ? -1 : GetPlayerWeaponSlot(client, g_Case[g_iCase].slot);
	if (weapon <= 0 || GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") != weapon)
	{
		Check(false, "%s: they hold it", g_Case[g_iCase].name);
		Next();
		return;
	}
	// A climb can lead past a health kit, and the test counts health. A new round brings them back.
	int kit = -1;
	while ((kit = FindEntityByClassname(kit, "item_healthkit_*")) != -1)
	{
		AcceptEntityInput(kit, "Disable");
	}
	if (g_Case[g_iCase].health > 0)
	{
		SetEntityHealth(client, g_Case[g_iCase].health);
	}
	float at[3];
	GetClientAbsOrigin(client, at);
	g_flStart = at[2];
	g_flTop = at[2];
	g_flSpeed = 0.0;
	g_iClimbs = 0;
	g_flLast = 0.0;
	g_flGap = 99.0;
	Go(Phase_Hold);
}

void Look()
{
	Case c;
	c = g_Case[g_iCase];
	int client = GetClientOfUserId(g_iWho);
	int want = c.climbs[g_bFF2 ? 0 : 1];
	int health = client == 0 || !IsPlayerAlive(client) ? 0 : GetClientHealth(client);
	float high = g_flTop - g_flStart;
	if (want == 0)
	{
		Check(g_iClimbs == 0 && high < 50.0, "%s does not climb (%d climbs, %.0f units up)", c.name, g_iClimbs, high);
		return;
	}
	Check(g_iClimbs >= want && high > 150.0, "%s climbs (%d climbs in %.1f seconds, %.0f units up, health %d to %d)",
		c.name, g_iClimbs, c.hold, high, c.health, health);
	if (!g_bFF2)
	{
		Check(health == c.health, "%s: a climb costs no health (%d to %d)", c.name, c.health, health);
		return;
	}
	Check(health == c.health - 15 * g_iClimbs, "%s: each climb costs 15 health (%d climbs, health %d to %d)", c.name, g_iClimbs,
		c.health, health);
	if (want > 1)
	{
		Check(g_flGap > 1.5 && g_flGap < 2.4, "%s: the next climb comes after about 1.56 seconds (%.2f)", c.name, g_flGap);
	}
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (g_iPhase == Phase_Done)
	{
		return Plugin_Continue;
	}
	buttons = 0;
	impulse = 0;
	weapon = 0;
	vel[0] = 0.0;
	vel[1] = 0.0;
	vel[2] = 0.0;
	if (g_iPhase >= Phase_Stand && GetClientUserId(client) == g_iWho && IsPlayerAlive(client))
	{
		angles = g_flLook;
		TeleportEntity(client, NULL_VECTOR, g_flLook, NULL_VECTOR); // a bot hits where its own head looks
		int held = GetPlayerWeaponSlot(client, g_Case[g_iCase].slot);
		if (held > 0 && GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") != held)
		{
			weapon = held; // take it in the hand
		}
		if (g_iPhase == Phase_Hold)
		{
			buttons = IN_ATTACK;
			Measure(client);
		}
	}
	return Plugin_Changed;
}

void Measure(int client)
{
	float at[3], speed[3];
	GetClientAbsOrigin(client, at);
	GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", speed);
	if (at[2] > g_flTop)
	{
		g_flTop = at[2];
	}
	if (speed[2] > 150.0 && speed[2] > g_flSpeed + 100.0)
	{
		float now = GetGameTime();
		if (g_iClimbs > 0 && now - g_flLast < g_flGap)
		{
			g_flGap = now - g_flLast;
		}
		g_iClimbs++;
		g_flLast = now;
	}
	g_flSpeed = speed[2];
}
