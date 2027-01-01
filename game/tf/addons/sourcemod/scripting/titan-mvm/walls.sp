// titan-mvm: a robot inside a wall gets out, or goes (#883, ported from Renown's
// robot_walls.inc, AGPL-3.0). TF2 checks a robot's spawn spot at the size of a normal robot and
// makes it a giant afterwards, so a giant that spawns close to a wall ends up inside it. TF2
// removes a robot that stays inside something for 10 seconds, but that count only starts on a
// tick where the robot was free: a giant in the wall from its first tick is never removed, and
// the wave never ends. A charged robot (charge.sp) grows the same way.
//
// While a wave runs on an mvm_ map (not Machine Attacks or mvm_l6f, which script their own
// robots; Adventure of 30 Wave does not), every WALLS_CHECK seconds each living robot's hull is tested against the
// map. One inside it for WALLS_MOVE_AFTER seconds moves to the nearest spot it fits in, in sight
// of its middle (never through the wall), at most WALLS_MOVES times; one still inside after
// WALLS_REMOVE_AFTER seconds is removed so the wave can end. One log line each.
// titan-legends moves its own legends (titan-legends/unstick.sp); they are left to it.
//
// A robot that stands free but gets nowhere is stuck.sp's (#1543), a tank tank-stuck.sp's (#1853).
//
// titan-mvm.sp calls Walls_Init, Walls_OnMapStart and Walls_OnDisconnect.

#define WALLS_CHECK 2.0
#define WALLS_MOVE_AFTER 3.0
#define WALLS_REMOVE_AFTER 10.0
#define WALLS_MOVES 2
#define WALLS_REACH 288.0  // how far out the search goes, and its steps
#define WALLS_STEP 24.0
#define WALLS_ANGLES 16
#define WALLS_RISE 18.0
#define WALLS_RISES 3
#define WALLS_DROP 160.0

static ConVar g_cvWalls;
static float g_fWallsSince[MAXPLAYERS + 1];  // game time it was first seen inside, 0 not inside
static int g_iWallsMoves[MAXPLAYERS + 1];

void Walls_Init()
{
	g_cvWalls = CreateConVar("titan_mvm_unstick", "1", "Robots stuck during a wave are moved out, or removed so the wave can end: inside a wall (#883), or trying to walk and getting nowhere (#1543) (0 off)", _, true, 0.0, true, 1.0);
	CreateTimer(WALLS_CHECK, Timer_Walls, _, TIMER_REPEAT);
}

void Walls_OnMapStart()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Walls_Forget(client);
	}
}

void Walls_OnDisconnect(int client)
{
	if (client >= 1 && client <= MaxClients)
	{
		Walls_Forget(client);
	}
}

static void Walls_Forget(int client)
{
	g_fWallsSince[client] = 0.0;
	g_iWallsMoves[client] = 0;
}

/** A wave runs on a map where stuck robots are helped (stuck.sp asks too). */
bool Walls_Watch()
{
	return Walls_Running() && (!Mvm_IsSpecial() || Mvm_MapContains("mvm_adventure_of_30wave"));
}

/** The same on every mvm_ map, Machine Attacks too (tank-stuck.sp). */
bool Walls_Running()
{
	return g_cvWalls.BoolValue && Mvm_Playing() && Mvm_MapContains("mvm_")
		&& GameRules_GetRoundState() == RoundState_RoundRunning && !Mission_BetweenWaves();
}

public Action Timer_Walls(Handle timer)
{
	bool watch = Walls_Watch();
	float now = GetGameTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!watch || !Walls_IsRobot(client) || !IsPlayerAlive(client) || !Walls_Inside(client))
		{
			Walls_Forget(client);
			continue;
		}
		if (g_fWallsSince[client] <= 0.0)
		{
			g_fWallsSince[client] = now;
			continue;
		}
		float stuckFor = now - g_fWallsSince[client];
		if (stuckFor >= WALLS_MOVE_AFTER && g_iWallsMoves[client] < WALLS_MOVES)
		{
			g_iWallsMoves[client]++;
			Walls_Free(client);
		}
		else if (stuckFor >= WALLS_REMOVE_AFTER && !Stuck_Keeps(client))
		{
			float at[3];
			GetClientAbsOrigin(client, at);
			LogMessage("titan-mvm: robot %N was inside a wall for %.0f s at %.0f %.0f %.0f and was removed so the wave can end (#883)", client, stuckFor, at[0], at[1], at[2]);
			Walls_Forget(client);
			ForcePlayerSuicide(client);
		}
	}
	return Plugin_Continue;
}

/** A living BLU bot that is not a titan-legends legend (those move on their own). */
bool Walls_IsRobot(int client)
{
	if (!IsClientInGame(client) || !IsFakeClient(client) || IsClientSourceTV(client) || IsClientReplay(client)
		|| GetClientTeam(client) != view_as<int>(TFTeam_Blue))
	{
		return false;
	}
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	return !Charge_IsLegendName(name);
}

