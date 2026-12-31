// titan-players events browser: the boost and season lines of each category
// (legacy hard-coded texts). DISPLAY ONLY: the server's reward kernel computes
// every multiplier (economy domain). Inputs read here: cvars
// `titan_xp_eventname` / `titan_gems_eventname` when they exist, the bootstrap
// `boosts.raid` (economy) and `sponsor.steamId` (server-admin).
// The timed effects of the website's events (#381, #391, #392, #338) and the
// weekend's item boxes come from titan-seasonal (natives of titan/seasonal.inc).

#undef REQUIRE_PLUGIN
#include <titan/seasonal>
#define REQUIRE_PLUGIN

/**
 * Hour and weekday (0 = Sunday) by the clock of the server's region, as the website pays the boosts (#4039).
 * Never FormatTime(): the game machines run in UTC.
 */
static void Events_RegionTime(int &hour, int &weekday)
{
	int offset, year, month, day, minute;
	if (!g_bApi || !TitanAPI_GetServerInt("boosts.time.offsetSeconds", offset))
	{
		offset = 0;
	}
	Titan_UtcParts(GetTime() + offset, year, month, day, hour, minute, weekday);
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
	// The server also names today's raid where it is not on: `active` decides.
	int active;
	if (!g_bApi || !TitanAPI_GetServerInt("boosts.raid.active", active) || active == 0
		|| !TitanAPI_GetServerString("boosts.raid.gamemode", gamemode, maxlen))
	{
		gamemode[0] = '\0';
		return false;
	}
	TitanAPI_SanitizeRemoteText(gamemode, maxlen);
	return gamemode[0] != '\0';
}

