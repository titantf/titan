// titan-mvm: mission ratings (#1483): 1 to 5 stars for the time of a finished mission, a grade for
// the credits picked up, and the bonus XP of both. The website rates the mission and pays the XP
// (packages/game-contract, mvm-rating.ts); this module counts the credits, sends them with
// mvm.mission.complete, and shows the star times before and during the run.
//
//   credits   TF2's own count (tf_mann_vs_machine_stats), the one behind its end-of-wave screen:
//             nCreditsAcquired of nCreditsDropped. Bonus credits (nCreditsBonus), Cash Packs, admin
//             cash and refunds are not in it. A lost try of a wave is not counted, as in TF2.
//   waiting   the last robot drops its money as the wave ends, so the count is read once no money
//             lies around, RATING_POLLS seconds later at the latest. mvm.mission.complete waits for
//             it: the players on it are those of the end of the mission, and the website takes a
//             player who left up to 30 s ago.
//
// Log lines (grep "rating:"):
//   rating: wave <n> of <map> (<popfile>) credits <a> of <d>, <grade>
//   rating: mission <map> (<popfile>) credits <a> of <d>, <grade>
//   rating: mission <map> (<popfile>) won in <s> s, <n> stars, credits <grade>, <xp> XP paid to <n> players
//   rating: star times of <map> (<popfile>) for <n> players: <times>, from <n> clears

#define RATING_STATS "CTFMannVsMachineStats"
#define RATING_POLLS_MIN 2      // seconds before the money of the last robots lies around
#define RATING_POLLS 10         // seconds to wait for the money at most
#define RATING_SHOW_SECONDS 12.0
#define RATING_ANSWER_MAX 60.0  // an answer that comes later than this is only logged
#define RATING_RETRY 60.0       // seconds until failed star times are asked for again

static int s_iRatingWave;                     // won wave whose credits are waited for, 0 none
static JSONObject s_hRatingMission;           // the mission event that waits for the credits
static int s_iRatingSeconds;                  // its time
static int s_iRatingPolls;
static int s_iRatingDropped;                  // last totals read for it
static int s_iRatingAcquired;
static float s_flRatingSent;
static char s_sRatingDone[PLATFORM_MAX_PATH * 2]; // "<map> (<popfile>)" of the finished mission
static Handle s_hRatingHud;

static int s_iRatingTimes[RATING_TIMES];
static bool s_bRatingTimes;                   // s_iRatingTimes is of s_sRatingKey
static char s_sRatingKey[PLATFORM_MAX_PATH * 2]; // mission, team size, x1000 and waves asked for
static char s_sRatingSeen[PLATFORM_MAX_PATH * 2]; // the same, of the last look
static int s_iRatingAsk;                      // number of the last request
static float s_flRatingRetry;                 // GetEngineTime() to ask again after a failure
static float s_flRatingTold;                  // when the star times were last in chat
static int s_iRatingTeam;                     // most defenders in a won wave of this run

void Rating_Init()
{
	s_hRatingHud = CreateHudSynchronizer();
	CreateTimer(1.0, Timer_RatingCredits, _, TIMER_REPEAT);
	CreateTimer(5.0, Timer_RatingTimes, _, TIMER_REPEAT);
}

void Rating_OnMapStart()
{
	s_iRatingWave = 0;
	s_iRatingTeam = 0;
	s_bRatingTimes = false;
	s_sRatingKey[0] = '\0';
	s_sRatingSeen[0] = '\0';
	s_flRatingRetry = 0.0;
	s_flRatingTold = 0.0;
}

/** A finished mission is never lost to a map change: it goes with the credits read so far. */
void Rating_OnMapEnd()
{
	s_iRatingWave = 0;
	Rating_Send(true);
}

/** The plugin's callback is gone by the time the website answers. */
void Rating_OnPluginEnd()
{
	Rating_Send(false);
}

/* ---------------------------------- credits ---------------------------------- */

/** One number of a wave table ("m_previousWaveStats"), 0 when it can not be read. */
static int Rating_Stat(int stats, const char[] table, const char[] member)
{
	// Every wave table has the same members: the member's offset inside its table, added to the
	// table's own offset, reads it from that table (as titan-consumables/cashpack.sp).
	PropFieldType type;
	int bits, offset = -1;
	int base = FindSendPropInfo(RATING_STATS, table);
	if (base <= 0 || FindSendPropInfo(RATING_STATS, member, type, bits, offset) <= 0 || offset < 0)
	{
		return 0;
	}
	int value = GetEntData(stats, base + offset);
	return value > 0 ? value : 0;
}

