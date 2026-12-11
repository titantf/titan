// titan-players events browser: the boost and season lines of each category
// (legacy hard-coded texts). DISPLAY ONLY: the server's reward kernel computes
// every multiplier (economy domain). Inputs read here: cvars
// `titan_xp_eventname` / `titan_gems_eventname` when they exist, the bootstrap
// `boosts.dailyRaid.gamemode` (economy) and `sponsor.steamId` (server-admin).

static bool Events_Hour(int &hour)
{
	char buffer[8];
	FormatTime(buffer, sizeof(buffer), "%H", GetTime());
	hour = StringToInt(buffer);
	return true;
}

static void Events_Weekday(char[] out, int maxlen)
{
	FormatTime(out, maxlen, "%A", GetTime());
}

static bool Events_HasTitanName(int client)
{
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	return StrContains(name, "titan.tf", false) != -1 && StrContains(name, "suck", false) == -1;
}

static bool Events_CvarEvent(const char[] cvar, char[] out, int maxlen)
{
	ConVar cv = FindConVar(cvar);
	if (cv == null)
	{
		return false;
	}
	cv.GetString(out, maxlen);
	return out[0] != '\0' && !StrEqual(out, "none", false);
}

static bool Events_IsSponsor(int client)
{
	char sponsor[24], steamId[24];
	return g_bApi && TitanAPI_GetServerString("sponsor.steamId", sponsor, sizeof(sponsor)) && sponsor[0] != '\0'
		&& GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)) && StrEqual(sponsor, steamId);
}

static bool Events_DailyRaid(char[] gamemode, int maxlen)
{
	gamemode[0] = '\0';
	return g_bApi && TitanAPI_GetServerString("boosts.dailyRaid.gamemode", gamemode, maxlen) && gamemode[0] != '\0';
}

/** Supercharge tier by connection time (legacy GetClientTime thresholds). */
static void Events_Supercharge(int client, bool upcoming, char[] out, int maxlen)
{
	out[0] = '\0';
	float t = GetClientTime(client);
	static const float thresholds[] = { 1800.0, 3600.0, 7200.0, 10800.0, 14400.0, 21600.0 };
	static const char names[][] = { "30m", "1h", "2h", "3h", "4h", "6h" };
	static const char rates[][] = { "1.25x", "1.5x", "2x", "4x", "6x", "8x" };
	if (upcoming)
	{
		for (int i = 0; i < sizeof(thresholds); i++)
		{
			if (t < thresholds[i])
			{
				Format(out, maxlen, "%s Supercharge in %.0f mins (%s XP)", names[i], (thresholds[i] - t) / 60.0, rates[i]);
				return;
			}
		}
		return;
	}
	for (int i = sizeof(thresholds) - 1; i >= 0; i--)
	{
		if (t >= thresholds[i])
		{
			Format(out, maxlen, "%s Supercharged (%s XP)", names[i], rates[i]);
			return;
		}
	}
}

/**
 * Is a boost listed under `category`: Happening Now while `active`, Inactive
 * while not, Upcoming when `next` (the boost's own "starts next" rule).
 * Recurring lists none of them.
 */
static bool Events_InCategory(EventCategory category, bool active, bool next = false)
{
	switch (category)
	{
		case Category_HappeningNow: return active;
		case Category_Inactive: return !active;
		case Category_Upcoming: return next;
	}
	return false;
}

/** One menu line and the detail key it opens. */
static void Events_Push(ArrayList labels, ArrayList keys, const char[] label, const char[] key)
{
	labels.PushString(label);
	keys.PushString(key);
}

