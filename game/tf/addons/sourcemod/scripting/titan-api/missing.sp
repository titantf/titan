// titan-api: parts (sections) missing in a snapshot answer (#3454). The API
// gives each section 2 s; one that is slower, or fails, comes as the stub
// `{ "error": "UNAVAILABLE" }`. When the player's stored rev of it is the newest
// one, no rev says that it is missing, so without this file the server would
// have asked again only with the 10 min refresh.
//
// The missing sections of a player are asked for together, after MissingWait()
// seconds (pure.sp): about 20, then less and less often while they stay away, so
// a slow API does not get more requests because it is slow. Only while the
// breaker is closed (Sync_Tick), one GET per player at a time.

/** The API's word for a section that failed or was too slow (game-contract SECTION_ERROR). */
#define MISSING_ERROR "UNAVAILABLE"
/** Also the longest `?sections=` the API reads. */
#define MISSING_LEN 512

/** Comma-separated names; empty = nothing is missing. */
static char s_Missing[MAXPLAYERS + 1][MISSING_LEN];
/** GetTime() when the first of them went missing. */
static int s_iMissingSince[MAXPLAYERS + 1];
/** GetTime() from which they are asked for again. */
static int s_iMissingAt[MAXPLAYERS + 1];
static int s_iMissingTries[MAXPLAYERS + 1];

void Missing_Reset(int client)
{
	s_Missing[client][0] = '\0';
	s_iMissingSince[client] = 0;
	s_iMissingAt[client] = 0;
	s_iMissingTries[client] = 0;
}

/** `section` is missing and waits for its retry: a rev in an answer does not ask for it before that. */
bool Missing_Waits(int client, const char[] section)
{
	return s_Missing[client][0] != '\0' && GetTime() < s_iMissingAt[client]
		&& ListFind(s_Missing[client], section) != -1;
}

/** Sync tick, while online: ask again for what is missing. */
void Missing_Tick(int now)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_Missing[client][0] == '\0' || now < s_iMissingAt[client]
			|| g_bSnapshotInFlight[client] || !Players_HasSession(client))
		{
			continue;
		}
		// Before the request, so one that fails waits too.
		s_iMissingTries[client]++;
		s_iMissingAt[client] = now + MissingWait(s_iMissingTries[client]);
		Players_FetchSnapshot(client, s_Missing[client]);
	}
}

/** The API is back: retries that came due meanwhile start within `spread` s, not all at once. */
void Missing_Spread(int spread)
{
	int now = GetTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_Missing[client][0] != '\0' && s_iMissingAt[client] <= now)
		{
			s_iMissingAt[client] = now + GetRandomInt(0, spread);
		}
	}
}

static bool Missing_IsStub(JSONObject sections, const char[] section)
{
	if (sections.IsNull(section))
	{
		return false;
	}
	JSONObject stub = view_as<JSONObject>(sections.Get(section));
	if (stub == null)
	{
		return false;
	}
	char code[CODE_LEN];
	bool missing = stub.HasKey("error") && stub.GetString("error", code, sizeof(code))
		&& StrEqual(code, MISSING_ERROR);
	delete stub;
	return missing;
}

/**
 * A snapshot answer: note the sections that are missing in it, and forget those
 * that came. A section with values is in `flat`; the stubs are not.
 */
void Missing_OnAnswer(int client, JSONObject sections, JSONObject flat)
{
	if (sections == null)
	{
		return;
	}
	char section[64], came[MISSING_LEN];
	came[0] = '\0';
	bool before = s_Missing[client][0] != '\0';
	JSONObjectKeys keys = sections.Keys();
	while (keys.ReadKey(section, sizeof(section)))
	{
		bool values = flat != null && flat.HasKey(section);
		bool missing = !values && Missing_IsStub(sections, section);
		if (missing == (ListFind(s_Missing[client], section) != -1))
		{
			continue;
		}
		if (!missing)
		{
			ListRemove(s_Missing[client], section);
			if (values)
			{
				ListAppend(came, sizeof(came), section);
			}
		}
		// A list that no longer fits would end in half a name, which the API refuses.
		else if (strlen(s_Missing[client]) + strlen(section) + 2 <= sizeof(s_Missing[]))
		{
			ListAppend(s_Missing[client], sizeof(s_Missing[]), section);
		}
	}
	delete keys;
	if (came[0] != '\0')
	{
		// No player in the line. The API's own log says why they were missing.
		LogMessage("%s a player's missing data came after %d s (%s)", PLUGIN_TAG, GetTime() - s_iMissingSince[client], came);
	}
	if (s_Missing[client][0] == '\0')
	{
		Missing_Reset(client);
	}
	else if (!before)
	{
		s_iMissingSince[client] = GetTime();
		s_iMissingAt[client] = GetTime() + MissingWait(0);
	}
}
