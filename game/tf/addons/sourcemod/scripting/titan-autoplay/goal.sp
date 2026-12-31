// titan-autoplay: where the bot wants to be. Read from the map's own
// entities, so payload, control points, KOTH, CTF and Mann vs. Machine need no
// list of maps. A map or mode without an objective is a deathmatch: hunt.

enum GoalKind
{
	Goal_None = 0,
	Goal_Health,
	Goal_Ammo,
	Goal_Point,      // take or hold a control point
	Goal_Cart,       // push or stop the cart
	Goal_Flag,       // the enemy flag, or home with it
	Goal_Robots,     // MvM: the bomb, the tank or the robots
	Goal_Cash,
	Goal_Hunt,
	Goal_Class,      // set by class.sp (patient, buildings)
	Goal_Page,       // Slender Fortress, set by slender.sp: a page to take
	Goal_Exit,       // the open exit
	Goal_Flee,       // away from the boss
	Goal_Follow,     // stay with a survivor
	Goal_Walk        // nothing to do: look around the map
};

static const char GOAL_NAMES[][] = { "none", "health", "ammo", "point", "cart", "flag", "robots", "cash", "hunt", "class",
	"page", "exit", "flee", "follow", "walk" };

enum struct Goal
{
	GoalKind kind;
	float pos[3];
	float radius;    // close enough
	float next;      // look again at this time
	float shunUntil; // could not get there: something else until then
	GoalKind shun;
}

Goal g_Goal[MAXPLAYERS + 1];

// Shared by everyone, refreshed once a second.
static float s_flReadAt;
static int s_iCart[4] = { -1, ... };      // per team: the cart it pushes
static int s_iPoints;
static float s_vPointPos[8][3];
static int s_iPointOwner[8];
static bool s_bPointFor[8][4];            // [point][team]: this team can take it now
static float s_vPointWas[8][3];           // where the entity of the point was a second ago
static bool s_bPointSeen[8];              // s_vPointWas is filled
static bool s_bPointRides[8];             // it moves with a train or the like: no route leads there
static bool s_bMvM;
static float s_vHatch[3];                 // where the robots carry the bomb
static bool s_bHatch;

void Goal_Reset(int client)
{
	g_Goal[client].kind = Goal_None;
	g_Goal[client].radius = 60.0;
	g_Goal[client].next = 0.0;
	g_Goal[client].shunUntil = 0.0;
	g_Goal[client].shun = Goal_None;
}

void Goal_OnMapStart()
{
	s_flReadAt = -10.0;
	for (int i = 0; i < 8; i++)
	{
		s_bPointSeen[i] = false;
		s_bPointRides[i] = false;
	}
	s_bMvM = GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
	s_bHatch = false;
	int zone = -1;
	while (s_bMvM && (zone = FindEntityByClassname(zone, "func_capturezone")) != -1)
	{
		Sense_Centre(zone, s_vHatch);
		s_bHatch = true;
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		Goal_Reset(i);
	}
}

bool Goal_IsMvM()
{
	return s_bMvM;
}

void Goal_Name(GoalKind kind, char[] buffer, int maxlen)
{
	strcopy(buffer, maxlen, GOAL_NAMES[view_as<int>(kind)]);
}

static void Goal_ReadMap()
{
	float now = GetGameTime();
	if (now - s_flReadAt < 1.0 && now >= s_flReadAt)
	{
		return;
	}
	s_flReadAt = now;
	s_iPoints = 0;
	int res = FindEntityByClassname(-1, "tf_objective_resource");
	if (res != -1 && !s_bMvM)
	{
		int count = GetEntProp(res, Prop_Send, "m_iNumControlPoints");
		s_iPoints = count > 8 ? 8 : count;
		for (int i = 0; i < s_iPoints; i++)
		{
			GetEntPropVector(res, Prop_Send, "m_vCPPositions", s_vPointPos[i], i);
			s_iPointOwner[i] = GetEntProp(res, Prop_Send, "m_iOwner", _, i);
		}
		Goal_ReadRides();
		for (int i = 0; i < s_iPoints; i++)
		{
			for (int team = 2; team <= 3; team++)
			{
				s_bPointFor[i][team] = !s_bPointRides[i] && Goal_CanTake(res, i, team);
			}
		}
	}
	Goal_ReadCarts();
}

