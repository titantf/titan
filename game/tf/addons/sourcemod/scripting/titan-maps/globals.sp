// titan-maps: shared state and helpers (current map, humans, teams, classes,
// positions).

/** Contract limits (packages/game-contract/src/domains/maps.ts). */
#define MAP_PLAYTIME_MAX_SECONDS 3600
#define MAP_KILLS_PER_EVENT 32
#define MAP_COORD_MAX 32768

/** TF2 team indexes. */
#define MAPS_TEAM_RED  2
#define MAPS_TEAM_BLU  3

bool g_bApi;
/** Display name of the current map ("cp_badlands"; workshop prefixes removed). */
char g_sMap[128];
/** True while the current map's name passes the contract's map name rule. */
bool g_bMapValid;

void Maps_LoadMapName()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (!GetMapDisplayName(map, g_sMap, sizeof(g_sMap)))
	{
		strcopy(g_sMap, sizeof(g_sMap), map);
	}
	g_bMapValid = Maps_IsValidName(g_sMap);
}

/** Same rule as the contract's map names: 1 to 128 of [A-Za-z0-9_.-]. */
bool Maps_IsValidName(const char[] name)
{
	int len = strlen(name);
	if (len < 1 || len > 128)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = name[i];
		if (!IsCharAlpha(c) && !IsCharNumeric(c) && c != '_' && c != '.' && c != '-')
		{
			return false;
		}
	}
	return true;
}

bool Maps_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client)
		&& !IsClientSourceTV(client) && !IsClientReplay(client);
}

/** A human the API knows (snapshot loaded, so it has a SteamID64 and a session). */
bool Maps_IsTracked(int client)
{
	return g_bApi && Maps_IsHuman(client) && TitanAPI_IsPlayerLoaded(client);
}

bool Maps_IsPlayingTeam(int team)
{
	return team == MAPS_TEAM_RED || team == MAPS_TEAM_BLU;
}

/** Human players on RED or BLU right now. */
int Maps_HumansPlaying()
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Maps_IsHuman(client) && Maps_IsPlayingTeam(GetClientTeam(client)))
		{
			count++;
		}
	}
	return count;
}

/** Waiting for players, or MvM (its own stats live in titan-mvm). */
bool Maps_RoundsCount()
{
	return GameRules_GetProp("m_bInWaitingForPlayers") == 0 && !Titan_IsMvM();
}

/** World position rounded to whole units, as sent in heat points. */
void Maps_Position(int client, int pos[3])
{
	float origin[3];
	GetClientAbsOrigin(client, origin);
	pos[0] = RoundToNearest(origin[0]);
	pos[1] = RoundToNearest(origin[1]);
	pos[2] = RoundToNearest(origin[2]);
}

/** World position of an entity (its absolute origin), rounded like Maps_Position. */
void Maps_EntityPosition(int entity, int pos[3])
{
	float origin[3];
	GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", origin);
	pos[0] = RoundToNearest(origin[0]);
	pos[1] = RoundToNearest(origin[1]);
	pos[2] = RoundToNearest(origin[2]);
}

/** Clamps a world coordinate to the contract's range. */
int Maps_Coord(int value)
{
	return value < -MAP_COORD_MAX ? -MAP_COORD_MAX : (value > MAP_COORD_MAX ? MAP_COORD_MAX : value);
}
