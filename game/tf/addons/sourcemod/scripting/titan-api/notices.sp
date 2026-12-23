// titan-api: notices of the server (`notices` of a batch or revs answer) to
// TitanAPI_OnNotice, each one once. A completion of a player who left, or who
// is still loading the next map, is kept and shown on their next join (#1516).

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
		Notices_About(data, about, sizeof(about));

		int client = Players_FindBySteamId(steamid);
		bool away = steamid[0] != '\0' && (client == 0 || !IsClientInGame(client));
		char late[256];
		bool keep = away && Notices_LateText(kind, data, late, sizeof(late));
		if ((steamid[0] == '\0' || client > 0 || keep) && Notices_First(eventId, kind, steamid, about))
		{
			if (keep)
			{
				char key[STEAMID_LEN + 64];
				Format(key, sizeof(key), "late:%s:%d.%s", steamid, SeqFromEventId(eventId), about);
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

/** The challenge or run a notice is about, "" for other kinds. */
static void Notices_About(JSONObject data, char[] out, int maxlen)
{
	out[0] = '\0';
	if (data != null && !Notices_Text(data, "userChallengeId", out, maxlen))
	{
		Notices_Text(data, "runId", out, maxlen);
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
		FormatEx(out, maxlen, "Your campaign contract '%s' is complete.", name);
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
