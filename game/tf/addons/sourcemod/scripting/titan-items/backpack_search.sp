// titan-items: text typed after a backpack command (#1915): "!bp rocket",
// "!emotes dance", "!chests rare", "!titles boss". The search is the one of !si: it
// is part of the list's filter (invcache_filter.sp), so the cached pages, the
// refresh behind and the API read all serve it. One hit opens the item.

/** Bytes of a search in the backpack. */
#define BACKPACK_FIND_LEN 32

/** The text after a command, without quotes and outer spaces; false when there is none. */
bool Items_TypedText(int args, char[] text, int maxlen)
{
	text[0] = '\0';
	if (args < 1)
	{
		return false;
	}
	GetCmdArgString(text, maxlen);
	StripQuotes(text);
	TrimString(text);
	return text[0] != '\0';
}

/** A list opened by its own command: Back no longer goes to a loadout slot picked before. */
void Backpack_LeaveLoadout(int client)
{
	g_Menu[client].fromLoadout = false;
	g_Menu[client].titleList = false;
	g_Menu[client].region[0] = '\0';
}

/** The list of a command, or with text after the command only what fits it. */
void Backpack_OpenTyped(int client, int args, BackpackView view, const char[] type = "")
{
	char text[BACKPACK_FIND_LEN];
	if (!Items_TypedText(args, text, sizeof(text)))
	{
		Backpack_Open(client, view, type);
		return;
	}
	if (view == View_Type)
	{
		char filter[64];
		InvCache_JoinFilter(type, text, filter, sizeof(filter));
		Backpack_Open(client, view, filter, 1, true);
		return;
	}
	Backpack_Open(client, view == View_All ? View_Search : view, text, 1, true);
}

/** What is searched in the list the player is on, "" for a whole list; `whole` gets the filter without it. */
void Backpack_Find(int client, char[] find, int findLen, char[] whole, int wholeLen)
{
	switch (g_Menu[client].view)
	{
		case View_Type:
		{
			InvCache_SplitFilter(g_Menu[client].filter, whole, wholeLen, find, findLen);
		}
		case View_Search, View_Chests:
		{
			whole[0] = '\0';
			strcopy(find, findLen, g_Menu[client].filter);
		}
		default:
		{
			find[0] = '\0';
			strcopy(whole, wholeLen, g_Menu[client].filter);
		}
	}
}

/** Open the list a search was made in, without the search. */
void Backpack_OpenWhole(int client)
{
	char find[64], whole[64];
	Backpack_Find(client, find, sizeof(find), whole, sizeof(whole));
	Backpack_Open(client, g_Menu[client].view == View_Search ? View_All : g_Menu[client].view, whole);
}

/**
 * Settle a page that is not worth a list: the only hit of a search opens as an
 * item, a search without hits says so and shows the whole list, and a later
 * page that has emptied since shows the page before. False: draw the page.
 */
bool Backpack_Settle(int client, JSONObject obj)
{
	bool searching = g_Menu[client].searching;
	g_Menu[client].searching = false;
	JSONArray rows = view_as<JSONArray>(obj.Get("items"));
	int count = rows == null ? 0 : rows.Length;
	char id[ITEM_ID_LEN];
	if (searching && count == 1 && obj.GetInt("pages") <= 1)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(0));
		row.GetString("inventoryId", id, sizeof(id));
		delete row;
	}
	delete rows;
	if (id[0] != '\0')
	{
		Inspect_Open(client, id);
		return true;
	}
	if (count > 0)
	{
		return false;
	}
	if (g_Menu[client].page > 1)
	{
		char filter[64];
		strcopy(filter, sizeof(filter), g_Menu[client].filter);
		Backpack_Open(client, g_Menu[client].view, filter, g_Menu[client].page - 1);
		return true;
	}
	if (!searching)
	{
		return false;
	}
	char find[64], type[64], name[64];
	Backpack_Find(client, find, sizeof(find), type, sizeof(type));
	switch (g_Menu[client].view)
	{
		case View_Type:
		{
			Categories_Name(type, name, sizeof(name));
			PrintToChat(client, "%s None of your items of the type %s is called \"%s\". Here are all of them.", CHAT_TAG, name, find);
		}
		case View_Chests:
		{
			PrintToChat(client, "%s None of your chests is called \"%s\". Here are all of them.", CHAT_TAG, find);
		}
		default:
		{
			PrintToChat(client, "%s Nothing in your backpack is called \"%s\". Here is all of it.", CHAT_TAG, find);
		}
	}
	Backpack_OpenWhole(client);
	return true;
}
