// titan-missions: side quest places (#865). Spots come from titan/spots.inc
// (nav mesh, never a spawn room or the map's own objectives); the zone of
// "defend the spot", "capture the point" and "reach extraction" is a beam ring
// on the ground, redrawn every tick, as in Renown's sidequest_zone.inc, and
// each kind dresses it in its own stock TF2 look (a control point, a portal,
// a bomb site; sidequest-look.sp, #1277). The extraction point and the hold
// line are in sidequest-extract.sp and sidequest-line.sp. The races (hot zone,
// crate drop, #941) use the same ring.

#define SQ_BEAM "materials/sprites/laserbeam.vmt"
#define SQ_HALO "materials/sprites/halo01.vmt"

float g_flSqZone[3];
int g_iSqBeam;
int g_iSqHalo;

void SideQuestZone_OnMapStart()
{
	g_iSqBeam = PrecacheModel(SQ_BEAM, true);
	g_iSqHalo = PrecacheModel(SQ_HALO, true);
	SideQuestLook_OnMapStart();
	TitanSpots_OnMapStart();
}

/** The spawn side of `team` (MvM and other one-team modes: any side). */
static TitanSpotSide SideQuestZone_Side(int team)
{
	if (QL_SingleTeam() != -1)
	{
		return TitanSpotSide_Any;
	}
	return team == view_as<int>(TFTeam_Red) ? TitanSpotSide_Red : TitanSpotSide_Blue;
}

/**
 * One spot. `side`: 0 fair to both teams, 1 on the owner team's side, 2 on
 * the enemy's side. False when the map has none.
 */
bool SideQuestZone_Find(float spot[3], int side)
{
	TitanSpotOptions opt;
	opt.Init();
	opt.count = 1;
	if (side == 1)
	{
		opt.side = SideQuestZone_Side(g_iSqTeam);
	}
	else if (side == 2)
	{
		opt.side = SideQuestZone_Side(SideQuest_Enemy(g_iSqTeam));
	}
	float spots[1][3];
	TitanSpotSource sources[1];
	if (TitanSpots_Find(spots, sources, opt) < 1)
	{
		return false;
	}
	spot[0] = spots[0][0];
	spot[1] = spots[0][1];
	spot[2] = spots[0][2];
	return true;
}

/** A start and a goal for the escort, at least `apart` units from each other. */
bool SideQuestZone_FindRoute(float from[3], float to[3], float apart)
{
	for (int tries = 0; tries < 4; tries++)
	{
		if (SideQuestZone_Find(from, 1) && SideQuestZone_Find(to, 2) && GetVectorDistance(from, to) >= apart)
		{
			return true;
		}
	}
	return false;
}

/** Race: a start and a goal at two fair spots, at least `apart` units from each other. */
bool SideQuestZone_FindFairRoute(float from[3], float to[3], float apart)
{
	for (int tries = 0; tries < 4; tries++)
	{
		if (SideQuestZone_Find(from, 0) && SideQuestZone_Find(to, 0) && GetVectorDistance(from, to) >= apart)
		{
			return true;
		}
	}
	return false;
}

/** Moves `spot` down to the ground under it (the world only); unchanged and false when there is none. */
bool SideQuestZone_Floor(float spot[3])
{
	float start[3];
	float end[3];
	start = spot;
	end = spot;
	start[2] += 16.0;
	end[2] -= 4096.0;
	TR_TraceRay(start, end, MASK_SOLID_BRUSHONLY, RayType_EndPoint);
	if (!TR_DidHit())
	{
		return false;
	}
	TR_GetEndPosition(spot);
	return true;
}

// The Civilian and the Engineers never start near or in sight of a living enemy
// (#1091, Renown's rule from renowntf/renown#285; robots count).
#define SQ_NPC_SAFE_DISTANCE 900.0
#define SQ_NPC_SAFE_TRIES 6

/** No living enemy (robots count) within SQ_NPC_SAFE_DISTANCE of `spot` or with a clear line of sight to it. */
bool SideQuestZone_SafeFromEnemy(const float spot[3])
{
	float head[3];
	head[0] = spot[0];
	head[1] = spot[1];
	head[2] = spot[2] + 64.0;
	int enemy = SideQuest_Enemy(g_iSqTeam);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || g_bSqBot[client] || !IsPlayerAlive(client) || GetClientTeam(client) != enemy)
		{
			continue;
		}
		float eye[3];
		GetClientEyePosition(client, eye);
		if (GetVectorDistance(eye, head) < SQ_NPC_SAFE_DISTANCE)
		{
			return false;
		}
		TR_TraceRayFilter(eye, head, MASK_VISIBLE, RayType_EndPoint, TitanSpots_TraceWorld);
		if (TR_GetFraction() >= 1.0)
		{
			return false;
		}
	}
	return true;
}

