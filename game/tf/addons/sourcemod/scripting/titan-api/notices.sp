// titan-api: notices of the server (`notices` of a batch or revs answer) to
// TitanAPI_OnNotice, each one once. A completion of a player who left, or who
// is still loading the next map, is kept and shown on their next join (#1516),
// and so are level-ups, weekly rewards, pass levels and farm seeds (#3937).

#include <titan/common/format>

/** Every notice of `list`; frees it. */
void Notices_Dispatch(JSONArray list)
{
	char kind[64], steamid[STEAMID_LEN], eventId[EVENT_ID_LEN], about[40];
	for (int i = 0; list != null && i < list.Length; i++)
	{
		JSONObject n = view_as<JSONObject>(list.Get(i));
		if (n == null)
		{
			continue;
		}
		Notices_Text(n, "kind", kind, sizeof(kind));
		Notices_Text(n, "steamId", steamid, sizeof(steamid));
		Notices_Text(n, "eventId", eventId, sizeof(eventId));
		JSONObject data = n.HasKey("data") && !n.IsNull("data") ? view_as<JSONObject>(n.Get("data")) : null;
		delete n;
		if (StrEqual(kind, "counters.settled"))
		{
			Notices_CountersSettled(eventId, steamid, data);
			delete data;
			continue;
		}
		Notices_About(data, about, sizeof(about));

		int client = Players_FindBySteamId(steamid);
		bool away = steamid[0] != '\0' && (client == 0 || !IsClientInGame(client));
		char late[256];
		bool keep = away && Notices_LateText(kind, data, late, sizeof(late));
		if ((steamid[0] == '\0' || client > 0 || keep) && Notices_First(eventId, kind, steamid, about))
		{
			if (keep)
			{
				char key[STEAMID_LEN + 128];
				Format(key, sizeof(key), "late:%s:%d.%s", steamid, SeqFromEventId(eventId), about);
				StrCat(key, sizeof(key), kind); // one batch can reach a level and a pass level of the same number
				Store_KvSet(key, late);
			}
			else
			{
				Call_StartForward(g_fwdNotice);
				Call_PushCell(client);
				Call_PushString(kind);
				Call_PushCell(data);
				Call_Finish();
			}
		}
		delete data;
	}
	delete list;
}

/**
 * Counters the server held (BUDGET_HELD) have their final result: the points
 * (also those of a batch from the server the player was on before, held.sp)
 * leave the pending totals and the plugins hear it like any other result. What
 * the batch completed came just before it in the same list.
 */
static void Notices_CountersSettled(const char[] eventId, const char[] steamid, JSONObject data)
{
	if (data == null)
	{
		return;
	}
	char status[16], code[64];
	Notices_Text(data, "status", status, sizeof(status));
	Notices_Text(data, "code", code, sizeof(code));
	Held_Settled(eventId);
	LogMessage("Held points settled: %s %s %s", eventId, status, code);
	Results_Dispatch(eventId, "counters.delta", steamid,
		StrEqual(status, "applied") ? TitanEvent_Applied : TitanEvent_Rejected, code, null);
}

/**
 * A `duplicate` answer replays the notices of its first processing (the
 * response may have been lost), and a revs answer can carry one again: show
 * each once. One event can finish several challenges, so what it is `about`
 * counts too: without it only the first of them was shown (#1516). Notices
 * without an eventId (older servers) always pass.
 */
bool Notices_First(const char[] eventId, const char[] kind, const char[] steamid, const char[] about)
{
	static StringMap s_Seen;
	if (eventId[0] == '\0')
	{
		return true;
	}
	if (s_Seen == null)
	{
		s_Seen = new StringMap();
	}
	if (s_Seen.Size > 2048)
	{
		s_Seen.Clear(); // replays come within minutes; an old id never returns
	}
	char key[EVENT_ID_LEN + 136];
	Format(key, sizeof(key), "%s|%s|%s|%s", eventId, kind, steamid, about);
	return s_Seen.SetValue(key, true, false);
}

/**
 * What a notice is about: the challenge, daily contract or run it names, or the
 * level it reaches. One batch of counters can finish two daily contracts, each
 * with its own notice. "" for other kinds.
 */
static void Notices_About(JSONObject data, char[] out, int maxlen)
{
	static const char ids[][] = { "userChallengeId", "playerQuestId", "runId" };
	out[0] = '\0';
	if (data == null)
	{
		return;
	}
	for (int i = 0; i < sizeof(ids); i++)
	{
		if (Notices_Text(data, ids[i], out, maxlen))
		{
			return;
		}
	}
	if (data.HasKey("level") && !data.IsNull("level"))
	{
		IntToString(data.GetInt("level"), out, maxlen);
	}
}

