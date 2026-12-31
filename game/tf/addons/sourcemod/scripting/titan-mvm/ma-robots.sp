// titan-mvm: robots of Machine Attacks with a "SET BONUS" setting (titantf/titan#5436). TF2 refuses these
// settings in a mission ("is a set bonus attribute and not supported here") and leaves them out, unless the
// server has an add-on that lifts the limit. The Machine Attacks server has none, so the Sentry Hitters died to
// the sentry guns they come for. The robots get their setting here, a frame after they spawn. Where the mission's
// own line worked, it is the same value once more. scripts/game/mvm-ma-robots.test.ts compares the rows with
// the missions.

// Map, robot, setting, value.
static const char MA_ROBOTS[][][] =
{
	{ "mvm_ma_ep5_", "Late Backup", "SET BONUS: dmg from sentry reduced", "0.2" },
	{ "mvm_ma_ep7_", "Crocodile", "SET BONUS: no death from headshots", "1" },
	{ "mvm_ma_ep14_", "Sentry Hitter", "SET BONUS: dmg from sentry reduced", "0.0" },
	{ "mvm_ma_ep15_", "Sentry Hitter", "SET BONUS: dmg from sentry reduced", "0.0" },
};

static char s_sMaRobotsLogged[PLATFORM_MAX_PATH]; // the map that has its log line

void MaRobots_Init()
{
	HookEvent("player_spawn", MaRobots_OnSpawn);
}

public void MaRobots_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && MaRobots_Row() != -1 && Walls_IsRobot(client))
	{
		// The mission gives the robot its own settings right after the spawn.
		RequestFrame(Frame_MaRobots, GetClientUserId(client));
	}
}

/** The row of the map that is running, -1 for none. */
static int MaRobots_Row()
{
	for (int i = 0; i < sizeof(MA_ROBOTS); i++)
	{
		if (Mvm_MapContains(MA_ROBOTS[i][0]))
		{
			return i;
		}
	}
	return -1;
}

public void Frame_MaRobots(any userId)
{
	int client = GetClientOfUserId(userId);
	int row = MaRobots_Row();
	if (client == 0 || row == -1 || !Walls_IsRobot(client) || !IsPlayerAlive(client)
		|| GetFeatureStatus(FeatureType_Native, "TF2Attrib_SetByName") != FeatureStatus_Available)
	{
		return;
	}
	char name[MAX_NAME_LENGTH], setting[64];
	GetClientName(client, name, sizeof(name));
	strcopy(setting, sizeof(setting), MA_ROBOTS[row][2]);
	if (!StrEqual(name, MA_ROBOTS[row][1]))
	{
		// The same bot was that robot before.
		if (TF2Attrib_GetByName(client, setting) != Address_Null)
		{
			TF2Attrib_RemoveByName(client, setting);
		}
		return;
	}
	TF2Attrib_SetByName(client, setting, StringToFloat(MA_ROBOTS[row][3]));
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (!StrEqual(map, s_sMaRobotsLogged))
	{
		s_sMaRobotsLogged = map;
		LogMessage("Machine Attacks robots (#5436): %s of %s has \"%s\" %s", name, map, setting, MA_ROBOTS[row][3]);
	}
}
