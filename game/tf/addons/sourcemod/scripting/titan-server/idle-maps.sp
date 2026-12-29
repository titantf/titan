// titan-server: maps an idle server only borrows (titantf/titan#1814).
// On bowl_alley_rc1 the RED spawn points are in closed rooms, because the Bowling plugin puts its pins
// there and everybody else on BLU. On an idle server people stay on RED (bowling_shared 1) and could never leave:
// there the points go to the alley, in the open, where both teams meet. Other servers keep the map as it is.
// A new round makes the points again, so they are moved as they spawn too.
// On gmodtech_hotel_v1 a push point in the supply cabinet of each spawn room moves everybody away who stands
// next to it (#5089). An idle server switches those two off, also as a new round makes them again. The map's
// other push points (the pull of three, the train, the bunker door) stay.

/** Free floor of the alley, with room for a player on each; they look to where BLU spawns. */
static const float s_IdleAlleyRed[][3] =
{
	{ -220.0, 1450.0, 6.0 }, { -40.0, 1450.0, 6.0 }, { 140.0, 1450.0, 6.0 },
	{ -220.0, 1550.0, 6.0 }, { -40.0, 1550.0, 6.0 }, { 140.0, 1550.0, 6.0 },
	{ -220.0, 1650.0, 6.0 }, { -40.0, 1650.0, 6.0 }, { 140.0, 1650.0, 6.0 }
};

static int s_IdleAlleyNext;

/** The map's own ids of the push points in the cabinets of the RED and the BLU spawn room. */
static const int s_IdleHotelPush[] = { 7615072, 7615104 };

/** Called by idle.sp when the idle settings go on, before anybody spawns on the map. */
void IdleMaps_Apply()
{
	int entity = -1;
	if (IdleMaps_IsHotel())
	{
		int off;
		while ((entity = FindEntityByClassname(entity, "point_push")) != -1)
		{
			off += IdleMaps_StopPush(entity) ? 1 : 0;
		}
		LogMessage("Idle server: %d push points in supply cabinets switched off", off);
		return;
	}
	if (!IdleMaps_IsAlley())
	{
		return;
	}
	int moved;
	while ((entity = FindEntityByClassname(entity, "info_player_teamspawn")) != -1)
	{
		moved += IdleMaps_Move(entity) ? 1 : 0;
	}
	LogMessage("Idle server: %d RED spawn points moved out of the closed rooms", moved);
}

void IdleMaps_OnEntityCreated(int entity, const char[] classname)
{
	if (g_cvIdle == null || !g_cvIdle.BoolValue)
	{
		return;
	}
	if (StrEqual(classname, "info_player_teamspawn") && IdleMaps_IsAlley())
	{
		SDKHook(entity, SDKHook_SpawnPost, IdleMaps_OnPointSpawned);
	}
	else if (StrEqual(classname, "point_push") && IdleMaps_IsHotel())
	{
		SDKHook(entity, SDKHook_SpawnPost, IdleMaps_OnPushSpawned);
	}
}

public void IdleMaps_OnPointSpawned(int entity)
{
	IdleMaps_Move(entity);
}

public void IdleMaps_OnPushSpawned(int entity)
{
	IdleMaps_StopPush(entity);
}

static bool IdleMaps_IsAlley()
{
	return IdleMaps_IsMap("bowl_alley_rc1");
}

static bool IdleMaps_IsHotel()
{
	return IdleMaps_IsMap("gmodtech_hotel_v1");
}

static bool IdleMaps_IsMap(const char[] name)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return StrEqual(map, name, false);
}

/** Whether this push point is one of the two in a cabinet, which is off from now on. */
static bool IdleMaps_StopPush(int push)
{
	int id = GetEntProp(push, Prop_Data, "m_iHammerID");
	for (int i = 0; i < sizeof(s_IdleHotelPush); i++)
	{
		if (s_IdleHotelPush[i] == id)
		{
			return AcceptEntityInput(push, "Disable");
		}
	}
	return false;
}

static bool IdleMaps_Move(int point)
{
	// The team the map gives it: m_iTeamNum is not set yet while it spawns.
	if (GetEntProp(point, Prop_Data, "m_iInitialTeamNum") != view_as<int>(TFTeam_Red))
	{
		return false;
	}
	TeleportEntity(point, s_IdleAlleyRed[s_IdleAlleyNext], { 0.0, 270.0, 0.0 }, NULL_VECTOR);
	s_IdleAlleyNext = (s_IdleAlleyNext + 1) % sizeof(s_IdleAlleyRed);
	return true;
}
