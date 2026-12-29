// titan-mvm: mission ratings (#1483): 1 to 5 stars for the time of a finished mission, a grade for
// the credits picked up, and the bonus XP of both. The website rates the mission and pays the XP
// (packages/game-contract, mvm-rating.ts); this module counts the credits, sends them with
// mvm.mission.complete, and shows the answer. The star times are in rating-times.sp.
//
//   credits   TF2's own count (tf_mann_vs_machine_stats), the one behind its end-of-wave screen:
//             nCreditsAcquired of nCreditsDropped. Bonus credits (nCreditsBonus), Cash Packs, admin
//             cash and refunds are not in it. A lost try of a wave is not counted, as in TF2.
//   waiting   the last robot drops its money as the wave ends, so the count is read once no money
//             lies around, RATING_POLLS seconds later at the latest (RATING_POLLS_WAVE after a wave
//             that does not end the mission, #3405). mvm.mission.complete waits for
//             it: the players on it are those of the end of the mission, and the website takes a
//             player who left up to 30 s ago. titan-api saves the event at the win already and holds
//             it, so a server that dies in these seconds still pays the mission (with the credits
//             counted by then).
//   episodes  the last wave of a Machine Attacks episode still runs for TF2 when the map ends it
//             (episode.sp, #1789): it gets no grade of its own, and the mission waits only
//             RATING_POLLS_MIN seconds, as the map changes after 5.
//
// Log lines (grep "rating:"):
//   rating: wave <n> of <map> (<popfile>) credits <a> of <d>, <grade>
//   rating: mission <map> (<popfile>) credits <a> of <d>, <grade>
//   rating: mission <map> (<popfile>) won in <time>, <n> stars | no star times, credits <grade>, <xp> XP paid to <n> players
//   rating: mission <map> (<popfile>) gave <SteamID64> a blueprint: <name>

#undef REQUIRE_PLUGIN
#include <titan/items>
#define REQUIRE_PLUGIN

#define RATING_POLLS_MIN 2      // seconds before the money of the last robots lies around
#define RATING_POLLS 10         // seconds to wait for the money at most, at the end of a mission
#define RATING_POLLS_WAVE 35    // the same after any other wave: money lies there for 30
#define RATING_HOLD (RATING_POLLS + 5) // seconds titan-api keeps the event back; longer than the polls take
#define RATING_SHOW_SECONDS 12.0
#define RATING_ANSWER_MAX 60.0  // an answer that comes later than this is only logged

static int s_iRatingWave;                     // won wave whose credits are waited for, 0 none
static JSONObject s_hRatingMission;           // the mission event that waits for the credits
static int s_iRatingMs;                       // its time
static char s_sRatingHeld[64];                // the id of that event while titan-api holds it, "" none
static int s_iRatingPolls;
static int s_iRatingDropped;                  // last totals read for it
static int s_iRatingAcquired;
static float s_flRatingSent;
static char s_sRatingDone[PLATFORM_MAX_PATH * 2]; // "<map> (<popfile>)" of the finished mission
static Handle s_hRatingHud;

void Rating_Init()
{
	s_hRatingHud = CreateHudSynchronizer();
	CreateTimer(1.0, Timer_RatingCredits, _, TIMER_REPEAT);
	RatingTimes_Init();
}

void Rating_OnMapStart()
{
	s_iRatingWave = 0;
	Load_OnMapStart();
	RatingTimes_OnMapStart();
}

/** A finished mission is never lost to a map change: it goes with the credits read so far. */
void Rating_OnMapEnd()
{
	s_iRatingWave = 0;
	Rating_Send(true);
	LateCash_Send();
}

/** The plugin's callback is gone by the time the website answers. */
void Rating_OnPluginEnd()
{
	Rating_Send(false);
	LateCash_Send();
}

/* ---------------------------------- credits ---------------------------------- */

