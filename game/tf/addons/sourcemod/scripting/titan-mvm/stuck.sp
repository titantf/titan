// titan-mvm: a wave robot that tries to walk and gets nowhere no longer holds up the wave (#1543).
// walls.sp only sees a robot whose hull is inside the map. On Estate, charged giants (charge.sp)
// stood free next to a wall and a pillar, too wide to reach the next point of their path, until
// the wave stalled.
//
// Every second of a wave (the same maps as walls.sp, titan_mvm_unstick), each living robot that
// stays within STUCK_STILL_UNITS counts up. Once its own bot reports that it is stuck, and the
// time in stuck-pure.sp is over, it moves to a clear spot that fits its size, further along its
// way to the bomb hatch (stuck-spot.sp). A charged robot goes back to its own size first. Still
// stuck after STUCK_MOVES moves: it is removed, so the wave can end; its bomb drops there. One log
// line each, with what blocked it.
// Where the map itself held a robot, the next one is moved after STUCK_KNOWN_AFTER seconds (#2085).
// A robot that walks back to the place that held it goes further ahead the next time, and that move
// counts however far it got in between; the next robots held there go that far at once (#3209).
// Left alone: robots that do not try to walk, that the mission gave no speed (Stuck_Rooted), taunt, are stunned or frozen or deploy the bomb,
// tanks (not players), and titan-legends' legends (titan-legends/unstick.sp).
//
// Machine Attacks maps script their own robots, so nothing is moved there. But they count a boss
// as beaten only once no robot is left in its arena, so a plain robot stuck in there hangs the
// mission (#1873). In a boss step of the guide such a robot is removed (Stuck_BossDecide).
// The Adventure of 30 Wave maps count nothing in an arena, their waves end like any other, so their
// robots are moved too (#4188). A giant or boss is never removed there, only moved again. Their
// Elf Scouts (8% of a player's size) halt at every point of their path (#2810), so the moves of a
// robot that small count for its whole life.
//
// titan-mvm.sp calls Stuck_Init, Stuck_OnMapStart and Stuck_OnDisconnect.

#include "titan-mvm/stuck-spot.sp"

#define STUCK_STILL_UNITS 48.0
#define STUCK_ASK_AFTER 3      // seconds still before its bot is asked
#define STUCK_BACK_UNITS 64.0  // this close to the place that held it, it walked back
#define STUCK_FREE_UNITS 300.0 // this far from where it was put, its moves are forgotten
#define STUCK_TOUCH 12.0       // what is this close beside the robot blocks it
#define STUCK_KNOWN_MAX 16     // spots of this map where the map held a robot
#define STUCK_KNOWN_UP 128.0   // giants hang at different heights there
#define STUCK_TINY_SCALE 0.1   // up to this size it halts all the way to the hatch

static float g_fStuckAnchor[MAXPLAYERS + 1][3];
static float g_fStuckMovedTo[MAXPLAYERS + 1][3];
static float g_fStuckFrom[MAXPLAYERS + 1][3]; // the place that held it
static int g_iStuckTimes[MAXPLAYERS + 1];     // moves away from that place in this life
static int g_iStuckStill[MAXPLAYERS + 1];
static int g_iStuckReports[MAXPLAYERS + 1];
static int g_iStuckMoves[MAXPLAYERS + 1];
static float g_fStuckKnown[STUCK_KNOWN_MAX][3];
static int g_iStuckKnownTimes[STUCK_KNOWN_MAX]; // how often one robot walked back there
static int g_iStuckKnown;

void Stuck_Init()
{
	CreateTimer(1.0, Timer_Stuck, _, TIMER_REPEAT);
}

void Stuck_OnMapStart()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Stuck_Forget(client);
	}
	g_iStuckKnown = 0;
	if (Mvm_MapContains("mvm_skullcove"))
	{
		Stuck_Remember(view_as<float>({ 691.0, 3768.0, 360.0 })); // the corner of the ledge at its right spawn (navfix.sp closes it, #4173)
	}
	if (Mvm_MapContains("mvm_adventure_of_30wave"))
	{
		LogMessage("titan-mvm: stuck robot watch loaded: moved after %d s, removed after %d moves, giants only moved", STUCK_AFTER, STUCK_MOVES);
	}
	else if (Mvm_MapContains("mvm_") && !Mvm_IsSpecial())
	{
		LogMessage("titan-mvm: stuck robot watch loaded: moved after %d s, removed after %d moves (#1543)", STUCK_AFTER, STUCK_MOVES);
	}
	else if (Mvm_MapContains("mvm_ma_"))
	{
		LogMessage("titan-mvm: stuck robot watch loaded: in boss fights a plain robot stuck for %d s is removed (#1873)", STUCK_WORKER_AFTER);
	}
}

