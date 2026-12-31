// titan-consumables: the uses that are not finished yet, also in a file. A crash or a restart of
// the server forgets every pending use and every timer, so a Nuke that was still falling was paid for nothing.
// The uses that the last run of the plugin left in the file are refunded when their player is back
// (Results_RefundLeft). One line per use: "<event id> <SteamID64> <unix time> <function>".

#define KEEP_SECONDS 86400 // the website takes no refund after this (UNDELIVERED_WINDOW_SECONDS)

enum struct KeptUse
{
	char eventId[80];
	char steamId[24];
	int at;    // unix time of the use
	char fn[48];
	bool left; // from before this start of the plugin: its effect never comes
}

static ArrayList s_hKept;
static char s_sKeepFile[PLATFORM_MAX_PATH];

/** Reads the uses the last run left in `path`. */
void Keep_Load(const char[] path)
{
	strcopy(s_sKeepFile, sizeof(s_sKeepFile), path);
	delete s_hKept;
	s_hKept = new ArrayList(sizeof(KeptUse));
	File file = OpenFile(path, "r");
	char line[192], parts[4][80];
	KeptUse use;
	while (file != null && file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (ExplodeString(line, " ", parts, sizeof(parts), sizeof(parts[])) != sizeof(parts))
		{
			continue; // the server stopped while it wrote this
		}
		use.at = StringToInt(parts[2]);
		if (GetTime() - use.at >= KEEP_SECONDS)
		{
			continue;
		}
		strcopy(use.eventId, sizeof(use.eventId), parts[0]);
		strcopy(use.steamId, sizeof(use.steamId), parts[1]);
		strcopy(use.fn, sizeof(use.fn), parts[3]);
		use.left = true;
		s_hKept.PushArray(use, sizeof(use));
	}
	delete file;
}

static void Keep_Save()
{
	File file = OpenFile(s_sKeepFile, "w");
	if (file == null)
	{
		LogError("cannot write %s", s_sKeepFile);
		return;
	}
	KeptUse use;
	for (int i = 0; i < s_hKept.Length; i++)
	{
		s_hKept.GetArray(i, use, sizeof(use));
		file.WriteLine("%s %s %d %s", use.eventId, use.steamId, use.at, use.fn);
	}
	delete file;
}

static int Keep_Find(const char[] eventId)
{
	return s_hKept.FindString(eventId); // the id is the first field
}

/** The use `eventId` started and is not finished: given back when the server stops now. */
void Keep_Add(const char[] eventId, const char[] steamId, const char[] fn)
{
	if (Keep_Find(eventId) != -1)
	{
		return;
	}
	KeptUse use;
	strcopy(use.eventId, sizeof(use.eventId), eventId);
	strcopy(use.steamId, sizeof(use.steamId), steamId);
	strcopy(use.fn, sizeof(use.fn), fn);
	use.at = GetTime();
	s_hKept.PushArray(use, sizeof(use));
	Keep_Save();
}

/** The use `eventId` is finished: it happened, or it was refused or refunded. */
void Keep_Drop(const char[] eventId)
{
	int index = Keep_Find(eventId);
	if (index != -1)
	{
		s_hKept.Erase(index);
		Keep_Save();
	}
}

/**
 * The website answered. A use whose effect `started` when it was queued stays when it is `applied`: a Nuke
 * still falls then, and Timer_HeldHappened drops it. A refused one took no item, so there is nothing to give back.
 */
void Keep_OnAnswer(const char[] eventId, bool started, bool applied)
{
	if (!started || !applied)
	{
		Keep_Drop(eventId);
	}
}

/** The use `eventId` is from before this start, and its player was not back yet. */
bool Keep_IsLeft(const char[] eventId)
{
	int index = Keep_Find(eventId);
	return index != -1 && s_hKept.Get(index, KeptUse::left);
}

/** Finds a use of this player that the last run left; the caller refunds it and drops it. */
bool Keep_NextLeft(const char[] steamId, KeptUse use)
{
	for (int i = 0; i < s_hKept.Length; i++)
	{
		s_hKept.GetArray(i, use, sizeof(use));
		if (use.left && StrEqual(use.steamId, steamId))
		{
			return true;
		}
	}
	return false;
}