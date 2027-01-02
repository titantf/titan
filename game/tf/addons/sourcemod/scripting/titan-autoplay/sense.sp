// titan-autoplay: what the bot sees. Each player looks around five times a
// second, spread over the ticks, with at most SENSE_TRACES traces per look.

#define SENSE_EVERY 0.2
#define SENSE_TRACES 3
#define SENSE_RANGE 2600.0
#define SENSE_NEAR 450.0      // closer than this it notices people behind it too
#define SENSE_LEFT 4          // supplies out of its reach that it remembers
#define SENSE_NODRAW 0x20     // EF_NODRAW: a pickup that was taken

enum struct Sight
{
	int enemy;        // entity reference of the target, INVALID_ENT_REFERENCE without one
	float dist;       // distance to it
	bool visible;     // seen at the last look
	float seenAt;     // game time of the last look that saw it
	float seenPos[3]; // where it was then
	float noticeAt;   // somebody new comes into sight: it takes a moment to see them
	int hurtMate;     // userid of the team mate a Medic heals, 0 without one
	float next;
}

Sight g_Sight[MAXPLAYERS + 1];
static float s_vLeft[MAXPLAYERS + 1][SENSE_LEFT][3]; // the supplies that it leaves alone
static float s_flLeftUntil[MAXPLAYERS + 1][SENSE_LEFT];
int g_iSenseOver; // looks that passed such a supply over, for the trial

void Sense_Reset(int client)
{
	g_Sight[client].enemy = INVALID_ENT_REFERENCE;
	g_Sight[client].visible = false;
	g_Sight[client].seenAt = -10.0;
	g_Sight[client].noticeAt = -10.0;
	g_Sight[client].hurtMate = 0;
	for (int i = 0; i < SENSE_LEFT; i++)
	{
		s_flLeftUntil[client][i] = 0.0;
	}
	g_Sight[client].next = GetGameTime() + 0.01 * float(client % 20);
}

/** The middle of an entity, for aiming and tracing. */
void Sense_Centre(int entity, float out[3])
{
	GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", out);
	if (HasEntProp(entity, Prop_Send, "m_vecMaxs"))
	{
		float mins[3], maxs[3];
		GetEntPropVector(entity, Prop_Send, "m_vecMins", mins);
		GetEntPropVector(entity, Prop_Send, "m_vecMaxs", maxs);
		out[2] += (mins[2] + maxs[2]) * 0.5;
	}
}

public bool Trace_NoPlayers(int entity, int mask, any target)
{
	return entity > MaxClients && entity != target;
}

bool Sense_CanSee(const float eye[3], int entity)
{
	float at[3];
	Sense_Centre(entity, at);
	TR_TraceRayFilter(eye, at, MASK_SHOT, RayType_EndPoint, Trace_NoPlayers, entity);
	return !TR_DidHit();
}

/** An enemy worth shooting: alive, not hidden, not invulnerable. */
bool Sense_IsTarget(int me, int entity)
{
	if (g_ModeOwn == ModeOwn_Slender)
	{
		return Slender_IsTarget(me, entity);
	}
	if (entity <= 0 || !IsValidEntity(entity))
	{
		return false;
	}
	if (entity > MaxClients)
	{
		return GetEntProp(entity, Prop_Send, "m_iTeamNum") != GetClientTeam(me)
			&& GetEntProp(entity, Prop_Data, "m_iHealth") > 0;
	}
	if (entity == me || !IsClientInGame(entity) || !IsPlayerAlive(entity) || GetClientTeam(entity) == GetClientTeam(me)
		|| GetClientTeam(entity) <= view_as<int>(TFTeam_Spectator))
	{
		return false;
	}
	if (TF2_IsPlayerInCondition(entity, TFCond_Cloaked) || TF2_IsPlayerInCondition(entity, TFCond_Ubercharged)
		|| TF2_IsPlayerInCondition(entity, TFCond_UberchargedHidden) || TF2_IsPlayerInCondition(entity, TFCond_Bonked))
	{
		return false;
	}
	// A disguise works on the bot too, until the Spy comes very close.
	if (TF2_IsPlayerInCondition(entity, TFCond_Disguised)
		&& GetEntProp(entity, Prop_Send, "m_nDisguiseTeam") == GetClientTeam(me))
	{
		float a[3], b[3];
		GetClientAbsOrigin(me, a);
		GetClientAbsOrigin(entity, b);
		return GetVectorDistance(a, b, true) < 150.0 * 150.0;
	}
	return true;
}