void Stuck_OnDisconnect(int client)
{
	if (client >= 1 && client <= MaxClients)
	{
		Stuck_Forget(client);
	}
}

static void Stuck_Forget(int client)
{
	g_iStuckStill[client] = 0;
	g_iStuckReports[client] = 0;
	g_iStuckMoves[client] = 0;
	g_iStuckTimes[client] = 0;
}

/** The place in g_fStuckKnown, -1 for a place that is not known. */
static int Stuck_Known(const float at[3])
{
	for (int i = 0; i < g_iStuckKnown; i++)
	{
		if (FloatAbs(at[0] - g_fStuckKnown[i][0]) <= STUCK_STILL_UNITS && FloatAbs(at[1] - g_fStuckKnown[i][1]) <= STUCK_STILL_UNITS
			&& FloatAbs(at[2] - g_fStuckKnown[i][2]) <= STUCK_KNOWN_UP)
		{
			return i;
		}
	}
	return -1;
}

static void Stuck_Remember(const float at[3])
{
	if (g_iStuckKnown < STUCK_KNOWN_MAX && Stuck_Known(at) == -1)
	{
		g_iStuckKnownTimes[g_iStuckKnown] = 0;
		g_fStuckKnown[g_iStuckKnown++] = at;
	}
}

public Action Timer_Stuck(Handle timer)
{
	bool watch = Walls_Watch();
	bool scripted = !watch && Walls_Running() && Mvm_MapContains("mvm_ma_") && Guide_BossFight();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (scripted && Walls_IsRobot(client) && IsPlayerAlive(client))
		{
			Stuck_CheckBoss(client);
			continue;
		}
		if (!watch || !Walls_IsRobot(client) || !IsPlayerAlive(client))
		{
			Stuck_Forget(client);
			continue;
		}
		Stuck_Check(client);
	}
	return Plugin_Continue;
}

/** A giant, a boss or a helper of the mission's story. */
static bool Stuck_IsBoss(int client)
{
	// Its own m_iMaxHealth prop has only the health of its class, not what the mission gives it (#3442).
	return GetEntProp(client, Prop_Send, "m_bIsMiniBoss") != 0 || Extras_MaxHealth(client) >= STUCK_KEEP_HEALTH;
}

/** Never removed, also not by walls.sp: a giant or boss of Adventure of 30 Wave. */
bool Stuck_Keeps(int client)
{
	return Mvm_MapContains("mvm_adventure_of_30wave") && Stuck_IsBoss(client);
}

/** A boss fight of a Machine Attacks map (#1873): a plain robot that is stuck goes, so it can end. */
static void Stuck_CheckBoss(int client)
{
	float at[3], botSeconds;
	GetClientAbsOrigin(client, at);
	bool keep = Stuck_IsBoss(client);
	if (keep || Guide_LaterRoom(at[2]) || Stuck_OnPurpose(client, at) || !TitanSpots_BotStuck(client, botSeconds))
	{
		return;
	}
	int seconds = RoundToFloor(botSeconds);
	if (Stuck_BossDecide(seconds, keep, false) == STUCK_LEAVE)
	{
		return;
	}
	char blocker[64];
	bool patient = Stuck_Blocker(client, at, blocker, sizeof(blocker));
	if (Stuck_BossDecide(seconds, keep, patient) == STUCK_REMOVE)
	{
		g_iStuckStill[client] = seconds;
		Stuck_Remove(client, at, blocker);
	}
}

static void Stuck_Check(int client)
{
	float at[3];
	GetClientAbsOrigin(client, at);
	bool away = GetVectorDistance(at, g_fStuckMovedTo[client]) > STUCK_FREE_UNITS
		&& GetEntPropFloat(client, Prop_Send, "m_flModelScale") > STUCK_TINY_SCALE;
	g_iStuckMoves[client] = Stuck_Moves(g_iStuckMoves[client], Stuck_TimesAt(client, at), away);
	if (GetVectorDistance(at, g_fStuckAnchor[client]) > STUCK_STILL_UNITS || Walls_Handles(client) || Stuck_OnPurpose(client, at))
	{
		g_fStuckAnchor[client] = at;
		g_iStuckStill[client] = 0;
		g_iStuckReports[client] = 0;
		return;
	}
	if (++g_iStuckStill[client] < STUCK_ASK_AFTER)
	{
		return;
	}
	float botSeconds;
	g_iStuckReports[client] = TitanSpots_BotStuck(client, botSeconds) ? g_iStuckReports[client] + 1 : 0;
	bool worker = Stuck_IsWorker(client);
	bool known = Stuck_Known(at) != -1;
	if (Stuck_Decide(g_iStuckStill[client], g_iStuckReports[client], g_iStuckMoves[client], worker, false) == STUCK_LEAVE
		&& (!known || Stuck_KnownDecide(g_iStuckStill[client], g_iStuckReports[client], g_iStuckMoves[client], worker, false) == STUCK_LEAVE))
	{
		return;
	}
	char blocker[64];
	bool patient = Stuck_Blocker(client, at, blocker, sizeof(blocker));
	if (known && Stuck_KnownDecide(g_iStuckStill[client], g_iStuckReports[client], g_iStuckMoves[client], worker, patient) == STUCK_MOVE)
	{
		Stuck_Move(client, at, blocker);
		return;
	}
	switch (Stuck_Decide(g_iStuckStill[client], g_iStuckReports[client], g_iStuckMoves[client], worker, patient))
	{
		case STUCK_MOVE: Stuck_Move(client, at, blocker);
		case STUCK_REMOVE:
		{
			if (Stuck_Keeps(client))
			{
				Stuck_Move(client, at, blocker);
			}
			else
			{
				Stuck_Remove(client, at, blocker);
			}
		}
	}
}

