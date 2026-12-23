// titan-players: the "Today" hub (legacy titan/today/menu.sp, rows 207–210).
// One read (GET /players/:id/today: hours played, weekly reward claims,
// news, newest shop items, website events) replaces the legacy chain of three
// MySQL queries. Quest, challenge and contract lines come from the snapshot
// (quests, community, contracts sections); entries of other domains open
// their commands (sm_news, sm_quests, sm_challenges, sm_contracts, sm_shop,
// sm_casino, sm_plus, sm_commands, sm_welcome).
//
// #41: the last feed is kept per player (a copy, keyed by userid), so the menu
// opens from memory and the read runs behind it when the copy is older than
// TODAY_FRESH_SECONDS; the menu is redrawn only if it is still on screen and
// the feed changed. Only a player's first open waits on the read (~300 ms).

#include <titan/perf>
#include <titan/menu>

#define TODAY_FRESH_SECONDS 30.0
#define TODAY_FETCH_LIMIT 30.0
#define TODAY_FEED_BYTES 16384

static JSONObject s_Feed[MAXPLAYERS + 1];   // owned copy of the last feed, or null
static int s_FeedUser[MAXPLAYERS + 1];       // userid the copy belongs to
static float s_FeedAt[MAXPLAYERS + 1];
static int s_FeedHash[MAXPLAYERS + 1];
static bool s_Fetching[MAXPLAYERS + 1];
static int s_FetchUser[MAXPLAYERS + 1];
static float s_FetchAt[MAXPLAYERS + 1];
static bool s_Waiting[MAXPLAYERS + 1];       // the player waits on the read (loading panel)
static Menu s_TodayMenu[MAXPLAYERS + 1];     // the today menu on screen, null otherwise

static const char g_sTodayMessages[][] =
{
	"Have a wonderful day ahead.",
	"Hope everything is going well for you.",
	"Hope you have a great day!",
	"Hope you have fun, and enjoy your stay!",
	"It's a good day today ain't it?",
	"Let's see what you have today.",
	"Thanks for playing!",
	"We hope today is better than yesterday.",
	"We're fetching your today feed.",
	"We're generating your today feed.",
	"Welcome back.",
	"You're doing great! Keep it up.",
	"Where's Jun?",
	"You have been myst."
};

void Today_Init()
{
	RegConsoleCmd("sm_td", Command_Today, "Open the today menu");
	RegConsoleCmd("sm_today", Command_Today, "Open the today menu");
}

public Action Command_Today(int client, int args)
{
	Today_Show(client);
	return Plugin_Handled;
}

/** The kept feed of this player (borrowed, not to delete), or null. */
static JSONObject Today_Cached(int client)
{
	return s_Feed[client] != null && s_FeedUser[client] == GetClientUserId(client) ? s_Feed[client] : null;
}

void Today_Show(int client)
{
	if (!Players_IsHuman(client))
	{
		return;
	}
	float startedAt = GetEngineTime();
	char steamId[24], path[96];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Today_Render(client, null);
		TitanPerf_Log("today", "cache", startedAt);
		return;
	}
	PrintHintText(client, "Hey %N!\n%s", client, g_sTodayMessages[GetRandomInt(0, sizeof(g_sTodayMessages) - 1)]);
	JSONObject feed = Today_Cached(client);
	if (feed != null)
	{
		Titan_ResetLoading(client);
		Today_Render(client, feed);
		TitanPerf_Log("today", "cache", startedAt);
		if (startedAt - s_FeedAt[client] < TODAY_FRESH_SECONDS)
		{
			return;
		}
	}
	else
	{
		Titan_ShowLoading(client);
		s_Waiting[client] = true;
	}
	int userid = GetClientUserId(client);
	if (s_Fetching[client] && s_FetchUser[client] == userid && startedAt - s_FetchAt[client] < TODAY_FETCH_LIMIT)
	{
		return; // one read per player; its answer serves this open too
	}
	s_Fetching[client] = true;
	s_FetchUser[client] = userid;
	s_FetchAt[client] = startedAt;
	Format(path, sizeof(path), "/players/%s/today", steamId);
	TitanAPI_Get(path, null, OnToday, userid, 30);
}