static bool Rating_Read(const char[] table, int &acquired, int &dropped)
{
	int stats = FindEntityByClassname(-1, "tf_mann_vs_machine_stats");
	if (stats == -1)
	{
		return false;
	}
	acquired += Rating_Stat(stats, table, "nCreditsAcquired");
	dropped += Rating_Stat(stats, table, "nCreditsDropped");
	return true;
}

/** The whole mission, added up as TF2's victory screen does. Keeps the last count when TF2 cleared it. */
static void Rating_ReadMission()
{
	int acquired, dropped;
	if (Rating_Read("m_runningTotalWaveStats", acquired, dropped)
		&& Rating_Read("m_previousWaveStats", acquired, dropped)
		&& Rating_Read("m_currentWaveStats", acquired, dropped)
		&& dropped >= s_iRatingDropped)
	{
		s_iRatingAcquired = acquired;
		s_iRatingDropped = dropped;
	}
}

/** Money of robots that a player can still pick up. */
static bool Rating_MoneyLeft()
{
	int pack = -1;
	while ((pack = FindEntityByClassname(pack, "item_currencypack*")) != -1)
	{
		// Money that was given to the team at once (m_bDistributed) is counted already.
		if (!HasEntProp(pack, Prop_Send, "m_bDistributed") || GetEntProp(pack, Prop_Send, "m_bDistributed") == 0)
		{
			return true;
		}
	}
	return false;
}