static bool Stuck_IsWorker(int client)
{
	TFClassType class = TF2_GetPlayerClass(client);
	return class == TFClass_Sniper || class == TFClass_Engineer || class == TFClass_Spy || class == TFClass_Medic;
}

/** Held in place by the mission, the game, a taunt, a stun or the bomb hatch. */
static bool Stuck_OnPurpose(int client, const float at[3])
{
	MoveType move = GetEntityMoveType(client);
	return Stuck_Rooted(GetEntPropFloat(client, Prop_Send, "m_flMaxspeed")) || move == MOVETYPE_NONE || move == MOVETYPE_NOCLIP || (GetEntityFlags(client) & FL_FROZEN) != 0
		|| TF2_IsPlayerInCondition(client, TFCond_Taunting) || TF2_IsPlayerInCondition(client, TFCond_Dazed)
		|| TF2_IsPlayerInCondition(client, TFCond_MVMBotRadiowave) || Stuck_AtHatch(client, at);
}

/** A robot with the bomb on the hatch is deploying it. */
static bool Stuck_AtHatch(int client, const float at[3])
{
	if (GetEntPropEnt(client, Prop_Send, "m_hItem") <= 0)
	{
		return false;
	}
	float mins[3], maxs[3];
	Walls_Hull(client, mins, maxs);
	int zone = -1;
	while ((zone = FindEntityByClassname(zone, "func_capturezone")) != -1)
	{
		TR_ClipRayHullToEntity(at, at, mins, maxs, MASK_ALL, zone);
		if (TR_StartSolid() || TR_DidHit())
		{
			return true;
		}
	}
	return false;
}

/** What stops a robot: the map, its props, doors and brushes, and buildings; never players. */
public bool Stuck_Solid(int entity, int contentsMask, any data)
{
	if (entity == 0)
	{
		return true;
	}
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		return false;
	}
	char class[64];
	GetEntityClassname(entity, class, sizeof(class));
	if (StrEqual(class, "func_respawnroomvisualizer") || StrEqual(class, "func_forcefield"))
	{
		return false; // robots walk through their own
	}
	return strncmp(class, "obj_", 4) == 0 || strncmp(class, "prop_", 5) == 0 || strncmp(class, "func_", 5) == 0;
}

/** A hull free of everything a robot cannot walk through, a hair above the floor. */
bool Stuck_HullClear(const float at[3], const float mins[3], const float maxs[3])
{
	float above[3];
	above = at;
	above[2] += 1.0;
	Handle trace = TR_TraceHullFilterEx(above, above, mins, maxs, MASK_PLAYERSOLID | CONTENTS_TEAM1, Stuck_Solid);
	bool clear = !TR_StartSolid(trace) && !TR_DidHit(trace);
	delete trace;
	return clear;
}