/** Like SideQuestZone_Find, but only a spot SideQuestZone_SafeFromEnemy accepts. */
bool SideQuestZone_FindSafe(float spot[3], int side)
{
	for (int tries = 0; tries < SQ_NPC_SAFE_TRIES; tries++)
	{
		if (SideQuestZone_Find(spot, side) && SideQuestZone_SafeFromEnemy(spot))
		{
			return true;
		}
	}
	return false;
}

/** Like SideQuestZone_FindRoute, but the start is safe from the enemy. */
bool SideQuestZone_FindSafeRoute(float from[3], float to[3], float apart)
{
	for (int tries = 0; tries < SQ_NPC_SAFE_TRIES; tries++)
	{
		if (SideQuestZone_FindRoute(from, to, apart) && SideQuestZone_SafeFromEnemy(from))
		{
			return true;
		}
	}
	return false;
}

void SideQuestZone_Set(const float spot[3])
{
	g_flSqZone[0] = spot[0];
	g_flSqZone[1] = spot[1];
	g_flSqZone[2] = spot[2];
}

static bool SideQuestZone_Holds(int client)
{
	float pos[3];
	GetClientAbsOrigin(client, pos);
	float dz = pos[2] - g_flSqZone[2];
	if (dz < -SQ_ZONE_HEIGHT || dz > SQ_ZONE_HEIGHT)
	{
		return false;
	}
	pos[2] = g_flSqZone[2];
	return GetVectorDistance(pos, g_flSqZone) <= SQ_ZONE_RADIUS;
}

/**
 * Alive players in the zone: `owners` of the owner team (they become
 * contributors) and `enemies` (robots and bots count, our own bots do not).
 */
void SideQuestZone_Count(int &owners, int &enemies)
{
	int cappers;
	SideQuestZone_CountCappers(owners, enemies, cappers);
}

/**
 * SideQuestZone_Count, and `cappers`: the owners counted as on a TF2 control
 * point, a Scout as two (#1277).
 */
void SideQuestZone_CountCappers(int &owners, int &enemies, int &cappers)
{
	owners = 0;
	enemies = 0;
	cappers = 0;
	int enemy = SideQuest_Enemy(g_iSqTeam);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || g_bSqBot[client] || !IsPlayerAlive(client))
		{
			continue;
		}
		int team = GetClientTeam(client);
		if ((team != g_iSqTeam && team != enemy) || !SideQuestZone_Holds(client))
		{
			continue;
		}
		if (team == g_iSqTeam)
		{
			owners++;
			cappers += TF2_GetPlayerClass(client) == TFClass_Scout ? 2 : 1;
			g_bSqContributor[client] = true;
		}
		else
		{
			enemies++;
		}
	}
}

/**
 * Race (#941): alive players of each team in the zone, `red` and `blu` (our
 * own bots do not count). Humans in it become contributors of their team.
 */
void SideQuestZone_CountTeams(int &red, int &blu)
{
	red = 0;
	blu = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || g_bSqBot[client] || !IsPlayerAlive(client))
		{
			continue;
		}
		int team = GetClientTeam(client);
		if ((team != view_as<int>(TFTeam_Red) && team != view_as<int>(TFTeam_Blue)) || !SideQuestZone_Holds(client))
		{
			continue;
		}
		if (team == view_as<int>(TFTeam_Red))
		{
			red++;
		}
		else
		{
			blu++;
		}
		g_bSqContributor[client] = true; // the end pays humans only
	}
}

/** `team`'s colour (0: gold, nobody holds the race zone), or white. */
static void SideQuestZone_Color(int team, bool white, int color[4])
{
	color[0] = 255;
	color[1] = 255;
	color[2] = 255;
	color[3] = 255;
	if (!white && team == view_as<int>(TFTeam_Red))
	{
		color[1] = 64;
		color[2] = 64;
	}
	else if (!white && team == view_as<int>(TFTeam_Blue))
	{
		color[0] = 80;
		color[1] = 160;
	}
	else if (!white)
	{
		color[1] = 215;
		color[2] = 0;
	}
}

/** The ring in the owner team's colour, white while contested. */
void SideQuestZone_Ring(bool contested)
{
	SideQuestZone_RingFor(g_iSqTeam, contested);
}

/** The ring in `team`'s colour (0: gold), white while contested. */
void SideQuestZone_RingFor(int team, bool contested)
{
	SideQuestLook_Tick(team, contested); // the objective itself shows even with markers off
	if (!SideQuestHud_MarkersOn())
	{
		return;
	}
	int color[4];
	SideQuestZone_Color(team, contested, color);
	float ground[3];
	ground[0] = g_flSqZone[0];
	ground[1] = g_flSqZone[1];
	ground[2] = g_flSqZone[2] + 8.0;
	float width = SQ_ZONE_RADIUS * 2.0;
	TE_SetupBeamRingPoint(ground, width - 1.0, width, g_iSqBeam, g_iSqHalo, 0, 15, SQ_TICK * 2.0 + 0.1, 6.0, 0.0, color, 0, 0);
	TE_SendToAll();
}
