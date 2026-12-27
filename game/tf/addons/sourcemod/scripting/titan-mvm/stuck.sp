// titan-mvm: a wave robot that tries to walk and gets nowhere no longer holds up the wave (#1543).
// walls.sp only sees a robot whose hull is inside the map. On Estate, charged giants (charge.sp)
// stood free next to a wall and a pillar, too wide to reach the next point of their path, until
// the wave stalled.
//
// Every second of a wave (the same maps as walls.sp, titan_mvm_unstick), each living robot that
// stays within STUCK_STILL_UNITS counts up. Once its own bot reports that it is stuck, and the
// time in stuck-pure.sp is over, it moves to a clear spot that fits its size, further along its
// way to the bomb hatch: at most STUCK_AHEAD units of walking, never past STUCK_HATCH_GAP from the
// hatch. A charged robot goes back to its own size first. Still stuck after STUCK_MOVES moves: it
// is removed, so the wave can end; its bomb drops there. One log line each, with what blocked it.
// Where the map itself held a robot, the next one is moved after STUCK_KNOWN_AFTER seconds (#2085).
// Left alone: robots that do not try to walk, taunt, are stunned or frozen or deploy the bomb,
// tanks (not players), and titan-legends' legends (titan-legends/unstick.sp).
//
// Machine Attacks maps script their own robots, so nothing is moved there. But they count a boss
// as beaten only once no robot is left in its arena, so a plain robot stuck in there hangs the
// mission (#1873). In a boss step of the guide such a robot is removed (Stuck_BossDecide).
// The Adventure of 30 Wave maps are left alone for the same reason, but their Elf Scouts are 8% of
// a player's size and halt at every point of their path, so the last one held up the wave for
// minutes. There a stuck plain robot is removed in every wave, by the same rule.
//
// titan-mvm.sp calls Stuck_Init, Stuck_OnMapStart and Stuck_OnDisconnect.

#define STUCK_STILL_UNITS 48.0
#define STUCK_ASK_AFTER 3      // seconds still before its bot is asked
#define STUCK_FREE_UNITS 300.0 // this far from where it was put, its moves are forgotten
#define STUCK_AHEAD 700.0
#define STUCK_NEAR 64.0        // a spot this close is where it stands already
#define STUCK_HATCH_GAP 400.0
#define STUCK_SPOTS 12
#define STUCK_TOUCH 12.0       // what is this close beside the robot blocks it
#define STUCK_STEP 18.0        // a robot walks up this much
#define STUCK_KNOWN_MAX 16     // spots of this map where the map held a robot
#define STUCK_KNOWN_UP 128.0   // giants hang at different heights there

// Loaded on the spot finder's script entity (titan/spots/path.inc). The clear areas robots reach,
// nearest first by the walk to the hatch; without bomb distances, nearest first around the robot.
static const char STUCK_SCRIPT[] =
	"function TitanStuck_Ahead(x, y, z, most, near, gap, n) {\n"
... "	local p = Vector(x, y, z), all = {}, list = [], s = \"\"\n"
... "	local here = NavMesh.GetNavArea(p, 96.0)\n"
... "	if (here == null)\n"
... "		here = NavMesh.GetNearestNavArea(p, 256.0, false, true)\n"
... "	local from = here == null ? -1 : TitanSpots_Bomb(here)\n"
... "	NavMesh.GetNavAreasInRadius(p, most, all)\n"
... "	foreach (k, a in all) {\n"
... "		if (a.HasAttributeTF(1 | 2) || a.IsDamaging() || a.IsUnderwater() || a.IsBlocked(3, false))\n"
... "			continue\n"
... "		if (a.GetSizeX() < 40 || a.GetSizeY() < 40 || (here != null && here.IsReachableByTeam(3) && !a.IsReachableByTeam(3)))\n"
... "			continue\n"
... "		local c = a.GetCenter(), away = (c - p).Length(), key = away\n"
... "		if (away < near)\n"
... "			continue\n"
... "		if (from > 0) {\n"
... "			local left = TitanSpots_Bomb(a)\n"
... "			key = from - left\n"
... "			if (left < gap || key <= 0 || key > most)\n"
... "				continue\n"
... "		}\n"
... "		list.append([key, c])\n"
... "	}\n"
... "	list.sort(function(u, v) { return u[0] < v[0] ? -1 : (u[0] > v[0] ? 1 : 0) })\n"
... "	for (local i = 0; i < list.len() && i < n; i++)\n"
... "		s += format(\";%.0f %.0f %.0f\", list[i][1].x, list[i][1].y, list[i][1].z)\n"
... "	self.KeyValueFromString(\"targetname\", \"tsk\" + s)\n"
... "}\n";