/** One number of a wave table ("m_previousWaveStats"), 0 when it can not be read. */
static int Rating_Stat(int stats, const char[] table, const char[] member)
{
	// Every wave table has the same members: the member's offset inside its table, added to the
	// table's own offset, reads it from that table (as titan-consumables/cashpack.sp).
	PropFieldType type;
	int bits, offset = -1;
	// The class name comes from the entity (CMannVsMachineStats, without the TF of other classes).
	int base = -1;
	char class[64];
	if (GetEntityNetClass(stats, class, sizeof(class)))
	{
		base = FindSendPropInfo(class, table);
	}
	if (base <= 0 || FindSendPropInfo(class, member, type, bits, offset) <= 0 || offset < 0)
	{
		static bool told;
		if (!told)
		{
			told = true;
			LogError("rating: %s.%s of \"%s\" can not be read, so there are no credit grades", table, member, class);
		}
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

void Rating_Mission(char[] out, int maxlen)
{
	char map[PLATFORM_MAX_PATH], popfile[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	Mvm_Popfile(popfile, sizeof(popfile));
	FormatEx(out, maxlen, "%s (%s)", map, popfile);
}

/** From Novus_OnWaveStart: wave 1 starts a new run, and so does the first one of another game. */
void Rating_OnWaveStart(int wave, bool newRun)
{
	Rating_Settle(); // the last wave's money is of no use any more
	RatingTimes_OnWaveStart(wave, newRun);
}

/** From Novus_EndWave, for a won wave. */
void Rating_OnWaveEnd(int wave)
{
	WaveTeam_OnWaveWon();
	MissionShare_OnWaveWon(wave);
	if (Episode_Ending())
	{
		return; // TF2 has not closed this wave: its last closed one is another
	}
	s_iRatingWave = wave;
	s_iRatingPolls = 0;
}

/** From Novus_SendMission: the event of a won mission, sent once its credits are counted. Takes the handle. */
void Rating_OnMission(JSONObject payload, int ms)
{
	Rating_Send(true); // one that still waits, which can not happen in a normal game
	s_hRatingMission = payload;
	s_iRatingMs = ms;
	s_iRatingPolls = Episode_Ending() ? RATING_POLLS - RATING_POLLS_MIN : 0;
	s_iRatingDropped = 0;
	s_iRatingAcquired = 0;
	Rating_Mission(s_sRatingDone, sizeof(s_sRatingDone));
	Rating_ReadMission();
	Rating_Hold();
}

/** Save the event now, sent after RATING_HOLD seconds unless Rating_Send comes first with the last credits. */
static void Rating_Hold()
{
	s_sRatingHeld[0] = '\0';
	if (!g_bApi || GetFeatureStatus(FeatureType_Native, "TitanAPI_EmitHeld") != FeatureStatus_Available)
	{
		return;
	}
	Rating_PutCredits(s_hRatingMission);
	s_flRatingSent = GetEngineTime();
	if (!TitanAPI_EmitHeld(0, TITAN_EV_MVM_MISSION_COMPLETE, s_hRatingMission, TITAN_EV_MVM_MISSION_COMPLETE_FLAGS,
		RATING_HOLD, s_sRatingHeld, sizeof(s_sRatingHeld), Rating_OnAnswer, Times_Pack(0, s_iRatingMs)))
	{
		s_sRatingHeld[0] = '\0'; // Rating_Send tries again
	}
}

static void Rating_PutCredits(JSONObject payload)
{
	if (s_iRatingDropped > 0)
	{
		payload.SetInt("creditsDropped", s_iRatingDropped);
		payload.SetInt("creditsAcquired", s_iRatingAcquired);
	}
}

public Action Timer_RatingCredits(Handle timer)
{
	if (s_iRatingWave == 0 && s_hRatingMission == null)
	{
		return Plugin_Continue;
	}
	s_iRatingPolls++;
	int most = s_hRatingMission != null ? RATING_POLLS : RATING_POLLS_WAVE;
	if (s_iRatingPolls >= most || (s_iRatingPolls >= RATING_POLLS_MIN && !Rating_MoneyLeft()))
	{
		Rating_Settle();
	}
	else if (s_hRatingMission != null)
	{
		Rating_ReadMission();
	}
	return Plugin_Continue;
}

/** The credits are final: tell the wave's grade, then send the mission and the money picked up late. */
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
	LateCash_Close();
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
	Rating_PutCredits(payload);
	if (!g_bApi)
	{
		LogError("rating: mission %s not sent, titan-api is not loaded", s_sRatingDone);
	}
	else if (s_sRatingHeld[0] != '\0')
	{
		s_flRatingSent = GetEngineTime();
		if (!TitanAPI_ReleaseHeld(s_sRatingHeld, payload))
		{
			LogMessage("rating: mission %s was sent before its last credits were counted", s_sRatingDone);
		}
	}
	else if (answer)
	{
		s_flRatingSent = GetEngineTime();
		TitanAPI_EmitWithCallback(0, TITAN_EV_MVM_MISSION_COMPLETE, payload,
			TITAN_EV_MVM_MISSION_COMPLETE_FLAGS | TitanEmit_Immediate | TitanEmit_NoDeadline, Rating_OnAnswer, Times_Pack(0, s_iRatingMs));
	}
	else
	{
		TitanAPI_Emit(0, TITAN_EV_MVM_MISSION_COMPLETE, payload, TITAN_EV_MVM_MISSION_COMPLETE_FLAGS | TitanEmit_NoDeadline);
	}
	s_sRatingHeld[0] = '\0';
	delete payload;
}

/* ----------------------------------- answer ----------------------------------- */

/** The website's answer to mvm.mission.complete: the best time (times.sp), then the rating. */
public void Rating_OnAnswer(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	Times_OnAnswer(status, eventId, code, result, data);
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null
		|| (!result.HasKey("stars") && !result.HasKey("creditGrade")))
	{
		return; // still queued, refused, or a website from before the ratings
	}
	// No stars while the mission's star times are not known: the grade and its XP still count.
	int stars = !result.HasKey("stars") || result.IsNull("stars") ? 0 : result.GetInt("stars");
	char grade[8], clock[TIMES_LEN], starText[RATING_STARS_LEN], starLog[16];
	if (!result.HasKey("creditGrade") || result.IsNull("creditGrade") || !result.GetString("creditGrade", grade, sizeof(grade)))
	{
		strcopy(grade, sizeof(grade), "none");
	}
	Times_Text(Times_PackedMs(data), clock, sizeof(clock));
	Rating_StarText(stars, starText, sizeof(starText));
	bool late = GetEngineTime() - s_flRatingSent > RATING_ANSWER_MAX;
	if (stars < 1)
	{
		strcopy(starLog, sizeof(starLog), "no star times");
		if (!late)
		{
			Titan_PrintToChatAll("Mission done in %s, credit grade %s%s%s.", clock, TITAN_COLOR_GOLD, grade, TITAN_COLOR_DEFAULT);
		}
	}
	else
	{
		FormatEx(starLog, sizeof(starLog), "%d stars", stars);
	}
	if (!late && stars > 0)
	{
		Titan_PrintToChatAll("Mission rating: %s%s%s for %s, credit grade %s%s%s.",
			TITAN_COLOR_GOLD, starText, TITAN_COLOR_DEFAULT, clock, TITAN_COLOR_GOLD, grade, TITAN_COLOR_DEFAULT);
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
	LogMessage("rating: mission %s won in %s, %s, credits %s, %d XP paid to %d players", s_sRatingDone, clock, starLog, grade, total, paid);
	Rating_Blueprints(result, late);
	if (late)
	{
		RatingRewards_Tell(result, s_sRatingDone, true);
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client))
		{
			Rating_Show(client, clock, stars, grade, bonus[client]);
		}
	}
	RatingRewards_Tell(result, s_sRatingDone, false);
}