/** One line per active boost/season for `client` ("\n  " separated), detail keys in `keys`. */
void Events_BuildList(int client, EventCategory category, ArrayList labels, ArrayList keys)
{
	int hour;
	Events_Hour(hour);
	char weekday[16], text[128], value[64];
	Events_Weekday(weekday, sizeof(weekday));
	bool now = category == Category_HappeningNow;
	bool upcoming = category == Category_Upcoming;
	bool inactive = category == Category_Inactive;

	for (int season = 0; season < view_as<int>(Season_Count); season++)
	{
		Season s = view_as<Season>(season);
		if (Events_InCategory(category, Season_IsActive(s), Season_IsUpcoming(s)))
		{
			char name[48], dates[32];
			Season_Name(s, name, sizeof(name));
			Season_Dates(s, dates, sizeof(dates));
			Format(text, sizeof(text), "Season: %s (%s)", name, dates);
			Events_Push(labels, keys, text, name);
		}
	}
	if (category == Category_Recurring)
	{
		static const char recurring[][] = { "Boss Spawns", "Team Contracts", "Quick Challenges", "Target Elimination", "Item Drops", "Supply Spawns", "Oddity Spawns", "Trivia" };
		static const char recurringLabels[][] = { "Boss Spawns", "Team Contracts", "Quick Challenges", "Target Elimination", "Item Drops",
			"Supply Spawns (Drops, Chests, Faucets, Vaults)", "Oddity Spawns", "Trivia" };
		for (int i = 0; i < sizeof(recurring); i++)
		{
			if (i == 0 && !Players_ServerTypeContains("Orange"))
			{
				continue;
			}
			Events_Push(labels, keys, recurringLabels[i], recurring[i]);
		}
		return;
	}
	if (Events_InCategory(category, Events_IsSponsor(client)))
	{
		Events_Push(labels, keys, "Startup Sponsor (5x XP)", "Startup Sponsor");
	}
	// Manual events are listed only while they run (never as inactive).
	if (now && Events_CvarEvent("titan_xp_eventname", value, sizeof(value)))
	{
		Format(text, sizeof(text), "Double XP Event: %s", value);
		Events_Push(labels, keys, text, "Double XP Event");
	}
	if (now && Events_CvarEvent("titan_gems_eventname", value, sizeof(value)))
	{
		Format(text, sizeof(text), "2X Gem Rush Event: %s", value);
		Events_Push(labels, keys, text, "2X Gem Rush Event");
	}
	bool raid = Events_DailyRaid(value, sizeof(value));
	if (Events_InCategory(category, raid))
	{
		Format(text, sizeof(text), "Daily Raids: %s (2x XP)", raid ? value : "-");
		Events_Push(labels, keys, text, "Daily Raids");
	}
	bool twilight = hour >= 0 && hour <= 8;
	if (Events_InCategory(category, twilight, !twilight))
	{
		Events_Push(labels, keys, "Twilight Hours 12-9 AM (4x XP, Gems)", "Twilight Hours");
	}
	bool friday = StrEqual(weekday, "Friday");
	if (Events_InCategory(category, friday, StrEqual(weekday, "Thursday")))
	{
		Events_Push(labels, keys, "Double XP Friday (2x XP)", "Double XP Friday");
		if (!inactive && Events_HasTitanName(client))
		{
			Events_Push(labels, keys, "Friday Multiplier (2x XP)", "Friday Multiplier");
		}
	}
	if (inactive && !Events_HasTitanName(client))
	{
		Events_Push(labels, keys, "Friday Multiplier (2x XP)", "Friday Multiplier");
	}
	if (now)
	{
		int humans = Players_CountHumans();
		if (Players_IsMvM() ? humans < 3 : humans < 5)
		{
			Events_Push(labels, keys, Players_IsMvM() ? "< 3 Players (+50% XP)" : "< 5 Players (+50% XP)", "Seeding");
		}
	}
	if (now || upcoming)
	{
		Events_Supercharge(client, upcoming, text, sizeof(text));
		if (text[0] != '\0')
		{
			Events_Push(labels, keys, text, "Supercharged XP");
		}
	}
	bool weekend = StrEqual(weekday, "Saturday") || StrEqual(weekday, "Sunday");
	if (Events_InCategory(category, weekend, friday))
	{
		Events_Push(labels, keys, "Weekend Gem Rush* (2x Gems)", "Weekend Gem Rush");
		Events_Push(labels, keys, "Boosted Drops", "Boosted Drops");
	}
	bool plus = g_Player[client].plus || CheckCommandAccess(client, "custom6_admin", ADMFLAG_CUSTOM6, false);
	if (Events_InCategory(category, plus))
	{
		Events_Push(labels, keys, "Titan Plus (2x Gems)", "Titan Plus");
	}
	if (Events_InCategory(category, StrEqual(weekday, "Monday"), StrEqual(weekday, "Sunday")))
	{
		Events_Push(labels, keys, "Lucky Monday (2x Lucky Coins)", "Lucky Monday");
	}
	if (inactive && !Players_ServerTypeContains("Orange"))
	{
		Events_Push(labels, keys, "Boss Spawns", "Boss Spawns");
	}
}

/** "  line\n  line" block for the today menu ("" when empty). */
void Events_BuildText(int client, EventCategory category, char[] out, int maxlen)
{
	ArrayList labels = new ArrayList(ByteCountToCells(128));
	ArrayList keys = new ArrayList(ByteCountToCells(48));
	Events_BuildList(client, category, labels, keys);
	out[0] = '\0';
	char line[128];
	for (int i = 0; i < labels.Length; i++)
	{
		labels.GetString(i, line, sizeof(line));
		Format(out, maxlen, "%s\n  %s", out, line);
	}
	delete labels;
	delete keys;
}