static void Rating_Mission(char[] out, int maxlen)
{
	char map[PLATFORM_MAX_PATH], popfile[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	Mvm_Popfile(popfile, sizeof(popfile));
	FormatEx(out, maxlen, "%s (%s)", map, popfile);
}

/** From Novus_OnWaveStart: wave 1 starts a new run. */
void Rating_OnWaveStart(int wave)
{
	Rating_Settle(); // the last wave's money is of no use any more
	if (wave <= 1)
	{
		s_iRatingTeam = 0;
	}
}

/** From Novus_EndWave, for a won wave. */
void Rating_OnWaveEnd(int wave)
{
	int team = Rating_Defenders();
	if (team > s_iRatingTeam)
	{
		s_iRatingTeam = team;
	}
	s_iRatingWave = wave;
	s_iRatingPolls = 0;
}

/** From Novus_SendMission: the event of a won mission, sent once its credits are counted. Takes the handle. */
void Rating_OnMission(JSONObject payload, int seconds)
{
	Rating_Send(true); // one that still waits, which can not happen in a normal game
	s_hRatingMission = payload;
	s_iRatingSeconds = seconds;
	s_iRatingPolls = 0;
	s_iRatingDropped = 0;
	s_iRatingAcquired = 0;
	Rating_Mission(s_sRatingDone, sizeof(s_sRatingDone));
	Rating_ReadMission();
}

public Action Timer_RatingCredits(Handle timer)
{
	if (s_iRatingWave == 0 && s_hRatingMission == null)
	{
		return Plugin_Continue;
	}
	s_iRatingPolls++;
	if (s_iRatingPolls >= RATING_POLLS || (s_iRatingPolls >= RATING_POLLS_MIN && !Rating_MoneyLeft()))
	{
		Rating_Settle();
	}
	else if (s_hRatingMission != null)
	{
		Rating_ReadMission();
	}
	return Plugin_Continue;
}

/** The credits are final: tell the wave's grade, then send the mission. */
static void Rating_Settle()
{
	int wave = s_iRatingWave;
	s_iRatingWave = 0;
	int acquired, dropped;
	// A won wave is the previous one in TF2's count, the last wave of a mission too.
	if (wave > 0 && Rating_Read("m_previousWaveStats", acquired, dropped) && dropped > 0)
	{
		char text[64], mission[PLATFORM_MAX_PATH * 2];
		Rating_CreditText(acquired, dropped, text, sizeof(text));
		Rating_Mission(mission, sizeof(mission));
		Titan_PrintToChatAll("Wave %d credits: %s%s%s.", wave, TITAN_COLOR_GOLD, text, TITAN_COLOR_DEFAULT);
		LogMessage("rating: wave %d of %s credits %d of %d, %s", wave, mission, acquired, dropped, text);
	}
	if (s_hRatingMission != null)
	{
		Rating_ReadMission();
		Rating_Send(true);
	}
}

static void Rating_Send(bool answer)
{
	if (s_hRatingMission == null)
	{
		return;
	}
	JSONObject payload = s_hRatingMission;
	s_hRatingMission = null;
	char text[64];
	Rating_CreditText(s_iRatingAcquired, s_iRatingDropped, text, sizeof(text));
	LogMessage("rating: mission %s credits %d of %d, %s", s_sRatingDone, s_iRatingAcquired, s_iRatingDropped, text);
	if (s_iRatingDropped > 0)
	{
		payload.SetInt("creditsDropped", s_iRatingDropped);
		payload.SetInt("creditsAcquired", s_iRatingAcquired);
	}
	if (!g_bApi)
	{
		LogError("rating: mission %s not sent, titan-api is not loaded", s_sRatingDone);
	}
	else if (answer)
	{
		s_flRatingSent = GetEngineTime();
		TitanAPI_EmitWithCallback(0, TITAN_EV_MVM_MISSION_COMPLETE, payload,
			TITAN_EV_MVM_MISSION_COMPLETE_FLAGS | TitanEmit_Immediate | TitanEmit_NoDeadline, Rating_OnAnswer, Times_Pack(0, s_iRatingSeconds));
	}
	else
	{
		TitanAPI_Emit(0, TITAN_EV_MVM_MISSION_COMPLETE, payload, TITAN_EV_MVM_MISSION_COMPLETE_FLAGS | TitanEmit_NoDeadline);
	}
	delete payload;
}

/* ----------------------------------- answer ----------------------------------- */

/** The website's answer to mvm.mission.complete: the best time (times.sp), then the rating. */
public void Rating_OnAnswer(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	Times_OnAnswer(status, eventId, code, result, data);
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null
		|| !result.HasKey("stars") || result.IsNull("stars"))
	{
		return; // still queued, refused, or a website from before the ratings
	}
	int seconds = view_as<int>(data) & 0xFFFF;
	int stars = result.GetInt("stars");
	char grade[4], clock[16];
	if (!result.HasKey("creditGrade") || result.IsNull("creditGrade") || !result.GetString("creditGrade", grade, sizeof(grade)))
	{
		strcopy(grade, sizeof(grade), "none");
	}
	Times_Clock(seconds, clock, sizeof(clock));
	bool late = GetEngineTime() - s_flRatingSent > RATING_ANSWER_MAX;
	if (!late)
	{
		Titan_PrintToChatAll("Mission rating: %s%d of 5 stars%s for %s, credit grade %s%s%s.",
			TITAN_COLOR_GOLD, stars, TITAN_COLOR_DEFAULT, clock, TITAN_COLOR_GOLD, grade, TITAN_COLOR_DEFAULT);
	}
	int bonus[MAXPLAYERS + 1];
	int paid, total;
	if (result.HasKey("bonus"))
	{
		JSONArray rows = view_as<JSONArray>(result.Get("bonus"));
		paid = rows.Length;
		char steamId[24];
		for (int i = 0; i < paid; i++)
		{
			JSONObject row = view_as<JSONObject>(rows.Get(i));
			int xp = row.GetInt("xp");
			row.GetString("steamId", steamId, sizeof(steamId));
			delete row;
			total += xp;
			int client = Rating_ClientOf(steamId);
			if (client > 0)
			{
				bonus[client] = xp;
			}
		}
		delete rows;
	}
	LogMessage("rating: mission %s won in %d s, %d stars, credits %s, %d XP paid to %d players", s_sRatingDone, seconds, stars, grade, total, paid);
	if (late)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client))
		{
			Rating_Show(client, clock, stars, grade, bonus[client]);
		}
	}
}

static int Rating_ClientOf(const char[] steamId)
{
	char id[24];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client) && g_bApi && TitanAPI_GetSteamId64(client, id, sizeof(id)) && StrEqual(id, steamId))
		{
			return client;
		}
	}
	return 0;
}

/** The rating on the screen for a while, and the player's own bonus in chat. */
static void Rating_Show(int client, const char[] clock, int stars, const char[] grade, int xp)
{
	char bonus[48], number[24];
	if (xp > 0)
	{
		Titan_FormatNumber(xp, number, sizeof(number));
		FormatEx(bonus, sizeof(bonus), "\n+%s bonus XP", number);
		Titan_PrintToChat(client, "Your rating bonus: %s+%s XP%s on top of the mission's XP.", TITAN_COLOR_GOOD, number, TITAN_COLOR_DEFAULT);
	}
	SetHudTextParams(-1.0, 0.12, RATING_SHOW_SECONDS, 224, 218, 102, 255);
	ShowSyncHudText(client, s_hRatingHud, "Mission done in %s\n%d of 5 stars, credits %s%s", clock, stars, grade, bonus);
}

/* --------------------------------- star times --------------------------------- */