/** A string field. False and "" when it is missing or null. */
static bool Notices_Text(JSONObject from, const char[] field, char[] out, int maxlen)
{
	out[0] = '\0';
	return from.HasKey(field) && !from.IsNull(field) && from.GetString(field, out, maxlen) && out[0] != '\0';
}

/** What a player reads on their next join (Wait_ShowLate). False: this kind is not kept. */
static bool Notices_LateText(const char[] kind, JSONObject data, char[] out, int maxlen)
{
	if (data == null)
	{
		return false;
	}
	char name[96], got[120];
	if (StrEqual(kind, "challenges.completed"))
	{
		Notices_Text(data, "name", name, sizeof(name));
		Notices_AddRewards(data, got, sizeof(got));
		if (data.HasKey("set") && !data.IsNull("set"))
		{
			JSONObject pack = view_as<JSONObject>(data.Get("set"));
			Notices_AddRewards(pack, got, sizeof(got));
			delete pack;
		}
		FormatEx(out, maxlen, "Your campaign contract '%s' is complete.%s", name,
			data.HasKey("limited") && !data.IsNull("limited") ? " It paid no reward: the reward limit was reached." : "");
	}
	else if (StrEqual(kind, "contracts.completed"))
	{
		Notices_Text(data, "name", name, sizeof(name));
		FormatEx(out, maxlen, "Your contract '%s' is complete. Turn it in for the rewards.", name);
	}
	else if (StrEqual(kind, "teamcontracts.rewarded"))
	{
		int xp = data.HasKey("xp") && !data.IsNull("xp") ? data.GetInt("xp") : 0;
		if (xp > 0)
		{
			FormatEx(got, sizeof(got), "%d XP", xp);
		}
		if (Notices_Text(data, "itemName", name, sizeof(name)))
		{
			Format(got, sizeof(got), "%s%s%s", got, got[0] != '\0' ? ", " : "", name);
		}
		strcopy(out, maxlen, "Your team finished its team contract.");
	}
	else if (StrEqual(kind, "economy.levelReward"))
	{
		// `economy.levelUp` comes with it and says no more than this one (#3937).
		int level = data.HasKey("level") && !data.IsNull("level") ? data.GetInt("level") : 0;
		int cents = data.HasKey("cents") && !data.IsNull("cents") ? data.GetInt("cents") : 0;
		int levels = data.HasKey("levels") && !data.IsNull("levels") ? data.GetInt("levels") : 1;
		if (level <= 1)
		{
			return false;
		}
		Titan_FormatCredits(cents, got, sizeof(got));
		if (levels > 1)
		{
			Format(got, sizeof(got), "%s and %d chests", got, levels);
		}
		else if (Notices_Text(data, "chest", name, sizeof(name)))
		{
			Format(got, sizeof(got), "%s and a chest (%s)", got, name);
		}
		FormatEx(out, maxlen, "You reached Level %d.", level);
	}
	else if (StrEqual(kind, "players.weeklyReward"))
	{
		Notices_Text(data, "label", got, sizeof(got));
		FormatEx(out, maxlen, "You played %d hours in 7 days.", data.GetInt("hours"));
	}
	else if (StrEqual(kind, "battlepass.levelUp"))
	{
		Notices_Text(data, "campaign", name, sizeof(name));
		Wait_ItemNames(data, got, sizeof(got));
		FormatEx(out, maxlen, "Your %s Battle Pass reached Level %d.", name, data.GetInt("level"));
	}
	else if (StrEqual(kind, "farm.seedFound"))
	{
		Notices_Text(data, "cropName", name, sizeof(name));
		FormatEx(out, maxlen, "You found a %s seed. Plant it with !farm.", name);
	}
	else if (StrEqual(kind, "economy.welcomeBoost"))
	{
		// It starts with the join itself: nearly always still loading (#1716).
		if (!Notices_Text(data, "text", out, maxlen))
		{
			return false;
		}
	}
	else
	{
		return false;
	}
	if (got[0] != '\0')
	{
		Format(out, maxlen, "%s You got: %s.", out, got);
	}
	SanitizeRemoteText(out, maxlen);
	return true;
}

/** Add the labels of `from.rewards` to the list `out` ("A, B"), as many as fit. */
static void Notices_AddRewards(JSONObject from, char[] out, int maxlen)
{
	if (from == null || !from.HasKey("rewards") || from.IsNull("rewards"))
	{
		return;
	}
	JSONArray rewards = view_as<JSONArray>(from.Get("rewards"));
	char label[96];
	for (int i = 0; i < rewards.Length; i++)
	{
		JSONObject reward = view_as<JSONObject>(rewards.Get(i));
		if (reward == null)
		{
			continue;
		}
		if (Notices_Text(reward, "label", label, sizeof(label)) && strlen(out) + strlen(label) + 3 < maxlen)
		{
			Format(out, maxlen, "%s%s%s", out, out[0] != '\0' ? ", " : "", label);
		}
		delete reward;
	}
	delete rewards;
}
