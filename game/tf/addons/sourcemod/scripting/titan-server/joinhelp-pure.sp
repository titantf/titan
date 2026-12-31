// titan-server: why a player was dropped while joining, and what they are told (joinhelp.sp, #1584).
// Pure decisions, included by pure.sp and tested by tests/test-titan-server.sp and tests/test-titan-server-joinhelp.sp.

#define JOINHELP_LONG_WAIT    60   // seconds: the player waited for the game to load, then left
#define JOINHELP_DOWNLOADED   40   // seconds: a try this long did download, so the next one goes on from there
#define JOINHELP_MESSAGE      128  // the engine's text for a refused player
#define JOINHELP_WINDOW       60   // seconds: longer than a quick retry, shorter than a restart of TF2 with a new join
#define JOINHELP_WINDOW_FILE  180  // seconds: their file is still the wrong one after a restart of TF2

/** Why a player was gone before they entered the game (joinhelp.sp, #1584). */
enum JoinDrop
{
	JoinDrop_DownloadOff,  // no map, and their game blocks downloads
	JoinDrop_MapMissing,   // no map
	JoinDrop_MapDiffers,   // their file of this map is another one than ours
	JoinDrop_TimedOut,     // their game went silent
	JoinDrop_LongWait,     // left by themselves after a long download or load
	JoinDrop_Left,         // left by themselves soon
	JoinDrop_Other
};

/** `allow` and `filter` are cl_allowdownload and cl_downloadfilter, "?" when not known. */
JoinDrop JoinHelp_Why(const char[] reason, const char[] allow, const char[] filter, int seconds)
{
	if (StrContains(reason, "Map is missing", false) != -1)
	{
		return StrEqual(allow, "0") || StrEqual(filter, "none", false) ? JoinDrop_DownloadOff : JoinDrop_MapMissing;
	}
	// "Bad map": the file is there, but their game cannot read it (#2286).
	if (StrContains(reason, "map differs", false) != -1 || StrContains(reason, "Bad map", false) != -1)
	{
		return JoinDrop_MapDiffers;
	}
	if (StrContains(reason, "timed out", false) != -1)
	{
		return JoinDrop_TimedOut;
	}
	if (StrContains(reason, "Disconnect by user", false) != -1)
	{
		return seconds >= JOINHELP_LONG_WAIT ? JoinDrop_LongWait : JoinDrop_Left;
	}
	return JoinDrop_Other;
}

/** The word after `why=` in the [Join] line. */
void JoinHelp_Label(JoinDrop why, char[] buffer, int maxlen)
{
	switch (why)
	{
		case JoinDrop_DownloadOff:
		{
			strcopy(buffer, maxlen, "download_off");
		}
		case JoinDrop_MapMissing:
		{
			strcopy(buffer, maxlen, "map_missing");
		}
		case JoinDrop_MapDiffers:
		{
			strcopy(buffer, maxlen, "map_differs");
		}
		case JoinDrop_TimedOut:
		{
			strcopy(buffer, maxlen, "timed_out");
		}
		case JoinDrop_LongWait:
		{
			strcopy(buffer, maxlen, "long_wait");
		}
		case JoinDrop_Left:
		{
			strcopy(buffer, maxlen, "left");
		}
		default:
		{
			strcopy(buffer, maxlen, "other");
		}
	}
}

/**
 * Will the same player's next try on this map fail the same way? Yes when
 * their file is another one (TF2 never replaces it) or downloads are off. With
 * the map missing it depends on the time: of the tries that ended within 40 s,
 * 15 of 17 failed again (TF2 seems not to ask again for a file it gave up on);
 * after a longer one the map was there on the next try (#1584).
 */
bool JoinHelp_FailsAgain(JoinDrop why, int seconds)
{
	return why == JoinDrop_DownloadOff || why == JoinDrop_MapDiffers
		|| (why == JoinDrop_MapMissing && seconds < JOINHELP_DOWNLOADED);
}

/**
 * How many seconds after the drop is a try still answered with the help? A restart of TF2 can cure a
 * missing map, so that try goes through. It never cures another file of the same name: a player came
 * back after 108 s and failed the same way, without a word of help.
 */
int JoinHelp_Window(JoinDrop why)
{
	return why == JoinDrop_MapDiffers ? JOINHELP_WINDOW_FILE : JOINHELP_WINDOW;
}

/** Does the next try get the second download address (#1690)? Not when their game blocks downloads, and only one time: after that the text helps more. */
bool JoinHelp_TriesMirror(JoinDrop why, bool fromMirror)
{
	return why == JoinDrop_MapMissing && !fromMirror;
}

/** A number made from an address (FNV-1a), so that the kept list of #1690 holds no address. */
void JoinHelp_AddressKey(const char[] ip, char[] key, int maxlen)
{
	int hash = 0x811C9DC5;
	for (int i = 0; ip[i] != '\0'; i++)
	{
		hash = (hash ^ ip[i]) * 0x01000193;
	}
	FormatEx(key, maxlen, "%08x", hash);
}

/** The same for an account number. False and an empty key when it is not known (0). */
bool JoinHelp_AccountKey(int account, char[] key, int maxlen)
{
	key[0] = '\0';
	if (account == 0)
	{
		return false;
	}
	char text[24];
	FormatEx(text, sizeof(text), "account:%u", account);
	JoinHelp_AddressKey(text, key, maxlen);
	return true;
}

/** What that player reads instead of the same failure. Fits JOINHELP_MESSAGE for a map name of up to 28 letters (our longest: 27). */
void JoinHelp_Message(JoinDrop why, const char[] map, char[] buffer, int maxlen)
{
	switch (why)
	{
		case JoinDrop_MapDiffers:
		{
			FormatEx(buffer, maxlen, "Your %s.bsp differs from ours. Delete it in tf/maps, tf/download and tf/custom. titan.tf/missing-map", map);
		}
		case JoinDrop_DownloadOff:
		{
			strcopy(buffer, maxlen, "Your TF2 blocks map downloads. Options > Multiplayer: Allow all custom files. Then restart TF2. Help: titan.tf/missing-map");
		}
		default:
		{
			strcopy(buffer, maxlen, "TF2 did not get this map. Options > Multiplayer: Allow all custom files. Then restart TF2. Help: titan.tf/missing-map");
		}
	}
}
