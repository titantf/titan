// titan-missions: the escort's walk (#865), from Renown's sidequest_escort.inc.
// The route is a nav mesh path from TF2's own VScript NavMesh API, run in
// titan/spots.inc's script entity (no gamedata, nothing client-side). The
// Civilian walks it through OnPlayerRunCmd while an owner is near; when it
// does not get on it jumps, and after a while it is put on its next waypoint. In a PvP
// race (#1274) each team walks its own Civilian on the same route: RED's
// (lane 0, NPC slot 0) from the start to the goal, BLU's (lane 1, slot 1)
// the other way.

#define SQ_PATH_MAX 48
#define SQ_PATH_REACHED 64.0
#define SQ_PATH_GOAL 96.0
#define SQ_ESCORT_SPEED 200.0

float g_flSqPath[SQ_PATH_MAX][3];
int g_iSqPathCount;
float g_flSqPathLength;     // start to goal, for the progress
static int s_iSqPathAt[2];  // the waypoint each lane walks to (in its own order)
static bool s_bSqEscortWalk[2];
static bool s_bSqEscortJump[2];
static float s_flSqStuckLeft[2]; // the least walk that was left, a hop or a stop sets it anew
static float s_flSqStuckSince[2];

// %% is a literal % for FormatEx; the six %.0f are the start and the goal.
stock const char SQ_PATH_SCRIPT[] =
	"local a = NavMesh.GetNearestNavArea(Vector(%.0f, %.0f, %.0f), 512, false, true)\n"
... "local b = NavMesh.GetNearestNavArea(Vector(%.0f, %.0f, %.0f), 512, false, true)\n"
... "local s = \"sqp\"\n"
... "if (a && b) {\n"
... "	local t = {}\n"
... "	if (NavMesh.GetNavAreasFromBuildPath(a, b, b.GetCenter(), 0, %d, false, t)) {\n"
... "		local pts = []\n"
... "		for (local i = t.len() - 1; i >= 0; i--) {\n"
... "			local k = \"area\" + i\n"
... "			if (k in t) pts.append(t[k].GetCenter())\n"
... "		}\n"
... "		if (pts.len() > 1 && (pts[0] - a.GetCenter()).Length() > (pts[pts.len() - 1] - a.GetCenter()).Length()) pts.reverse()\n"
... "		local last = null, got = 0\n"
... "		foreach (p in pts) {\n"
... "			if (got >= 44 || (last != null && (p - last).Length() < 160)) continue\n"
... "			s += format(\";%%.0f %%.0f %%.0f\", p.x, p.y, p.z)\n"
... "			last = p\n"
... "			got++\n"
... "		}\n"
... "		local e = b.GetCenter()\n"
... "		s += format(\";%%.0f %%.0f %%.0f\", e.x, e.y, e.z)\n"
... "	}\n"
... "}\n"
... "self.KeyValueFromString(\"targetname\", s)\n";

/** Asks the nav mesh for a walk from `from` to `to` for `team` (0: the quest team). False without a path. */
bool SideQuestEscort_BuildPath(const float from[3], const float to[3], int team = 0)
{
	SideQuestEscort_Reset();
	g_flSqPathLength = 0.0;
	int ent = TitanSpots_Script();
	if (ent == -1)
	{
		return false;
	}
	char code[2048];
	FormatEx(code, sizeof(code), SQ_PATH_SCRIPT, from[0], from[1], from[2], to[0], to[1], to[2], team > 0 ? team : g_iSqTeam);
	SetVariantString(code);
	AcceptEntityInput(ent, "RunScriptCode");

	char answer[SQ_PATH_MAX * 22 + 8];
	GetEntPropString(ent, Prop_Data, "m_iName", answer, sizeof(answer));
	if (strncmp(answer, "sqp;", 4) != 0)
	{
		return false;
	}
	char points[SQ_PATH_MAX + 1][24];
	int count = ExplodeString(answer, ";", points, sizeof(points), sizeof(points[]));
	char xyz[3][12];
	for (int i = 1; i < count && g_iSqPathCount < SQ_PATH_MAX; i++)
	{
		if (ExplodeString(points[i], " ", xyz, sizeof(xyz), sizeof(xyz[])) != 3)
		{
			continue;
		}
		int at = g_iSqPathCount++;
		for (int axis = 0; axis < 3; axis++)
		{
			g_flSqPath[at][axis] = StringToFloat(xyz[axis]);
		}
		if (at > 0)
		{
			g_flSqPathLength += GetVectorDistance(g_flSqPath[at - 1], g_flSqPath[at]);
		}
	}
	return g_iSqPathCount >= 2 && g_flSqPathLength > 0.0;
}

static float SideQuestEscort_Flat(const float a[3], const float b[3])
{
	float dx = a[0] - b[0];
	float dy = a[1] - b[1];
	return SquareRoot(dx * dx + dy * dy);
}

