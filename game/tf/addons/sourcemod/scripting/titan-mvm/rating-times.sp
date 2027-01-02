// titan-mvm: the star times and the best times of the loaded mission (#1483, #1443). The website
// works the star times out from what the mission file holds (rating-load.sp) or its own list (#7008), the
// team size, x1000 and the modifiers, and more and more from recorded clears; until there are enough of
// those its answer calls them estimated. It has them for the mission and each wave, with the server's best times and those of the defenders. They are asked for when
// any of that changes and after each stored wave; until the answer comes the last ones stay.
//
// Before each wave every defender reads its 5-star time and the best times in chat, also after a
// lost try. While nothing says how long the mission takes there are no star times at all.
//
// Log line (grep "rating:"):
//   rating: star times of <map> (<popfile>) for <n> players: <times>, from <n> clears[, estimated][, too short for rewards]

#include "mission-share.sp"
#include "wave-team.sp"

#define RATING_RETRY 60.0       // seconds until failed star times are asked for again
#define RATING_ANSWER_WAIT 10.0 // seconds a wave's line waits for an answer that is on its way
#define RATING_NAME 48

static int s_iLimits[RATING_TIMES];
static bool s_bLimits;                          // s_iLimits is of the loaded mission
static bool s_bEstimated;                       // they are not from recorded clears alone yet
static bool s_bAnswered;                        // the website said what it knows of the loaded mission
static int s_iWaveLimits[TIMES_WAVES + 1][RATING_TIMES];
static int s_iWaveCount;                        // the last wave with star times; one before it can have none, all 0
static int s_iBest[MAXPLAYERS + 1][TIMES_WAVES + 1]; // best ranked times (times-pure.sp); client 0 the server's, wave 0 the mission
static char s_sHolder[TIMES_WAVES + 1][RATING_NAME];

static int s_iXpPercent = 100;                  // the part of the usual XP the mission pays (#1993)

static char s_sTimesFor[PLATFORM_MAX_PATH];     // popfile, x1000 and extended upgrades the star times are of
static char s_sAsked[PLATFORM_MAX_PATH * 2];    // everything the last question was about
static char s_sSeen[PLATFORM_MAX_PATH * 2];     // the same, of the last look
static int s_iAsk;                              // number of the last question
static bool s_bWaiting;                         // it has no answer yet
static bool s_bAskAgain;
static float s_flAsked;
static float s_flRetry;                         // GetEngineTime() to ask again after a failure
static int s_iToldWave;                         // wave whose times were in chat, 0 none
static int s_iToldLimit;                        // its 5-star time then
static float s_flTold;

/** From AskPluginLoad2. */
void RatingTimes_CreateNative()
{
	CreateNative("TitanMvm_MissionXpPercent", Native_MissionXpPercent);
	WaveAfk_CreateNative(); // who gets no XP at all
	Fast_CreateNative(); // who gets half
	Load_CreateNative(); // what the mission still sends
}

/** Less than 100 for a mission that is too short for rewards (100 until the website said so) or whose waves were skipped. */
public any Native_MissionXpPercent(Handle plugin, int numParams)
{
	return MissionShare_Of(s_iXpPercent);
}

void RatingTimes_Init()
{
	CreateTimer(5.0, Timer_RatingTimes, _, TIMER_REPEAT);
	MissionShare_Init();
}

void RatingTimes_OnMapStart()
{
	WaveTeam_Forget();
	s_sAsked[0] = '\0';
	s_sSeen[0] = '\0';
	s_bWaiting = false;
	s_iToldWave = 0;
	RatingTimes_Forget("");
	MissionShare_Clear();
}

void RatingTimes_OnDisconnect(int client)
{
	for (int wave = 0; wave <= TIMES_WAVES; wave++)
	{
		s_iBest[client][wave] = 0;
	}
}

/** Another mission: nothing known is of it. */
static void RatingTimes_Forget(const char[] mission)
{
	strcopy(s_sTimesFor, sizeof(s_sTimesFor), mission);
	s_bLimits = false;
	s_bEstimated = false;
	s_bAnswered = false;
	s_iXpPercent = 100;
	s_iWaveCount = 0;
	s_flRetry = 0.0;
	for (int client = 0; client <= MaxClients; client++)
	{
		RatingTimes_OnDisconnect(client);
	}
	for (int wave = 0; wave <= TIMES_WAVES; wave++)
	{
		s_sHolder[wave][0] = '\0';
	}
}

void RatingTimes_OnWaveStart(int wave, bool newRun)
{
	s_iToldWave = 0; // told again when this try is lost
	WaveTeam_OnWaveStart(wave, newRun);
}