/** Supercharge tier by play time, servers before this one included (titan/supercharge.inc). */
static void Events_Supercharge(int client, bool upcoming, char[] out, int maxlen)
{
	out[0] = '\0';
	float t = TitanSupercharge_Seconds(GetClientTime(client), g_bApi ? TitanSupercharge_Carried(client) : 0);
	static const float thresholds[] = { 1800.0, 3600.0, 7200.0, 10800.0, 14400.0, 21600.0 };
	static const char names[][] = { "30m", "1h", "2h", "3h", "4h", "6h" };
	static const char rates[][] = { "1.25x", "1.5x", "2x", "4x", "6x", "8x" };
	if (upcoming)
	{
		for (int i = 0; i < sizeof(thresholds); i++)
		{
			if (t < thresholds[i])
			{
				int minutes = RoundToCeil((thresholds[i] - t) / 60.0);
				Format(out, maxlen, "Supercharge %s XP in %d %s", rates[i], minutes, minutes == 1 ? "min" : "mins");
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

/** The menu name and the detail key (events_data.sp) of an effect; false for a kind without them. */
static bool Events_EffectName(const char[] kind, int percent, char[] name, int nameLen, char[] key, int keyLen)
{
	static const char kinds[][] = { "supply", "allCrits", "armageddon", "bossFight", "itemBoxes" };
	static const char effectKeys[][] = { "More Supplies", "All Crits", "Armageddon", "Boss Fight", "Boosted Drops" };
	for (int i = 0; i < sizeof(kinds); i++)
	{
		if (!StrEqual(kind, kinds[i]))
		{
			continue;
		}
		strcopy(key, keyLen, effectKeys[i]);
		if (i == 0)
		{
			Format(name, nameLen, "%dx Supplies", percent / 100);
		}
		else
		{
			strcopy(name, nameLen, key);
		}
		return true;
	}
	return false;
}

/**
 * The timed effects of this server: the running ones under Happening Now, the
 * coming ones under Upcoming. True when the weekend's item boxes are among them.
 */
static bool Events_PushEffects(EventCategory category, ArrayList labels, ArrayList keys)
{
	if (GetFeatureStatus(FeatureType_Native, "TitanSeasonal_EffectAt") != FeatureStatus_Available)
	{
		return false;
	}
	bool boxes = false;
	char kind[16], title[64], name[32], key[48], wait[32], text[128];
	int percent, startsAt, endsAt;
	int now = GetTime();
	for (int i = 0; TitanSeasonal_EffectAt(i, kind, sizeof(kind), title, sizeof(title), percent, startsAt, endsAt); i++)
	{
		if (StrEqual(kind, "itemBoxes"))
		{
			boxes = true;
		}
		bool live = startsAt <= now;
		if (category != (live ? Category_HappeningNow : Category_Upcoming)
			|| !Events_EffectName(kind, percent, name, sizeof(name), key, sizeof(key)))
		{
			continue;
		}
		// Whole minutes, as in the chat line (events_ad.sp).
		int seconds = live ? endsAt - now : startsAt - now;
		Titan_DurationToString(seconds < 60 ? 60 : seconds - seconds % 60, wait, sizeof(wait));
		Format(text, sizeof(text), live ? "%s: %s left" : "%s: in %s", name, wait);
		if (!StrEqual(title, name))
		{
			Format(text, sizeof(text), "%s (%s)", text, title);
		}
		Events_Push(labels, keys, text, key);
	}
	return boxes;
}

/** One line of at most TITAN_MENU_WIDTH characters per active boost/season for `client`, detail keys in `keys`. */
void Events_BuildList(int client, EventCategory category, ArrayList labels, ArrayList keys)
{
	int hour, weekday;
	Events_RegionTime(hour, weekday);
	char text[128], value[64];
	bool now = category == Category_HappeningNow;
	bool upcoming = category == Category_Upcoming;
	bool inactive = category == Category_Inactive;

	bool boxes = Events_PushEffects(category, labels, keys);
	for (int season = 0; season < view_as<int>(Season_Count); season++)
	{
		Season s = view_as<Season>(season);
		if (Events_InCategory(category, Season_IsActive(s), Season_IsUpcoming(s)))
		{
			char name[48], dates[32];
			Season_Name(s, name, sizeof(name));
			Season_Dates(s, dates, sizeof(dates));
			Format(dates, sizeof(dates), " (%s)", dates);
			Lists_Row(text, sizeof(text), "", name, dates);
			Events_Push(labels, keys, text, name);
		}
	}
	if (category == Category_Recurring)
	{
		static const char recurring[][] = { "Boss Spawns", "Team Contracts", "Item Drops", "Supply Spawns", "Oddity Spawns" };
		for (int i = 0; i < sizeof(recurring); i++)
		{
			if (i == 0 && !Players_ServerTypeContains("Orange"))
			{
				continue;
			}
			Events_Push(labels, keys, recurring[i], recurring[i]);
		}
		return;
	}
	if (Events_InCategory(category, Events_IsSponsor(client)))
	{
		Events_Push(labels, keys, "Sponsored Server (5x XP)", "Sponsored Server");
	}
	// Manual events are listed only while they run (never as inactive).
	if (now && Events_CvarEvent("titan_xp_eventname", value, sizeof(value)))
	{
		Format(text, sizeof(text), "2x XP: %s", value);
		Events_Push(labels, keys, text, "Double XP Event");
	}
	if (now && Events_CvarEvent("titan_gems_eventname", value, sizeof(value)))
	{
		Format(text, sizeof(text), "2x Gems: %s", value);
		Events_Push(labels, keys, text, "2X Gem Rush Event");
	}
	bool raid = Events_DailyRaid(value, sizeof(value));
	if (Events_InCategory(category, raid))
	{
		Lists_Row(text, sizeof(text), raid ? "Raid: " : "Daily Raids", value, " (2x XP)");
		Events_Push(labels, keys, text, "Daily Raids");
	}
	bool twilight = hour >= 0 && hour <= 8;
	if (Events_InCategory(category, twilight, !twilight))
	{
		Events_Push(labels, keys, "Twilight 12-9 AM (4x XP, Gems)", "Twilight Hours");
	}
	bool friday = weekday == 5;
	if (Events_InCategory(category, friday, weekday == 4))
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
	bool weekend = weekday == 6 || weekday == 0;
	if (Events_InCategory(category, weekend, friday))
	{
		Events_Push(labels, keys, "Weekend Gem Rush* (2x Gems)", "Weekend Gem Rush");
		if (!boxes)
		{
			Events_Push(labels, keys, "Boosted Drops", "Boosted Drops");
		}
	}
	bool plus = g_Player[client].plus || CheckCommandAccess(client, "custom6_admin", ADMFLAG_CUSTOM6, false);
	if (Events_InCategory(category, plus))
	{
		Events_Push(labels, keys, "Titan Plus (2x Gems)", "Titan Plus");
	}
	if (Events_InCategory(category, weekday == 1, weekday == 0))
	{
		Events_Push(labels, keys, "Lucky Monday (2x Lucky Coins)", "Lucky Monday");
	}
	if (inactive && !Players_ServerTypeContains("Orange"))
	{
		Events_Push(labels, keys, "Boss Spawns", "Boss Spawns");
	}
}

/** How many events of `category` run or are planned here (the count in the !today menu). */
int Events_Count(int client, EventCategory category)
{
	ArrayList labels = new ArrayList(ByteCountToCells(128));
	ArrayList keys = new ArrayList(ByteCountToCells(48));
	Events_BuildList(client, category, labels, keys);
	int count = labels.Length;
	delete labels;
	delete keys;
	return count;
}
