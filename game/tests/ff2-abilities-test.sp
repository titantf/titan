// Test plugin of game/tests/ff2-abilities.sh (titantf/titan#3580): the boss abilities of titan-ff2-abilities in the real
// Freak Fortress 2, and the game's speed while they run. Never on a live server.
//
// Bots join and do nothing but what this plugin tells them. In the first round the boss, Ninja Spy with Epic Scout's
// dodge added, strikes a player and then dodges their shots. It starts by itself and logs one "AB ok: <check>" or "AB
// FAILED: <check>" for each check, "AB look: <fact>" for what is only written down, and "AB done".
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdkhooks>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>

#define FF2_RUNS 1
#define SLOT_LIFE_LOST -1
#define SLOT_DODGE 11
#define ROUND_WAIT 240.0 // the map, the bots, the wait for players and the first round
#define HEALTH 5000
#define NEAR 400.0
#define STOP 130.0 // who walks to the other one stops here
#define FORWARD 450.0 // cl_forwardspeed, what a player's own game sends for the forward key

native int FF2_GetBossIndex(int client);
native int FF2_GetRoundState();
native void FF2R_DoBossSlot(int boss, int low, int high = -2147483647);

enum
{
	Phase_Wait = 0, // for a round
	Phase_Stand,    // face to face
	Phase_Strike,
	Phase_Walk,     // the player walks at their normal speed again
	Phase_Again,    // face to face again
	Phase_Dodge,
	Phase_Done
}

int g_iPhase;
float g_flSince;
int g_iBoss;   // userids
int g_iPlayer;
bool g_bBossFires;
bool g_bPlayerFires;
ConVar g_cvTimescale;
bool g_bSlowMotion;
float g_flSlow;       // how fast the player walks in the strike
float g_flNormal;     // and after it
float g_flHitAt;      // seconds after the start, 0 for no hit
float g_flHit;        // damage
float g_flLeap;       // from the player to the boss after the hit
bool g_bStealthed;
float g_flFastest;    // the boss in the dodge
int g_iHitsDodging;
int g_iHitsAfter;

public Plugin myinfo =
{
	name = "Titan test: boss abilities",
	author = "Titan",
	description = "The strike and the dodge of titan-ff2-abilities",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	g_cvTimescale = FindConVar("host_timescale");
	g_cvTimescale.AddChangeHook(OnTimescale);
}

void OnTimescale(ConVar cv, const char[] before, const char[] after)
{
	g_bSlowMotion = true;
	LogMessage("AB look: host_timescale goes from %s to %s", before, after);
}

public void OnMapStart()
{
	CreateTimer(5.0, Timer_Start, _, TIMER_FLAG_NO_MAPCHANGE);
}

Action Timer_Start(Handle timer)
{
	// After this plugin, so that it sees the buttons that this one presses.
	ServerCommand("sm plugins reload titan-ff2-abilities");
	for (int i = 0; i < 4; i++)
	{
		ServerCommand("tf_bot_add 1 scout %s noquota", i == 0 ? "blue" : "red");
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
	LogMessage("AB %s: %s", good ? "ok" : "FAILED", text);
}

void Finish()
{
	Go(Phase_Done);
	Check(!g_bSlowMotion && g_cvTimescale.FloatValue == 1.0, "the game keeps its speed");
	LogMessage("AB done");
}

bool RoundRuns()
{
	return GameRules_GetRoundState() == RoundState_Stalemate && GameRules_GetProp("m_bInWaitingForPlayers", 1) == 0
		&& FF2_GetRoundState() == FF2_RUNS;
}

int Find(bool boss)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && GetClientTeam(client) > 1 && (FF2_GetBossIndex(client) >= 0) == boss)
		{
			return client;
		}
	}
	return 0;
}