/** A time was stored: the best ones may be others now. */
void RatingTimes_OnStored()
{
	s_bAskAgain = true;
}

/** Asks when the mission, the team, x1000 or a modifier changed and then stayed for 5 s. */
public Action Timer_RatingTimes(Handle timer)
{
	if (!g_bApi || !Mvm_Playing())
	{
		return Plugin_Continue;
	}
	int team = Rating_Team();
	char popfile[PLATFORM_MAX_PATH];
	Mvm_Popfile(popfile, sizeof(popfile));
	if (Mvm_TotalWaves() < 1 || team < 1 || popfile[0] == '\0')
	{
		return Plugin_Continue;
	}
	RatingTimes_Tell();
	char mission[PLATFORM_MAX_PATH], key[PLATFORM_MAX_PATH * 2];
	bool x1000 = Scale_X1000();
	FormatEx(mission, sizeof(mission), "%s|%d|%d", popfile, x1000, UpExt_Run());
	// The robots' health is in it: staff and the difficulty of the mission can change it.
	FormatEx(key, sizeof(key), "%s|%d|%d|%.2f", mission, team, Load_ModBits(), Scale_Health(team));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Novus_Participant(client))
		{
			Format(key, sizeof(key), "%s|%d", key, GetClientUserId(client));
		}
	}
	if (!StrEqual(mission, s_sTimesFor))
	{
		RatingTimes_Forget(mission);
	}
	bool settled = StrEqual(key, s_sSeen);
	strcopy(s_sSeen, sizeof(s_sSeen), key);
	if (!settled)
	{
		return Plugin_Continue;
	}
	if (StrEqual(key, s_sAsked) && !s_bAskAgain && (!s_bWaiting || GetEngineTime() < s_flRetry))
	{
		return Plugin_Continue;
	}
	strcopy(s_sAsked, sizeof(s_sAsked), key);
	s_bAskAgain = false;
	s_bWaiting = true;
	s_flAsked = GetEngineTime();
	s_flRetry = s_flAsked + RATING_RETRY;
	s_iAsk++;
	RatingTimes_Ask(popfile, team, x1000);
	return Plugin_Continue;
}

static void RatingTimes_Ask(const char[] popfile, int team, bool x1000)
{
	char map[PLATFORM_MAX_PATH], steamId[24];
	GetCurrentMap(map, sizeof(map));
	JSONObject body = new JSONObject();
	body.SetString("map", map);
	body.SetString("popfile", popfile);
	body.SetInt("teamSize", team);
	body.SetBool("x1000", x1000);
	Load_AddTo(body, team);
	body.SetBool("extendedUpgrades", UpExt_Run());
	Load_AddMods(body);
	JSONArray players = new JSONArray();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Novus_Participant(client) && TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
		{
			players.PushString(steamId);
		}
	}
	body.Set("players", players);
	delete players;
	TitanAPI_Post("/mvm/star-times", body, RatingTimes_OnAnswer, (s_iAsk << 8) | (team & 0xFF));
	delete body;
}

public void RatingTimes_OnAnswer(int httpStatus, JSON body, const char[] error, any data)
{
	if (view_as<int>(data) >> 8 != (s_iAsk & 0xFFFFFF))
	{
		return; // an older question
	}
	if (httpStatus != 200 || body == null)
	{
		LogMessage("rating: no star times from the website (HTTP %d %s), asked again in a minute", httpStatus, error);
		return;
	}
	s_bWaiting = false;
	s_bAnswered = true;
	JSONObject root = view_as<JSONObject>(body);
	// A website from before #1993 does not say it.
	s_iXpPercent = root.HasKey("missionXpPercent") ? root.GetInt("missionXpPercent") : 100;
	JSONArray list = view_as<JSONArray>(root.Get("times"));
	s_bLimits = RatingTimes_Limits(list, s_iLimits);
	delete list;
	// A website from before #7008 does not say it.
	s_bEstimated = s_bLimits && root.HasKey("estimated") && root.GetBool("estimated");
	s_iWaveCount = 0;
	if (root.HasKey("waves"))
	{
		list = view_as<JSONArray>(root.Get("waves"));
		for (int i = 0; i < list.Length && i < TIMES_WAVES; i++)
		{
			JSONArray wave = view_as<JSONArray>(list.Get(i));
			if (RatingTimes_Limits(wave, s_iWaveLimits[i + 1]))
			{
				s_iWaveCount = i + 1;
			}
			delete wave;
		}
		delete list;
	}
	RatingTimes_Bests(root);
	char text[128], mission[PLATFORM_MAX_PATH * 2];
	strcopy(text, sizeof(text), "not known");
	if (s_bLimits)
	{
		Rating_TimesText(s_iLimits, text, sizeof(text));
	}
	Rating_Mission(mission, sizeof(mission));
	LogMessage("rating: star times of %s for %d players: %s, from %d clears%s%s", mission, view_as<int>(data) & 0xFF, text, root.GetInt("clears"),
		s_bEstimated ? ", estimated" : "", s_iXpPercent < 100 ? ", too short for rewards" : "");
	RatingTimes_Tell();
}