/** The blueprints the mission dropped on top of the bonus (#1895), one line in chat each. */
static void Rating_Blueprints(JSONObject result, bool late)
{
	if (!result.HasKey("blueprints"))
	{
		return; // a website from before they drop
	}
	JSONArray rows = view_as<JSONArray>(result.Get("blueprints"));
	char steamId[24], name[128], quality[32], color[16], who[TITAN_CHAT_NAME_BYTES];
	for (int i = 0; i < rows.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(i));
		row.GetString("steamId", steamId, sizeof(steamId));
		row.GetString("name", name, sizeof(name));
		row.GetString("quality", quality, sizeof(quality));
		delete row;
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		TitanAPI_SanitizeRemoteText(quality, sizeof(quality));
		LogMessage("rating: mission %s gave %s a blueprint: %s", s_sRatingDone, steamId, name);
		int client = late ? 0 : Rating_ClientOf(steamId);
		if (client > 0)
		{
			TitanItems_RarityColor(quality, color, sizeof(color));
			TitanChat_StyledName(client, who, sizeof(who));
			Titan_PrintToChatAll("%s has found: \x07%s%s", who, color, name);
		}
	}
	delete rows;
}

int Rating_ClientOf(const char[] steamId)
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
	char bonus[48], number[24], starText[24];
	if (stars > 0)
	{
		FormatEx(starText, sizeof(starText), "%d of 5 stars, ", stars);
	}
	if (xp > 0)
	{
		Titan_FormatNumber(xp, number, sizeof(number));
		FormatEx(bonus, sizeof(bonus), "\n+%s bonus XP", number);
		Titan_PrintToChat(client, "Your rating bonus: %s+%s XP%s on top of the mission's XP.", TITAN_COLOR_GOOD, number, TITAN_COLOR_DEFAULT);
	}
	SetHudTextParams(-1.0, TITAN_HUD_TOP_Y, RATING_SHOW_SECONDS, 224, 218, 102, 255);
	ShowSyncHudText(client, s_hRatingHud, "Mission done in %s\n%scredits %s%s", clock, starText, grade, bonus);
}
