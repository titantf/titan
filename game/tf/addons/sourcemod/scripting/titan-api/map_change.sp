// titan-api: tells the backend that this server leaves its map for another one
// (`server.changing`), so the other servers' chat can say "is changing to"
// (titantf/titan#1513). `server.map` (titan-server) says when the new map runs.
//
// The command only names the map: it can be refused or held back (the map is
// downloaded first), so the event goes out at OnMapEnd, with the last requests
// before the load. A crash or a shutdown has no fresh command and sends nothing.

#include <titan/events/server-admin>

/** A `changelevel` older than this did not end the map. */
#define MAP_CHANGE_FRESH_S 5

static char s_ChangeMap[PLATFORM_MAX_PATH];
static int s_ChangeAskedAt;
/** Humans in game when the change was asked for (OnMapEnd runs after they left). */
static int s_ChangeHumans;

/** The server console ran `changelevel`, `changelevel2` or `map`. */
void MapChange_Asked(int argc)
{
	s_ChangeMap[0] = '\0';
	if (argc < 1)
	{
		return;
	}
	GetCmdArg(1, s_ChangeMap, sizeof(s_ChangeMap));
	TrimString(s_ChangeMap);
	s_ChangeAskedAt = GetTime();
	s_ChangeHumans = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsHumanClient(client) && IsClientInGame(client))
		{
			s_ChangeHumans++;
		}
	}
}

/** OnMapEnd: report the change, unless the same map starts again. */
void MapChange_Report()
{
	char map[PLATFORM_MAX_PATH], current[PLATFORM_MAX_PATH];
	strcopy(map, sizeof(map), s_ChangeMap);
	s_ChangeMap[0] = '\0';
	GetCurrentMap(current, sizeof(current));
	if (map[0] == '\0' || GetTime() - s_ChangeAskedAt > MAP_CHANGE_FRESH_S || StrEqual(map, current, false))
	{
		return;
	}
	// A backend without the event yet: nothing to say, and no error in the log.
	char cls[24];
	bool immediate, serverScoped;
	int v;
	if (!Types_Lookup(TITAN_EV_SERVER_CHANGING, cls, sizeof(cls), immediate, serverScoped, v))
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetInt("humans", s_ChangeHumans);
	payload.SetString("map", map);
	char unused[4];
	Outbox_Emit(0, TITAN_EV_SERVER_CHANGING, payload, TITAN_EV_SERVER_CHANGING_FLAGS, unused, 0);
	delete payload;
}
