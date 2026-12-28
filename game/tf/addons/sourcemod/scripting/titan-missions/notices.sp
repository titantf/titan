// Team contract rewards (#1251): granted by the server, told to each paid
// player from the `teamcontracts.rewarded` notice, the same way for a goal
// contract and for every kind. A win the server refused is told to everyone.

static bool g_bRewardDue; // the last end sent was a win with somebody to pay
static char g_sWonKey[64]; // its run key and entry: who was told that rewards are on the way (#1516)
static char g_sWonEntry[32];

/** Called when an end is sent: `due` when the server should pay somebody for it. */
void Notices_Expect(bool due, const char[] runKey, const char[] entry)
{
	g_bRewardDue = due;
	if (due)
	{
		strcopy(g_sWonKey, sizeof(g_sWonKey), runKey);
		strcopy(g_sWonEntry, sizeof(g_sWonEntry), entry);
	}
}

/** The server accepted the win: a winner it did not pay hears why nothing comes. */
static void Notices_Settle(JSONObject result)
{
	JSONArray rewards = result != null && result.HasKey("rewards") ? view_as<JSONArray>(result.Get("rewards")) : null;
	char steamId[24];
	char paidId[24];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Titan_GoalWaiting(client, g_sWonKey))
		{
			continue;
		}
		Titan_GoalConfirmed(client, g_sWonKey);
		if (rewards == null || StrEqual(g_sWonEntry, CONTRACT_GOAL) || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
		{
			continue;
		}
		bool paid = false;
		for (int i = 0; i < rewards.Length && !paid; i++)
		{
			JSONObject row = view_as<JSONObject>(rewards.Get(i));
			row.GetString("steamId", paidId, sizeof(paidId));
			paid = StrEqual(steamId, paidId);
			delete row;
		}
		if (!paid)
		{
			Titan_PrintPlain(client, "This one pays you nothing: you reached the hourly limit of team contract rewards, or you have no titan.tf account yet.");
		}
	}
	delete rewards;
}

/** The server refused the win: nobody waits for its rewards any more. */
static void Notices_Forget()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Titan_GoalRefused(client, g_sWonKey);
	}
}

/** One paid player. `data` has xp, itemName, itemQuality and entry. */
void Notices_Rewarded(int client, JSONObject data)
{
	if (client <= 0 || !QL_IsHuman(client) || data == null)
	{
		return;
	}
	Titan_GoalConfirmed(client, g_sWonKey);
	char entry[32];
	char xp[16];
	data.GetString("entry", entry, sizeof(entry));
	QL_Number(data.GetInt("xp"), xp, sizeof(xp));
	Titan_PrintPlain(client, "You earned %s%s XP\x01 from the team contract.", QL_COLOR_MYTHIC, xp);

	char item[MISSION_NAME_LEN];
	char quality[32];
	data.GetString("itemName", item, sizeof(item));
	data.GetString("itemQuality", quality, sizeof(quality));
	TitanAPI_SanitizeRemoteText(item, sizeof(item));
	TitanAPI_SanitizeRemoteText(quality, sizeof(quality));
	if (item[0] != '\0')
	{
		char name[TITAN_CHAT_NAME_BYTES];
		QL_FormatName(client, name, sizeof(name));
		char painted[TITAN_PAINTED_BYTES];
		TitanRarity_PaintNamed(quality, item, QL_COLOR_MYTHIC, painted, sizeof(painted));
		QL_PrintItemMessageAll("%s received %s (%s) from the team contract", name, painted, quality);
	}
	LogMessage("Team contract reward paid: %L got %d XP%s%s (%s)", client, data.GetInt("xp"), item[0] != '\0' ? " and " : "", item, entry);

	// A finished team contract is a finished contract: it counts for "finish N
	// contracts" objectives like titan-contracts' own completions. A kind is a
	// one-task, level 1 contract finished on time; a goal contract is neither.
	Law_Progress(client, 0, LAW_FINISH_JOB);
	if (!StrEqual(entry, CONTRACT_GOAL))
	{
		Law_Progress(client, 0, LAW_FINISH_JOB_SINGLE);
		Law_Progress(client, 0, LAW_FINISH_JOB_LVL1);
	}
}

/** A start or an end the server refused: the log says why, and players hear why a win pays nothing. */
void Notices_OnResult(const char[] type, TitanEventStatus status, const char[] code, JSONObject result)
{
	bool isEnd = StrEqual(type, TITAN_EV_TEAMCONTRACTS_COMPLETE);
	if (isEnd && g_bRewardDue && (status == TitanEvent_Applied || status == TitanEvent_Duplicate))
	{
		g_bRewardDue = false;
		Notices_Settle(result);
		return;
	}
	if (status != TitanEvent_Rejected && status != TitanEvent_Expired)
	{
		return;
	}
	LogMessage("%s refused: %s", type, code);
	if (!g_bRewardDue || !isEnd || StrEqual(code, "DUPLICATE"))
	{
		return;
	}
	g_bRewardDue = false;
	if (StrEqual(code, TITAN_GOAL_HELD_CODE))
	{
		// Kept by the server and paid later: each player gets `teamcontracts.rewarded` then (#1945).
		for (int client = 1; client <= MaxClients; client++)
		{
			if (Titan_GoalWaiting(client, g_sWonKey))
			{
				Titan_GoalHeld(client, g_sWonKey, "");
			}
		}
		Titan_PrintPlainAll("Your team contract is complete. This server has given out all the rewards it can for this hour, so yours come by themselves a bit later.");
		return;
	}
	Notices_Forget();
	if (StrEqual(code, "TOO_SOON"))
	{
		Titan_PrintPlainAll("Team contract rewards are limited to one contract every 30 minutes.");
	}
	else if (StrEqual(code, "NOT_ENOUGH_PLAYERS"))
	{
		Titan_PrintPlainAll("Team contract rewards need more players on the server.");
	}
	else if (StrEqual(code, "GOAL_TOO_LOW"))
	{
		Titan_PrintPlainAll("Team contract rewards could not be granted: the goal was below the one for the players on the server.");
	}
	else
	{
		Titan_PrintPlainAll("Team contract rewards could not be granted this time.");
	}
}
