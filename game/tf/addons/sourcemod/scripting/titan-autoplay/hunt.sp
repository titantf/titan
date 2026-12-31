// titan-autoplay: hunt the nearest enemy, the goal when a map or a mode has no other. It is the last goal of the list, so
// "something else for a while" has to be here: another enemy, and without one a look around the map. Before, a bot that
// could not get to an enemy far away took the same one again, for ever (#1417).

#define HUNT_AVOID 25.0      // seconds without the enemy it could not get to
#define HUNT_LOOK 12.0       // most seconds on the way to one place of a look around

static int s_iHunted[MAXPLAYERS + 1];        // user id of the enemy it goes for
static int s_iAvoided[MAXPLAYERS + 1];       // user id of the one it could not get to
static float s_flAvoidUntil[MAXPLAYERS + 1];
static float s_vLookAt[MAXPLAYERS + 1][3];
static float s_flLookUntil[MAXPLAYERS + 1];
static int s_iLeft;                          // trial: enemies left alone
static int s_iLooks;                         // trial: places of looks around

void Hunt_Reset(int client)
{
	s_iHunted[client] = 0;
	s_iAvoided[client] = 0;
	s_flAvoidUntil[client] = 0.0;
	s_flLookUntil[client] = 0.0;
}

/** The nearest enemy, wherever it is, but not the one it could not get to. No enemy: near the hatch, when there is one. */
bool Hunt_Goal(int client, const float origin[3], bool hatch, const float hatchAt[3])
{
	float now = GetGameTime();
	if (!Goal_Allowed(client, Goal_Hunt))
	{
		g_Goal[client].shun = Goal_None;
		s_iAvoided[client] = s_iHunted[client];
		s_flAvoidUntil[client] = now + HUNT_AVOID;
		s_iLeft++;
	}
	int avoided = now < s_flAvoidUntil[client] ? GetClientOfUserId(s_iAvoided[client]) : 0;
	int best = 0;
	bool other = false;
	float bestDist = 1000000.0, at[3];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Sense_IsTarget(client, i))
		{
			continue;
		}
		if (i == avoided)
		{
			other = true;
			continue;
		}
		GetClientAbsOrigin(i, at);
		float dist = GetVectorDistance(origin, at);
		if (dist < bestDist)
		{
			bestDist = dist;
			best = i;
		}
	}
	if (best == 0 && other)
	{
		if (Hunt_Look(client, origin, now))
		{
			return true;
		}
		best = avoided; // nowhere else to go
	}
	if (best == 0)
	{
		if (hatch)
		{
			Goal_Set(client, Goal_Robots, hatchAt, 700.0); // between waves: near the hatch
			return true;
		}
		g_Goal[client].kind = Goal_None;
		return false;
	}
	s_iHunted[client] = GetClientUserId(best);
	GetClientAbsOrigin(best, at);
	Goal_Set(client, Goal_Hunt, at, 250.0);
	return true;
}

/** To a health or ammo pack of the map, any of them: they lie where players walk. */
static bool Hunt_Look(int client, const float origin[3], float now)
{
	bool blocked = !Goal_Allowed(client, Goal_Walk);
	if (blocked || now >= s_flLookUntil[client] || GetVectorDistance(origin, s_vLookAt[client]) < 120.0)
	{
		if (blocked)
		{
			g_Goal[client].shun = Goal_None;
		}
		int count;
		float at[3];
		for (int kind = 0; kind < 2; kind++)
		{
			int pack = -1;
			while ((pack = FindEntityByClassname(pack, kind == 0 ? "item_healthkit_*" : "item_ammopack_*")) != -1)
			{
				GetEntPropVector(pack, Prop_Data, "m_vecAbsOrigin", at);
				if (GetVectorDistance(origin, at) > 300.0 && GetURandomInt() % ++count == 0)
				{
					s_vLookAt[client] = at;
				}
			}
		}
		if (count == 0)
		{
			return false;
		}
		s_flLookUntil[client] = now + HUNT_LOOK;
		s_iLooks++;
	}
	Goal_Set(client, Goal_Walk, s_vLookAt[client], 60.0);
	return true;
}

/** Trial: how often a bot changed its target. */
void Hunt_Report()
{
	LogMessage("trial hunt: %d times an enemy was left alone, %d places looked at instead, %d quiet points left", s_iLeft, s_iLooks, g_iHoldLeft);
	s_iLeft = 0;
	g_iHoldLeft = 0;
	s_iLooks = 0;
}