/** Defenders as the website counts them: the players mvm.wave lists. */
static int Rating_Defenders()
{
	int count;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Novus_Participant(client))
		{
			count++;
		}
	}
	return count;
}

/** Asks for the star times when the mission or the team size changed and then stayed for 5 s. */
public Action Timer_RatingTimes(Handle timer)
{
	if (!g_bApi || !Mvm_Playing())
	{
		return Plugin_Continue;
	}
	int waves = Mvm_TotalWaves();
	int team = Rating_Defenders();
	if (team < s_iRatingTeam)
	{
		team = s_iRatingTeam; // a run counts for the largest team of its waves
	}
	char popfile[PLATFORM_MAX_PATH];
	Mvm_Popfile(popfile, sizeof(popfile));
	if (waves < 1 || team < 1 || popfile[0] == '\0')
	{
		return Plugin_Continue;
	}
	char key[PLATFORM_MAX_PATH * 2];
	bool x1000 = Scale_X1000();
	FormatEx(key, sizeof(key), "%s|%d|%d|%d", popfile, team, waves, x1000);
	bool settled = StrEqual(key, s_sRatingSeen);
	strcopy(s_sRatingSeen, sizeof(s_sRatingSeen), key);
	if (!settled)
	{
		return Plugin_Continue;
	}
	if (StrEqual(key, s_sRatingKey) && (s_bRatingTimes || GetEngineTime() < s_flRatingRetry))
	{
		return Plugin_Continue;
	}
	strcopy(s_sRatingKey, sizeof(s_sRatingKey), key);
	s_bRatingTimes = false;
	s_flRatingRetry = GetEngineTime() + RATING_RETRY;
	s_iRatingAsk++;
	char map[PLATFORM_MAX_PATH], value[16];
	GetCurrentMap(map, sizeof(map));
	StringMap query = new StringMap();
	query.SetString("map", map);
	query.SetString("popfile", popfile);
	IntToString(team, value, sizeof(value));
	query.SetString("teamSize", value);
	IntToString(waves, value, sizeof(value));
	query.SetString("waves", value);
	query.SetString("x1000", x1000 ? "1" : "0");
	TitanAPI_Get("/mvm/star-times", query, Rating_OnTimes, (s_iRatingAsk << 8) | (team & 0xFF));
	delete query;
	return Plugin_Continue;
}

public void Rating_OnTimes(int httpStatus, JSON body, const char[] error, any data)
{
	if (view_as<int>(data) >> 8 != s_iRatingAsk || httpStatus != 200 || body == null)
	{
		return; // an older question, or no answer: Timer_RatingTimes asks again
	}
	JSONObject root = view_as<JSONObject>(body);
	JSONArray times = view_as<JSONArray>(root.Get("times"));
	bool whole = times.Length == RATING_TIMES;
	for (int i = 0; whole && i < RATING_TIMES; i++)
	{
		s_iRatingTimes[i] = times.GetInt(i);
	}
	delete times;
	if (!whole)
	{
		return;
	}
	s_bRatingTimes = true;
	int team = view_as<int>(data) & 0xFF;
	char text[128], mission[PLATFORM_MAX_PATH * 2];
	Rating_TimesText(s_iRatingTimes, text, sizeof(text));
	Rating_Mission(mission, sizeof(mission));
	LogMessage("rating: star times of %s for %d players: %s, from %d clears", mission, team, text, root.GetInt("clears"));
	// In chat before the mission starts, at most once a minute while the team fills up.
	bool setup = Mvm_CurrentWave() <= 1 && !g_bWaveActive;
	if (setup && (s_flRatingTold == 0.0 || GetEngineTime() - s_flRatingTold >= 60.0))
	{
		s_flRatingTold = GetEngineTime();
		Titan_PrintToChatAll("Star times with %d player%s: %s%s%s.", team, team == 1 ? "" : "s", TITAN_COLOR_GOLD, text, TITAN_COLOR_DEFAULT);
	}
}

/** "5 stars until 36:00" for a run at `seconds`. False while the star times are not known. */
bool Rating_Next(int seconds, char[] out, int maxlen)
{
	out[0] = '\0';
	if (!s_bRatingTimes)
	{
		return false;
	}
	Rating_NextText(seconds, s_iRatingTimes, out, maxlen);
	return true;
}

/** The star times of this mission for the !times menu. False while they are not known. */
bool Rating_Times(char[] out, int maxlen)
{
	out[0] = '\0';
	if (!s_bRatingTimes)
	{
		return false;
	}
	Rating_TimesText(s_iRatingTimes, out, maxlen);
	return true;
}