/** djb2 of the serialized feed: tells a changed feed from the kept one. */
static int Today_Hash(const char[] text)
{
	int hash = 5381;
	for (int i = 0; text[i] != '\0'; i++)
	{
		hash = ((hash << 5) + hash) + text[i];
	}
	return hash;
}

/** Keep an owned copy of `body` (titan-api owns it only during the callback). True when it changed. */
static bool Today_Store(int client, JSONObject body)
{
	static char s_Text[TODAY_FEED_BYTES];
	if (!body.ToString(s_Text, sizeof(s_Text)))
	{
		return true;
	}
	int length = strlen(s_Text);
	if (length == 0 || length >= sizeof(s_Text) - 1)
	{
		return true; // too big to copy safely: shown, not kept
	}
	int hash = Today_Hash(s_Text);
	int userid = GetClientUserId(client);
	bool kept = s_Feed[client] != null && s_FeedUser[client] == userid;
	s_FeedAt[client] = GetEngineTime();
	if (kept && hash == s_FeedHash[client])
	{
		return false;
	}
	JSONObject copy = JSONObject.FromString(s_Text);
	if (copy == null)
	{
		return true;
	}
	delete s_Feed[client];
	s_Feed[client] = copy;
	s_FeedUser[client] = userid;
	s_FeedHash[client] = hash;
	return true;
}

public void OnToday(int status, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !s_Fetching[client] || s_FetchUser[client] != userid)
	{
		return;
	}
	s_Fetching[client] = false;
	bool waiting = s_Waiting[client];
	s_Waiting[client] = false;
	TitanPerf_Log("today", waiting ? "api" : "bg", s_FetchAt[client]);
	bool ok = status == 200 && body != null;
	bool changed = ok && Players_IsHuman(client) && Today_Store(client, view_as<JSONObject>(body));
	if (waiting)
	{
		if (!Titan_HideLoading(client))
		{
			return;
		}
		// The kept copy when there is one; the answer itself when it could not be kept.
		JSONObject feed = Today_Cached(client);
		Today_Render(client, feed != null ? feed : (ok ? view_as<JSONObject>(body) : null));
	}
	else if (changed && s_TodayMenu[client] != null && Today_Cached(client) != null)
	{
		Today_Render(client, Today_Cached(client)); // only over our own menu, never over another one
	}
}

static void Today_Tick(bool done, const char[] label, char[] out, int maxlen)
{
	strcopy(out, maxlen, done ? "✔" : label);
}

