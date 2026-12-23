// titan-missions: what every team contract shares (#1251), a goal contract
// (run.sp, entry "goal") and the kinds of sidequest-*.sp alike: one runs at a
// time, both report through `teamcontracts.start` and `teamcontracts.complete`,
// and the SERVER decides the reward from the entry's difficulty
// (TEAM_CONTRACT_REWARDS), so the plugin only shows it and never sends it.
// The reward notice and the refusals are in notices.sp.

#include <titan/common/utf8>

#define CONTRACT_GOAL "goal"        // the entry made of law objectives
#define CONTRACT_GOAL_TEXT_LEN 160  // teamcontracts.start.goal
#define CONTRACT_MAX_PAID 64        // teamcontracts.complete.contributors

/** A team contract runs, or a goal contract was announced and starts in a moment. */
bool Contract_IsRunning()
{
	return Mission_IsActive() || g_bStarting || SideQuest_IsActive();
}

/** The id of one run, unique on this server. */
void Contract_RunKey(int startedAt, char[] out, int maxlen)
{
	FormatEx(out, maxlen, "tc-%d-%04x", startedAt, GetRandomInt(0, 0xFFFF));
}

/** "1,000 XP + item chance": what each contributor of a won `entry` gets. No percent sign (#1307). */
void Contract_RewardText(const char[] entry, char[] out, int maxlen)
{
	char xp[16];
	QL_Number(TitanTeamContract_Xp(entry), xp, sizeof(xp));
	FormatEx(out, maxlen, "%s XP + %s", xp, TitanTeamContract_ItemPercent(entry) >= 100 ? "item" : "item chance");
}

/** What a player reads as the name of the contract that runs now: "Defuse the Bomb", "Capture points", "First to 120". */
static void Contract_Title(const char[] entry, char[] out, int maxlen)
{
	if (!StrEqual(entry, CONTRACT_GOAL))
	{
		SideQuestHud_RunningTitle(out, maxlen);
	}
	else if (g_bScoring)
	{
		FormatEx(out, maxlen, "First to %d", g_iPlayingTo);
	}
	else
	{
		strcopy(out, maxlen, g_Objective[0].name);
	}
}

/** A team contract started. `team` is "red", "blue" or "both" (always "both" for a goal contract). */
void Contract_SendStart(const char[] entry, const char[] runKey, const char[] team, const char[] goal, int startedAt, int seconds)
{
	char text[CONTRACT_GOAL_TEXT_LEN];
	strcopy(text, sizeof(text), goal);
	Titan_Utf8Clean(text);
	JSONObject payload = new JSONObject();
	payload.SetString("runKey", runKey);
	payload.SetString("entry", entry);
	payload.SetString("team", team);
	payload.SetString("goal", text);
	payload.SetInt("startedAt", startedAt);
	payload.SetInt("endsAt", startedAt + seconds);
	TitanAPI_Emit(0, TITAN_EV_TEAMCONTRACTS_START, payload, TITAN_EV_TEAMCONTRACTS_START_FLAGS);
	delete payload;
}

/**
 * A team contract ended. On a win `contributors` (clients) are paid by the
 * server, and the win counts for their "win a team contract" objectives now.
 * They read at once that it is complete and the rewards are on the way (#1516);
 * the win sound plays with the announcement of the win, so none is added here.
 * `objectives` only for a won goal contract; the caller deletes it.
 */
void Contract_SendEnd(const char[] entry, const char[] runKey, const char[] team, bool won, int startedAt,
	const int[] contributors, int count, JSONObject objectives = null)
{
	char steamId[24];
	char title[MISSION_NAME_LEN];
	Contract_Title(entry, title, sizeof(title));
	JSONObject payload = new JSONObject();
	JSONArray ids = new JSONArray();
	for (int i = 0; i < count; i++)
	{
		if (won)
		{
			Law_Progress(contributors[i], 0, LAW_WIN_TEAMMISSION);
			Titan_GoalReached(contributors[i], runKey, title, "", "Team Contract complete: '%s'. Your rewards are on the way.", title);
		}
		if (ids.Length < CONTRACT_MAX_PAID && TitanAPI_GetSteamId64(contributors[i], steamId, sizeof(steamId)))
		{
			ids.PushString(steamId);
		}
	}
	payload.SetString("runKey", runKey);
	payload.SetString("entry", entry);
	payload.SetString("team", team);
	payload.SetString("outcome", won ? "won" : "failed");
	payload.SetInt("startedAt", startedAt);
	payload.Set("contributors", ids);
	if (objectives != null)
	{
		payload.Set("objectives", objectives);
	}
	Notices_Expect(won && count > 0, runKey, entry);
	TitanAPI_Emit(0, TITAN_EV_TEAMCONTRACTS_COMPLETE, payload, TITAN_EV_TEAMCONTRACTS_COMPLETE_FLAGS);
	if (won && count > 0)
	{
		TitanAPI_RequestFlush(); // players wait for these rewards: not with the next 5 s batch (#1516)
	}
	delete ids;
	delete payload;
}
