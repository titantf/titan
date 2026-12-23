// titan-server: `!news` (legacy titan/news.sp). Active website news from
// `GET /news` (v1 alias; cached 5 min in titan-api so it opens while degraded).
// Website text is sanitised (TitanAPI_SanitizeRemoteText). A link that is an
// `sm_` command runs only when it is a bare allow-listed command name (no
// arguments, no separators), never arbitrary console input; http(s) links open
// in the MOTD. The list shows headlines and age only (#145); an item without a
// link prints its body in chat when picked.

#define NEWS_CACHE_SECONDS 300
/** Item info prefix of a news post without a link: the body follows. */
#define NEWS_BODY_PREFIX "body:"
#define NEWS_BODY_PREFIX_LEN 5
/** Served locally while this young (titan-api freshSeconds): no round trip. */
#define NEWS_FRESH_SECONDS 120

void News_Init()
{
	RegConsoleCmd("sm_new", Command_News, "Show the latest news.");
	RegConsoleCmd("sm_news", Command_News, "Show the latest news.");
	RegConsoleCmd("sm_newspaper", Command_News, "Show the latest news.");
	RegConsoleCmd("sm_change", Command_News, "Show the latest news.");
}

public Action Command_News(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (!g_bApi)
	{
		Titan_PrintToChat(client, "There is no news right now.");
		return Plugin_Handled;
	}
	Titan_ShowLoading(client);
	TitanAPI_Get("/news", null, News_OnLoaded, GetClientUserId(client), NEWS_CACHE_SECONDS, 0, NEWS_FRESH_SECONDS);
	return Plugin_Handled;
}

/** True for a bare `sm_<name>` command (the only console input news may trigger). */
static bool News_IsAllowedCommand(const char[] link)
{
	if (strncmp(link, "sm_", 3) != 0)
	{
		return false;
	}
	int len = strlen(link);
	if (len > 48)
	{
		return false;
	}
	for (int i = 3; i < len; i++)
	{
		int c = link[i];
		if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_'))
		{
			return false;
		}
	}
	return true;
}

public void News_OnLoaded(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	JSONArray items = null;
	if (httpStatus == 200 && body != null)
	{
		items = view_as<JSONArray>(view_as<JSONObject>(body).Get("items"));
	}
	if (items == null || items.Length == 0)
	{
		delete items;
		FakeClientCommand(client, "sm_help");
		Titan_PrintToChat(client, "There is no news right now.");
		return;
	}
	Menu menu = new Menu(News_MenuHandler, MENU_ACTIONS_DEFAULT);
	Titan_MenuTitle(menu, "News\n \n");
	char title[256], text[256], link[256], when[64], iso[40], label[336], info[264];
	int now = g_bApi ? TitanAPI_Now() : GetTime();
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		if (item == null)
		{
			continue;
		}
		title[0] = text[0] = link[0] = iso[0] = '\0';
		item.GetString("title", title, sizeof(title));
		item.GetString("body", text, sizeof(text));
		item.GetString("link", link, sizeof(link));
		item.GetString("startsAt", iso, sizeof(iso));
		delete item;
		TitanAPI_SanitizeRemoteText(title, sizeof(title));
		TitanAPI_SanitizeRemoteText(text, sizeof(text));
		int then = Util_ParseIsoTime(iso);
		if (then > 0)
		{
			Titan_TimeAgo(then, now, when, sizeof(when));
		}
		else
		{
			strcopy(when, sizeof(when), "recently");
		}
		FormatEx(label, sizeof(label), "%s (%s)", title, when);
		if (link[0] == '\0' && text[0] != '\0')
		{
			FormatEx(info, sizeof(info), "%s%s", NEWS_BODY_PREFIX, text);
		}
		else
		{
			strcopy(info, sizeof(info), link);
		}
		menu.AddItem(info, label);
	}
	delete items;
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int News_MenuHandler(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char link[264], title[256];
			menu.GetItem(item, link, sizeof(link), _, title, sizeof(title));
			if (strncmp(link, NEWS_BODY_PREFIX, NEWS_BODY_PREFIX_LEN) == 0)
			{
				Titan_PrintToChat(client, "%s", title);
				Titan_PrintPlain(client, "%s", link[NEWS_BODY_PREFIX_LEN]);
				Command_News(client, 0);
			}
			else if (News_IsAllowedCommand(link))
			{
				FakeClientCommand(client, "%s", link);
				Titan_PrintPlain(client, "\x0799CCFFType !news to open the list of recent news again.");
			}
			else if (strncmp(link, "https://", 8) == 0 || strncmp(link, "http://", 7) == 0)
			{
				Titan_ShowSite(client, "News", link);
				Command_News(client, 0);
			}
			else
			{
				Command_News(client, 0);
			}
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				FakeClientCommand(client, "sm_today");
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}
