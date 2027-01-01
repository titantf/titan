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
#define TODAY_REWARD_WIDTH 24
#define TODAY_CONTRACT_WIDTH 22

static JSONObject s_Feed[MAXPLAYERS + 1];   // owned copy of the last feed, or null
static int s_FeedUser[MAXPLAYERS + 1];       // userid the copy belongs to
static float s_FeedAt[MAXPLAYERS + 1];
static int s_FeedHash[MAXPLAYERS + 1];
static bool s_Fetching[MAXPLAYERS + 1];
static int s_FetchUser[MAXPLAYERS + 1];
static float s_FetchAt[MAXPLAYERS + 1];
static bool s_Waiting[MAXPLAYERS + 1];       // the player waits on the read (loading panel)
static Menu s_TodayMenu[MAXPLAYERS + 1];     // the today menu on screen, null otherwise
static int s_TodayFirst[MAXPLAYERS + 1];     // first row of the page the player picked from (#1915)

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

void Today_OnDisconnect(int client)
{
	s_TodayFirst[client] = 0;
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

static void Today_Retry(int client, any data)
{
	Today_Show(client);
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
	SettingsNew_Ask(client);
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
		Titan_LoadingRetry(client, Today_Retry);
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

/** The menu on screen again from row `first`, for the mark at Settings (settings_new.sp). Without a kept feed it stays. */
void Today_Redraw(int client, int first)
{
	JSONObject feed = Today_Cached(client);
	if (feed != null)
	{
		int kept = s_TodayFirst[client];
		s_TodayFirst[client] = first;
		Today_Render(client, feed, true);
		s_TodayFirst[client] = kept;
	}
}

/** `quiet`: without the contract sound, which the player just heard. */
static void Today_Render(int client, JSONObject feed, bool quiet = false)
{
	SettingsNew_Leave(client);
	Menu menu = new Menu(Menu_Today, MENU_ACTIONS_DEFAULT | MenuAction_Cancel | MenuAction_DisplayItem);
	bool ring = false;
	float hoursWeek = g_Player[client].weeklyHours;
	float hoursMonth = 0.0;
	char text[256];
	if (feed != null)
	{
		hoursWeek = feed.GetFloat("hoursWeek");
		hoursMonth = feed.GetFloat("hoursMonth");
	}
	// What is not a choice goes under the title: hours, the next weekly reward, Time XP (#1704), battle streak (#151).
	char status[512];
	Format(status, sizeof(status), "%.1f hrs last %s", hoursMonth > 0.0 ? hoursMonth : hoursWeek, hoursMonth > 0.0 ? "month" : "week");
	char reward[160], fit[96];
	int rewardHours = feed != null ? Today_NextWeekly(feed, reward, sizeof(reward)) : 0;
	if (rewardHours > 0)
	{
		TitanMenu_Fit(fit, sizeof(fit), reward, TODAY_REWARD_WIDTH);
		Format(status, sizeof(status), "%s\nWeek: %d of %dH for %s", status, RoundToFloor(hoursWeek), rewardHours, fit);
	}
	Today_TimeXpLine(feed, status, sizeof(status));
	Today_StreakLines(feed, status, sizeof(status));
	Today_QuoteLine(feed, status, sizeof(status));
	TitanMenu_SetTitle(menu, "Today", status); // shared header (include/titan/menu.inc, #906)

	// News
	JSONObject news = feed != null ? view_as<JSONObject>(feed.Get("news")) : null;
	int newsCount = news != null ? news.GetInt("count") : 0;
	if (newsCount > 0)
	{
		JSONObject latest = view_as<JSONObject>(news.Get("latest"));
		char title[128];
		latest.GetString("title", title, sizeof(title));
		TitanAPI_SanitizeRemoteText(title, sizeof(title));
		TitanMenu_Fit(fit, sizeof(fit), title);
		if (newsCount == 1)
		{
			Format(text, sizeof(text), "Updates: %s", fit);
		}
		else
		{
			Format(text, sizeof(text), "Updates (%d): %s", newsCount, fit);
		}
		menu.AddItem("news", text);
		delete latest;
	}
	else
	{
		menu.AddItem("news", "Updates (0)", ITEMDRAW_DISABLED);
	}
	delete news;

	Today_AddSponsor(menu);
	menu.AddItem("calendar", "Calendar");
	menu.AddItem("help", "Help");
	menu.AddItem("pages", "Website pages");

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

	menu.AddItem("challenges", "Campaign contracts");

	// ConTracker (challenges-contracts snapshot)
	char contract[64];
	int held = g_bApi ? TitanAPI_GetArrayLength(client, "contracts.list") : -1;
	if (held > 1)
	{
		Format(text, sizeof(text), "Your contracts (%d)", held); // each one is in its menu (#1858)
		ring = !quiet;
	}
	else if (g_bApi && TitanAPI_GetString(client, "contracts.active.name", contract, sizeof(contract)) && contract[0] != '\0')
	{
		TitanAPI_SanitizeRemoteText(contract, sizeof(contract));
		int deadline;
		TitanAPI_GetInt(client, "contracts.active.deadline", deadline);
		char left[32];
		int remaining = deadline - GetTime();
		Titan_DurationToString(remaining < 0 ? -remaining : remaining, left, sizeof(left));
		TitanMenu_Fit(fit, sizeof(fit), contract, TODAY_CONTRACT_WIDTH);
		Format(text, sizeof(text), "%s (%s%s)", fit, remaining < 0 ? "overdue " : "", left);
		ring = !quiet;
	}
	else
	{
		strcopy(text, sizeof(text), "ConTracker");
	}
	menu.AddItem("contracts", text);
	if (ring)
	{
		EmitSoundToClient(client, "ui/quest_alert.wav");
	}

	// Happening now / upcoming (website events + boosts): the counts, their menus have the names
	int now = Events_Count(client, Category_HappeningNow);
	int soon = Events_Count(client, Category_Upcoming);
	JSONObject events = feed != null ? view_as<JSONObject>(feed.Get("events")) : null;
	if (events != null)
	{
		now += Today_EventCount(events, "active");
		soon += Today_EventCount(events, "upcoming");
		delete events;
	}
	Format(text, sizeof(text), "Happening now (%d)", now);
	menu.AddItem("now", text);
	Format(text, sizeof(text), "Upcoming events (%d)", soon);
	menu.AddItem("upcoming", text);
	menu.AddItem("shop", "Item Shop");
	menu.AddItem("casino", "Arcade");
	menu.AddItem("outpost", "Outpost");
	menu.AddItem("plus", "Titan Plus");
	SettingsNew_Text(text, sizeof(text), "Settings", SettingsNew_HasAny(client));
	menu.AddItem("settings", text);
	menu.AddItem("commands", "Commands List");
	menu.AddItem("profile", "Profile");
	menu.ExitBackButton = true;
	int first = Lists_First(s_TodayFirst[client], menu.ItemCount);
	if (menu.DisplayAt(client, first, MENU_TIME_FOREVER))
	{
		s_TodayMenu[client] = menu;
		SettingsNew_Shown(client, SettingsView_Today, first);
	}
}

/**
 * The sponsor's own row while this server is sponsored (#1952). Its key is the
 * address of their profile, so it opens who it names; without a SteamID64 it
 * can't be picked.
 */
static void Today_AddSponsor(Menu menu)
{
	int active;
	char name[64], steamId[24];
	if (!g_bApi || !TitanAPI_GetServerInt("sponsor.active", active) || active == 0
		|| !TitanAPI_GetServerString("sponsor.name", name, sizeof(name)) || name[0] == '\0')
	{
		return;
	}
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	char text[96], path[32];
	Format(text, sizeof(text), "Sponsor: %s", name);
	bool known = TitanAPI_GetServerString("sponsor.steamId", steamId, sizeof(steamId)) && Today_IsSteamId64(steamId);
	Format(path, sizeof(path), "/u/%s", known ? steamId : "");
	menu.AddItem(path, text, known ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
}

static bool Today_IsSteamId64(const char[] text)
{
	for (int i = 0; text[i] != '\0'; i++)
	{
		if (!IsCharNumeric(text[i]))
		{
			return false;
		}
	}
	// 7656120: the accounts made since number 2,039,734,272 (#6680)
	return strlen(text) == 17 && (strncmp(text, "7656119", 7) == 0 || strncmp(text, "7656120", 7) == 0);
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

/** How many events the today feed has under `key`. */
static int Today_EventCount(JSONObject events, const char[] key)
{
	JSONArray list = view_as<JSONArray>(events.Get(key));
	if (list == null)
	{
		return 0;
	}
	int count = list.Length;
	delete list;
	return count;
}

public int Menu_Today(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[32];
			SettingsNew_Closed(client);
			menu.GetItem(item, info, sizeof(info));
			s_TodayFirst[client] = menu.Selection;
			if (StrEqual(info, "news")) FakeClientCommand(client, "sm_news");
			else if (StrEqual(info, "calendar")) FakeClientCommand(client, "sm_calendar");
			else if (strncmp(info, "/u/", 3) == 0) // the sponsor (Today_AddSponsor)
			{
				Motd_OpenSite(client, info);
				Today_Show(client);
			}
			else if (StrEqual(info, "help")) Help_Show(client);
			else if (StrEqual(info, "pages")) Pages_ShowFrom(client, false);
			else if (StrEqual(info, "quests")) FakeClientCommand(client, "sm_quests");
			else if (StrEqual(info, "challenges")) FakeClientCommand(client, "sm_challenges");
			else if (StrEqual(info, "contracts")) FakeClientCommand(client, "sm_contracts");
			else if (StrEqual(info, "now")) Events_ShowCategory(client, Category_HappeningNow, true);
			else if (StrEqual(info, "upcoming")) Events_ShowCategory(client, Category_Upcoming, true);
			else if (StrEqual(info, "shop")) FakeClientCommand(client, "sm_shop");
			else if (StrEqual(info, "casino")) FakeClientCommand(client, "sm_casino");
			else if (StrEqual(info, "outpost")) FakeClientCommand(client, "sm_outpost");
			else if (StrEqual(info, "plus")) FakeClientCommand(client, "sm_plus");
			else if (StrEqual(info, "settings")) Command_Settings(client, 0);
			else if (StrEqual(info, "commands")) FakeClientCommand(client, "sm_commands");
			else if (StrEqual(info, "profile")) Profile_Show(client, client, ProfileFrom_Today);
		}
		case MenuAction_Cancel:
		{
			SettingsNew_Closed(client);
			// Back from what a row opened shows this page again; closed is closed.
			if (item == MenuCancel_Exit || item == MenuCancel_ExitBack)
			{
				s_TodayFirst[client] = 0;
			}
			if (item == MenuCancel_ExitBack)
			{
				FakeClientCommand(client, "sm_welcome");
			}
		}
		case MenuAction_DisplayItem:
		{
			SettingsNew_Drawn(client, item);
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
