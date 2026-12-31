// titan-api: section rev changes of the connected players (§7.2).
//
// ONE open call: POST /players:revs?wait=20&since=<cursor> with the SteamIDs
// that have a session. An API with long-poll support holds it until a rev of
// one of them (or the published plugin build) changes, or for `wait` seconds,
// and says so with `wait` in the answer; the next call starts at the next
// tick (at most one call a second). An API without it answers at once
// without `wait`, and then the call repeats every g_iRevPollSec (20 s), as
// before. A held answer is also the safety tick: it carries every listed
// player's revs, so a missed wake-up costs at most `wait` seconds.
//
// The answer also carries what a website action changed for a listed player
// (a rebirth): `hot` values, applied before the revs, and `notices`, shown
// like a batch answer's (Revs_ApplyHot, notices.sp). An event the server held
// and applied later sends its notices this way too (#1945).
//
// The answer's `version` (the published build) refetches the bootstrap when
// it differs from the cached `version` section, so titan-server reads the new
// build from TitanAPI_OnBootstrap within about a second of its release.
//
// The answer's `boostRev` (the server's boosts, #6311) does the same for
// `boosts.server`, so a new boost level shows within seconds.

#define REVS_WAIT_SECONDS 20
// An answer faster than this with nothing new did not wait (old interval next).
#define REVS_HELD_SECONDS 1
// Empty server and an API not known to hold calls: ask at most this often.
#define REVS_EMPTY_PROBE_SECONDS 300
#define REVS_CURSOR_LEN 72
#define REVS_VERSION_KEY_LEN 112
#define REVS_BOOST_LEN 40

static char s_Cursor[REVS_CURSOR_LEN];
static char s_SentSince[REVS_CURSOR_LEN];
static char s_VersionAsked[REVS_VERSION_KEY_LEN];
static char s_BoostAsked[REVS_BOOST_LEN];
static int s_iSentAt;
static int s_iNextEmptyProbe;
static bool s_bLive;
static bool s_bLiveVersion;

void Revs_RegisterNatives()
{
	CreateNative("TitanAPI_HasLiveVersion", Native_HasLiveVersion);
}

public any Native_HasLiveVersion(Handle plugin, int numParams)
{
	return s_bLiveVersion;
}

/** Called every second while the API is online. */
void Revs_Tick(int wall)
{
	if (g_bRevsInFlight || wall < g_iNextRevPoll)
	{
		return;
	}
	// The retry time when this call is skipped or fails; an answer sets its own.
	g_iNextRevPoll = wall + g_iRevPollSec;
	Revs_Send(wall);
}

static void Revs_Send(int wall)
{
	JSONArray ids = new JSONArray();
	for (int client = 1; client <= MaxClients && ids.Length < MAX_REVS_STEAMIDS; client++)
	{
		if (Players_HasSession(client))
		{
			ids.PushString(g_sSteamId[client]);
		}
	}
	// With nobody to watch the call only carries the published build: worth
	// keeping open when the API holds it, otherwise asked now and then.
	if (ids.Length == 0 && !s_bLive)
	{
		if (wall < s_iNextEmptyProbe)
		{
			delete ids;
			return;
		}
		s_iNextEmptyProbe = wall + REVS_EMPTY_PROBE_SECONDS;
	}
	JSONObject body = new JSONObject();
	body.Set("steamIds", ids);
	delete ids;
	char url[URL_LEN];
	Config_Url("/players:revs", url, sizeof(url));
	HTTPRequest request = new HTTPRequest(url);
	Config_Authorize(request);
	request.Timeout = REVS_WAIT_SECONDS + 10;
	request.AppendQueryParam("wait", "%d", REVS_WAIT_SECONDS);
	if (s_Cursor[0] != '\0')
	{
		request.AppendQueryParam("since", "%s", s_Cursor);
	}
	strcopy(s_SentSince, sizeof(s_SentSince), s_Cursor);
	s_iSentAt = wall;
	g_bRevsInFlight = true;
	request.Post(body, OnRevsResponse);
	delete body;
}

public void OnRevsResponse(HTTPResponse response, any value, const char[] error)
{
	g_bRevsInFlight = false;
	int wall = GetTime();
	g_iNextRevPoll = wall + g_iRevPollSec;
	if (error[0] != '\0')
	{
		return;
	}
	int status = view_as<int>(response.Status);
	if (status == 400)
	{
		// The API no longer accepts the cursor: the next call starts without
		// one and is answered at once with every rev.
		s_Cursor[0] = '\0';
		return;
	}
	if (status != 200 || !IsJsonResponse(response))
	{
		return;
	}
	JSONObject data = view_as<JSONObject>(response.Data);
	if (data == null)
	{
		return;
	}
	Revs_ApplyHot(data);
	JSONObject revs = view_as<JSONObject>(data.Get("revs"));
	if (revs != null)
	{
		Revs_ApplyObject(revs);
		delete revs;
	}
	if (data.HasKey("notices") && !data.IsNull("notices"))
	{
		Notices_Dispatch(view_as<JSONArray>(data.Get("notices")));
	}
	Revs_ReadVersion(data);
	Revs_ReadBoosts(data);

	bool moved = false;
	char cursor[REVS_CURSOR_LEN];
	if (data.HasKey("cursor") && !data.IsNull("cursor") && data.GetString("cursor", cursor, sizeof(cursor)) && cursor[0] != '\0')
	{
		moved = !StrEqual(cursor, s_SentSince);
		strcopy(s_Cursor, sizeof(s_Cursor), cursor);
	}
	s_bLive = data.HasKey("wait") && data.GetInt("wait") > 0;
	// Held, or answered early because something changed: the next call at the
	// next tick. Answered at once with nothing new: the API did not wait.
	if (s_bLive && (moved || wall - s_iSentAt >= REVS_HELD_SECONDS))
	{
		g_iNextRevPoll = wall;
	}
}

