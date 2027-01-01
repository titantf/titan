// titan-merchants: he looks at the nearest player he can see (#6847): his head
// and chest first, then his feet, and back to his own direction when nobody is
// near. The turn itself is Merchants_Turn.

#define LOOK_TURN_SECONDS 0.1
#define LOOK_RANGE 400.0
#define LOOK_POSE 1 // body_yaw, in the models of all nine classes

static Handle s_Turns;

/** Turns them while one stands on the map; stops with the last one. */
void Look_Start()
{
	if (s_Turns == null)
	{
		s_Turns = CreateTimer(LOOK_TURN_SECONDS, Timer_Turn, _, TIMER_REPEAT);
	}
}

/** The player he looks at from now on, 0 when nobody is there. */
void Look_Pick(int who)
{
	float far[MAXPLAYERS + 1], feet[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		far[client] = -1.0;
		if (!Merchants_IsPlayer(client) || TitanAfk_Is(client) || Titan_IsHidden(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, feet);
		float away = GetVectorDistance(feet, g_Merchant[who].at);
		if (away <= LOOK_RANGE && Merchants_Sees(client, who))
		{
			far[client] = away;
		}
	}
	g_Merchant[who].looksAt = Merchants_Nearest(far, MaxClients, g_Merchant[who].looksAt);
}

public Action Timer_Turn(Handle timer)
{
	if (!Spawn_AnyOut())
	{
		s_Turns = null;
		return Plugin_Stop;
	}
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		int prop = g_Merchant[who].out ? EntRefToEntIndex(g_Merchant[who].prop) : INVALID_ENT_REFERENCE;
		if (prop != INVALID_ENT_REFERENCE)
		{
			Look_Turn(who, prop);
		}
	}
	return Plugin_Continue;
}

static void Look_Turn(int who, int prop)
{
	int client = g_Merchant[who].looksAt;
	bool home = client == 0 || !Merchants_IsPlayer(client);
	float goal = g_Merchant[who].yaw;
	if (!home)
	{
		float feet[3];
		GetClientAbsOrigin(client, feet);
		float x = feet[0] - g_Merchant[who].at[0], y = feet[1] - g_Merchant[who].at[1];
		if (x * x + y * y < 24.0 * 24.0)
		{
			return; // they stand in him: no side to turn to
		}
		goal = RadToDeg(ArcTangent2(y, x));
	}
	float before = g_Merchant[who].feet;
	if (!Merchants_Turn(g_Merchant[who].feet, g_Merchant[who].head, g_Merchant[who].turning, goal, home, LOOK_TURN_SECONDS))
	{
		return;
	}
	if (g_Merchant[who].feet != before)
	{
		float angles[3];
		angles[1] = g_Merchant[who].feet;
		TeleportEntity(prop, NULL_VECTOR, angles, NULL_VECTOR);
	}
	Look_Show(who, prop);
}

/** His head as it is turned now, also on a prop that was just made. */
void Look_Show(int who, int prop)
{
	SetEntPropFloat(prop, Prop_Send, "m_flPoseParameter", Merchants_HeadPose(g_Merchant[who].head), LOOK_POSE);
}