/** The four times of a list. False, and all 0, when they are not all there. */
static bool RatingTimes_Limits(JSONArray list, int limits[RATING_TIMES])
{
	bool there = list != null && list.Length == RATING_TIMES;
	for (int i = 0; i < RATING_TIMES; i++)
	{
		limits[i] = there ? list.GetInt(i) : 0;
	}
	return there;
}

static void RatingTimes_Bests(JSONObject root)
{
	if (!root.HasKey("best") || !root.HasKey("holders") || !root.HasKey("mission") || !root.HasKey("players"))
	{
		return;
	}
	for (int client = 0; client <= MaxClients; client++)
	{
		RatingTimes_OnDisconnect(client);
	}
	RatingTimes_Waves(root, 0);
	JSONArray holders = view_as<JSONArray>(root.Get("holders"));
	for (int wave = 1; wave <= TIMES_WAVES; wave++)
	{
		s_sHolder[wave][0] = '\0';
		if (wave <= holders.Length)
		{
			holders.GetString(wave - 1, s_sHolder[wave], sizeof(s_sHolder[]));
		}
	}
	delete holders;
	JSONObject mission = view_as<JSONObject>(root.Get("mission"));
	s_iBest[0][0] = RatingTimes_One(mission, "best", "bestMs");
	mission.GetString("holder", s_sHolder[0], sizeof(s_sHolder[]));
	delete mission;
	JSONArray players = view_as<JSONArray>(root.Get("players"));
	char steamId[24];
	for (int i = 0; i < players.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(players.Get(i));
		row.GetString("steamId", steamId, sizeof(steamId));
		int client = Rating_ClientOf(steamId);
		if (client > 0)
		{
			RatingTimes_Waves(row, client);
			s_iBest[client][0] = RatingTimes_One(row, "mission", "missionMs");
		}
		delete row;
	}
	delete players;
}

/** A best time: its milliseconds, or 0 there and whole seconds for one from before them. */
static int RatingTimes_One(JSONObject from, const char[] seconds, const char[] exact)
{
	int ms = from.HasKey(exact) ? from.GetInt(exact) : 0;
	return ms > 0 ? ms : Times_Whole(from.GetInt(seconds));
}

static void RatingTimes_Waves(JSONObject from, int client)
{
	JSONArray best = view_as<JSONArray>(from.Get("best"));
	JSONArray exact = from.HasKey("bestMs") ? view_as<JSONArray>(from.Get("bestMs")) : null;
	for (int i = 0; i < best.Length && i < TIMES_WAVES; i++)
	{
		int ms = exact != null && i < exact.Length ? exact.GetInt(i) : 0;
		s_iBest[client][i + 1] = ms > 0 ? ms : Times_Whole(best.GetInt(i));
	}
	delete best;
	delete exact;
}

/** Before a wave: its 5-star time and the best times, once per try, and again at most each minute while the team changes. */
static void RatingTimes_Tell()
{
	int wave = Mvm_CurrentWave();
	if (wave < 1)
	{
		wave = 1;
	}
	if (g_bWaveActive || !s_bLimits || wave > Mvm_TotalWaves() || Times_Finished())
	{
		return;
	}
	float now = GetEngineTime();
	if ((s_bWaiting || s_bAskAgain) && now - s_flAsked < RATING_ANSWER_WAIT)
	{
		return;
	}
	int limits[RATING_TIMES];
	bool known = Rating_WaveLimits(wave, limits);
	if (wave == s_iToldWave && (limits[0] == s_iToldLimit || now - s_flTold < 60.0))
	{
		return;
	}
	s_iToldWave = wave;
	s_iToldLimit = limits[0];
	s_flTold = now;
	int team = Rating_Team();
	char text[128], line[192];
	if (wave == 1)
	{
		Rating_TimesText(s_iLimits, text, sizeof(text));
		Titan_PrintToChatAll("Star times with %d player%s: %s%s%s%s.", team, team == 1 ? "" : "s", TITAN_COLOR_GOLD, text, TITAN_COLOR_DEFAULT,
			s_bEstimated ? " (estimated)" : "");
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client) && Rating_WaveText(known ? limits[0] : 0, s_iBest[client][wave], s_iBest[0][wave], s_sHolder[wave], line, sizeof(line)))
		{
			Titan_PrintToChat(client, "Wave %d: %s.", wave, line);
		}
	}
}