/** TF2 names the place where a point began. One on the train of Orange Transport is gone from there (#1417). */
static void Goal_ReadRides()
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "team_control_point")) != -1)
	{
		int index = GetEntProp(entity, Prop_Data, "m_iPointIndex");
		if (index < 0 || index >= 8 || s_bPointRides[index])
		{
			continue;
		}
		float at[3];
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", at);
		if (s_bPointSeen[index] && GetVectorDistance(at, s_vPointWas[index]) > 16.0)
		{
			s_bPointRides[index] = true;
		}
		s_vPointWas[index] = at;
		s_bPointSeen[index] = true;
	}
}

/** Team can start a capture of this point now: not locked, and it owns the points before it. */
static bool Goal_CanTake(int res, int point, int team)
{
	if (s_iPointOwner[point] == team || GetEntProp(res, Prop_Send, "m_bInMiniRound", _, point) == 0
		|| GetEntProp(res, Prop_Send, "m_bCPLocked", _, point) != 0
		|| GetEntProp(res, Prop_Send, "m_bTeamCanCap", _, point + team * 8) == 0)
	{
		return false;
	}
	for (int k = 0; k < 3; k++)
	{
		int before = GetEntProp(res, Prop_Send, "m_iPreviousPoints", _, k + point * 3 + team * 24);
		if (before >= 0 && before < s_iPoints && before != point && s_iPointOwner[before] != team)
		{
			return false;
		}
	}
	return true;
}

/** The dispenser on a payload cart moves with it and belongs to the team that pushes. */
static void Goal_ReadCarts()
{
	for (int team = 0; team < 4; team++)
	{
		s_iCart[team] = -1;
	}
	// Orange Transport has such dispensers on a passing train and on a plane, and all bots ran after them (#1417).
	if (FindEntityByClassname(-1, "team_train_watcher") == -1)
	{
		return;
	}
	float best[4];
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "mapobj_cart_dispenser")) != -1)
	{
		int team = GetEntProp(entity, Prop_Send, "m_iTeamNum");
		if (team != 2 && team != 3)
		{
			continue;
		}
		// Maps with more than one stage have a cart per stage: the one near the next point.
		float at[3], dist = 100000.0;
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", at);
		for (int i = 0; i < s_iPoints; i++)
		{
			float d = GetVectorDistance(at, s_vPointPos[i]);
			if (s_bPointFor[i][team] && d < dist)
			{
				dist = d;
			}
		}
		if (s_iCart[team] == -1 || dist < best[team])
		{
			s_iCart[team] = entity;
			best[team] = dist;
		}
	}
}

void Goal_Set(int client, GoalKind kind, const float pos[3], float radius)
{
	g_Goal[client].kind = kind;
	g_Goal[client].pos = pos;
	g_Goal[client].radius = radius;
}

/** The route to this goal does not work: do something else for a while. */
void Goal_Shun(int client)
{
	g_Goal[client].shun = g_Goal[client].kind;
	g_Goal[client].shunUntil = GetGameTime() + 8.0;
	g_Goal[client].next = 0.0;
}

bool Goal_Allowed(int client, GoalKind kind)
{
	return g_Goal[client].shun != kind || GetGameTime() > g_Goal[client].shunUntil;
}