static int g_iStuckScript = INVALID_ENT_REFERENCE;
static float g_fStuckAnchor[MAXPLAYERS + 1][3];
static float g_fStuckMovedTo[MAXPLAYERS + 1][3];
static int g_iStuckStill[MAXPLAYERS + 1];
static int g_iStuckReports[MAXPLAYERS + 1];
static int g_iStuckMoves[MAXPLAYERS + 1];
static float g_fStuckKnown[STUCK_KNOWN_MAX][3];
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
		Stuck_Remember(view_as<float>({ 691.0, 3768.0, 360.0 })); // its giants spawn too close to a wall
	}
	if (Mvm_MapContains("mvm_") && !Mvm_IsSpecial())
	{
		LogMessage("titan-mvm: stuck robot watch loaded: moved after %d s, removed after %d moves (#1543)", STUCK_AFTER, STUCK_MOVES);
	}
	else if (Mvm_MapContains("mvm_ma_"))
	{
		LogMessage("titan-mvm: stuck robot watch loaded: in boss fights a plain robot stuck for %d s is removed (#1873)", STUCK_WORKER_AFTER);
	}
	else if (Mvm_MapContains("mvm_adventure_of_30wave"))
	{
		LogMessage("titan-mvm: stuck robot watch loaded: a plain robot stuck for %d s is removed, giants stay", STUCK_WORKER_AFTER);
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
}

static bool Stuck_Known(const float at[3])
{
	for (int i = 0; i < g_iStuckKnown; i++)
	{
		if (FloatAbs(at[0] - g_fStuckKnown[i][0]) <= STUCK_STILL_UNITS && FloatAbs(at[1] - g_fStuckKnown[i][1]) <= STUCK_STILL_UNITS
			&& FloatAbs(at[2] - g_fStuckKnown[i][2]) <= STUCK_KNOWN_UP)
		{
			return true;
		}
	}
	return false;
}

static void Stuck_Remember(const float at[3])
{
	if (g_iStuckKnown < STUCK_KNOWN_MAX && !Stuck_Known(at))
	{
		g_fStuckKnown[g_iStuckKnown++] = at;
	}
}

public Action Timer_Stuck(Handle timer)
{
	bool watch = Walls_Watch();
	bool scripted = !watch && Walls_Running()
		&& (Mvm_MapContains("mvm_adventure_of_30wave") || (Mvm_MapContains("mvm_ma_") && Guide_BossFight()));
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

/** A boss fight of a Machine Attacks map (#1873) or a wave of Adventure of 30 Wave: a plain robot that is stuck goes, so it can end. */
static void Stuck_CheckBoss(int client)
{
	float at[3], botSeconds;
	GetClientAbsOrigin(client, at);
	bool keep = GetEntProp(client, Prop_Send, "m_bIsMiniBoss") != 0 || GetEntProp(client, Prop_Data, "m_iMaxHealth") >= STUCK_KEEP_HEALTH;
	if (keep || Stuck_OnPurpose(client, at) || !TitanSpots_BotStuck(client, botSeconds))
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
	if (g_iStuckMoves[client] > 0 && GetVectorDistance(at, g_fStuckMovedTo[client]) > STUCK_FREE_UNITS)
	{
		g_iStuckMoves[client] = 0;
	}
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
	bool known = Stuck_Known(at);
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
		case STUCK_REMOVE: Stuck_Remove(client, at, blocker);
	}
}

static bool Stuck_IsWorker(int client)
{
	TFClassType class = TF2_GetPlayerClass(client);
	return class == TFClass_Sniper || class == TFClass_Engineer || class == TFClass_Spy || class == TFClass_Medic;
}

