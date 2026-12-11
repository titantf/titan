// titan-mapshot: where the map is played, for the top-down overview.
// The world bounds (worldspawn m_WorldMins/m_WorldMaxs) include the 3D skybox,
// which mappers often build far from the play space, so the overview is
// fitted to the gameplay entities instead: spawns, objectives, spawn rooms,
// lockers, health and ammo. The driver adds a margin, squares the box and
// clamps it to the world bounds. The overview camera sits just under the
// highest sky found straight above those entities.

#define AREA_SURF_SKY2D 0x0002
#define AREA_SURF_SKY   0x0004
#define AREA_TRACE_UP   32768.0
/** Start the sky trace a little above the entity (out of the floor). */
#define AREA_TRACE_LIFT 16.0

static const char g_sAreaClasses[][] = {
	"info_player_teamspawn",
	"team_control_point",
	"trigger_capture_area",
	"item_teamflag",
	"func_capturezone",
	"func_respawnroom",
	"func_regenerate",
	"item_healthkit_small",
	"item_healthkit_medium",
	"item_healthkit_full",
	"item_ammopack_small",
	"item_ammopack_medium",
	"item_ammopack_full",
};

enum struct PlayArea
{
	float mins[3];
	float maxs[3];
	/** Highest sky surface straight above a sample (or the highest ceiling without sky). */
	float sky;
	bool skyFound;
	int samples;
}

/** World-space bounds of an entity: origin plus its collision bounds (brush entities). */
void Area_EntityBounds(int entity, float mins[3], float maxs[3])
{
	float origin[3];
	GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", origin);
	Mapshot_CopyVector(origin, mins);
	Mapshot_CopyVector(origin, maxs);
	if (HasEntProp(entity, Prop_Data, "m_vecMins") && HasEntProp(entity, Prop_Data, "m_vecMaxs"))
	{
		float lo[3], hi[3];
		GetEntPropVector(entity, Prop_Data, "m_vecMins", lo);
		GetEntPropVector(entity, Prop_Data, "m_vecMaxs", hi);
		AddVectors(origin, lo, mins);
		AddVectors(origin, hi, maxs);
	}
}

/** Middle of an entity's world-space bounds. */
void Area_EntityCentre(int entity, float centre[3])
{
	float mins[3], maxs[3];
	Area_EntityBounds(entity, mins, maxs);
	for (int i = 0; i < 3; i++)
	{
		centre[i] = (mins[i] + maxs[i]) * 0.5;
	}
}

/** Height of the first brush straight above `from`; true when it is sky. */
bool Area_TraceUp(const float from[3], float &top)
{
	float start[3], end[3];
	start = from;
	start[2] += AREA_TRACE_LIFT;
	end = start;
	end[2] += AREA_TRACE_UP;
	TR_TraceRay(start, end, MASK_SOLID_BRUSHONLY, RayType_EndPoint);
	if (!TR_DidHit())
	{
		top = end[2];
		return false;
	}
	float hit[3];
	TR_GetEndPosition(hit);
	top = hit[2];
	return (TR_GetSurfaceFlags() & (AREA_SURF_SKY | AREA_SURF_SKY2D)) != 0;
}

/** Bounds of the gameplay entities and the sky above them. */
void Area_Measure(PlayArea area)
{
	area.samples = 0;
	area.skyFound = false;
	area.sky = 0.0;
	float ceiling = -AREA_TRACE_UP;
	for (int c = 0; c < sizeof(g_sAreaClasses); c++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, g_sAreaClasses[c])) != -1)
		{
			float mins[3], maxs[3], centre[3];
			Area_EntityBounds(entity, mins, maxs);
			Area_EntityCentre(entity, centre);
			if (TR_PointOutsideWorld(centre))
			{
				continue;
			}
			for (int i = 0; i < 3; i++)
			{
				if (area.samples == 0 || mins[i] < area.mins[i])
				{
					area.mins[i] = mins[i];
				}
				if (area.samples == 0 || maxs[i] > area.maxs[i])
				{
					area.maxs[i] = maxs[i];
				}
			}
			area.samples++;
			float top;
			if (Area_TraceUp(centre, top))
			{
				if (!area.skyFound || top > area.sky)
				{
					area.sky = top;
				}
				area.skyFound = true;
			}
			else if (top > ceiling)
			{
				ceiling = top;
			}
		}
	}
	if (!area.skyFound)
	{
		area.sky = ceiling;
	}
}

public Action Command_Area(int args)
{
	PlayArea area;
	Area_Measure(area);
	ReplyToCommand(0, "MAPSHOT AREA %d %.1f %.1f %.1f %.1f %.1f %.1f %.1f %d",
		area.samples, area.mins[0], area.mins[1], area.mins[2],
		area.maxs[0], area.maxs[1], area.maxs[2], area.sky, area.skyFound ? 1 : 0);
	float worldMins[3], worldMaxs[3];
	GetEntPropVector(0, Prop_Send, "m_WorldMins", worldMins);
	GetEntPropVector(0, Prop_Send, "m_WorldMaxs", worldMaxs);
	ReplyToCommand(0, "MAPSHOT WORLD %.1f %.1f %.1f %.1f %.1f %.1f",
		worldMins[0], worldMins[1], worldMins[2], worldMaxs[0], worldMaxs[1], worldMaxs[2]);
	ReplyToCommand(0, "MAPSHOT END area");
	return Plugin_Handled;
}