/** Picks the goal; once a second is enough. */
void Goal_Pick(int client, const float origin[3])
{
	float now = GetGameTime();
	if (now < g_Goal[client].next)
	{
		return;
	}
	g_Goal[client].next = now + 0.8 + 0.02 * float(client % 10);
	if (g_ModeOwn == ModeOwn_Slender)
	{
		Slender_Goal(client, origin);
		return;
	}
	Goal_ReadMap();

	bool fighting = now - g_Sight[client].seenAt < 1.0;
	if (Goal_Supplies(client, origin, fighting) || Class_Goal(client, origin, fighting))
	{
		return;
	}
	if (s_bMvM)
	{
		if (Goal_MvM(client, origin, fighting))
		{
			return;
		}
	}
	else if (Goal_Cartwork(client) || Goal_Flagwork(client, origin) || Goal_Points(client, origin))
	{
		return;
	}
	Goal_Hunting(client, origin);
}

static bool Goal_Supplies(int client, const float origin[3], bool fighting)
{
	int most = GetEntProp(client, Prop_Data, "m_iMaxHealth");
	int health = GetClientHealth(client);
	int pack = -1;
	float at[3];
	if (health * 100 < most * 45 && Goal_Allowed(client, Goal_Health))
	{
		pack = Sense_Pickup(origin, "item_healthkit", fighting ? 700.0 : 1600.0, client);
		if (pack != -1)
		{
			GetEntPropVector(pack, Prop_Data, "m_vecAbsOrigin", at);
			Goal_Set(client, Goal_Health, at, 5.0);
			return true;
		}
	}
	if (Class_NeedsAmmo(client) && Goal_Allowed(client, Goal_Ammo))
	{
		pack = Sense_Pickup(origin, "item_ammopack", 2500.0, client);
		if (pack == -1)
		{
			pack = Sense_Pickup(origin, "tf_ammo_pack", 1500.0, client);
		}
		if (pack != -1)
		{
			GetEntPropVector(pack, Prop_Data, "m_vecAbsOrigin", at);
			Goal_Set(client, Goal_Ammo, at, 5.0);
			return true;
		}
	}
	return false;
}

static bool Goal_Cartwork(int client)
{
	int team = GetClientTeam(client);
	int cart = s_iCart[team];
	if (cart == -1)
	{
		cart = s_iCart[5 - team];
	}
	if (cart == -1 || !Goal_Allowed(client, Goal_Cart))
	{
		return false;
	}
	float at[3];
	GetEntPropVector(cart, Prop_Data, "m_vecAbsOrigin", at);
	at[2] += 10.0;
	Goal_Set(client, Goal_Cart, at, 85.0);
	return true;
}

static bool Goal_Flagwork(int client, const float origin[3])
{
	if (GameRules_GetProp("m_nGameType") != 1 || !Goal_Allowed(client, Goal_Flag))
	{
		return false;
	}
	int team = GetClientTeam(client);
	int flag = -1;
	float at[3];
	while ((flag = FindEntityByClassname(flag, "item_teamflag")) != -1)
	{
		int owner = GetEntPropEnt(flag, Prop_Send, "moveparent");
		int flagTeam = GetEntProp(flag, Prop_Send, "m_iTeamNum");
		if (owner == client)
		{
			int zone = -1;
			while ((zone = FindEntityByClassname(zone, "func_capturezone")) != -1)
			{
				if (GetEntProp(zone, Prop_Send, "m_iTeamNum") == team || GetEntProp(zone, Prop_Send, "m_iTeamNum") == 0)
				{
					Sense_Centre(zone, at);
					Goal_Set(client, Goal_Flag, at, 10.0);
					return true;
				}
			}
		}
		// Every third player chases whoever has our own flag.
		if ((flagTeam != team) != (client % 3 == 0 && Goal_OwnFlagTaken(team)))
		{
			GetEntPropVector(flag, Prop_Data, "m_vecAbsOrigin", at);
			Goal_Set(client, Goal_Flag, at, owner > 0 && owner <= MaxClients && GetClientTeam(owner) == team ? 200.0 : 10.0);
			if (GetVectorDistance(origin, at) > 30.0 || owner > 0)
			{
				return true;
			}
		}
	}
	return false;
}

static bool Goal_OwnFlagTaken(int team)
{
	int flag = -1;
	while ((flag = FindEntityByClassname(flag, "item_teamflag")) != -1)
	{
		if (GetEntProp(flag, Prop_Send, "m_iTeamNum") == team && GetEntProp(flag, Prop_Send, "m_nFlagStatus") != 0)
		{
			return true;
		}
	}
	return false;
}

