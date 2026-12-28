// titan-maps: objectives with their position (`maps.objective`, one event
// each). A control point capture is placed at the point
// (team_control_point); on payload maps (a team_train_watcher exists) the
// capture that leaves every point to the capping team is the payload
// delivery and is placed at the cart. A flag capture is placed where the
// carrier stood. The human cappers are named; bots never are.

#define TF_FLAGEVENT_CAPTURED 2

void Objectives_Init()
{
	HookEvent("teamplay_point_captured", Event_ObjectivePoint);
	HookEvent("teamplay_flag_event", Event_ObjectiveFlag);
}

static bool Objectives_Counts()
{
	return g_bApi && g_bMapValid && Maps_RoundsCount();
}

static int Objectives_FindPoint(int index)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "team_control_point")) != -1)
	{
		if (GetEntProp(entity, Prop_Data, "m_iPointIndex") == index)
		{
			return entity;
		}
	}
	return -1;
}

/** True when every control point now belongs to `team` (the final capture). */
static bool Objectives_AllPointsOwned(int team)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "team_control_point")) != -1)
	{
		if (GetEntProp(entity, Prop_Send, "m_iTeamNum") != team)
		{
			return false;
		}
	}
	return true;
}

/** The payload cart of `team` (the train watcher's tracked train), -1 when none. */
static int Objectives_FindCart(int team)
{
	int watcher = -1;
	while ((watcher = FindEntityByClassname(watcher, "team_train_watcher")) != -1)
	{
		if (GetEntProp(watcher, Prop_Send, "m_iTeamNum") != team)
		{
			continue;
		}
		char train[64], name[64];
		GetEntPropString(watcher, Prop_Data, "m_iszTrain", train, sizeof(train));
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, "func_tracktrain")) != -1)
		{
			GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
			if (train[0] != '\0' && StrEqual(name, train))
			{
				return entity;
			}
		}
	}
	return -1;
}

public void Event_ObjectivePoint(Event event, const char[] name, bool dontBroadcast)
{
	// Jump maps: one player's end of a course, sent again after every class change, is no capture.
	if (!Objectives_Counts() || Titan_MapStarts("jump_"))
	{
		return;
	}
	int team = event.GetInt("team");
	int point = Objectives_FindPoint(event.GetInt("cp"));
	if (point == -1 || !Maps_IsPlayingTeam(team))
	{
		return;
	}
	int pos[3];
	char kind[16] = "point";
	int cart = -1;
	if (FindEntityByClassname(-1, "team_train_watcher") != -1 && Objectives_AllPointsOwned(team))
	{
		strcopy(kind, sizeof(kind), "payload");
		cart = Objectives_FindCart(team);
	}
	Maps_EntityPosition(cart != -1 ? cart : point, pos);
	// `cappers` holds one client index per byte.
	char cappers[MAXPLAYERS + 1];
	event.GetString("cappers", cappers, sizeof(cappers));
	int clients[MAXPLAYERS];
	int count = 0;
	for (int i = 0; cappers[i] != '\0' && count < MAXPLAYERS; i++)
	{
		clients[count++] = cappers[i];
	}
	Events_Objective(kind, team, pos, clients, count);
}

public void Event_ObjectiveFlag(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetInt("eventtype") != TF_FLAGEVENT_CAPTURED || !Objectives_Counts())
	{
		return;
	}
	int client = event.GetInt("player");
	if (client <= 0 || client > MaxClients || !IsClientInGame(client))
	{
		return;
	}
	int pos[3];
	Maps_Position(client, pos);
	int clients[1];
	clients[0] = client;
	Events_Objective("flag", GetClientTeam(client), pos, clients, 1);
}