/** `hot` of a revs answer: { steamId: { path: value } }, as in a batch answer. */
static void Revs_ApplyHot(JSONObject data)
{
	if (!data.HasKey("hot") || data.IsNull("hot"))
	{
		return;
	}
	JSONObject hot = view_as<JSONObject>(data.Get("hot"));
	if (hot == null)
	{
		return;
	}
	char steamid[STEAMID_LEN];
	JSONObjectKeys keys = hot.Keys();
	while (keys.ReadKey(steamid, sizeof(steamid)))
	{
		JSONObject values = view_as<JSONObject>(hot.Get(steamid));
		if (values != null)
		{
			Players_ApplyHot(steamid, values);
			delete values;
		}
	}
	delete keys;
	delete hot;
}

/** `revs` of a batch or revs answer: { steamId: { section: rev } }. */
void Revs_ApplyObject(JSONObject revs)
{
	char steamid[STEAMID_LEN];
	JSONObjectKeys keys = revs.Keys();
	while (keys.ReadKey(steamid, sizeof(steamid)))
	{
		JSONObject sections = view_as<JSONObject>(revs.Get(steamid));
		if (sections != null)
		{
			Players_ApplyRevs(steamid, sections);
			delete sections;
		}
	}
	delete keys;
}

/**
 * `version` of a revs answer (the bootstrap `version` section). A build that
 * differs from the cached section refetches the bootstrap once per value; an
 * answer without it (older API) leaves the build to the bootstrap timer and
 * titan-server's own GET /version.
 */
static void Revs_ReadVersion(JSONObject data)
{
	if (!data.HasKey("version") || data.IsNull("version"))
	{
		s_bLiveVersion = false;
		return;
	}
	JSONObject version = view_as<JSONObject>(data.Get("version"));
	if (version == null)
	{
		s_bLiveVersion = false;
		return;
	}
	s_bLiveVersion = true;
	char published[32], commit[64], known[32], knownCommit[64], knownRequired[8], key[REVS_VERSION_KEY_LEN];
	published[0] = '\0';
	commit[0] = '\0';
	version.GetString("version", published, sizeof(published));
	version.GetString("commit", commit, sizeof(commit));
	bool required = version.GetBool("required");
	delete version;

	known[0] = '\0';
	knownCommit[0] = '\0';
	knownRequired[0] = '\0';
	g_ServerFlat.GetString("version.version", known, sizeof(known));
	g_ServerFlat.GetString("version.commit", knownCommit, sizeof(knownCommit));
	g_ServerFlat.GetString("version.required", knownRequired, sizeof(knownRequired));
	// Flat booleans are "1" / "0".
	if (StrEqual(published, known) && StrEqual(commit, knownCommit) && required == StrEqual(knownRequired, "1"))
	{
		return;
	}
	Format(key, sizeof(key), "%s|%s|%d", published, commit, required ? 1 : 0);
	if (StrEqual(key, s_VersionAsked))
	{
		return;
	}
	strcopy(s_VersionAsked, sizeof(s_VersionAsked), key);
	g_iNextBootstrap = 0;
}

/**
 * `boostRev` of a revs answer (`boosts.server.rev` of the bootstrap). A value
 * that differs from the cached one refetches the bootstrap once per value; an
 * older API sends none.
 */
static void Revs_ReadBoosts(JSONObject data)
{
	char rev[REVS_BOOST_LEN], known[REVS_BOOST_LEN];
	// A bootstrap on its way may be from before the change: the next answer asks.
	if (g_bBootstrapInFlight || !data.HasKey("boostRev") || data.IsNull("boostRev")
		|| !data.GetString("boostRev", rev, sizeof(rev)))
	{
		return;
	}
	if (!g_ServerFlat.GetString("boosts.server.rev", known, sizeof(known)))
	{
		known[0] = '\0';
	}
	if (!Revs_IsNews(rev, known, s_BoostAsked))
	{
		return;
	}
	strcopy(s_BoostAsked, sizeof(s_BoostAsked), rev);
	g_iNextBootstrap = 0;
}
