// titan-players: events browser (legacy titan/today/event.sp). !events lists
// website events (GET /events/upcoming, legacy `event` table query, rows
// 207/209) with the seasonal events and the recurring boosts the legacy menu
// described (events_boosts.sp); each line opens a detail page
// (events_data.sp). `!boosts` (Command_Boosts of titan/progression/command.sp)
// belongs to titan-economy.
//
// `!events <text>` looks in all of them (#1915): one hit opens at once, several
// are a list. A list keeps its page, and Back goes to where it was opened.

/** Row that asks titan.tf for its events again. */
#define EVENTS_RETRY "#retry"
/** Row that opens the calendar menu (sm_calendar). */
#define EVENTS_CALENDAR "#calendar"

enum EventCategory
{
	Category_HappeningNow = 0,
	Category_Upcoming,
	Category_Inactive,
	Category_Recurring
}

static const char g_sCategoryTitles[][] = { "Happening Now", "Upcoming Events", "Inactive Events", "Recurring Events" };

static EventCategory g_eCategory[MAXPLAYERS + 1];
static char g_sDetail[MAXPLAYERS + 1][48];
static char g_sEventsTyped[MAXPLAYERS + 1][TITAN_SEARCH_LEN]; // the text the list shows the hits of
static int g_iEventsFirst[MAXPLAYERS + 1];                    // first row of the page the player was on
static bool g_bEventsFromToday[MAXPLAYERS + 1];               // the list was opened in !today
static bool g_bEventsAlone[MAXPLAYERS + 1];                   // the detail was the only hit: there is no list behind it

void Events_Init()
{
	RegConsoleCmd("sm_ev", Command_Events, "Browse events, or find one: sm_events [name]");
	RegConsoleCmd("sm_evt", Command_Events, "Browse events, or find one: sm_events [name]");
	RegConsoleCmd("sm_event", Command_Events, "Browse events, or find one: sm_events [name]");
	RegConsoleCmd("sm_events", Command_Events, "Browse events, or find one: sm_events [name]");
}

void Events_OnDisconnect(int client)
{
	g_sEventsTyped[client][0] = '\0';
	g_iEventsFirst[client] = 0;
	g_bEventsFromToday[client] = false;
	g_bEventsAlone[client] = false;
}

public Action Command_Events(int client, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (Lists_Typed(args, g_sEventsTyped[client], sizeof(g_sEventsTyped[])))
	{
		g_iEventsFirst[client] = 0;
		g_bEventsFromToday[client] = false;
		Events_FetchList(client);
		return Plugin_Handled;
	}
	Menu menu = new Menu(Menu_Events, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "Events\n \n");
	menu.AddItem("calendar", "Calendar");
	menu.AddItem("0", "Happening Now");
	menu.AddItem("1", "Upcoming");
	menu.AddItem("2", "Inactive");
	menu.AddItem("3", "Recurring");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
	return Plugin_Handled;
}