/* ------------------------------- for other parts ------------------------------- */

/** The longest time of a wave for 5, 4, 3 and 2 stars. False (all 0) while it is not known. */
bool Rating_WaveLimits(int wave, int limits[RATING_TIMES])
{
	bool known = s_bLimits && wave >= 1 && wave <= s_iWaveCount && s_iWaveLimits[wave][0] > 0;
	for (int i = 0; i < RATING_TIMES; i++)
	{
		limits[i] = known ? s_iWaveLimits[wave][i] : 0;
	}
	return known;
}

/** The longest time of the mission for 5, 4, 3 and 2 stars. False (all 0) while it is not known. */
bool Rating_MissionLimits(int limits[RATING_TIMES])
{
	for (int i = 0; i < RATING_TIMES; i++)
	{
		limits[i] = s_bLimits ? s_iLimits[i] : 0;
	}
	return s_bLimits;
}

/** The star times are not from recorded clears alone yet. */
bool Rating_Estimated()
{
	return s_bEstimated;
}

/** The website answered for the loaded mission: star times that are not known now are not on their way. */
bool Rating_Answered()
{
	return s_bAnswered;
}

/** The best ranked time of a wave for this mission, team size and x1000 setting, 0 without one. Client 0: the best of all servers. */
int Times_WaveBest(int client, int wave)
{
	return wave >= 1 && wave <= TIMES_WAVES ? s_iBest[client][wave] : 0;
}

/** The same of the whole mission. */
int Times_MissionBest(int client)
{
	return s_iBest[client][0];
}

/** Who has the best time of a wave (0 the mission): "Name", or "Name +2" for a team of three. */
bool Times_BestHolder(int wave, char[] name, int maxlen)
{
	strcopy(name, maxlen, wave >= 0 && wave <= TIMES_WAVES ? s_sHolder[wave] : "");
	return name[0] != '\0';
}

/** "★★★★★ 36:00" for a run at `ms`. False while the star times are not known. */
bool Rating_Next(int ms, char[] out, int maxlen)
{
	out[0] = '\0';
	if (s_bLimits)
	{
		Rating_NextText(ms, s_iLimits, out, maxlen);
	}
	return s_bLimits;
}

/** The star times of this mission for the !times menu, on two lines. False while they are not known. */
bool Rating_Times(char[] out, int maxlen)
{
	out[0] = '\0';
	if (s_bLimits)
	{
		Rating_TimesText(s_iLimits, out, maxlen);
		ReplaceStringEx(out, maxlen, ", ★★★ ", "\n★★★ ");
		if (s_bEstimated)
		{
			StrCat(out, maxlen, " (estimated)");
		}
	}
	return s_bLimits;
}

/** "★★★★" for a time of a wave. False while its star times are not known. */
bool Rating_WaveStars(int wave, int ms, char[] out, int maxlen)
{
	int limits[RATING_TIMES];
	out[0] = '\0';
	if (!Rating_WaveLimits(wave, limits))
	{
		return false;
	}
	Rating_StarText(Rating_Stars(ms, limits), out, maxlen);
	return true;
}

/**
 * A wave in the !times menu: "Wave 3: 2:41.250, ★★★★" and the best times under it (Rating_BestLine); one
 * that is still to win (`ms` 0) has its 5-star time. False when nothing is known of it.
 */
bool Rating_WaveLine(int client, int wave, int ms, char[] out, int maxlen)
{
	char text[48], best[64], stars[RATING_STARS_LEN], clock[TIMES_LEN];
	Rating_BestLine(Times_WaveBest(client, wave), Times_WaveBest(0, wave), best, sizeof(best));
	if (ms <= 0)
	{
		int limits[RATING_TIMES];
		Rating_WaveLimits(wave, limits);
		bool known = Rating_WaveText(limits[0], 0, 0, "", text, sizeof(text));
		FormatEx(out, maxlen, "Wave %d%s%s%s", wave, known ? ": " : "", text, best);
		return known || best[0] != '\0';
	}
	Times_Text(ms, clock, sizeof(clock));
	bool rated = Rating_WaveStars(wave, ms, stars, sizeof(stars));
	FormatEx(out, maxlen, "Wave %d: %s%s%s%s", wave, clock, rated ? ", " : "", stars, best);
	return true;
}