/** Names what the robot is in or against; true when that may go on its own (a door, a defender or their building). */
static bool Stuck_Blocker(int client, const float at[3], char[] blocker, int maxlen)
{
	float mins[3], maxs[3], from[3], to[3];
	Walls_Hull(client, mins, maxs);
	if (Stuck_Defender(at, mins, maxs, STUCK_TOUCH))
	{
		strcopy(blocker, maxlen, "a defender");
		return true;
	}
	strcopy(blocker, maxlen, "nothing near it");
	bool door = false;
	from = at;
	from[2] += 1.0;
	for (int side = -1; side < 8; side++)
	{
		if (side == 0)
		{
			from[2] = at[2] + STUCK_STEP;
		}
		float turn = float(side) * FLOAT_PI / 4.0;
		to = from;
		if (side >= 0)
		{
			to[0] += Cosine(turn) * STUCK_TOUCH;
			to[1] += Sine(turn) * STUCK_TOUCH;
		}
		Handle trace = TR_TraceHullFilterEx(from, to, mins, maxs, MASK_PLAYERSOLID | CONTENTS_TEAM1, Stuck_Solid);
		int hit = TR_DidHit(trace) || TR_StartSolid(trace) ? TR_GetEntityIndex(trace) : -1;
		delete trace;
		if (hit < 0)
		{
			continue;
		}
		char class[64] = "the map";
		if (hit > 0)
		{
			GetEntityClassname(hit, class, sizeof(class));
		}
		door = door || StrContains(class, "_door") != -1
			|| (strncmp(class, "obj_", 4) == 0 && GetEntProp(hit, Prop_Send, "m_iTeamNum") == view_as<int>(TFTeam_Red)); // it shoots at it
		if (side < 0)
		{
			FormatEx(blocker, maxlen, "inside %s", class);
			break;
		}
		if (StrEqual(blocker, "nothing near it") || hit > 0)
		{
			strcopy(blocker, maxlen, class); // an entity says more than the map
		}
	}
	return door;
}

/** A living defender within `margin` of a hull at `at`. */
bool Stuck_Defender(const float at[3], const float mins[3], const float maxs[3], float margin)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || !IsPlayerAlive(i) || GetClientTeam(i) != view_as<int>(TFTeam_Red))
		{
			continue;
		}
		float pos[3];
		GetClientAbsOrigin(i, pos);
		if (FloatAbs(pos[0] - at[0]) < maxs[0] + 24.0 + margin && FloatAbs(pos[1] - at[1]) < maxs[1] + 24.0 + margin
			&& pos[2] < at[2] + maxs[2] + margin && pos[2] + 82.0 > at[2] + mins[2] - margin)
		{
			return true;
		}
	}
	return false;
}

/** How often this robot was moved away from here in this life. */
static int Stuck_TimesAt(int client, const float at[3])
{
	return g_iStuckTimes[client] > 0 && GetVectorDistance(at, g_fStuckFrom[client]) <= STUCK_BACK_UNITS ? g_iStuckTimes[client] : 0;
}

static void Stuck_Move(int client, const float from[3], const char[] blocker)
{
	int seconds = g_iStuckStill[client];
	int times = Stuck_TimesAt(client, from);
	g_iStuckStill[client] = 0;
	g_iStuckReports[client] = 0;
	g_iStuckMoves[client]++;
	g_fStuckMovedTo[client] = from;
	if (times == 0)
	{
		g_fStuckFrom[client] = from;
	}
	g_iStuckTimes[client] = times + 1;
	Charge_Shrink(client);
	int back = times, known = Stuck_Known(from);
	if (known != -1)
	{
		back = g_iStuckKnownTimes[known] = back > g_iStuckKnownTimes[known] ? back : g_iStuckKnownTimes[known];
	}
	float to[3];
	if (!Stuck_FindSpot(client, from, float(Stuck_NearUnits(back)), to) && (back == 0 || !Stuck_FindSpot(client, from, float(Stuck_NearUnits(0)), to)))
	{
		LogMessage("titan-mvm: %N stuck %d s at %.0f %.0f %.0f, blocked by %s, no clear spot ahead of it (#1543)", client, seconds, from[0], from[1], from[2], blocker);
		return;
	}
	if (StrContains(blocker, "the map") != -1)
	{
		Stuck_Remember(from);
	}
	TeleportEntity(client, to, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
	g_fStuckAnchor[client] = to;
	g_fStuckMovedTo[client] = to;
	char map[64], mission[64];
	Stuck_Where(map, sizeof(map), mission, sizeof(mission));
	LogMessage("titan-mvm: robot %N moved after %d s stuck at %.0f %.0f %.0f, blocked by %s, to %.0f %.0f %.0f on %s, mission %s, try %d there (#1543)",
		client, seconds, from[0], from[1], from[2], blocker, to[0], to[1], to[2], map, mission, times + 1);
}

static void Stuck_Remove(int client, const float at[3], const char[] blocker)
{
	char map[64], mission[64];
	Stuck_Where(map, sizeof(map), mission, sizeof(mission));
	LogMessage("titan-mvm: robot %N removed so the wave can end after %d s stuck at %.0f %.0f %.0f, blocked by %s, and %d tries to move it, on %s, mission %s (#1543)",
		client, g_iStuckStill[client], at[0], at[1], at[2], blocker, g_iStuckMoves[client], map, mission);
	Stuck_Forget(client);
	ForcePlayerSuicide(client);
}

static void Stuck_Where(char[] map, int mapLen, char[] mission, int missionLen)
{
	GetCurrentMap(map, mapLen);
	Mvm_Popfile(mission, missionLen);
}