public int Menu_Events(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[16];
			menu.GetItem(item, info, sizeof(info));
			if (StrEqual(info, "calendar"))
			{
				FakeClientCommand(client, "sm_calendar");
			}
			else
			{
				Events_ShowCategory(client, view_as<EventCategory>(StringToInt(info)));
			}
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Today_Show(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

/** `fromToday`: a row of !today opens the list, so Back goes there. */
void Events_ShowCategory(int client, EventCategory category, bool fromToday = false)
{
	g_eCategory[client] = category;
	g_sEventsTyped[client][0] = '\0';
	g_iEventsFirst[client] = 0;
	g_bEventsFromToday[client] = fromToday;
	Events_FetchList(client);
}

static void Events_FetchList(int client)
{
	if (g_bApi && (g_sEventsTyped[client][0] != '\0' || g_eCategory[client] == Category_HappeningNow
		|| g_eCategory[client] == Category_Upcoming))
	{
		Titan_ShowLoading(client, "Loading events");
		Titan_LoadingRetry(client, Events_Retry);
		TitanAPI_Get("/events/upcoming", null, OnEventsList, GetClientUserId(client), 60, 0, 60);
		return;
	}
	Events_ShowList(client, null);
}

public void OnEventsList(int status, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	JSONArray items = null;
	if (status == 200 && body != null)
	{
		items = view_as<JSONArray>(view_as<JSONObject>(body).Get("items"));
	}
	Events_ShowList(client, items, items == null);
	delete items;
}

static void Events_Retry(int client, any data)
{
	Events_FetchList(client);
}

/**
 * The website events of the category (live for Happening Now, not started for Upcoming), or all of
 * them: rows with the day they end or start (the hours are on their page), "web:<id>" keys and,
 * for a search, their whole names.
 */
static void Events_PushWebsite(int client, JSONArray website, EventCategory category, ArrayList labels, ArrayList keys, ArrayList names)
{
	char title[128], id[48], day[16], when[24], row[128], zone[16];
	int offset = Titan_PlayerZone(client, zone, sizeof(zone));
	int now = GetTime();
	for (int i = 0; i < website.Length; i++)
	{
		JSONObject e = view_as<JSONObject>(website.Get(i));
		int startAt = e.GetInt("startAt");
		bool live = startAt <= now;
		if (names != null || (category == Category_HappeningNow && live) || (category == Category_Upcoming && !live))
		{
			e.GetString("title", title, sizeof(title));
			e.GetString("id", id, sizeof(id));
			TitanAPI_SanitizeRemoteText(title, sizeof(title));
			Titan_FormatZoneDay(live ? e.GetInt("endAt") : startAt, offset, day, sizeof(day));
			Format(when, sizeof(when), live ? " (until %s)" : " (%s)", day);
			Lists_Row(row, sizeof(row), "", title, when);
			Format(id, sizeof(id), "web:%s", id);
			labels.PushString(row);
			keys.PushString(id);
			if (names != null)
			{
				names.PushString(title);
			}
		}
		delete e;
	}
}

static void Events_AddRow(Menu menu, ArrayList labels, ArrayList keys, int row)
{
	char label[128], line[TITAN_MENU_WIDTH * 4 + 4], key[48];
	labels.GetString(row, label, sizeof(label));
	keys.GetString(row, key, sizeof(key));
	TitanMenu_Fit(line, sizeof(line), label);
	menu.AddItem(key, line);
}

/** `failed`: titan.tf gave no list; the events this server knows itself still show. */
static void Events_ShowList(int client, JSONArray website, bool failed = false)
{
	if (g_sEventsTyped[client][0] != '\0')
	{
		Events_ShowFound(client, website, failed);
		return;
	}
	EventCategory category = g_eCategory[client];
	Menu menu = new Menu(Menu_EventList, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "Events -> %s", g_sCategoryTitles[view_as<int>(category)]);
	ArrayList labels = new ArrayList(ByteCountToCells(128));
	ArrayList keys = new ArrayList(ByteCountToCells(48));
	if (website != null)
	{
		Events_PushWebsite(client, website, category, labels, keys, null);
	}
	Events_BuildList(client, category, labels, keys);
	for (int i = 0; i < labels.Length; i++)
	{
		Events_AddRow(menu, labels, keys, i);
	}
	delete labels;
	delete keys;
	Events_SendList(client, menu, failed);
}

/** The last rows of a list, and the list on screen at the page the player was on. */
static void Events_SendList(int client, Menu menu, bool failed)
{
	if (failed)
	{
		menu.AddItem(EVENTS_RETRY, "titan.tf events: load again");
	}
	else if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No events here right now.", ITEMDRAW_DISABLED);
		menu.AddItem(EVENTS_CALENDAR, "Open the calendar");
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, Lists_First(g_iEventsFirst[client], menu.ItemCount), MENU_TIME_FOREVER);
}

/** The events of every list that fit what the player typed. */
static void Events_ShowFound(int client, JSONArray website, bool failed)
{
	ArrayList labels = new ArrayList(ByteCountToCells(128));
	ArrayList keys = new ArrayList(ByteCountToCells(48));
	ArrayList names = new ArrayList(ByteCountToCells(LISTS_NAME_LEN));
	if (website != null)
	{
		Events_PushWebsite(client, website, Category_HappeningNow, labels, keys, names);
	}
	static const EventCategory order[] = { Category_HappeningNow, Category_Upcoming, Category_Recurring, Category_Inactive };
	for (int i = 0; i < sizeof(order); i++)
	{
		Events_BuildList(client, order[i], labels, keys);
	}
	char label[128], key[48], name[LISTS_NAME_LEN];
	for (int i = names.Length; i < labels.Length; i++)
	{
		keys.GetString(i, key, sizeof(key));
		if (keys.FindString(key) < i)
		{
			// The same page from another list.
			keys.Erase(i);
			labels.Erase(i);
			i--;
			continue;
		}
		labels.GetString(i, label, sizeof(label));
		Format(name, sizeof(name), "%s|%s", label, key);
		names.PushString(name);
	}
	ArrayList hits = new ArrayList();
	int found = Lists_Find(names, g_sEventsTyped[client], hits);
	if (found == 1)
	{
		keys.GetString(hits.Get(0), key, sizeof(key));
	}
	else if (found > 1)
	{
		Menu menu = new Menu(Menu_EventList, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
		Lists_Row(name, sizeof(name), "Events -> ", g_sEventsTyped[client], "");
		Titan_MenuTitle(menu, "%s", name);
		for (int i = 0; i < found; i++)
		{
			Events_AddRow(menu, labels, keys, hits.Get(i));
		}
		Events_SendList(client, menu, failed);
	}
	delete labels;
	delete keys;
	delete names;
	delete hits;
	if (found > 1)
	{
		return;
	}
	if (found == 0)
	{
		Players_Reply(client, "No event is called %s%s%s. Here are the lists of events.", C_BLUE, g_sEventsTyped[client], C_WHITE);
		Command_Events(client, 0);
		return;
	}
	g_sEventsTyped[client][0] = '\0';
	Events_Open(client, key, true);
}

/** One event: its page on titan.tf ("web:<id>") or its detail menu. `alone`: no list to go back to. */
static void Events_Open(int client, const char[] key, bool alone)
{
	g_bEventsAlone[client] = alone;
	if (StrContains(key, "web:") != 0)
	{
		strcopy(g_sDetail[client], sizeof(g_sDetail[]), key);
		Events_ShowDetail(client, key);
		return;
	}
	char path[64];
	Format(path, sizeof(path), "/events/%s", key[4]);
	Motd_OpenSite(client, path);
	Events_Leave(client);
}

/** Back from one event: the list it was in, else the lists. */
static void Events_Leave(int client)
{
	if (g_bEventsAlone[client])
	{
		Command_Events(client, 0);
	}
	else
	{
		Events_FetchList(client);
	}
}

public int Menu_EventList(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char key[48];
			menu.GetItem(item, key, sizeof(key));
			g_iEventsFirst[client] = menu.Selection;
			if (StrEqual(key, EVENTS_RETRY))
			{
				Events_FetchList(client);
				return 0;
			}
			if (StrEqual(key, EVENTS_CALENDAR))
			{
				FakeClientCommand(client, "sm_calendar");
				return 0;
			}
			Events_Open(client, key, false);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				if (g_bEventsFromToday[client])
				{
					Today_Show(client);
				}
				else
				{
					Command_Events(client, 0);
				}
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

static void Events_ShowDetail(int client, const char[] key)
{
	int index = -1;
	for (int i = 0; i < sizeof(g_sEventDetailKeys); i++)
	{
		if (StrEqual(g_sEventDetailKeys[i], key))
		{
			index = i;
			break;
		}
	}
	if (index == -1)
	{
		return;
	}
	Menu menu = new Menu(Menu_EventDetail, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "Events -> %s\n \n", key);
	char text[512];
	char when[256];
	strcopy(when, sizeof(when), g_sEventDetailWhen[index]);
	if (StrEqual(key, "Lunar New Year"))
	{
		Season_Dates(Season_Lunar, when, sizeof(when));
	}
	Format(text, sizeof(text), "When: %s", when);
	menu.AddItem("", text);
	Format(text, sizeof(text), "Type: %s", g_sEventDetailType[index]);
	menu.AddItem("", text);
	Format(text, sizeof(text), "%s", g_sEventDetailDescription[index]);
	menu.AddItem("", text);
	menu.AddItem("", g_sEventDetailChanges[index]);
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_EventDetail(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			Events_ShowDetail(client, g_sDetail[client]);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Events_Leave(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}