static void Today_Render(int client, JSONObject feed)
{
	Menu menu = new Menu(Menu_Today, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	float hoursWeek = g_Player[client].weeklyHours;
	float hoursMonth = 0.0;
	bool w10 = g_Player[client].weekly10, w25 = g_Player[client].weekly25, w50 = g_Player[client].weekly50;
	char text[1024], line[256];
	if (feed != null)
	{
		hoursWeek = feed.GetFloat("hoursWeek");
		hoursMonth = feed.GetFloat("hoursMonth");
		JSONObject weekly = view_as<JSONObject>(feed.Get("weeklyRewards"));
		if (weekly != null)
		{
			w10 = weekly.GetBool("h10");
			w25 = weekly.GetBool("h25");
			w50 = weekly.GetBool("h50");
			delete weekly;
		}
	}
	char hours[48];
	Format(hours, sizeof(hours), "%.1f hrs last %s", hoursMonth > 0.0 ? hoursMonth : hoursWeek, hoursMonth > 0.0 ? "month" : "week");
	TitanMenu_SetTitle(menu, "Today", hours); // shared header (include/titan/menu.inc, #906)

	// News
	JSONObject news = feed != null ? view_as<JSONObject>(feed.Get("news")) : null;
	int newsCount = news != null ? news.GetInt("count") : 0;
	if (newsCount > 0)
	{
		JSONObject latest = view_as<JSONObject>(news.Get("latest"));
		char title[128], ago[48];
		latest.GetString("title", title, sizeof(title));
		TitanAPI_SanitizeRemoteText(title, sizeof(title));
		Titan_TimeAgo(latest.GetInt("at"), GetTime(), ago, sizeof(ago));
		if (newsCount == 1)
		{
			Format(text, sizeof(text), "News: %s\n  (%s)\n \n", title, ago);
		}
		else
		{
			Format(text, sizeof(text), "%s (+%d)\n  (%s)\n \n", title, newsCount - 1, ago);
		}
		menu.AddItem("news", text);
		delete latest;
	}
	else
	{
		menu.AddItem("news", "News (0)", ITEMDRAW_DISABLED);
	}
	delete news;

	// Calendar / sponsor
	char sponsor[64];
	if (g_bApi && TitanAPI_GetServerString("sponsor.name", sponsor, sizeof(sponsor)) && sponsor[0] != '\0')
	{
		TitanAPI_SanitizeRemoteText(sponsor, sizeof(sponsor));
		Format(text, sizeof(text), "Sponsor: %s", sponsor);
		menu.AddItem("calendar", text);
	}
	else
	{
		menu.AddItem("calendar", "Calendar");
	}

	// Help + weekly tasks
	char t10[8], t25[8], t50[8];
	Today_Tick(w10, "10H", t10, sizeof(t10));
	Today_Tick(w25, "25H", t25, sizeof(t25));
	Today_Tick(w50, "50H", t50, sizeof(t50));
	Format(text, sizeof(text), "Help\n \nTasks\n%s — %s — %s (Current: %dH)", t10, t25, t50, RoundToFloor(hoursWeek));
	char reward[160];
	int rewardHours = feed != null ? Today_NextWeekly(feed, reward, sizeof(reward)) : 0;
	if (rewardHours > 0)
	{
		Format(text, sizeof(text), "%s\n  %dH: %s", text, rewardHours, reward);
	}
	Today_TimeXpLine(feed, text, sizeof(text));
	menu.AddItem("help", text);

	// Contracts pool (formerly quests; quests-law snapshot: nextDropAt, items)
	int nextDrop;
	if (g_bApi && TitanAPI_GetInt(client, "quests.nextDropAt", nextDrop) && nextDrop > GetTime())
	{
		char left[32];
		Titan_DurationToString(nextDrop - GetTime(), left, sizeof(left));
		Format(text, sizeof(text), "Daily contracts (%s)", left);
	}
	else
	{
		int quests = g_bApi ? TitanAPI_GetArrayLength(client, "quests.items") : -1;
		Format(text, sizeof(text), "Daily contracts (%d)", quests < 0 ? 0 : quests);
	}
	menu.AddItem("quests", text);

	// Challenges (community challenge of the week)
	int contribution;
	if (!g_bApi || !TitanAPI_GetInt(client, "community.contribution", contribution))
	{
		contribution = 0;
	}
	char communityName[64], plus[16];
	if (!g_bApi || !TitanAPI_GetServerString("community.name", communityName, sizeof(communityName)))
	{
		communityName[0] = '\0';
	}
	TitanAPI_SanitizeRemoteText(communityName, sizeof(communityName));
	Titan_FormatNumber(contribution, plus, sizeof(plus));
	Format(text, sizeof(text), "Campaign contracts\n  Community goal:\n    %s +%s", communityName[0] != '\0' ? communityName : "-", plus);
	menu.AddItem("challenges", text);

	// ConTracker (challenges-contracts snapshot)
	char contract[64];
	if (g_bApi && TitanAPI_GetString(client, "contracts.active.name", contract, sizeof(contract)) && contract[0] != '\0')
	{
		TitanAPI_SanitizeRemoteText(contract, sizeof(contract));
		int deadline, level;
		TitanAPI_GetInt(client, "contracts.active.deadline", deadline);
		TitanAPI_GetInt(client, "contracts.active.level", level);
		char stars[32], left[32];
		stars[0] = '\0';
		for (int i = 0; i < level && i < 5; i++)
		{
			StrCat(stars, sizeof(stars), "★");
		}
		int remaining = deadline - GetTime();
		Titan_DurationToString(remaining < 0 ? -remaining : remaining, left, sizeof(left));
		Format(text, sizeof(text), "ConTracker\n  %s %s\n  (%s%s)\n \n", contract, stars, remaining < 0 ? "Overdue " : "", left);
		EmitSoundToClient(client, "ui/quest_alert.wav");
	}
	else
	{
		strcopy(text, sizeof(text), "ConTracker\n \n");
	}
	menu.AddItem("contracts", text);

	// Happening now / upcoming (website events + boosts)
	char boosts[512], websiteNow[256], websiteSoon[256];
	websiteNow[0] = '\0';
	websiteSoon[0] = '\0';
	JSONObject events = feed != null ? view_as<JSONObject>(feed.Get("events")) : null;
	if (events != null)
	{
		Today_EventLines(client, events, "active", websiteNow, sizeof(websiteNow));
		Today_EventLines(client, events, "upcoming", websiteSoon, sizeof(websiteSoon));
		delete events;
	}
	Events_BuildText(client, Category_HappeningNow, boosts, sizeof(boosts));
	if (websiteNow[0] == '\0' && boosts[0] == '\0')
	{
		strcopy(text, sizeof(text), "  No active events.\n \n");
	}
	else
	{
		Format(text, sizeof(text), "Happening Now%s%s\n \n", websiteNow, boosts);
	}
	menu.AddItem("now", text);
	Events_BuildText(client, Category_Upcoming, boosts, sizeof(boosts));
	if (websiteSoon[0] == '\0' && boosts[0] == '\0')
	{
		strcopy(text, sizeof(text), "  No upcoming events.\n \n");
	}
	else
	{
		Format(text, sizeof(text), "Upcoming Events%s%s\n \n", websiteSoon, boosts);
	}
	menu.AddItem("upcoming", text);

	// Newest shop items
	strcopy(text, sizeof(text), "Newest Items\n");
	JSONArray items = feed != null ? view_as<JSONArray>(feed.Get("newestItems")) : null;
	if (items != null)
	{
		char quality[32], name[96], price[24];
		for (int i = 0; i < items.Length; i++)
		{
			JSONObject item = view_as<JSONObject>(items.Get(i));
			item.GetString("quality", quality, sizeof(quality));
			item.GetString("name", name, sizeof(name));
			TitanAPI_SanitizeRemoteText(quality, sizeof(quality));
			TitanAPI_SanitizeRemoteText(name, sizeof(name));
			float sale = item.GetFloat("sale");
			int cents = item.GetInt("priceCents");
			if (sale > 0.0)
			{
				Titan_FormatCredits(RoundToFloor(float(cents) * (1.0 - sale)), price, sizeof(price));
				Format(line, sizeof(line), "  %s %s [%s] (-%.0f%%)\n", quality, name, price, sale * 100.0);
			}
			else
			{
				Titan_FormatCredits(cents, price, sizeof(price));
				Format(line, sizeof(line), "  %s %s [%s]\n", quality, name, price);
			}
			StrCat(text, sizeof(text), line);
			delete item;
		}
		delete items;
	}
	StrCat(text, sizeof(text), " \n");
	menu.AddItem("shop", text);
	menu.AddItem("casino", "Casino\n  Participate in fun minigames.\n \n");
	menu.AddItem("outpost", "Outpost\n  Trade listings of titan.tf players.\n \n");
	bool plusActive = g_Player[client].plus || CheckCommandAccess(client, "custom6_admin", ADMFLAG_CUSTOM6, false);
	menu.AddItem("plus", plusActive ? "Titan Plus\n  Thank you for subscribing.\n \n" : "Titan Plus\n  Unlock access to exclusive perks.\n \n");
	menu.AddItem("settings", "Settings");
	menu.AddItem("commands", "Commands List");
	menu.AddItem("profile", "Profile");
	menu.ExitBackButton = true;
	if (menu.Display(client, MENU_TIME_FOREVER))
	{
		s_TodayMenu[client] = menu;
	}
}

/** First unclaimed weekly tier of the feed (`weeklyTiers`, absent on older APIs): its reward label in `out`, its hours, or 0. */
static int Today_NextWeekly(JSONObject feed, char[] out, int maxlen)
{
	JSONArray tiers = feed.HasKey("weeklyTiers") ? view_as<JSONArray>(feed.Get("weeklyTiers")) : null;
	if (tiers == null)
	{
		return 0;
	}
	int hours = 0;
	for (int i = 0; i < tiers.Length && hours == 0; i++)
	{
		JSONObject tier = view_as<JSONObject>(tiers.Get(i));
		if (!tier.GetBool("claimed") && tier.GetString("label", out, maxlen) && out[0] != '\0')
		{
			TitanAPI_SanitizeRemoteText(out, maxlen);
			hours = tier.GetInt("hours");
		}
		delete tier;
	}
	delete tiers;
	return hours;
}

/** "\n  Title (1 Dec - 3 Dec SGT)" lines of the today feed's events. */
static void Today_EventLines(int client, JSONObject events, const char[] key, char[] out, int maxlen)
{
	JSONArray list = view_as<JSONArray>(events.Get(key));
	if (list == null)
	{
		return;
	}
	char title[96], start[24], end[24], zone[16];
	int offset = Titan_PlayerZone(client, zone, sizeof(zone));
	for (int i = 0; i < list.Length && i < 5; i++)
	{
		JSONObject e = view_as<JSONObject>(list.Get(i));
		e.GetString("title", title, sizeof(title));
		TitanAPI_SanitizeRemoteText(title, sizeof(title));
		Titan_FormatZoneDay(e.GetInt("startAt"), offset, start, sizeof(start));
		Titan_FormatZoneDay(e.GetInt("endAt"), offset, end, sizeof(end));
		Format(out, maxlen, "%s\n  %s (%s - %s %s)", out, title, start, end, zone);
		delete e;
	}
	delete list;
}

public int Menu_Today(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[16];
			menu.GetItem(item, info, sizeof(info));
			if (StrEqual(info, "news")) FakeClientCommand(client, "sm_news");
			else if (StrEqual(info, "calendar"))
			{
				Motd_OpenSite(client, "/events");
				Today_Show(client);
			}
			else if (StrEqual(info, "help")) Help_Show(client);
			else if (StrEqual(info, "quests")) FakeClientCommand(client, "sm_quests");
			else if (StrEqual(info, "challenges")) FakeClientCommand(client, "sm_challenges");
			else if (StrEqual(info, "contracts")) FakeClientCommand(client, "sm_contracts");
			else if (StrEqual(info, "now")) Events_ShowCategory(client, Category_HappeningNow);
			else if (StrEqual(info, "upcoming")) Events_ShowCategory(client, Category_Upcoming);
			else if (StrEqual(info, "shop")) FakeClientCommand(client, "sm_shop");
			else if (StrEqual(info, "casino")) FakeClientCommand(client, "sm_casino");
			else if (StrEqual(info, "outpost")) FakeClientCommand(client, "sm_outpost");
			else if (StrEqual(info, "plus")) FakeClientCommand(client, "sm_plus");
			else if (StrEqual(info, "settings")) Command_Settings(client, 0);
			else if (StrEqual(info, "commands")) FakeClientCommand(client, "sm_commands");
			else if (StrEqual(info, "profile")) Profile_Show(client, client);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				FakeClientCommand(client, "sm_welcome");
			}
		}
		case MenuAction_End:
		{
			// param1 is not the client here: forget the menu wherever it is kept.
			for (int i = 1; i <= MaxClients; i++)
			{
				if (s_TodayMenu[i] == menu)
				{
					s_TodayMenu[i] = null;
				}
			}
			delete menu;
		}
	}
	return 0;
}
