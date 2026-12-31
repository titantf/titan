// titan-mvm: robots of Machine Attacks that start inside the wall of their pen (titantf/titan#5730). On some maps
// (episode 12) robots shoot from small pens of RED's spawn wall (func_respawnroomvisualizer): RED walks through it, a
// robot does not. TF2 puts a robot on the middle of the navigation area at its spawn point and does not look at spawn
// walls there, so in some pens it starts in the wall itself. It cannot move, and TF2 writes "Robot's getting stuck
// with func_respawnroomvisualizer" on every step it tries: up to 20,000 lines a minute. TF2 removes a robot that is
// stuck for 10 seconds only when it stood free before, and this one never did.
//
// Every second of a wave, such a robot is put on the spawn point itself, which is free: where the map wants it.
// walls.sp (robots inside the map) is off on these maps. titan_mvm_unstick 0 turns both off.

#define PENS_CHECK 1.0
#define PENS_REACH 200.0 // its spawn point is not further away
#define PENS_NOT_SOLID 4 // FSOLID_NOT_SOLID: a wall that the map opened

static char s_sPensLogged[PLATFORM_MAX_PATH]; // the map that has its log line

void MaPens_Init()
{
	CreateTimer(PENS_CHECK, Timer_MaPens, _, TIMER_REPEAT);
}

public Action Timer_MaPens(Handle timer)
{
	if (!Mvm_MapContains("mvm_ma_") || !Walls_Running())
	{
		return Plugin_Continue;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Walls_IsRobot(client) && IsPlayerAlive(client) && GetEntityMoveType(client) == MOVETYPE_WALK)
		{
			MaPens_Check(client);
		}
	}
	return Plugin_Continue;
}

static void MaPens_Check(int client)
{
	float at[3], mins[3], maxs[3], spot[3];
	GetClientAbsOrigin(client, at);
	Walls_Hull(client, mins, maxs);
	if (!MaPens_InWall(client, at, mins, maxs) || !MaPens_SpawnPoint(client, at, spot)
		|| MaPens_InWall(client, spot, mins, maxs) || !Stuck_HullClear(spot, mins, maxs))
	{
		return;
	}
	TeleportEntity(client, spot, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (!StrEqual(map, s_sPensLogged))
	{
		s_sPensLogged = map;
		LogMessage("Machine Attacks pens (#5730): %N of %s started in the wall of its pen at %.0f %.0f %.0f and stands on its spawn point now, %.0f %.0f %.0f", client, map, at[0], at[1], at[2], spot[0], spot[1], spot[2]);
	}
}

/** Inside a spawn wall of the other team. */
static bool MaPens_InWall(int client, const float at[3], const float mins[3], const float maxs[3])
{
	int wall = -1;
	while ((wall = FindEntityByClassname(wall, "func_respawnroomvisualizer")) != -1)
	{
		int team = GetEntProp(wall, Prop_Send, "m_iTeamNum");
		if (team <= view_as<int>(TFTeam_Spectator) || team == GetClientTeam(client) || GetEntProp(wall, Prop_Send, "m_usSolidFlags") & PENS_NOT_SOLID)
		{
			continue;
		}
		TR_ClipRayHullToEntity(at, at, mins, maxs, MASK_PLAYERSOLID, wall);
		if (TR_StartSolid())
		{
			return true;
		}
	}
	return false;
}

/** The nearest spawn point of the robot's team. */
static bool MaPens_SpawnPoint(int client, const float at[3], float spot[3])
{
	float best = PENS_REACH, origin[3];
	bool found;
	int point = -1;
	while ((point = FindEntityByClassname(point, "info_player_teamspawn")) != -1)
	{
		if (GetEntProp(point, Prop_Send, "m_iTeamNum") != GetClientTeam(client))
		{
			continue;
		}
		GetEntPropVector(point, Prop_Data, "m_vecAbsOrigin", origin);
		float distance = GetVectorDistance(at, origin);
		if (distance < best)
		{
			best = distance;
			spot = origin;
			found = true;
		}
	}
	return found;
}
