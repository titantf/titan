// Puts players in the way of the train of cp_orange_transport_alpha3b on a real TF2 server, for game/tests/train-stuck.sh
// (titantf/titan#2913). It runs titan-server/trains.sp itself. Never on a live server.
//   tt_round <name> <health> [uber]   one full trip with everybody at their place, with "uber" under an UberCharge for
//   all of it; `tt_fix` switches trains.sp on
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <titan/common/tf2>

#include "titan-server/trains.sp"

#define PLACES 10
#define TRIP 75.0        // seconds; the train needs about 55 for its way
#define TRACK 7130.0     // y of the straight that the train drives from west to east
#define BEHIND_6 1764.0  // the last wagon is this far behind the engine
#define BEHIND_7 1178.0
#define FAR 420.0        // no part of a wagon is this far from its middle
#define FREE_AFTER 2.0   // seconds after the train has passed

enum { P_Ahead, P_Gap, P_Under, P_Inside, P_Roof }
static const char NAME[PLACES][] = { "front, middle", "front, 40 to the side", "side, 85 left", "side, 85 right", "side, 108 left", "side, 108 right", "between engine and wagon", "under a wagon", "rides in the wagon", "rides on the roof" };
static const int KIND[PLACES] = { P_Ahead, P_Ahead, P_Ahead, P_Ahead, P_Ahead, P_Ahead, P_Gap, P_Under, P_Inside, P_Roof };
static const float ASIDE[PLACES] = { 0.0, 40.0, 85.0, -85.0, 108.0, -108.0, 0.0, 0.0, 0.0, 0.0 };

char g_Round[32];
int g_Health, g_Bot[PLACES];
bool g_Uber, g_Wait, g_Run, g_Placed[PLACES], g_Done[PLACES], g_Touched[PLACES], g_HadUber[PLACES];
float g_Start, g_Died[PLACES], g_Passed[PLACES], g_StuckFrom[PLACES], g_Longest[PLACES];
char g_By[PLACES][64], g_Wall[PLACES][64], g_Thing[PLACES][64];

static const char WAGON[][] = { "train_main", "train_vagon_5", "train_vagon_6", "train_vagon_7" };

public Plugin myinfo = { name = "train stuck test", author = "Titan", description = "", version = "1", url = "https://titan.tf" };

public void OnPluginStart()
{
	Trains_Init();
	RegServerCmd("tt_round", Command_Round);
	RegServerCmd("tt_fix", Command_Fix);
	HookEvent("player_death", Event_Death);
	LogMessage("TT loaded");
}

public void OnClientPutInServer(int client)
{
	SDKHook(client, SDKHook_GetMaxHealth, OnMaxHealth);
}

/** Else the game takes the extra health away in a few seconds. */
public Action OnMaxHealth(int client, int &health)
{
	if (g_Health <= 0) return Plugin_Continue;
	health = g_Health;
	return Plugin_Changed;
}

public Action Command_Fix(int args)
{
	Trains_OnMapStart();
	LogMessage("TT fix on, %d trains", g_Trains.Length);
	return Plugin_Handled;
}

public Action Command_Round(int args)
{
	char health[16];
	GetCmdArg(1, g_Round, sizeof(g_Round));
	GetCmdArg(2, health, sizeof(health));
	g_Health = StringToInt(health);
	g_Uber = args > 2;
	int n = 0;
	for (int client = 1; client <= MaxClients && n < PLACES; client++)
	{
		if (IsClientInGame(client) && IsFakeClient(client) && GetClientTeam(client) == 2)
		{
			TF2_RespawnPlayer(client);
			g_Bot[n++] = client;
		}
	}
	if (n < PLACES)
	{
		LogMessage("TT %s: only %d bots", g_Round, n);
		return Plugin_Handled;
	}
	for (int i = 0; i < PLACES; i++)
	{
		g_Placed[i] = false; g_Done[i] = false; g_Touched[i] = false; g_HadUber[i] = false;
		g_Died[i] = 0.0; g_Passed[i] = 0.0; g_StuckFrom[i] = 0.0; g_Longest[i] = 0.0;
		g_By[i][0] = '\0'; g_Wall[i][0] = '\0'; g_Thing[i][0] = '\0';
	}
	g_Wait = true; g_Run = false;
	return Plugin_Handled;
}

