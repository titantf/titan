// titan-mapfetch: the next map and who picked it (see state.sp; included by ../titan-mapfetch.sp).

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int err_max)
{
	CreateNative("TitanMapfetch_Downloading", Native_Downloading);
	return APLRes_Success;
}

// bool TitanMapfetch_Downloading(char[] map, int maxlen): the picked next map while it still downloads. sm_nextmap has
// the one before it until then, so umc-rockthevote asks here first (#4036).
public any Native_Downloading(Handle plugin, int params)
{
	if (g_sVoted[0] == '\0')
	{
		return false;
	}
	SetNativeString(1, g_sVoted, GetNativeCell(2));
	return true;
}

// map was picked: why and by whom. Comes before or after sm_nextmap changes to it.
void Claim(const char[] map, NextWhy why, const char[] by)
{
	strcopy(g_sClaim, sizeof(g_sClaim), map);
	g_ClaimWhy = why;
	strcopy(g_sClaimBy, sizeof(g_sClaimBy), by);
	if (SameMap(map, g_sNext))
	{
		TakeClaim();
	}
}

static void TakeClaim()
{
	g_sClaim[0] = '\0';
	Label(g_ClaimWhy, g_sClaimBy);
}

static void Label(NextWhy why, const char[] by)
{
	static char told[MAP_LEN];
	if (why == g_NextWhy && !g_bNextKept && StrEqual(by, g_sNextBy) && StrEqual(g_sNext, told))
	{
		return; // the same pick, told twice
	}
	char text[128];
	strcopy(told, sizeof(told), g_sNext);
	g_bNextKept = false;
	g_NextWhy = why;
	strcopy(g_sNextBy, sizeof(g_sNextBy), by);
	WhyText(why, by, text, sizeof(text));
	LogMessage("next map: %s (%s)", g_sNext, text);
	SaveState();
}

#define NEXTMAP_SLOW 0.02 // seconds; a longer check of the next map is worth a log line (titantf/titan#2834)

public void Timed_NextmapChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	float start = GetEngineTime();
	OnNextmapChanged(convar, oldValue, newValue);
	float took = GetEngineTime() - start;
	if (took >= NEXTMAP_SLOW)
	{
		LogMessage("the check of the next map took %d ms", RoundToNearest(took * 1000.0));
	}
}

public void OnNextmapChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (newValue[0] == '\0')
	{
		// SourceMod empties it when the game asks for a map change. While a change is held it stays
		// empty: the game asks every tick and SourceMod logs each swap.
		if (!g_bHeld && g_sNext[0] != '\0')
		{
			SetNextMap(g_sNext);
		}
		return;
	}
	if (StrEqual(newValue, g_sNext))
	{
		return;
	}
	if (HeldAt(newValue) != -1)
	{
		HeldNextmap(newValue);
		return;
	}
	if (NeedsFetch(newValue))
	{
		char missing[MAP_LEN];
		strcopy(missing, sizeof(missing), newValue);
		if (g_sNext[0] != '\0')
		{
			SetNextMap(g_sNext);
		}
		if (!StrEqual(missing, g_sVoted, false)) // a download of it that is already going on does not make it the next map
		{
			FetchNext(missing, Why_Set, "sm_nextmap");
		}
		return;
	}
	strcopy(g_sNext, sizeof(g_sNext), newValue);
	Workshop_Ahead(g_sNext);
	ReportPlayed();
	if (SameMap(g_sClaim, newValue))
	{
		TakeClaim();
	}
	else if (g_fMapVote > 0.0 && GetEngineTime() - g_fMapVote < VOTE_SECONDS)
	{
		g_fMapVote = 0.0; // the winner, or mapchooser's random pick when nobody voted
		Label(Why_Vote, "");
	}
	else
	{
		Label(Why_Rotation, "");
	}
}

// The picked map is not on disk: it downloads first in the queue and the game's change waits.
void FetchNext(const char[] map, NextWhy why, const char[] by)
{
	strcopy(g_sVoted, sizeof(g_sVoted), map);
	g_fVotedSince = GetEngineTime();
	g_VotedWhy = why;
	strcopy(g_sVotedBy, sizeof(g_sVotedBy), by);
	Job job;
	strcopy(job.maps, sizeof(job.maps), map);
	job.announceAll = true;
	job.kind = Job_Voted;
	Enqueue(job, true);
	SaveState();
}

#define CYCLE_RETRY 21600 // seconds until a map that did not come is asked for again

