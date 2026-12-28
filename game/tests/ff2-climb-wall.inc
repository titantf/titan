// Where the players of ff2-climb-test.sp stand: it sets g_flSpot and g_flLook of that file, which includes this one.

#define FREE_HEIGHT 300.0 // above the player
#define WALL_HEIGHT 160.0 // in front of them; a climb begins on the floor
#define FROM_WALL 50.0    // from the wall to the middle of the player

/** Sets g_flSpot and g_flLook to a high wall of the map that can be seen from a player or from the middle of the map. */
bool FindWall()
{
	float from[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client))
		{
			GetClientAbsOrigin(client, from);
			if (WallFrom(from))
			{
				return true;
			}
		}
	}
	// Players may still stand in a low room.
	static const char places[][] = { "team_control_point", "item_healthkit_medium", "item_healthkit_small", "item_ammopack_medium", "info_player_teamspawn" };
	int tried;
	for (int i = 0; i < sizeof(places); i++)
	{
		int place = -1;
		while ((place = FindEntityByClassname(place, places[i])) != -1)
		{
			tried++;
			GetEntPropVector(place, Prop_Data, "m_vecAbsOrigin", from);
			if (WallFrom(from))
			{
				return true;
			}
		}
	}
	LogMessage("CL look: no wall from the players and %d places of the map", tried);
	return false;
}

bool WallFrom(const float from[3])
{
	float eye[3], look[3], hit[3], normal[3], spot[3];
	eye = from;
	eye[2] += 70.0;
	for (int turn = 0; turn < 360; turn += 5)
	{
		look[1] = float(turn);
		if (!WallAt(eye, look, 3000.0, hit, normal))
		{
			continue;
		}
		spot = hit;
		spot[0] += normal[0] * FROM_WALL;
		spot[1] += normal[1] * FROM_WALL;
		if (!Stand(spot))
		{
			continue;
		}
		ScaleVector(normal, -1.0);
		GetVectorAngles(normal, look);
		look[0] = 0.0;
		bool good = true;
		float at[3], unused[3];
		for (float up = 40.0; good && up <= WALL_HEIGHT; up += 20.0)
		{
			at = spot;
			at[2] += up;
			good = WallAt(at, look, FROM_WALL + 10.0, hit, unused);
		}
		if (good)
		{
			g_flSpot = spot;
			g_flLook = look;
			LogMessage("CL look: a wall at %.0f %.0f %.0f, yaw %.0f", spot[0], spot[1], spot[2], look[1]);
			return true;
		}
	}
	return false;
}

/** Whether a part of the map itself that stands upright is this near. */
bool WallAt(const float from[3], const float look[3], float near, float hit[3], float normal[3])
{
	TR_TraceRayFilter(from, look, MASK_PLAYERSOLID, RayType_Infinite, NotPlayers);
	if (!TR_DidHit() || TR_GetEntityIndex() != 0 || (TR_GetSurfaceFlags() & (SURF_SKY | SURF_SKY2D)) != 0)
	{
		return false;
	}
	TR_GetEndPosition(hit);
	TR_GetPlaneNormal(null, normal);
	return FloatAbs(normal[2]) < 0.05 && GetVectorDistance(from, hit) <= near;
}

/** Puts the spot on the floor; false when a player has no room there or cannot go up. */
bool Stand(float spot[3])
{
	float mins[3] = { -25.0, -25.0, 0.0 }, maxs[3] = { 25.0, 25.0, 83.0 }, to[3];
	spot[2] -= 40.0;
	to = spot;
	to[2] -= 400.0;
	TR_TraceHullFilter(spot, to, mins, maxs, MASK_PLAYERSOLID, NotPlayers);
	if (TR_StartSolid() || !TR_DidHit())
	{
		return false;
	}
	TR_GetEndPosition(spot);
	spot[2] += 1.0;
	to = spot;
	to[2] += FREE_HEIGHT;
	TR_TraceHullFilter(spot, to, mins, maxs, MASK_PLAYERSOLID, NotPlayers);
	return !TR_StartSolid() && !TR_DidHit();
}

bool NotPlayers(int entity, int mask)
{
	return entity > MaxClients;
}
