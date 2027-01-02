// The target spot of the Idle server (titantf/titan#1754): who stands on it, `!farmspot` (the farm perk
// Teleport) and the natives titan-hire uses (include/titan/idle_farm.inc).

#define FARM_SPOT_RADIUS 200.0 // units around the target spot that count as standing on it
#define FARM_SPOT_WAIT   5.0   // seconds between two !farmspot

static bool s_bVisited; // logged once: !farmspot went to our own target
static int s_iPassed[8]; // what the spot itself is in: a player stands there, so it blocks no player
static int s_iPassedCount;

/** Alive, on a team, and where that team's AFK players stand (the other team's spawn, idle.sp). */
bool FarmSpot_On(int client)
{
	if (!IsOn() || !IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return false;
	}
	int own = TeamIndex(GetClientTeam(client));
	if (own < 0 || IsVectorEmpty(g_SpawnPoints[1 - own]))
	{
		return false;
	}
	float at[3];
	GetClientAbsOrigin(client, at);
	return GetVectorDistance(at, g_SpawnPoints[1 - own]) <= FARM_SPOT_RADIUS;
}

public any Native_OnSpot(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	return client > 0 && client <= MaxClients && FarmSpot_On(client);
}

public any Native_GoToSpot(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	if (client < 1 || client > MaxClients || !IsOn() || !IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return false;
	}
	int own = TeamIndex(GetClientTeam(client));
	if (own < 0 || IsVectorEmpty(g_SpawnPoints[1 - own]))
	{
		return false;
	}
	float noVelocity[3];
	TeleportEntity(client, g_SpawnPoints[1 - own], NULL_VECTOR, noVelocity);
	return true;
}

public Action Command_FarmSpot(int client, int args)
{
	if (client == 0 || !IsIdleServer())
	{
		ReplyToCommand(client, "%s!farmspot works on the Idle server only.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	FarmSpot_Go(client);
	return Plugin_Handled;
}

/** The perk Teleport: next to the targets of the other team, looking at them. All of them stand on one spot. */
void FarmSpot_Go(int client)
{
	if (!FarmPerks_MayUse(client))
	{
		Titan_PrintToChat(client, "You must be alive and on a team for !farmspot.");
		return;
	}
	if (!(FarmPerks_Active(client) & (1 << FarmPerk_Teleport)))
	{
		Titan_PrintToChat(client, "!farmspot is a farm perk. Get Teleport in !farmshop and turn it on.");
		return;
	}
	float now = GetEngineTime();
	if (now - g_Farm[client].spotAt < FARM_SPOT_WAIT && g_Farm[client].spotAt > 0.0)
	{
		Titan_PrintToChat(client, "Wait a few seconds before you use !farmspot again.");
		return;
	}
	bool ours;
	int targets = FarmTarget_Count(client, ours);
	int own = FarmTarget_Find();
	if (targets == 0 && !ours)
	{
		Titan_PrintToChat(client, own != 0 && GetClientTeam(own) == GetClientTeam(client)
			? "The target is on your team right now. Change your team to farm it."
			: "No target that strange weapons count is here right now. They do not count bots.");
		return;
	}
	float spot[3], place[3], angles[3], to[3], noVelocity[3];
	spot = g_SpawnPoints[TeamIndex(GetClientTeam(client))];
	if (!FarmSpot_Place(client, spot, place))
	{
		Titan_PrintToChat(client, "There is no free place next to the targets right now. Try again in a moment.");
		return;
	}
	g_Farm[client].spotAt = now;
	MakeVectorFromPoints(place, spot, to);
	GetVectorAngles(to, angles);
	angles[0] = 0.0;
	TeleportEntity(client, place, angles, noVelocity);
	if (targets > 0)
	{
		Titan_PrintToChat(client, "%d target%s here.", targets, targets == 1 ? " is" : "s are");
		return;
	}
	Titan_PrintPlain(client, "%N is here. Strange weapons count it, because it is a real player.", own);
	if (!s_bVisited)
	{
		s_bVisited = true;
		LogMessage("Farm target: !farmspot took a player to %N, no AFK player stands there", own);
	}
}

/** A place on the ground near `spot`, in the open and with nobody of the other team in it. */
static bool FarmSpot_Place(int client, const float spot[3], float place[3])
{
	static const float distances[] = { 120.0, 180.0, 80.0 };
	float mins[3] = { -25.0, -25.0, 0.0 };
	float maxs[3] = { 25.0, 25.0, 83.0 };
	float start[3], end[3];
	start = spot;
	start[2] += 10.0;
	s_iPassedCount = 0;
	while (s_iPassedCount < sizeof(s_iPassed))
	{
		TR_TraceHullFilter(start, start, mins, maxs, MASK_PLAYERSOLID, Farm_TraceMap);
		int inside = TR_DidHit() ? TR_GetEntityIndex() : 0;
		if (inside <= 0)
		{
			break;
		}
		s_iPassed[s_iPassedCount++] = inside; // props of the map that players walk through
	}
	for (int d = 0; d < sizeof(distances); d++)
	{
		for (int turn = 0; turn < 12; turn++)
		{
			float angle = DegToRad(turn * 30.0);
			end = start;
			end[0] += Cosine(angle) * distances[d];
			end[1] += Sine(angle) * distances[d];
			TR_TraceHullFilter(start, end, mins, maxs, MASK_PLAYERSOLID, Farm_TraceMap);
			if (TR_DidHit())
			{
				continue; // a wall between
			}
			start[0] = end[0];
			start[1] = end[1];
			end[2] -= 90.0;
			TR_TraceHullFilter(start, end, mins, maxs, MASK_PLAYERSOLID, Farm_TraceMap);
			bool ground = TR_DidHit() && !TR_StartSolid();
			TR_GetEndPosition(place);
			start[0] = spot[0];
			start[1] = spot[1];
			if (!ground)
			{
				continue;
			}
			place[2] += 1.0;
			TR_TraceHullFilter(place, place, mins, maxs, MASK_PLAYERSOLID, Farm_TraceOthers, client);
			if (!TR_DidHit())
			{
				return true;
			}
		}
	}
	return false;
}

public bool Farm_TraceMap(int entity, int mask)
{
	return entity == 0 || (entity > MaxClients && !Farm_Passed(entity));
}

/** Players of the same team walk through each other. */
public bool Farm_TraceOthers(int entity, int mask, any client)
{
	if (entity < 1 || entity > MaxClients)
	{
		return Farm_TraceMap(entity, mask);
	}
	return entity != client && GetClientTeam(entity) != GetClientTeam(client);
}

static bool Farm_Passed(int entity)
{
	for (int i = 0; i < s_iPassedCount; i++)
	{
		if (s_iPassed[i] == entity)
		{
			return true;
		}
	}
	return false;
}