static bool Goal_Points(int client, const float origin[3])
{
	if (s_iPoints == 0 || !Goal_Allowed(client, Goal_Point))
	{
		return false;
	}
	int team = GetClientTeam(client);
	int best = -1;
	float bestDist = 1000000.0;
	for (int i = 0; i < s_iPoints; i++)
	{
		float dist = GetVectorDistance(origin, s_vPointPos[i]);
		if (s_bPointFor[i][team])
		{
			dist *= 0.7; // taking one comes before holding one
		}
		else if (!s_bPointFor[i][5 - team])
		{
			continue;    // nobody can take it now
		}
		if (dist < bestDist)
		{
			bestDist = dist;
			best = i;
		}
	}
	if (best == -1)
	{
		if (s_iPoints != 1)
		{
			return false;
		}
		best = 0; // KOTH before it unlocks: be there
	}
	// Spread out a little; everybody still stands on the point.
	float at[3];
	at = s_vPointPos[best];
	at[0] += 50.0 * Cosine(float(client) * 2.4);
	at[1] += 50.0 * Sine(float(client) * 2.4);
	at[2] += 12.0;
	Goal_Set(client, Goal_Point, at, 45.0);
	return true;
}

static bool Goal_MvM(int client, const float origin[3], bool fighting)
{
	float at[3];
	if (!fighting && Goal_Allowed(client, Goal_Cash))
	{
		int cash = Sense_Pickup(origin, "item_currencypack", TF2_GetPlayerClass(client) == TFClass_Scout ? 3000.0 : 900.0, client);
		if (cash != -1)
		{
			GetEntPropVector(cash, Prop_Data, "m_vecAbsOrigin", at);
			Goal_Set(client, Goal_Cash, at, 5.0);
			return true;
		}
	}
	if (!Goal_Allowed(client, Goal_Robots))
	{
		return false;
	}
	// The bomb nearest the hatch is the danger, then the tank, then any robot.
	int entity = -1;
	float best = 1000000.0;
	bool found = false;
	while ((entity = FindEntityByClassname(entity, "item_teamflag")) != -1)
	{
		if (GetEntProp(entity, Prop_Send, "m_bDisabled") != 0 || GetEntProp(entity, Prop_Send, "m_nFlagStatus") == 0)
		{
			continue; // still at home
		}
		float pos[3];
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", pos);
		float dist = s_bHatch ? GetVectorDistance(pos, s_vHatch) : GetVectorDistance(pos, origin);
		if (dist < best)
		{
			best = dist;
			at = pos;
			found = true;
		}
	}
	entity = client % 2 == 0 || !found ? FindEntityByClassname(-1, "tank_boss") : -1;
	if (entity != -1)
	{
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", at);
		found = true;
	}
	if (found)
	{
		Goal_Set(client, Goal_Robots, at, 450.0);
		return true;
	}
	return Goal_Hunting(client, origin);
}

/** The nearest enemy, wherever it is. */
bool Goal_Hunting(int client, const float origin[3])
{
	int best = 0;
	float bestDist = 1000000.0, at[3];
	bool shunned = !Goal_Allowed(client, Goal_Hunt);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Sense_IsTarget(client, i))
		{
			continue;
		}
		GetClientAbsOrigin(i, at);
		float dist = GetVectorDistance(origin, at);
		if (dist < bestDist && !(shunned && best == 0 && dist < 400.0))
		{
			bestDist = dist;
			best = i;
		}
	}
	if (best == 0)
	{
		if (s_bMvM && s_bHatch)
		{
			Goal_Set(client, Goal_Robots, s_vHatch, 700.0); // between waves: near the hatch
			return true;
		}
		g_Goal[client].kind = Goal_None;
		return false;
	}
	GetClientAbsOrigin(best, at);
	Goal_Set(client, Goal_Hunt, at, 250.0);
	return true;
}
