// titan-mapfetch download queue (included by ../titan-mapfetch.sp).
//
// One download at a time: job 0 is the one running. A request that comes meanwhile waits in the
// queue instead of being refused; a map vote's winner goes right after the running job. A job
// holds up to JOB_MAPS maps and the command to run again once all of them are on disk.

#define JOB_MAPS 5
#define MAX_JOBS 16

enum JobKind
{
	Job_Command,  // a held command (changelevel, sm_map, sm_nominate...): runs again when done
	Job_Prefetch, // sm_fetchmap or the next map: download only
	Job_Voted     // a map vote's winner or a set next map: becomes the next map, a held change goes ahead
}

enum struct Job
{
	char maps[CMD_LEN];    // the missing maps, separated by spaces
	char command[CMD_LEN]; // "" = none
	int userid;            // who asked (0 = server console or UMC)
	bool announceAll;      // admin, console or vote: tell everyone about the download
	JobKind kind;
}

ArrayList g_hJobs;
int g_iPos;               // how many maps of job 0 are done
bool g_bRequest;          // an /ensure request is out
bool g_bPumping;          // Pump() is running (a command it runs may queue more)
char g_sVoted[MAP_LEN];   // the picked next map while it downloads ("" = none)
bool g_bHeld;             // the game's map change waits (change.sp)
float g_fVotedSince;

// Tell the requester (or the server console) about their download.
void Tell(int userid, const char[] text)
{
	int client = userid ? GetClientOfUserId(userid) : 0;
	if (client > 0 && IsClientInGame(client))
	{
		PrintToChat(client, "%s%s", TITAN_TAG, text);
	}
	PrintToServer("[titan-mapfetch] %s", text);
}

// Add a job; front puts it right after the running one. A vote's winner is never refused.
bool Enqueue(Job job, bool front)
{
	if (job.kind != Job_Voted && g_hJobs.Length >= MAX_JOBS)
	{
		return false;
	}
	if (front && g_hJobs.Length > 1)
	{
		g_hJobs.ShiftUp(1);
		g_hJobs.SetArray(1, job);
	}
	else
	{
		g_hJobs.PushArray(job);
	}
	Pump();
	return true;
}

// Somebody asks for a change to map: an older change that still waits for its download only
// downloads now, else it would pull the server off the newer map (#3948). So at most one change
// waits, and a change that runs after its download finds none older.
void NewerChange(const char[] map)
{
	Workshop_NewerChange(map);
	Job job;
	for (int i = 0; i < g_hJobs.Length; i++)
	{
		g_hJobs.GetArray(i, job);
		if (IsChange(job))
		{
			job.kind = Job_Prefetch;
			g_hJobs.SetArray(i, job);
			PrintToServer("[titan-mapfetch] %s only downloads now: a newer change to %s was asked for", job.maps, map);
		}
	}
}

static bool IsChange(const Job job)
{
	return job.kind == Job_Command
		&& (StrContains(job.command, "sm_map ", false) == 0 || StrContains(job.command, "changelevel ", false) == 0);
}

// A change somebody asked for still downloads its map.
bool ChangeWaits()
{
	if (Workshop_ChangeWaits())
	{
		return true;
	}
	Job job;
	for (int i = 0; i < g_hJobs.Length; i++)
	{
		g_hJobs.GetArray(i, job);
		if (IsChange(job))
		{
			return true;
		}
	}
	return false;
}

// True when map waits in (or is downloading for) any job.
bool Queued(const char[] map)
{
	Job job;
	char maps[JOB_MAPS][MAP_LEN];
	for (int i = 0; i < g_hJobs.Length; i++)
	{
		g_hJobs.GetArray(i, job);
		int count = ExplodeString(job.maps, " ", maps, JOB_MAPS, MAP_LEN);
		for (int m = 0; m < count; m++)
		{
			if (StrEqual(maps[m], map, false))
			{
				return true;
			}
		}
	}
	return false;
}

// Start the next download, or finish the jobs whose maps are all there.
static void Pump()
{
	if (g_bRequest || g_bPumping)
	{
		return;
	}
	g_bPumping = true;
	Job job;
	char maps[JOB_MAPS][MAP_LEN], text[256];
	while (g_hJobs.Length > 0)
	{
		g_hJobs.GetArray(0, job);
		int count = ExplodeString(job.maps, " ", maps, JOB_MAPS, MAP_LEN);
		while (g_iPos < count && !Missing(job, maps[g_iPos]))
		{
			g_iPos++; // already there (an earlier job fetched it)
		}
		if (g_iPos >= count)
		{
			Done(job, true, "");
			continue;
		}
		if (job.kind == Job_Command)
		{
			FormatEx(text, sizeof(text), "Downloading map %s, one moment...", maps[g_iPos]);
			if (job.announceAll)
			{
				PrintToChatAll("%s%s", TITAN_TAG, text);
			}
			else
			{
				Tell(job.userid, text);
			}
		}
		PrintToServer("[titan-mapfetch] fetching %s", maps[g_iPos]);
		FormatEx(text, sizeof(text), "http://127.0.0.1:%d/ensure?map=%s", g_cvPort.IntValue, maps[g_iPos]);
		HTTPRequest req = new HTTPRequest(text);
		req.Timeout = 600;
		req.Get(OnEnsureResponse);
		g_bRequest = true;
		break;
	}
	g_bPumping = false;
}