// NextInCycle passes over a map that is not on disk, so a map that staff add to the rotation never came up on a server
// without Ultimate Mapchooser (its votes list every map, and the winner downloads). So each map start gets the first
// one that is missing: one download per map, and players wait for nothing.
void FetchCycle()
{
	static StringMap asked;
	if (asked == null)
	{
		asked = new StringMap();
	}
	if (g_hJobs.Length > 0 || FindPluginByFile("umc-core.smx") != INVALID_HANDLE)
	{
		return;
	}
	char map[MAP_LEN];
	int last, now = GetTime();
	for (int i = 0; i < g_hCycle.Length; i++)
	{
		g_hCycle.GetString(i, map, sizeof(map));
		if ((asked.GetValue(map, last) && now - last < CYCLE_RETRY) || !NeedsFetch(map) || HeldAt(map) != -1)
		{
			continue;
		}
		asked.SetValue(map, now);
		LogMessage("the rotation has %s, which is not on disk: downloading it", map);
		Job job;
		strcopy(job.maps, sizeof(job.maps), map);
		job.kind = Job_Prefetch;
		Enqueue(job, false);
		return;
	}
}

// The rotation's next map that is on disk and not on hold, after map.
bool NextInCycle(const char[] map, char[] next, int maxlen)
{
	int count = g_hCycle.Length, at = -1;
	for (int i = 0; i < count && at == -1; i++)
	{
		g_hCycle.GetString(i, next, maxlen);
		if (StrEqual(next, map, false))
		{
			at = i;
		}
	}
	for (int i = 1; i <= count; i++)
	{
		g_hCycle.GetString((at + i) % count, next, maxlen);
		if (!StrEqual(next, map, false) && !StrEqual(next, g_sCurrent, false) && !NeedsFetch(next) && HeldAt(next) == -1)
		{
			return true;
		}
	}
	return false;
}

// The first nomination, when no vote has used it (stock mapchooser; UMC keeps its own).
bool Nominated(char[] map, int maxlen)
{
	if (g_NextWhy != Why_Rotation || GetFeatureStatus(FeatureType_Native, "GetNominatedMapList") != FeatureStatus_Available)
	{
		return false;
	}
	ArrayList maps = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	GetNominatedMapList(maps);
	bool found = false;
	for (int i = 0; i < maps.Length && !found; i++)
	{
		maps.GetString(i, map, maxlen);
		found = IsMapValid(map) && HeldAt(map) == -1;
	}
	delete maps;
	return found;
}

// ------------------------------------------------------------------ who picked it

// basecommands, mapchooser, rockthevote and basevotes log every choice before it happens.
public Action OnLogAction(Handle source, Identity ident, int client, int target, const char[] message)
{
	char map[MAP_LEN], by[64];
	if (StrContains(message, "Voting for next map has started") == 0)
	{
		g_fMapVote = GetEngineTime();
		g_iVoteQuiet = 0;
	}
	else if (StrContains(message, "Voting for next map has finished") == 0)
	{
		g_fMapVote = 0.0;
		if (Between(message, "Nextmap: ", "", map, sizeof(map)))
		{
			map[strlen(map) - 1] = '\0'; // the full stop
			VoteWon(map);
		}
	}
	else if (Between(message, "Changing map to ", " due to vote.", map, sizeof(map)))
	{
		Announce(map, "votemap");
	}
	else if (Between(message, "\" changed map to \"", "\"", map, sizeof(map)))
	{
		Who(client, by, sizeof(by));
		Announce(map, by);
	}
	else if (Between(message, "\" changed nextmap to \"", "\"", map, sizeof(map)) || Between(message, "\" changed cvar \"sm_nextmap\" to \"", "\"", map, sizeof(map)))
	{
		Who(client, by, sizeof(by));
		Claim(map, Why_Set, by);
	}
	return Plugin_Continue;
}

static void VoteWon(const char[] map)
{
	strcopy(g_sWon, sizeof(g_sWon), map);
	g_fWon = GetEngineTime();
	if (HeldAt(map) != -1)
	{
		return;
	}
	if (NeedsFetch(map))
	{
		FetchNext(map, Why_Vote, "");
		return;
	}
	g_sVoted[0] = '\0';
	Claim(map, Why_Vote, "");
	if (!SameMap(map, g_sNext))
	{
		Announce(map, "RTV"); // mapchooser changes to it by itself in 2 s
	}
}

void Announce(const char[] map, const char[] by)
{
	strcopy(g_sDirect, sizeof(g_sDirect), map);
	strcopy(g_sDirectBy, sizeof(g_sDirectBy), by);
	g_fDirectUntil = GetEngineTime() + DIRECT_SECONDS;
}

bool DirectComing()
{
	return g_sDirect[0] != '\0' && GetEngineTime() < g_fDirectUntil;
}

void Who(int client, char[] by, int maxlen)
{
	if (client > 0 && IsClientConnected(client))
	{
		FormatEx(by, maxlen, "admin %N", client);
	}
	else
	{
		strcopy(by, maxlen, "server console");
	}
}

// The text between a and b ("" = to the end).
static bool Between(const char[] text, const char[] a, const char[] b, char[] out, int maxlen)
{
	int at = StrContains(text, a);
	if (at == -1)
	{
		return false;
	}
	strcopy(out, maxlen, text[at + strlen(a)]);
	int end = b[0] != '\0' ? StrContains(out, b) : strlen(out);
	if (end < 1)
	{
		return false;
	}
	out[end] = '\0';
	return true;
}