/** Moves the robot to the nearest spot it fits in; false when there is none. */
static bool Walls_Free(int client)
{
	float from[3], to[3];
	GetClientAbsOrigin(client, from);
	if (!Walls_FindExit(client, to))
	{
		return false;
	}
	float still[3];
	TeleportEntity(client, to, NULL_VECTOR, still);
	LogMessage("titan-mvm: robot %N was inside a wall and was moved from %.0f %.0f %.0f to %.0f %.0f %.0f (#883)", client, from[0], from[1], from[2], to[0], to[1], to[2]);
	return true;
}

/** The hull TF2 moves this robot with: a normal robot's, times its size. */
void Walls_Hull(int client, float mins[3], float maxs[3], bool standing = false)
{
	mins[0] = -24.0;
	mins[1] = -24.0;
	mins[2] = 0.0;
	maxs[0] = 24.0;
	maxs[1] = 24.0;
	maxs[2] = !standing && (GetEntityFlags(client) & FL_DUCKING) ? 62.0 : 82.0;
	float scale = GetEntPropFloat(client, Prop_Send, "m_flModelScale");
	if (scale > 0.0)
	{
		ScaleVector(mins, scale);
		ScaleVector(maxs, scale);
	}
}

/** Inside the map now: this file moves it, stuck.sp leaves it. */
bool Walls_Handles(int client)
{
	return g_fWallsSince[client] > 0.0;
}

static bool Walls_Inside(int client)
{
	MoveType move = GetEntityMoveType(client);
	if (move == MOVETYPE_NOCLIP || move == MOVETYPE_NONE)
	{
		return false;
	}
	float at[3], mins[3], maxs[3];
	GetClientAbsOrigin(client, at);
	Walls_Hull(client, mins, maxs);
	return Walls_HullInside(at, mins, maxs);
}

/** The map itself: its walls, floors and static props. */
public bool Walls_MapOnly(int entity, int contentsMask, any data)
{
	return entity == 0;
}

static bool Walls_HullInside(const float at[3], const float mins[3], const float maxs[3])
{
	Handle trace = TR_TraceHullFilterEx(at, at, mins, maxs, MASK_PLAYERSOLID, Walls_MapOnly);
	bool inside = TR_StartSolid(trace);
	delete trace;
	return inside;
}

/**
 * The nearest spot with room for the robot and ground under it, in sight of the robot's middle,
 * so the other side of a wall is never taken. The middle is that of a normal-size robot: that much
 * was free when TF2 spawned it.
 */
static bool Walls_FindExit(int client, float spot[3])
{
	float from[3], mins[3], maxs[3];
	GetClientAbsOrigin(client, from);
	Walls_Hull(client, mins, maxs);
	float middle[3];
	middle = from;
	middle[2] += 41.0;
	if (TR_PointOutsideWorld(middle))
	{
		return false;
	}
	for (float reach = 0.0; reach <= WALLS_REACH; reach += WALLS_STEP)
	{
		int angles = reach > 0.0 ? WALLS_ANGLES : 1;
		for (int index = 0; index < angles; index++)
		{
			float turn = float(index) * 2.0 * FLOAT_PI / float(WALLS_ANGLES);
			float aside[3];
			aside[0] = middle[0] + Cosine(turn) * reach;
			aside[1] = middle[1] + Sine(turn) * reach;
			aside[2] = middle[2];
			if (reach > 0.0 && !Walls_SightClear(middle, aside))
			{
				continue;
			}
			for (int rise = 0; rise < WALLS_RISES; rise++)
			{
				float top[3];
				top = aside;
				top[2] = from[2] + 1.0 + float(rise) * WALLS_RISE;
				if (Walls_Landing(top, mins, maxs, spot))
				{
					return true;
				}
			}
		}
	}
	return false;
}

static bool Walls_SightClear(const float from[3], const float to[3])
{
	Handle trace = TR_TraceRayFilterEx(from, to, MASK_PLAYERSOLID, RayType_EndPoint, Walls_MapOnly);
	bool clear = !TR_DidHit(trace);
	delete trace;
	return clear;
}

/** The floor under a spot the whole robot fits in. */
static bool Walls_Landing(const float top[3], const float mins[3], const float maxs[3], float spot[3])
{
	float bottom[3];
	bottom = top;
	bottom[2] -= WALLS_DROP;
	Handle trace = TR_TraceHullFilterEx(top, bottom, mins, maxs, MASK_PLAYERSOLID, Walls_MapOnly);
	bool lands = TR_DidHit(trace) && !TR_StartSolid(trace);
	if (lands)
	{
		TR_GetEndPosition(spot, trace);
	}
	delete trace;
	spot[2] += 1.0; // a hair above the floor, so the robot does not start in it
	return lands && !Walls_HullInside(spot, mins, maxs);
}