Action Timer_Step(Handle timer)
{
	int boss = GetClientOfUserId(g_iBoss);
	int player = GetClientOfUserId(g_iPlayer);
	if (g_iPhase > Phase_Wait && g_iPhase < Phase_Done && (boss == 0 || player == 0 || !IsPlayerAlive(boss) || !IsPlayerAlive(player)))
	{
		Check(false, "part %d: the boss and the player live", g_iPhase);
		Finish();
	}
	switch (g_iPhase)
	{
		case Phase_Wait:
		{
			boss = Find(true);
			player = Find(false);
			if (RoundRuns() && boss != 0 && player != 0)
			{
				g_iBoss = GetClientUserId(boss);
				g_iPlayer = GetClientUserId(player);
				SDKHook(player, SDKHook_OnTakeDamageAlivePost, OnPlayerHurt);
				SDKHook(boss, SDKHook_OnTakeDamageAlivePost, OnBossHurt);
				FaceToFace(boss, player, Phase_Stand);
			}
			else if (Waited() > ROUND_WAIT)
			{
				Check(false, "a round runs (TF2 %d, FF2 %d, boss %d)", view_as<int>(GameRules_GetRoundState()), FF2_GetRoundState(), boss);
				Finish();
			}
		}
		case Phase_Stand:
		{
			if (Waited() > 1.0)
			{
				g_bBossFires = true;
				Go(Phase_Strike);
				FF2R_DoBossSlot(boss, SLOT_LIFE_LOST);
			}
		}
		case Phase_Strike:
		{
			// 2 seconds of it, and one for the end
			if (Waited() > 3.0)
			{
				Check(g_flHit > 800.0, "the boss strikes the player that they look at (%.0f damage)", g_flHit);
				Check(g_flHitAt > 0.4 && g_flHitAt < 1.0, "the strike comes after half a second (%.2f)", g_flHitAt);
				Check(g_flHit > 0.0 && g_flLeap < 100.0, "the boss leaps to the player (%.0f units away)", g_flLeap);
				FaceToFace(boss, player, Phase_Walk);
			}
		}
		case Phase_Walk:
		{
			if (Waited() > 1.5)
			{
				Check(g_flNormal > 350.0, "the player walks at the normal speed after the strike (%.0f)", g_flNormal);
				Check(g_flSlow > 20.0 && g_flSlow < g_flNormal * 0.5, "the player walks slowly in the strike (%.0f)", g_flSlow);
				FaceToFace(boss, player, Phase_Again);
			}
		}
		case Phase_Again:
		{
			if (Waited() > 1.0)
			{
				g_bPlayerFires = true;
				Go(Phase_Dodge);
				FF2R_DoBossSlot(boss, SLOT_DODGE);
			}
		}
		case Phase_Dodge:
		{
			// 3.75 seconds of it, and the shots after it
			if (Waited() > 7.0)
			{
				Check(g_bStealthed, "the boss is hard to see in the dodge");
				float now = GetEntPropFloat(boss, Prop_Send, "m_flMaxspeed");
				Check(g_flFastest > now * 1.05, "the boss runs in the dodge (%.0f, their own speed is %.0f)", g_flFastest, now);
				Check(g_iHitsDodging == 0, "no shot hits in the dodge (%d hits)", g_iHitsDodging);
				Check(g_iHitsAfter > 0, "the same shots hit after it (%d hits)", g_iHitsAfter);
				Check(now < 600.0 && !TF2_IsPlayerInCondition(boss, TFCond_Stealthed), "the dodge ends (speed %.0f)", now);
				Finish();
			}
		}
	}
	return g_iPhase == Phase_Done ? Plugin_Stop : Plugin_Continue;
}

/** Puts the boss at a place with room, and the player in front of them with nothing in between. */
void FaceToFace(int boss, int player, int phase)
{
	static const char places[][] = { "info_player_teamspawn", "item_healthkit_small", "item_healthkit_medium", "item_ammopack_small",
		"item_ammopack_medium", "team_control_point" };
	g_bBossFires = false;
	g_bPlayerFires = false;
	SetEntityHealth(player, HEALTH);
	float from[3];
	GetClientAbsOrigin(boss, from);
	bool done = TryPlace(boss, player, from);
	GetClientAbsOrigin(player, from);
	done = done || TryPlace(boss, player, from);
	for (int i = 0; i < sizeof(places) && !done; i++)
	{
		int entity = -1;
		while (!done && (entity = FindEntityByClassname(entity, places[i])) != -1)
		{
			GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", from);
			done = TryPlace(boss, player, from);
		}
	}
	if (done)
	{
		Go(phase);
		return;
	}
	Check(false, "there is room for the test");
	Finish();
}

