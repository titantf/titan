// titan-mapfetch: map changes to Workshop maps (titantf/titan#6327; included by ../titan-mapfetch.sp).
//
// A map change to a Workshop map that is not here waits for its download (titantf/titan#6327). The game itself would
// download it during the change; when Steam does not deliver it then, the server freezes for half a minute, stays on its
// map and no longer knows who anybody on it is. A next map that is not here starts to download as soon as it is picked.

#define WORKSHOP_CHANGE 60 // seconds a map change waits for its Workshop download
#define WORKSHOP_AGAIN 20  // ... and Steam is asked again this often

static char s_sChange[WORKSHOP_ID_LEN]; // the map a change waits for ("" = none)
static int s_iChangeWaited;             // seconds
static Handle s_hChange;

// A server changelevel to a Workshop map that is not here: true, it waits for the download.
bool Workshop_HoldChange(const char[] map)
{
	char id[WORKSHOP_ID_LEN], name[MAP_LEN];
	if (!Workshop_IdOf(map, id, sizeof(id)))
	{
		return false;
	}
	if (StrEqual(id, s_sChange))
	{
		return true; // the end of a game asks on every tick
	}
	if (Workshop_File(id, name, sizeof(name)))
	{
		return false;
	}
	delete s_hChange;
	strcopy(s_sChange, sizeof(s_sChange), id);
	s_iChangeWaited = 0;
	s_hChange = CreateTimer(1.0, Timer_WorkshopChange, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	ServerCommand("tf_workshop_map_sync %s", id);
	PrintToChatAll("%sDownloading the map from the Steam Workshop. The map changes when it is here.", TITAN_PLAIN);
	LogMessage("map change to workshop/%s waits for its download", id);
	return true;
}

// True while a change waits for its Workshop download.
bool Workshop_ChangeWaits()
{
	return s_sChange[0] != '\0';
}

// A newer change to map: the one that waits only downloads now.
void Workshop_NewerChange(const char[] map)
{
	char id[WORKSHOP_ID_LEN];
	if (s_sChange[0] == '\0' || (Workshop_IdOf(map, id, sizeof(id)) && StrEqual(id, s_sChange)))
	{
		return;
	}
	PrintToServer("[titan-mapfetch] workshop/%s only downloads now: a newer change to %s was asked for", s_sChange, map);
	s_sChange[0] = '\0';
	delete s_hChange;
}

void Workshop_MapStart()
{
	s_sChange[0] = '\0';
	s_hChange = null; // the map change stopped it
}

// The next map is a Workshop map that is not here: download it now, so the change does not wait for it.
void Workshop_Ahead(const char[] map)
{
	char id[WORKSHOP_ID_LEN], name[MAP_LEN];
	if (Workshop_IdOf(map, id, sizeof(id)) && !Workshop_File(id, name, sizeof(name)))
	{
		ServerCommand("tf_workshop_map_sync %s", id);
	}
}

// The next map did not come: the rotation's next one that needs no Workshop download, else this map again.
static void Workshop_SkipNext(const char[] map)
{
	char from[MAP_LEN], next[MAP_LEN], id[WORKSHOP_ID_LEN], name[MAP_LEN];
	strcopy(from, sizeof(from), map);
	for (int i = 0; i < g_hCycle.Length && NextInCycle(from, next, sizeof(next)); i++)
	{
		if (!Workshop_IdOf(next, id, sizeof(id)) || Workshop_File(id, name, sizeof(name)))
		{
			SetNextMap(next);
			return;
		}
		strcopy(from, sizeof(from), next);
	}
	SetNextMap(g_sCurrent);
}

public Action Timer_WorkshopChange(Handle timer)
{
	char map[MAP_LEN], name[MAP_LEN];
	FormatEx(map, sizeof(map), "workshop/%s", s_sChange);
	s_iChangeWaited++;
	bool here = Workshop_File(s_sChange, name, sizeof(name));
	if (!here && s_iChangeWaited < WORKSHOP_CHANGE)
	{
		if (s_iChangeWaited % WORKSHOP_AGAIN == 0)
		{
			ServerCommand("tf_workshop_map_sync %s", s_sChange);
			PrintToChatAll("%sStill downloading the map (%d s)...", TITAN_PLAIN, s_iChangeWaited);
		}
		return Plugin_Continue;
	}
	s_sChange[0] = '\0';
	s_hChange = null;
	if (here)
	{
		Announce(map, "after its download"); // the end of a map may have waited for it
		ServerCommand("changelevel %s", map);
		return Plugin_Stop;
	}
	LogMessage("no map change to %s: Steam did not deliver it in %d s", map, WORKSHOP_CHANGE);
	PrintToChatAll("%sSteam did not deliver the map, so there is no change to it.", TITAN_PLAIN);
	if (SameMap(map, g_sNext))
	{
		Workshop_SkipNext(map);
	}
	if (GameOver() && !g_bHeld) // a held change goes to the next map by itself
	{
		ServerCommand("changelevel %s", g_sNext);
	}
	return Plugin_Stop;
}