public void OnEnsureResponse(HTTPResponse response, any value, const char[] error)
{
	g_bRequest = false;
	if (g_hJobs.Length == 0)
	{
		return;
	}
	Job job;
	char maps[JOB_MAPS][MAP_LEN], reason[128];
	g_hJobs.GetArray(0, job);
	ExplodeString(job.maps, " ", maps, JOB_MAPS, MAP_LEN);
	char map[MAP_LEN];
	strcopy(map, sizeof(map), maps[g_iPos < JOB_MAPS ? g_iPos : 0]);
	if (response.Status != HTTPStatus_OK)
	{
		PrintToServer("[titan-mapfetch] %s: helper error %d %s", map, response.Status, error);
		FormatEx(reason, sizeof(reason), "the map helper did not answer");
		Done(job, false, reason);
		Pump();
		return;
	}
	JSONObject data = view_as<JSONObject>(response.Data);
	char status[32], detail[128];
	data.GetString("status", status, sizeof(status));
	data.GetString("detail", detail, sizeof(detail));
	if (!data.GetBool("ok"))
	{
		if (StrEqual(status, "not_found"))
		{
			strcopy(reason, sizeof(reason), "no map has that name on this server, the Titan FastDL or the Workshop map list");
		}
		else if (StrEqual(status, "no_space"))
		{
			strcopy(reason, sizeof(reason), "it does not fit on this server right now");
		}
		else if (StrEqual(status, "too_big"))
		{
			strcopy(reason, sizeof(reason), "it is too big for this server");
		}
		else
		{
			FormatEx(reason, sizeof(reason), "the download failed (%s)", status);
		}
		PrintToServer("[titan-mapfetch] %s: %s %s", map, status, detail);
		Done(job, false, reason);
		Pump();
		return;
	}
	PrintToServer("[titan-mapfetch] %s: %s", map, status);
	if (Missing(job, map))
	{
		// The helper has the file but the game does not see it: asking again would never end.
		Done(job, false, "the game does not see the downloaded file");
		Pump();
		return;
	}
	g_iPos++;
	Pump();
}

// Job 0 is over: drop it, then act on it.
static void Done(Job job, bool ok, const char[] reason)
{
	g_hJobs.Erase(0);
	g_iPos = 0;
	// First the other plugins (titan-episodes, #1273): one may set another next map, which then
	// downloads while a held change keeps waiting.
	Call_StartForward(g_hFetched);
	Call_PushString(job.maps);
	Call_PushCell(ok);
	Call_PushString(reason);
	Call_Finish();
	char text[256];
	if (job.kind == Job_Voted)
	{
		VotedDone(job.maps, ok, reason);
		return;
	}
	if (!ok)
	{
		FormatEx(text, sizeof(text), "Could not fetch %s: %s.", job.maps, reason);
		if (job.kind == Job_Command && job.announceAll) // all of them read that it downloads
		{
			PrintToChatAll("%s%s", TITAN_TAG, text);
			PrintToServer("[titan-mapfetch] %s", text);
			return;
		}
		Tell(job.userid, text);
		return;
	}
	if (job.kind == Job_Prefetch)
	{
		if (job.userid != 0)
		{
			FormatEx(text, sizeof(text), "Map %s is ready.", job.maps);
			Tell(job.userid, text);
		}
		return;
	}
	int client = job.userid ? GetClientOfUserId(job.userid) : 0;
	if (job.userid && client == 0)
	{
		return; // the player left; do not run their command as the server
	}
	if (IsChange(job))
	{
		Announce(job.maps, "after its download"); // the end of a map may have waited for it
	}
	// The maps are on disk now, so the listeners let the command through.
	if (client > 0)
	{
		FakeClientCommand(client, "%s", job.command);
	}
	else
	{
		ServerCommand("%s", job.command);
	}
}

// The vote's winner is there (or failed). Its map becomes the next map: SourceMod swaps the game's
// own end-of-map pick for sm_nextmap, so the game's mapcycle fallback is never used. On failure the
// next map is the current one: the server stays on its map. After a failed sm_setnextmap the old next
// map stays. A held change goes ahead now.
static void VotedDone(const char[] map, bool ok, const char[] reason)
{
	if (!StrEqual(map, g_sVoted, false))
	{
		PrintToServer("[titan-mapfetch] %s is no longer the next map: %s", map, ok ? "kept for later" : reason);
		return;
	}
	g_sVoted[0] = '\0';
	bool held = g_bHeld;
	g_bHeld = false;
	g_bReleased = held;
	char next[MAP_LEN];
	if (ok)
	{
		strcopy(next, sizeof(next), map);
		PrintToChatAll("%s%s is ready.", TITAN_TAG, map);
		Claim(next, g_VotedWhy, g_sVotedBy);
	}
	else if (g_VotedWhy == Why_Set && g_sNext[0] != '\0')
	{
		strcopy(next, sizeof(next), g_sNext);
		PrintToChatAll("%sCould not download %s: %s. The next map stays %s.", TITAN_TAG, map, reason, g_sNext);
	}
	else
	{
		Claim(g_sCurrent, Why_Stay, "");
		strcopy(next, sizeof(next), g_sCurrent);
		PrintToChatAll("%sCould not download %s: %s. Staying on %s.", TITAN_TAG, map, reason, g_sCurrent);
	}
	if (!SetNextMap(next))
	{
		LogError("SetNextMap(%s) was refused after the vote's download", next);
	}
	PrintToServer("[titan-mapfetch] next map %s (%s)", next, ok ? "downloaded" : reason);
	SaveState(); // data/titan-map.txt named the download as the next map: titan-episodes would wait for it
	if (held)
	{
		ServerCommand("changelevel %s", next);
	}
}