int Wagon(const char[] name)
{
	char have[64];
	int train = -1;
	while ((train = FindEntityByClassname(train, "func_tanktrain")) != -1)
	{
		GetEntPropString(train, Prop_Data, "m_iName", have, sizeof(have));
		if (StrEqual(have, name)) return train;
	}
	return -1;
}

bool Middle(const char[] name, float pos[3])
{
	int train = Wagon(name);
	if (train == -1) return false;
	GetEntPropVector(train, Prop_Data, "m_vecAbsOrigin", pos);
	return true;
}

void Place(int i, float x, float y, float z, bool drop)
{
	float pos[3], down[3], mins[3], maxs[3];
	int client = g_Bot[i];
	pos[0] = x; pos[1] = y; pos[2] = z;
	GetClientMins(client, mins); GetClientMaxs(client, maxs);
	if (drop)
	{
		// The whole body comes down, not only its middle: the ground is not flat. A place in a wall of the tunnel moves
		// to the track until a player fits there, as nobody can stand in the wall.
		for (int step = 0; step < 30; step++)
		{
			down = pos; down[2] -= 400.0;
			TR_TraceHullFilter(pos, down, mins, maxs, MASK_PLAYERSOLID, InTheWay, KIND[i]);
			if (!TR_StartSolid() || KIND[i] != P_Ahead) break;
			pos[1] += pos[1] > TRACK ? -2.0 : 2.0;
		}
		TR_GetEndPosition(pos);
		pos[2] += 1.0;
	}
	// bots can still have one from their first spawn or from the round before
	TF2_RemoveCondition(client, TFCond_UberchargedHidden);
	TF2_RemoveCondition(client, TFCond_Ubercharged);
	SetEntityHealth(client, g_Health > 0 ? g_Health : GetClientHealth(client));
	TeleportEntity(client, pos, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
	if (g_Uber) TF2_AddCondition(client, TFCond_UberchargedHidden, TRIP + 10.0);
	TR_TraceHullFilter(pos, pos, mins, maxs, MASK_PLAYERSOLID, Trains_OnlyMap);
	LogMessage("TT %s | %s | placed at %.0f %.0f %.0f health %d%s%s", g_Round, NAME[i], pos[0], pos[1], pos[2], GetClientHealth(client), TF2_IsPlayerInCondition(client, TFCond_UberchargedHidden) ? " uber" : "", TR_StartSolid() ? " IN THE MAP" : "");
	g_Placed[i] = true;
}

/** Inside a wall of the train or of the map, with a box that is a little smaller than the player's. */
bool Stuck(int i)
{
	int client = g_Bot[i];
	float pos[3], mins[3], maxs[3];
	GetClientAbsOrigin(client, pos); GetClientMins(client, mins); GetClientMaxs(client, maxs);
	for (int a = 0; a < 3; a++) { mins[a] += 0.1; maxs[a] -= 0.1; }
	TR_TraceHullFilter(pos, pos, mins, maxs, MASK_PLAYERSOLID, Walls);
	if (TR_StartSolid())
	{
		GetEntityClassname(TR_GetEntityIndex(), g_Wall[i], sizeof(g_Wall[]));
		return true;
	}
	// The ammo and the weapon that a dead bot beside it dropped hold nobody. The log names them.
	TR_TraceHullFilter(pos, pos, mins, maxs, MASK_PLAYERSOLID, Things);
	if (TR_StartSolid()) GetEntityClassname(TR_GetEntityIndex(), g_Thing[i], sizeof(g_Thing[]));
	return false;
}

public bool Walls(int entity, int mask)
{
	if (entity <= MaxClients || !IsValidEntity(entity)) return entity < 1 || entity > MaxClients;
	char name[64];
	GetEntityClassname(entity, name, sizeof(name));
	return StrContains(name, "func_") == 0 || StrContains(name, "prop_") == 0;
}

public bool Things(int entity, int mask)
{
	return entity > MaxClients && !Walls(entity, mask);
}

/** What a place must be clear of: the map, and in front of the train also its doors and props. */
public bool InTheWay(int entity, int mask, any kind)
{
	return entity == 0 || (kind == P_Ahead && entity > MaxClients);
}

float Nearest(int client)
{
	float pos[3], at[3], best = 99999.0;
	GetClientAbsOrigin(client, pos);
	for (int i = 0; i < sizeof(WAGON); i++)
	{
		if (!Middle(WAGON[i], at)) continue;
		float d = GetVectorDistance(pos, at);
		if (d < best) best = d;
	}
	return best;
}

/** Once a second: a wagon that does not keep up with the engine, and who or what is at it. */
void WatchWagons()
{
	static float next, last[sizeof(WAGON)][3];
	float at[3], moved, engine;
	if (GetGameTime() < next) return;
	next = GetGameTime() + 1.0;
	for (int i = 0; i < sizeof(WAGON); i++)
	{
		if (!Middle(WAGON[i], at)) return;
		moved = GetVectorDistance(at, last[i]);
		last[i] = at;
		if (i == 0) engine = moved;
		else if (engine > 200.0 && engine < 1000.0 && moved < engine * 0.8)
		{
			char near[256];
			Near(at, near, sizeof(near));
			LogMessage("TT behind | %s at %.0f %.0f %.0f moved %.0f, the engine %.0f | %s", WAGON[i], at[0], at[1], at[2], moved, engine, near);
		}
	}
}

void Near(const float at[3], char[] near, int size)
{
	char name[64];
	float pos[3];
	for (int entity = 1; entity < GetMaxEntities(); entity++)
	{
		if (!IsValidEntity(entity) || (entity <= MaxClients && (!IsClientInGame(entity) || !IsPlayerAlive(entity)))) continue;
		GetEntityClassname(entity, name, sizeof(name));
		if (entity > MaxClients && !StrEqual(name, "tf_ammo_pack") && !StrEqual(name, "tf_dropped_weapon") && !StrEqual(name, "tf_ragdoll")) continue;
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", pos);
		if (GetVectorDistance(pos, at) < 400.0) Format(near, size, "%s%s %.0f %.0f %.0f, ", near, name, pos[0], pos[1], pos[2]);
	}
}

public void OnGameFrame()
{
	WatchWagons();
	if (!g_Wait && !g_Run) return;
	float engine[3], wagon[3], now = GetGameTime();
	if (!Middle("train_main", engine)) return;
	bool straight = FloatAbs(engine[1] - TRACK) < 5.0;
	if (g_Wait)
	{
		// the engine is at the start of the straight, with all wagons behind it on the same line
		if (!straight || engine[0] < 8900.0 || engine[0] > 9000.0) return;
		float six[3], seven[3];
		if (!Middle("train_vagon_6", six) || !Middle("train_vagon_7", seven)) return;
		if (FloatAbs(engine[0] - six[0] - BEHIND_6) > 60.0 || FloatAbs(engine[0] - seven[0] - BEHIND_7) > 60.0)
		{
			static float said;
			if (now - said > 30.0) LogMessage("TT %s: waits for the next trip, wagon 6 is at %.0f %.0f %.0f and 7 at %.0f %.0f %.0f", g_Round, six[0], six[1], six[2], seven[0], seven[1], seven[2]);
			said = now;
			return;
		}
		g_Wait = false; g_Run = true; g_Start = now;
		LogMessage("TT %s: the train comes, engine at %.0f %.0f %.0f", g_Round, engine[0], engine[1], engine[2]);
		for (int i = 0; i < PLACES; i++)
		{
			if (KIND[i] == P_Ahead) Place(i, 9700.0 + 130.0 * i, TRACK + ASIDE[i], -480.0, true);
			else if (KIND[i] == P_Gap) Place(i, engine[0] - 288.0, TRACK, -480.0, true);
			else if (KIND[i] == P_Under && Middle("train_vagon_6", wagon)) Place(i, wagon[0], TRACK, -515.0, true);
			else if (KIND[i] == P_Inside && Middle("train_vagon_7", wagon)) Place(i, wagon[0], TRACK, wagon[2] - 70.0, false);
			else if (KIND[i] == P_Roof && Middle("train_vagon_7", wagon)) Place(i, wagon[0], TRACK, wagon[2] + 95.0, false);
		}
		return;
	}
	int open = 0;
	for (int i = 0; i < PLACES; i++)
	{
		if (g_Done[i] || !g_Placed[i]) continue;
		int client = g_Bot[i];
		if (g_Died[i] > 0.0 || !IsPlayerAlive(client)) { Verdict(i, "dead"); continue; }
		if (TF2_IsPlayerInCondition(client, TFCond_UberchargedHidden) || TF2_IsPlayerInCondition(client, TFCond_Ubercharged)) g_HadUber[i] = true;
		float d = Nearest(client);
		bool stuck = Stuck(i);
		if (d < FAR) { g_Touched[i] = true; g_Passed[i] = 0.0; }
		else if (g_Touched[i] && g_Passed[i] == 0.0) g_Passed[i] = now;
		if (!stuck) g_StuckFrom[i] = 0.0;
		else if (g_StuckFrom[i] == 0.0) g_StuckFrom[i] = now;
		if (stuck && now - g_StuckFrom[i] > g_Longest[i]) g_Longest[i] = now - g_StuckFrom[i];
		if (KIND[i] != P_Inside && KIND[i] != P_Roof && g_Passed[i] > 0.0 && now - g_Passed[i] >= FREE_AFTER) { Verdict(i, stuck ? "STUCK" : "free"); continue; }
		if (now - g_Start >= TRIP) { Verdict(i, stuck ? "STUCK" : d < FAR ? "alive with the train" : "free"); continue; }
		open++;
	}
	if (open == 0)
	{
		g_Run = false;
		LogMessage("TT %s: done", g_Round);
	}
}

void Verdict(int i, const char[] what)
{
	float pos[3];
	int client = g_Bot[i];
	GetClientAbsOrigin(client, pos);
	g_Done[i] = true;
	LogMessage("TT %s | %s | %s | after %.1f s, longest inside a wall %.1f s, at %.0f %.0f %.0f, by %s%s%s%s%s%s", g_Round, NAME[i], what,
		(g_Died[i] > 0.0 ? g_Died[i] : GetGameTime()) - g_Start, g_Longest[i], pos[0], pos[1], pos[2], g_By[i][0] ? g_By[i] : "-", g_HadUber[i] ? ", with an UberCharge" : "",
		g_Wall[i][0] ? ", in " : "", g_Wall[i], g_Thing[i][0] ? ", touched " : "", g_Thing[i]);
}

public void Event_Death(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid")), by = event.GetInt("inflictor_entindex");
	for (int i = 0; i < PLACES; i++)
	{
		if (!g_Run || g_Bot[i] != client || !g_Placed[i] || g_Died[i] > 0.0) continue;
		g_Died[i] = GetGameTime();
		if (by < 0 || !IsValidEntity(by) || !GetEntityClassname(by, g_By[i], sizeof(g_By[]))) strcopy(g_By[i], sizeof(g_By[]), "nobody");
	}
}