/** Held in place by the game, a taunt, a stun or the bomb hatch. */
static bool Stuck_OnPurpose(int client, const float at[3])
{
	MoveType move = GetEntityMoveType(client);
	return move == MOVETYPE_NONE || move == MOVETYPE_NOCLIP || (GetEntityFlags(client) & FL_FROZEN) != 0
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
static bool Stuck_Defender(const float at[3], const float mins[3], const float maxs[3], float margin)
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

static void Stuck_Move(int client, const float from[3], const char[] blocker)
{
	int seconds = g_iStuckStill[client];
	g_iStuckStill[client] = 0;
	g_iStuckReports[client] = 0;
	g_iStuckMoves[client]++;
	g_fStuckMovedTo[client] = from;
	Charge_Shrink(client);
	float to[3];
	if (!Stuck_FindSpot(client, from, to))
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
	LogMessage("titan-mvm: robot %N moved after %d s stuck at %.0f %.0f %.0f, blocked by %s, to %.0f %.0f %.0f on %s, mission %s (#1543)",
		client, seconds, from[0], from[1], from[2], blocker, to[0], to[1], to[2], map, mission);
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

/** The first spot ahead with floor and room for the robot at its size now, clear of defenders and hurt triggers. */
static bool Stuck_FindSpot(int client, const float from[3], float spot[3])
{
	float mins[3], maxs[3], centers[STUCK_SPOTS][3];
	Walls_Hull(client, mins, maxs);
	TitanSpots_ReadMap();
	int count = Stuck_Ahead(from, centers);
	for (int i = 0; i < count; i++)
	{
		for (int rise = 0; rise < 3; rise++)
		{
			float top[3];
			top = centers[i];
			top[2] += 2.0 + float(rise) * STUCK_STEP;
			if (Stuck_Landing(top, mins, maxs, spot) && !Stuck_Defender(spot, mins, maxs, 0.0)
				&& !TitanSpots_InTrigger(spot, TITAN_SPOTS_HURTS, 32.0))
			{
				return true;
			}
		}
	}
	return false;
}

static bool Stuck_Landing(const float top[3], const float mins[3], const float maxs[3], float spot[3])
{
	float bottom[3];
	bottom = top;
	bottom[2] -= 100.0;
	Handle trace = TR_TraceHullFilterEx(top, bottom, mins, maxs, MASK_PLAYERSOLID | CONTENTS_TEAM1, Stuck_Solid);
	bool lands = TR_DidHit(trace) && !TR_StartSolid(trace);
	if (lands)
	{
		TR_GetEndPosition(spot, trace);
	}
	delete trace;
	return lands && Stuck_HullClear(spot, mins, maxs);
}

/** The centres of the nav areas ahead of `from`, nearest first. */
static int Stuck_Ahead(const float from[3], float out[STUCK_SPOTS][3])
{
	int ent = TitanSpots_PathScript();
	if (ent == -1)
	{
		return 0;
	}
	int ref = EntIndexToEntRef(ent);
	if (g_iStuckScript != ref)
	{
		SetVariantString(STUCK_SCRIPT);
		AcceptEntityInput(ent, "RunScriptCode");
		g_iStuckScript = ref;
	}
	char cmd[160], reply[512], parts[STUCK_SPOTS + 1][40], xyz[3][14];
	FormatEx(cmd, sizeof(cmd), "TitanStuck_Ahead(%.0f, %.0f, %.0f, %.1f, %.1f, %.1f, %d)", from[0], from[1], from[2], STUCK_AHEAD, STUCK_NEAR, STUCK_HATCH_GAP, STUCK_SPOTS);
	if (!TitanSpots_PathAsk(cmd, reply, sizeof(reply)))
	{
		return 0;
	}
	int count = ExplodeString(reply, ";", parts, sizeof(parts), sizeof(parts[]));
	if (!StrEqual(parts[0], "tsk"))
	{
		return 0;
	}
	int n = 0;
	for (int i = 1; i < count && n < STUCK_SPOTS; i++)
	{
		if (ExplodeString(parts[i], " ", xyz, sizeof(xyz), sizeof(xyz[])) == 3)
		{
			out[n][0] = StringToFloat(xyz[0]);
			out[n][1] = StringToFloat(xyz[1]);
			out[n][2] = StringToFloat(xyz[2]);
			n++;
		}
	}
	return n;
}
