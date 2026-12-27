// titan-server: a train of the map leaves nobody stuck (titantf/titan#2913).
//
// A map can let its train go on through a player (spawnflag 512 of func_tracktrain and func_tanktrain). The game then
// never gives the train's own damage, so only the hurt zone at its nose kills. A player with 210,000 health of an x1000
// weapon lives through that zone, and a player hit from the side is not in it: both end up inside the train, or in the
// ground behind it, and cannot walk out.
//
// On such a map a player who is inside the train, or inside the ground up to 3 seconds after they were in the train, for
// half a second dies. The hurt zones of the train that kill a normal player kill everyone. Who rides in or on
// a wagon is not inside its walls and stays alive. Only trains that the map made deadly count (dmg 1000 or more), so never a
// payload cart, and never in MvM.

#define TRAINS_THROUGH_PLAYERS (1 << 9)
#define TRAINS_DEADLY 1000.0        // the train's "dmg" on the map
#define TRAINS_HURT_KILLS 600.0     // damage a second of a hurt zone: 300 a hit kills every class
#define TRAINS_HURT_ALL 20000000.0  // more than any x1000 health
#define TRAINS_CHECK 0.25
#define TRAINS_CHECKS 3             // in a row: half a second
#define TRAINS_BEHIND 3.0
#define TRAINS_PARENTS 8            // no wagon part hangs deeper

ArrayList g_Trains;                 // references of the deadly trains
static Handle g_TrainsTimer;
static float g_TrainsIn[MAXPLAYERS + 1];   // game time of the last check inside a train, 0 = never
static int g_TrainsStuck[MAXPLAYERS + 1];  // checks in a row

void Trains_Init()
{
	g_Trains = new ArrayList();
}

void Trains_OnMapStart()
{
	delete g_TrainsTimer;
	Trains_Find();
	if (g_Trains.Length > 0)
	{
		LogMessage("Trains: %d on this map go through players, who die when they are stuck (#2913)", g_Trains.Length);
		g_TrainsTimer = CreateTimer(TRAINS_CHECK, Trains_Check, _, TIMER_REPEAT);
	}
}

void Trains_OnMapEnd()
{
	delete g_TrainsTimer;
	g_Trains.Clear();
}

/** The deadly trains of the map, which the game makes again at each round, and their hurt zones. */
static void Trains_Find()
{
	g_Trains.Clear();
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		g_TrainsIn[client] = 0.0;
		g_TrainsStuck[client] = 0;
	}
	Trains_Add("func_tanktrain");
	Trains_Add("func_tracktrain");
	if (g_Trains.Length == 0 || Titan_IsMvM())
	{
		return;
	}
	int zone = -1;
	while ((zone = FindEntityByClassname(zone, "trigger_hurt")) != -1)
	{
		if (Trains_Of(zone) != -1 && GetEntPropFloat(zone, Prop_Data, "m_flDamage") >= TRAINS_HURT_KILLS)
		{
			SetEntPropFloat(zone, Prop_Data, "m_flDamage", TRAINS_HURT_ALL);
		}
	}
}

static void Trains_Add(const char[] classname)
{
	int train = -1;
	while ((train = FindEntityByClassname(train, classname)) != -1)
	{
		if (GetEntProp(train, Prop_Data, "m_spawnflags") & TRAINS_THROUGH_PLAYERS
			&& GetEntPropFloat(train, Prop_Data, "m_flBlockDamage") >= TRAINS_DEADLY)
		{
			g_Trains.Push(EntIndexToEntRef(train));
		}
	}
}

/** The deadly train that this entity is, or that it hangs on. -1 = none. */
static int Trains_Of(int entity)
{
	for (int i = 0; i < TRAINS_PARENTS && entity > MaxClients && IsValidEntity(entity); i++)
	{
		if (g_Trains.FindValue(EntIndexToEntRef(entity)) != -1)
		{
			return entity;
		}
		entity = GetEntPropEnt(entity, Prop_Data, "m_hMoveParent");
	}
	return -1;
}

public Action Trains_Check(Handle timer)
{
	if (Titan_IsMvM())
	{
		return Plugin_Continue;
	}
	if (g_Trains.Length == 0 || EntRefToEntIndex(g_Trains.Get(0)) == INVALID_ENT_REFERENCE)
	{
		Trains_Find(); // a new round
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client) || GetEntityMoveType(client) == MOVETYPE_NOCLIP)
		{
			g_TrainsIn[client] = 0.0;
			g_TrainsStuck[client] = 0;
			continue;
		}
		int train = Trains_Around(client);
		if (train != -1)
		{
			g_TrainsIn[client] = GetGameTime();
		}
		bool ground = train == -1 && g_TrainsIn[client] > 0.0 && GetGameTime() - g_TrainsIn[client] < TRAINS_BEHIND && Trains_InGround(client);
		g_TrainsStuck[client] = train != -1 || ground ? g_TrainsStuck[client] + 1 : 0;
		if (g_TrainsStuck[client] >= TRAINS_CHECKS)
		{
			g_TrainsStuck[client] = 0;
			g_TrainsIn[client] = 0.0;
			Trains_Kill(client, train);
		}
	}
	return Plugin_Continue;
}

/** The train whose walls or floor the player is inside, -1 = none. Two units of the player's box may touch. */
static int Trains_Around(int client)
{
	float pos[3], mins[3], maxs[3];
	Trains_Box(client, pos, mins, maxs, 2.0);
	TR_TraceHullFilter(pos, pos, mins, maxs, MASK_PLAYERSOLID, Trains_OnlyTrains);
	return TR_StartSolid() ? Trains_Of(TR_GetEntityIndex()) : -1;
}

static bool Trains_InGround(int client)
{
	float pos[3], mins[3], maxs[3];
	Trains_Box(client, pos, mins, maxs, 0.25);
	TR_TraceHullFilter(pos, pos, mins, maxs, MASK_PLAYERSOLID, Trains_OnlyMap);
	return TR_StartSolid();
}

static void Trains_Box(int client, float pos[3], float mins[3], float maxs[3], float less)
{
	GetClientAbsOrigin(client, pos);
	GetClientMins(client, mins);
	GetClientMaxs(client, maxs);
	for (int i = 0; i < 3; i++)
	{
		mins[i] += less;
		maxs[i] -= less;
	}
}

public bool Trains_OnlyTrains(int entity, int mask)
{
	return Trains_Of(entity) != -1;
}

public bool Trains_OnlyMap(int entity, int mask)
{
	return entity == 0;
}

static void Trains_Kill(int client, int train)
{
	float pos[3];
	GetClientAbsOrigin(client, pos);
	LogMessage("Trains: %N was stuck in %s at %.0f %.0f %.0f and died (#2913)", client, train != -1 ? "a train" : "the ground behind a train", pos[0], pos[1], pos[2]);
	int by = train != -1 ? train : 0;
	SDKHooks_TakeDamage(client, by, by, TRAINS_HURT_ALL, DMG_CRUSH);
	if (IsPlayerAlive(client))
	{
		// An UberCharge takes no damage. The game's own kill works at any health.
		ForcePlayerSuicide(client);
	}
}