/** Waypoint `i` of `lane`'s walk: lane 1 walks the route backwards. */
static int SideQuestEscort_Index(int lane, int i)
{
	return lane == 1 ? g_iSqPathCount - 1 - i : i;
}

/** Path still to walk from `pos` on `lane`. */
static float SideQuestEscort_Remaining(const float pos[3], int lane)
{
	float left = GetVectorDistance(pos, g_flSqPath[SideQuestEscort_Index(lane, s_iSqPathAt[lane])]);
	for (int i = s_iSqPathAt[lane] + 1; i < g_iSqPathCount; i++)
	{
		left += GetVectorDistance(g_flSqPath[SideQuestEscort_Index(lane, i - 1)], g_flSqPath[SideQuestEscort_Index(lane, i)]);
	}
	return left;
}

/**
 * One tick: moves the waypoint on, walks only with `near` owners close,
 * handles getting stuck and returns true at the goal. `done` gets the part of
 * the path walked (0 to the path length). `lane` 1 is BLU's walk in a race.
 */
bool SideQuestEscort_Tick(int civilian, int near, float &done, int lane = 0)
{
	float pos[3];
	GetClientAbsOrigin(civilian, pos);
	while (s_iSqPathAt[lane] < g_iSqPathCount - 1 && SideQuestEscort_Flat(pos, g_flSqPath[SideQuestEscort_Index(lane, s_iSqPathAt[lane])]) <= SQ_PATH_REACHED)
	{
		s_iSqPathAt[lane]++;
	}
	int next = SideQuestEscort_Index(lane, s_iSqPathAt[lane]);
	float left = SideQuestEscort_Remaining(pos, lane);
	done = g_flSqPathLength - left;
	if (done < 0.0)
	{
		done = 0.0;
	}
	bool atGoal = s_iSqPathAt[lane] == g_iSqPathCount - 1 && SideQuestEscort_Flat(pos, g_flSqPath[next]) <= SQ_PATH_GOAL;
	s_bSqEscortWalk[lane] = SideQuest_EscortMoves(near, atGoal);
	if (atGoal)
	{
		done = g_flSqPathLength;
		return true;
	}

	float now = GetGameTime();
	if (!s_bSqEscortWalk[lane] || s_flSqStuckSince[lane] == 0.0 || SideQuest_EscortGetsOn(left, s_flSqStuckLeft[lane]))
	{
		s_flSqStuckLeft[lane] = left;
		s_flSqStuckSince[lane] = now;
	}
	else if (now - s_flSqStuckSince[lane] >= 4.0)
	{
		float hop[3];
		hop[0] = g_flSqPath[next][0];
		hop[1] = g_flSqPath[next][1];
		hop[2] = g_flSqPath[next][2] + 16.0;
		float zero[3];
		TeleportEntity(civilian, hop, NULL_VECTOR, zero);
		s_flSqStuckLeft[lane] = SideQuestEscort_Remaining(hop, lane);
		s_flSqStuckSince[lane] = now;
	}
	else if (now - s_flSqStuckSince[lane] >= 2.0)
	{
		s_bSqEscortJump[lane] = true;
	}
	return false;
}

/** OnPlayerRunCmd for a Civilian (slot 0, or slot 1 in a race): face its next waypoint and walk. */
Action SideQuestEscort_RunCmd(int client, int &buttons, float vel[3], float angles[3])
{
	if (g_iSqKind != SQ_KIND_ESCORT || g_iSqPathCount == 0 || client <= 0 || !IsPlayerAlive(client))
	{
		return Plugin_Continue;
	}
	int lane = client == SideQuestNpc_Get(0) ? 0 : (client == SideQuestNpc_Get(1) ? 1 : -1);
	if (lane == -1)
	{
		return Plugin_Continue;
	}
	vel[0] = 0.0;
	vel[1] = 0.0;
	vel[2] = 0.0;
	if (s_bSqEscortWalk[lane])
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		float dir[3];
		MakeVectorFromPoints(pos, g_flSqPath[SideQuestEscort_Index(lane, s_iSqPathAt[lane])], dir);
		dir[2] = 0.0;
		float look[3];
		GetVectorAngles(dir, look);
		angles[0] = 0.0;
		angles[1] = look[1];
		angles[2] = 0.0;
		TeleportEntity(client, NULL_VECTOR, angles, NULL_VECTOR);
		vel[0] = SQ_ESCORT_SPEED;
		if (s_bSqEscortJump[lane])
		{
			buttons |= IN_JUMP;
			s_bSqEscortJump[lane] = false;
		}
	}
	return Plugin_Changed;
}

/** Both lanes back to their first waypoint, standing. */
void SideQuestEscort_Reset()
{
	g_iSqPathCount = 0;
	for (int lane = 0; lane < 2; lane++)
	{
		s_iSqPathAt[lane] = 0;
		s_bSqEscortWalk[lane] = false;
		s_bSqEscortJump[lane] = false;
		s_flSqStuckSince[lane] = 0.0;
	}
}
