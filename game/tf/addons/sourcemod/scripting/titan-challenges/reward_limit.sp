// titan-challenges: the limit on challenge rewards (#219), which staff set per
// day and per week. The server counts and pays; this only tells the player, on
// the contracts menu and after a contract that paid nothing. The numbers are
// `challenges.rewardLimit` of the snapshot, absent while there is no limit.

#define REWARD_DAY 86400
#define REWARD_WEEK 604800

/** The rewards of one span ("day" or "week"). False: it has no limit. */
static bool RewardLimit_Read(int client, const char[] span, int length, int &used, int &limit, int &resetsAt)
{
	char path[48];
	limit = 0;
	FormatEx(path, sizeof(path), "challenges.rewardLimit.%sLimit", span);
	if (!TitanAPI_GetInt(client, path, limit) || limit <= 0)
	{
		return false;
	}
	used = 0;
	FormatEx(path, sizeof(path), "challenges.rewardLimit.%sUsed", span);
	TitanAPI_GetInt(client, path, used);
	resetsAt = 0;
	FormatEx(path, sizeof(path), "challenges.rewardLimit.%sResetsAt", span);
	TitanAPI_GetInt(client, path, resetsAt);
	int late = TitanAPI_Now() - resetsAt;
	if (late >= 0)
	{
		// The count started again since the server last sent it.
		used = 0;
		resetsAt += (late / length + 1) * length;
	}
	if (used > limit)
	{
		used = limit; // staff lowered the limit during the day
	}
	return true;
}

/**
 * The rewards the player got: "1 of 3 rewards today", a line per limit, or the
 * full one with when the next reward comes ("More in 4h 12m"). "" without a
 * limit. Returns true when a contract pays no reward now.
 */
bool RewardLimit_Lines(int client, char[] out, int maxlen)
{
	int used, limit, resetsAt;
	char week[48], left[32];
	out[0] = '\0';
	week[0] = '\0';
	// The week first: when both are full it opens last.
	if (RewardLimit_Read(client, "week", REWARD_WEEK, used, limit, resetsAt))
	{
		FormatEx(week, sizeof(week), "%d of %d rewards this week", used, limit);
		if (used >= limit)
		{
			Objective_TimeToString(resetsAt - TitanAPI_Now(), left, sizeof(left));
			FormatEx(out, maxlen, "%s\nMore in %s", week, left);
			return true;
		}
	}
	if (RewardLimit_Read(client, "day", REWARD_DAY, used, limit, resetsAt))
	{
		FormatEx(out, maxlen, "%d of %d rewards today", used, limit);
		if (used >= limit)
		{
			Objective_TimeToString(resetsAt - TitanAPI_Now(), left, sizeof(left));
			Format(out, maxlen, "%s\nMore in %s", out, left);
			return true;
		}
	}
	if (week[0] != '\0')
	{
		Format(out, maxlen, "%s%s%s", out, out[0] != '\0' ? "\n" : "", week);
	}
	return false;
}

/** Tell the player that a finished contract paid nothing (`limited` of the notice). */
void RewardLimit_Tell(int client, JSONObject data)
{
	if (!data.HasKey("limited") || data.IsNull("limited"))
	{
		return;
	}
	JSONObject limited = view_as<JSONObject>(data.Get("limited"));
	if (limited == null)
	{
		return;
	}
	char span[8], left[32];
	limited.GetString("span", span, sizeof(span));
	int limit = limited.GetInt("limit");
	int wait = limited.GetInt("resetsAt") - TitanAPI_Now();
	delete limited;
	bool week = StrEqual(span, "week");
	if (wait <= 0)
	{
		// It was finished before the reset and arrived after it.
		Titan_PrintPlain(client, "No reward for this contract: the %s limit was reached.", week ? "weekly" : "daily");
		return;
	}
	Objective_TimeToString(wait, left, sizeof(left));
	Titan_PrintPlain(client, "No reward for this contract: %d of %d rewards %s, more in %s.",
		limit, limit, week ? "this week" : "today", left);
}
