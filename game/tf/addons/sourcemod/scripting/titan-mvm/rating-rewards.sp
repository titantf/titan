// titan-mvm: what a ranked run paid on top of its rating (#1980): a new best time, a new record,
// players passed on the board, wave bests and the first time with 2 to 5 stars. The website decides
// and gives it, and says it in ready lines (game contract, mvm-record-rewards.ts); each player reads
// their own under the rating bonus. An answer that comes late is only logged, as the rating is.
//
// Log line (grep "rating:"):
//   rating: mission <map> (<popfile>) gave <SteamID64>: <line>

#define REWARD_LINE 192

/** From Rating_OnAnswer: the lines of every player who got something. */
void RatingRewards_Tell(JSONObject result, const char[] mission, bool late)
{
	if (!result.HasKey("rewards"))
	{
		return; // a website from before these rewards
	}
	JSONArray rows = view_as<JSONArray>(result.Get("rewards"));
	char steamId[24], line[REWARD_LINE];
	for (int i = 0; i < rows.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(i));
		row.GetString("steamId", steamId, sizeof(steamId));
		JSONArray lines = view_as<JSONArray>(row.Get("lines"));
		delete row;
		int client = late ? 0 : Rating_ClientOf(steamId);
		for (int n = 0; n < lines.Length; n++)
		{
			lines.GetString(n, line, sizeof(line));
			TitanAPI_SanitizeRemoteText(line, sizeof(line));
			LogMessage("rating: mission %s gave %s: %s", mission, steamId, line);
			if (client > 0)
			{
				Titan_PrintPlain(client, "%s%s", TITAN_COLOR_GOLD, line);
			}
		}
		delete lines;
	}
	delete rows;
}