static void Sense_Offer(int entity, float dist, int near[SENSE_TRACES], float nearDist[SENSE_TRACES])
{
	for (int i = 0; i < SENSE_TRACES; i++)
	{
		if (near[i] == 0 || dist < nearDist[i])
		{
			for (int k = SENSE_TRACES - 1; k > i; k--)
			{
				near[k] = near[k - 1];
				nearDist[k] = nearDist[k - 1];
			}
			near[i] = entity;
			nearDist[i] = dist;
			return;
		}
	}
}

/** After a while without an enemy the first one is seen 0.05 to 0.25 seconds late, as by a person. */
static bool Sense_Notices(int client, float now)
{
	if (now - g_Sight[client].seenAt < 2.0)
	{
		return true;
	}
	if (now - g_Sight[client].noticeAt > 1.0)
	{
		g_Sight[client].noticeAt = now + 0.05 + GetURandomFloat() * 0.2;
	}
	if (now >= g_Sight[client].noticeAt)
	{
		return true;
	}
	g_Sight[client].next = g_Sight[client].noticeAt;
	return false;
}

/** Looks for the nearest enemy in sight; a target keeps for a moment behind cover. */
void Sense_Look(int client, const float eye[3], const float angles[3])
{
	float now = GetGameTime();
	if (now < g_Sight[client].next)
	{
		return;
	}
	g_Sight[client].next = now + SENSE_EVERY;

	float forwardDir[3];
	GetAngleVectors(angles, forwardDir, NULL_VECTOR, NULL_VECTOR);
	int near[SENSE_TRACES];
	float nearDist[SENSE_TRACES], at[3], to[3];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Sense_IsTarget(client, i))
		{
			continue;
		}
		GetClientAbsOrigin(i, at);
		at[2] += 40.0;
		MakeVectorFromPoints(eye, at, to);
		float dist = NormalizeVector(to, to);
		if (dist < SENSE_RANGE && (dist < SENSE_NEAR || GetVectorDotProduct(forwardDir, to) > 0.2))
		{
			Sense_Offer(i, dist, near, nearDist);
		}
	}
	static const char kinds[][] = { "obj_sentrygun", "tank_boss", "obj_teleporter", "obj_dispenser", "headless_hatman", "eyeball_boss", "merasmus" };
	for (int k = 0; k < sizeof(kinds); k++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, kinds[k])) != -1)
		{
			if (!Sense_IsTarget(client, entity) || (k < 4 && k != 1 && GetEntProp(entity, Prop_Send, "m_bPlacing") != 0))
			{
				continue;
			}
			Sense_Centre(entity, at);
			// People first: a building counts as further away than it is.
			float dist = GetVectorDistance(eye, at) + (k == 0 ? 100.0 : 400.0);
			if (dist < SENSE_RANGE)
			{
				Sense_Offer(entity, dist, near, nearDist);
			}
		}
	}
	for (int i = 0; i < SENSE_TRACES && near[i] != 0; i++)
	{
		if (Sense_CanSee(eye, near[i]))
		{
			if (!Sense_Notices(client, now))
			{
				g_Sight[client].visible = false;
				return;
			}
			Sense_Centre(near[i], g_Sight[client].seenPos);
			g_Sight[client].enemy = EntIndexToEntRef(near[i]);
			g_Sight[client].dist = nearDist[i];
			g_Sight[client].visible = true;
			g_Sight[client].seenAt = now;
			return;
		}
	}
	g_Sight[client].visible = false;
	int old = EntRefToEntIndex(g_Sight[client].enemy);
	if (now - g_Sight[client].seenAt > 3.0 || !Sense_IsTarget(client, old))
	{
		g_Sight[client].enemy = INVALID_ENT_REFERENCE;
	}
}

