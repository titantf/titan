// titan-spyops: the rewards. An operation is a run of the `defuse` team contract for the server: `teamcontracts.start`
// when it goes live and one `teamcontracts.complete` at its end, as titan-missions sends them. The server decides the
// XP and the item and holds its limits for each player and hour. titan-missions reads the reward out to each player.
//
// Never twice: the run key is empty from the moment the end is sent, the server refuses a second end of a run, no team
// contract runs at the same time (server.sp), and only one won operation a map pays.

#define REWARD_ENTRY "defuse"

static char s_sRun[64];    // the run whose end is still to send; "" for a test and after the end
static int s_iStartedAt;
static char s_sWonRun[64]; // the last run that was won, until the server has answered

/** `client` helped the team for `ticks` half seconds. Bots and people who are AFK do not. */
void Reward_Help(int client, int ticks)
{
	if (Spy_IsPerson(client) && !TitanAfk_Is(client))
	{
		g_iHelp[client] += ticks;
	}
}

/** The operation goes live. */
void Reward_Start(int seconds)
{
	s_sRun[0] = '\0';
	if (g_bTest)
	{
		return;
	}
	s_iStartedAt = TitanAPI_Now();
	FormatEx(s_sRun, sizeof(s_sRun), "tc-%d-%04x", s_iStartedAt, GetRandomInt(0, 0xFFFF));
	JSONObject payload = new JSONObject();
	payload.SetString("runKey", s_sRun);
	payload.SetString("entry", REWARD_ENTRY);
	payload.SetString("team", "both");
	payload.SetString("goal", SPY_NAME ... ": find the bomb and defuse it");
	payload.SetInt("startedAt", s_iStartedAt);
	payload.SetInt("endsAt", s_iStartedAt + seconds);
	TitanAPI_Emit(0, TITAN_EV_TEAMCONTRACTS_START, payload, TITAN_EV_TEAMCONTRACTS_START_FLAGS);
	delete payload;
}

/** The plugin unloads: nothing is sent any more. */
void Reward_Drop()
{
	s_sRun[0] = '\0';
}

/** The operation is over, `winner` 0 RED, 1 BLU or -1. Only the first call of a run does something. */
void Reward_End(int winner)
{
	if (s_sRun[0] == '\0')
	{
		return;
	}
	char run[64];
	strcopy(run, sizeof(run), s_sRun);
	s_sRun[0] = '\0';

	JSONArray ids = new JSONArray();
	char steamId[24];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Spy_Plays(i) || !Rules_Paid(g_iHelp[i], Spy_Team(i), winner) || !TitanAPI_GetSteamId64(i, steamId, sizeof(steamId)))
		{
			continue;
		}
		ids.PushString(steamId);
		if (GetFeatureStatus(FeatureType_Native, "Law_Progress") == FeatureStatus_Available)
		{
			Law_Progress(i, 0, LAW_WIN_TEAMMISSION);
		}
		Titan_GoalReached(i, run, SPY_NAME, "", "%s complete. Your rewards are on the way.", SPY_NAME);
	}
	char team[8] = "both";
	if (winner >= 0)
	{
		strcopy(team, sizeof(team), winner == 0 ? "red" : "blue");
	}
	bool pays = winner >= 0 && ids.Length > 0;
	JSONObject payload = new JSONObject();
	payload.SetString("runKey", run);
	payload.SetString("entry", REWARD_ENTRY);
	payload.SetString("team", team);
	payload.SetString("outcome", winner < 0 ? "failed" : "won");
	payload.SetInt("startedAt", s_iStartedAt);
	payload.Set("contributors", ids);
	if (pays)
	{
		g_bMapPaid = true;
		strcopy(s_sWonRun, sizeof(s_sWonRun), run);
		TitanAPI_EmitWithCallback(0, TITAN_EV_TEAMCONTRACTS_COMPLETE, payload, TITAN_EV_TEAMCONTRACTS_COMPLETE_FLAGS, Reward_OnAnswer);
		TitanAPI_RequestFlush(); // players wait for it: not with the next batch
	}
	else
	{
		TitanAPI_Emit(0, TITAN_EV_TEAMCONTRACTS_COMPLETE, payload, TITAN_EV_TEAMCONTRACTS_COMPLETE_FLAGS);
	}
	delete ids;
	delete payload;
}

/** The server's answer to a won run. */
public void Reward_OnAnswer(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if (status == TitanEvent_Retry || s_sWonRun[0] == '\0')
	{
		return;
	}
	bool paid = status == TitanEvent_Applied || status == TitanEvent_Duplicate;
	bool held = StrEqual(code, TITAN_GOAL_HELD_CODE);
	if (!paid)
	{
		LogMessage("Spy operation %s: rewards %s (%s)", s_sWonRun, held ? "held" : "refused", code);
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Titan_GoalWaiting(i, s_sWonRun) || !IsClientInGame(i))
		{
			continue;
		}
		if (paid)
		{
			Titan_GoalConfirmed(i, s_sWonRun);
			if (!Reward_IsListed(i, result))
			{
				Titan_PrintPlain(i, "This one pays you nothing: you reached the hourly limit of team contract rewards, or you have no titan.tf account yet.");
			}
		}
		else if (held)
		{
			// Kept by the server and paid later: titan-missions tells each player then.
			Titan_GoalHeld(i, s_sWonRun, "");
			Titan_PrintPlain(i, "This server has given out all the rewards it can for this hour, so yours come by themselves a bit later.");
		}
		else
		{
			Titan_GoalRefused(i, s_sWonRun);
			Titan_PrintPlain(i, "The rewards of %s could not be granted this time.", SPY_NAME);
		}
	}
	s_sWonRun[0] = '\0';
}

/** Is the player among those the server paid? */
static bool Reward_IsListed(int client, JSONObject result)
{
	char steamId[24], paidId[24];
	if (result == null || !result.HasKey("rewards") || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return true; // the server did not say
	}
	JSONArray rewards = view_as<JSONArray>(result.Get("rewards"));
	bool listed = false;
	for (int i = 0; i < rewards.Length && !listed; i++)
	{
		JSONObject row = view_as<JSONObject>(rewards.Get(i));
		row.GetString("steamId", paidId, sizeof(paidId));
		listed = StrEqual(steamId, paidId);
		delete row;
	}
	delete rewards;
	return listed;
}