bool TryPlace(int boss, int player, const float place[3])
{
	float from[3], to[3], dir[3], angles[3];
	from = place;
	from[2] += 10.0;
	if (Blocked(from, from))
	{
		return false;
	}
	for (int i = 0; i < 24; i++)
	{
		angles[1] = 15.0 * i;
		GetAngleVectors(angles, dir, NULL_VECTOR, NULL_VECTOR);
		ScaleVector(dir, NEAR);
		AddVectors(from, dir, to);
		if (Blocked(from, to))
		{
			continue;
		}
		float below[3];
		below = to;
		below[2] -= 60.0;
		if (!Blocked(to, below))
		{
			continue; // no floor there
		}
		TeleportEntity(boss, from, NULL_VECTOR, { 0.0, 0.0, 0.0 });
		TeleportEntity(player, to, NULL_VECTOR, { 0.0, 0.0, 0.0 });
		LogMessage("AB look: the boss at %.0f %.0f %.0f, the player at %.0f %.0f %.0f", from[0], from[1], from[2], to[0], to[1], to[2]);
		return true;
	}
	return false;
}

bool Blocked(const float from[3], const float to[3])
{
	TR_TraceHullFilter(from, to, { -25.0, -25.0, 0.0 }, { 25.0, 25.0, 83.0 }, MASK_PLAYERSOLID, Filter_NotTheTwo);
	return TR_DidHit();
}

bool Filter_NotTheTwo(int entity, int mask)
{
	return entity < 1 || entity > MaxClients || (entity != GetClientOfUserId(g_iBoss) && entity != GetClientOfUserId(g_iPlayer));
}

public void OnPlayerHurt(int victim, int attacker, int inflictor, float damage, int damagetype)
{
	if (g_iPhase == Phase_Strike && g_flHitAt == 0.0 && GetClientUserId(victim) == g_iPlayer && attacker == GetClientOfUserId(g_iBoss))
	{
		g_flHitAt = Waited();
		g_flHit = damage;
		g_bBossFires = false;
		RequestFrame(Frame_Leap);
	}
}

void Frame_Leap()
{
	int boss = GetClientOfUserId(g_iBoss);
	int player = GetClientOfUserId(g_iPlayer);
	g_flLeap = 9999.0;
	if (boss != 0 && player != 0)
	{
		float a[3], b[3];
		GetClientAbsOrigin(boss, a);
		GetClientAbsOrigin(player, b);
		g_flLeap = GetVectorDistance(a, b);
	}
}

public void OnBossHurt(int victim, int attacker, int inflictor, float damage, int damagetype)
{
	if (g_iPhase != Phase_Dodge || attacker != GetClientOfUserId(g_iPlayer))
	{
		return;
	}
	if (Waited() < 3.7)
	{
		g_iHitsDodging++;
	}
	else
	{
		g_iHitsAfter++;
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
	int boss = GetClientOfUserId(g_iBoss);
	int player = GetClientOfUserId(g_iPlayer);
	if (g_iPhase == Phase_Wait || boss == 0 || player == 0 || (client != boss && client != player) || !IsPlayerAlive(client))
	{
		return Plugin_Changed;
	}
	LookAt(client, client == boss ? player : boss, angles);
	TeleportEntity(client, NULL_VECTOR, angles, NULL_VECTOR); // a bot hits where its own head looks
	if (client == boss ? g_bBossFires : g_bPlayerFires)
	{
		buttons = IN_ATTACK;
	}
	if (g_iPhase == Phase_Strike && client == player && g_flHitAt == 0.0)
	{
		Walk(client, boss, vel, g_flSlow);
	}
	else if (g_iPhase == Phase_Walk && client == player)
	{
		Walk(client, boss, vel, g_flNormal);
	}
	else if (g_iPhase == Phase_Dodge && client == boss && Waited() < 3.5)
	{
		g_bStealthed = g_bStealthed || TF2_IsPlayerInCondition(boss, TFCond_Stealthed);
		Walk(client, player, vel, g_flFastest);
	}
	return Plugin_Changed;
}

/** One step towards the other one. Writes down the most speed over the ground so far. */
void Walk(int client, int target, float vel[3], float &fastest)
{
	float from[3], to[3], moves[3];
	GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", moves);
	moves[2] = 0.0;
	float speed = GetVectorLength(moves);
	if (speed > fastest)
	{
		fastest = speed;
	}
	GetClientAbsOrigin(client, from);
	GetClientAbsOrigin(target, to);
	if (GetVectorDistance(from, to) > STOP)
	{
		vel[0] = FORWARD;
	}
}

void LookAt(int client, int target, float angles[3])
{
	float from[3], to[3], dir[3];
	GetClientEyePosition(client, from);
	GetClientAbsOrigin(target, to);
	to[2] += 40.0;
	SubtractVectors(to, from, dir);
	GetVectorAngles(dir, angles);
	if (angles[0] > 180.0)
	{
		angles[0] -= 360.0;
	}
}
