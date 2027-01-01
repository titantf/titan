// titan-mvm: where a stuck robot goes (#1543, stuck.sp decides when): the nearest clear spot that fits
// its size, further along its way to the bomb hatch, at most STUCK_AHEAD units of walking and never
// past STUCK_HATCH_GAP from the hatch. A robot that walked back to the place that held it starts to
// look further away (Stuck_NearUnits, stuck-pure.sp).

#define STUCK_AHEAD 700.0
#define STUCK_HATCH_GAP 400.0
#define STUCK_SPOTS 12
#define STUCK_STEP 18.0        // a robot walks up this much
#define STUCK_BELOW 40.0       // the floor is at most this far under the middle of its nav area (#6762)
#define STUCK_ROOM_RISE 32.0   // the floor of a spawn room can lie a little under its box (#5383)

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

/** The first spot at least `near` ahead with floor and room for the robot at its size now, clear of defenders, their spawn rooms and hurt triggers. */
bool Stuck_FindSpot(int client, const float from[3], float near, float spot[3])
{
	float mins[3], maxs[3], centers[STUCK_SPOTS][3];
	Walls_Hull(client, mins, maxs, true); // a robot that ducks now has to stand up there
	TitanSpots_ReadMap();
	int count = Stuck_Ahead(from, near, centers);
	for (int i = 0; i < count; i++)
	{
		for (int rise = 0; rise < 3; rise++)
		{
			float top[3];
			top = centers[i];
			top[2] += 2.0 + float(rise) * STUCK_STEP;
			if (Stuck_Landing(top, centers[i][2] - STUCK_BELOW, mins, maxs, spot) && !Stuck_Defender(spot, mins, maxs, 0.0)
				&& !Stuck_InRedRoom(spot, mins, maxs) && !TitanSpots_InTrigger(spot, TITAN_SPOTS_HURTS, 32.0))
			{
				return true;
			}
		}
	}
	return false;
}

/** The robot at `spot` would stand in a spawn room of the defenders; the robots' own rooms are fine. */
static bool Stuck_InRedRoom(const float spot[3], const float mins[3], const float maxs[3])
{
	float low[3], high[3];
	low = mins;
	high = maxs;
	low[2] -= STUCK_ROOM_RISE;
	high[2] += STUCK_ROOM_RISE;
	for (int i = 0; i < g_iTitanSpotsTriggerCount[TITAN_SPOTS_ROOMS]; i++)
	{
		int room = g_iTitanSpotsTriggers[TITAN_SPOTS_ROOMS][i];
		if (GetEntProp(room, Prop_Data, "m_iTeamNum") != view_as<int>(TFTeam_Red))
		{
			continue;
		}
		Handle trace = TR_ClipRayHullToEntityEx(spot, spot, low, high, MASK_ALL, room);
		bool inside = TR_StartSolid(trace) || TR_DidHit(trace);
		delete trace;
		if (inside)
		{
			return true;
		}
	}
	return false;
}

/** The floor under `top`, not below `lowest`, where the robot has room. */
static bool Stuck_Landing(const float top[3], float lowest, const float mins[3], const float maxs[3], float spot[3])
{
	float bottom[3];
	bottom = top;
	bottom[2] = lowest;
	Handle trace = TR_TraceHullFilterEx(top, bottom, mins, maxs, MASK_PLAYERSOLID | CONTENTS_TEAM1, Stuck_Solid);
	bool lands = TR_DidHit(trace) && !TR_StartSolid(trace);
	if (lands)
	{
		TR_GetEndPosition(spot, trace);
	}
	delete trace;
	return lands && Stuck_HullClear(spot, mins, maxs) && !Stuck_UnderGround(spot, maxs[2]);
}

/**
 * Terrain is only a surface: a hull that starts in a slope falls through it, onto the map's floor below
 * (#6762). A line down through the place of the robot then still meets the ground.
 */
static bool Stuck_UnderGround(const float spot[3], float height)
{
	float from[3], to[3];
	from = spot;
	from[2] += height - 1.0;
	to = spot;
	to[2] += 1.0;
	Handle trace = TR_TraceRayFilterEx(from, to, MASK_PLAYERSOLID | CONTENTS_TEAM1, RayType_EndPoint, Stuck_Solid);
	bool under = TR_DidHit(trace);
	delete trace;
	return under;
}

/** The centres of the nav areas at least `near` ahead of `from`, nearest first. */
static int Stuck_Ahead(const float from[3], float near, float out[STUCK_SPOTS][3])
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
	FormatEx(cmd, sizeof(cmd), "TitanStuck_Ahead(%.0f, %.0f, %.0f, %.1f, %.1f, %.1f, %d)", from[0], from[1], from[2], STUCK_AHEAD, near, STUCK_HATCH_GAP, STUCK_SPOTS);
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