/** The team mate a Medic should heal: hurt and near first, big classes before small ones. */
int Sense_Patient(int client, const float eye[3])
{
	int best = 0;
	float bestScore = -1.0, at[3];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i == client || !IsClientInGame(i) || !IsPlayerAlive(i) || GetClientTeam(i) != GetClientTeam(client)
			|| TF2_IsPlayerInCondition(i, TFCond_Cloaked) || (TitanAfk_Is(i) && !g_bPlaying[i])) // sits in the spawn room
		{
			continue;
		}
		TFClassType class = TF2_GetPlayerClass(i);
		if (class == TFClass_Medic || class == TFClass_Sniper || class == TFClass_Spy)
		{
			continue;
		}
		GetClientAbsOrigin(i, at);
		float dist = GetVectorDistance(eye, at);
		if (dist > 3000.0)
		{
			continue;
		}
		int most = GetEntProp(GetPlayerResourceEntity(), Prop_Send, "m_iMaxHealth", _, i);
		float hurt = 1.0 - float(GetClientHealth(i)) / float(most > 0 ? most : 125);
		float score = 3000.0 - dist + (hurt > 0.0 ? hurt * 1500.0 : 0.0)
			+ (class == TFClass_Heavy || class == TFClass_Soldier || class == TFClass_DemoMan ? 400.0 : 0.0);
		if (score > bestScore)
		{
			bestScore = score;
			best = i;
		}
	}
	return best;
}

/** This player looks for other supplies than the one at `at` for so many seconds. */
void Sense_Leave(int client, const float at[3], float seconds)
{
	int slot = 0;
	for (int i = 0; i < SENSE_LEFT; i++)
	{
		if (GetVectorDistance(at, s_vLeft[client][i]) < 30.0)
		{
			slot = i;
			break;
		}
		if (s_flLeftUntil[client][i] < s_flLeftUntil[client][slot])
		{
			slot = i;
		}
	}
	s_vLeft[client][slot] = at;
	s_flLeftUntil[client][slot] = GetGameTime() + seconds;
}

/**
 * Does it leave the supply at `at` alone now? With room for only one, the second supply out of reach made it go back to
 * the first: a Medic stood above the shaft of Orange Transport for 15 seconds (#1417).
 */
static bool Sense_IsLeft(int client, const float at[3])
{
	float now = GetGameTime();
	for (int i = 0; i < SENSE_LEFT; i++)
	{
		if (now < s_flLeftUntil[client][i] && GetVectorDistance(at, s_vLeft[client][i]) < 30.0)
		{
			return true;
		}
	}
	return false;
}

/** The nearest pickup of a kind ("item_healthkit", "item_ammopack", "item_currencypack") that is there now. */
int Sense_Pickup(const float from[3], const char[] kind, float range, int client)
{
	char classname[40];
	FormatEx(classname, sizeof(classname), "%s*", kind);
	int best = -1, entity = -1;
	float bestDist = range, at[3];
	while ((entity = FindEntityByClassname(entity, classname)) != -1)
	{
		if ((GetEntProp(entity, Prop_Send, "m_fEffects") & SENSE_NODRAW) != 0)
		{
			continue;
		}
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", at);
		float dist = GetVectorDistance(from, at);
		if (dist < bestDist)
		{
			if (Sense_IsLeft(client, at))
			{
				g_iSenseOver++;
				continue;
			}
			bestDist = dist;
			best = entity;
		}
	}
	return best;
}

/** Metal an Engineer carries. */
int Class_Metal(int client)
{
	return GetEntProp(client, Prop_Send, "m_iAmmo", _, 3);
}
