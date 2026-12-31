// titan-server: a round start looks at each spawn room once, not once for every spawn point in it (titantf/titan#2834).
//
// At each round start in Mann vs. Machine TF2 marks the spawn rooms in its navigation data (CTFNavMesh::DecorateMesh).
// For every spawn point that is on and stands in a func_respawnroom, it tests up to 5 places of each navigation area in
// that room, with the same answer each time. mvm_radar_b10 has 66 points in a room of half the map: about 0.2 s in one
// frame. TF2 only needs one point of a team in each room, so the others are off while it marks the rooms, and on again
// right after it, before anything else runs. The marks are the same.

#include <profiler>

#define NAVSPAWNS_MARK "CTFNavMesh::DecorateMesh"
/** With more rooms than this all points stay on. */
#define NAVSPAWNS_ROOMS 64

DynamicDetour g_hNavSpawns;
ArrayList g_hNavSpawnsOff;      // references of the spawn points that are off for a moment
Profiler g_hNavSpawnsClock;
int g_iNavSpawnsOn;             // points that were on, the last time
int g_iNavSpawnsLeftOut;        // of them, how many TF2 did not need
bool g_bNavSpawnsLogged;        // on this map

void NavSpawns_Init()
{
	g_hNavSpawnsOff = new ArrayList();
	g_hNavSpawnsClock = new Profiler();
	GameData conf = new GameData("tf2.titan");
	if (conf != null && GetFeatureStatus(FeatureType_Native, "DynamicDetour.FromConf") == FeatureStatus_Available)
	{
		g_hNavSpawns = DynamicDetour.FromConf(conf, NAVSPAWNS_MARK);
	}
	delete conf;
	// The one after it first: points are only switched off when they also come back on.
	if (g_hNavSpawns == null || !g_hNavSpawns.Enable(Hook_Post, Detour_NavSpawnsPost) || !g_hNavSpawns.Enable(Hook_Pre, Detour_NavSpawns))
	{
		LogError("Navigation: %s not hooked, a round start takes longer on maps with many spawn points in a large room (#2834)", NAVSPAWNS_MARK);
	}
}

void NavSpawns_OnMapEnd()
{
	g_bNavSpawnsLogged = false;
}

public MRESReturn Detour_NavSpawns()
{
	g_hNavSpawnsClock.Start();
	NavSpawns_Off();
	return MRES_Ignored;
}

public MRESReturn Detour_NavSpawnsPost()
{
	NavSpawns_On();
	g_hNavSpawnsClock.Stop();
	if (!g_bNavSpawnsLogged && g_iNavSpawnsLeftOut > 0)
	{
		g_bNavSpawnsLogged = true;
		LogMessage("Navigation: spawn rooms marked with %d of %d spawn points in %.1f ms (#2834)",
			g_iNavSpawnsOn - g_iNavSpawnsLeftOut, g_iNavSpawnsOn, g_hNavSpawnsClock.Time * 1000.0);
	}
	return MRES_Ignored;
}

/** Switches off each spawn point that adds no room for its team. */
void NavSpawns_Off()
{
	g_iNavSpawnsOn = 0;
	g_iNavSpawnsLeftOut = 0;
	int rooms[NAVSPAWNS_ROOMS], teams[NAVSPAWNS_ROOMS], count;
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "func_respawnroom")) != -1)
	{
		if (count == NAVSPAWNS_ROOMS)
		{
			return;
		}
		rooms[count++] = entity;
	}
	float origin[3];
	entity = -1;
	while ((entity = FindEntityByClassname(entity, "info_player_teamspawn")) != -1)
	{
		if (GetEntProp(entity, Prop_Data, "m_bDisabled"))
		{
			continue;
		}
		g_iNavSpawnsOn++;
		int team = 1 << (GetEntProp(entity, Prop_Data, "m_iTeamNum") & 31);
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", origin);
		bool needed;
		for (int i = 0; i < count; i++)
		{
			if (!(teams[i] & team) && NavSpawns_IsIn(rooms[i], origin))
			{
				teams[i] |= team;
				needed = true;
			}
		}
		if (!needed)
		{
			g_hNavSpawnsOff.Push(entity); // a spawn point has no edict, so this is a reference already
			SetEntProp(entity, Prop_Data, "m_bDisabled", 1);
			g_iNavSpawnsLeftOut++;
		}
	}
}

void NavSpawns_On()
{
	for (int i = 0; i < g_hNavSpawnsOff.Length; i++)
	{
		int entity = g_hNavSpawnsOff.Get(i);
		if (IsValidEntity(entity))
		{
			SetEntProp(entity, Prop_Data, "m_bDisabled", 0);
		}
	}
	g_hNavSpawnsOff.Clear();
}

/** The test of CBaseTrigger::PointIsWithin. */
bool NavSpawns_IsIn(int room, const float origin[3])
{
	Handle trace = TR_ClipRayToEntityEx(origin, origin, MASK_ALL, RayType_EndPoint, room);
	bool inside = TR_StartSolid(trace);
	delete trace;
	return inside;
}