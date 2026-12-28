// titan-items: in-game trade requests (legacy titan/item/trade.sp). A player
// picks someone on the server; if they accept, the requester can start a live
// Steam trade, or get the partner's website and Steam trade-offer links. The
// links come from `items.tradeLink` (official servers only, both players must
// be present); the website secret is created server-side and the links are
// shown to the requester only.

#define TRADE_REQUEST_TIMEOUT 30
#define SOUND_TRADE_ALERT "ui/notification_alert.wav"

enum TradeLinkMode
{
	TradeLink_Titan = 0,
	TradeLink_Steam,
	TradeLink_Show
}

Handle g_hTradeTimer[MAXPLAYERS + 1];

void Trade_Init()
{
	static const char commands[][] = { "sm_to", "sm_trader", "sm_trading", "sm_tradeoffer", "sm_tradeoffers" };
	for (int i = 0; i < sizeof(commands); i++)
	{
		RegConsoleCmd(commands[i], Command_TradeRequest, "Send a trade request to a player on this server: sm_to [player]");
	}
}

void Trade_OnMapStart()
{
	PrecacheSound(SOUND_TRADE_ALERT, true);
}

void Trade_OnClientDisconnect(int client)
{
	delete g_hTradeTimer[client];
}

public Action Command_TradeRequest(int client, int args)
{
	if (Items_IsHuman(client))
	{
		float startedAt = GetEngineTime();
		char name[TITAN_SEARCH_LEN];
		bool typed = Items_TypedText(args, name, sizeof(name));
		if (typed && StrEqual(name, "from:sm_offers"))
		{
			Trade_Menu(client); // Back from Trade Offers: Back to the store stays (#4253)
			return Plugin_Handled;
		}
		g_Menu[client].storeTrade = false;
		if (typed)
		{
			Trade_Find(client, name);
		}
		else
		{
			Trade_Menu(client); // players on the server: nothing waits
		}
		TitanPerf_Log("trade", "cache", startedAt);
	}
	return Plugin_Handled;
}

/** `!to bob`: one player with that name gets the request, several are listed. */
static void Trade_Find(int client, const char[] typed)
{
	ArrayList found = new ArrayList();
	char name[MAX_NAME_LENGTH];
	int word = 0; // names with a word that starts like the text stand first
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i == client || !Items_IsHuman(i))
		{
			continue;
		}
		GetClientName(i, name, sizeof(name));
		int fit = TitanSearch_Fit(name, typed);
		if (fit == TitanFit_Word && word < found.Length)
		{
			found.ShiftUp(word);
			found.Set(word++, i);
		}
		else if (fit != TitanFit_None)
		{
			found.Push(i);
			word += fit == TitanFit_Word ? 1 : 0;
		}
	}
	if (found.Length == 1)
	{
		Trade_Send(client, found.Get(0));
	}
	else if (found.Length > 1)
	{
		Menu menu = new Menu(Trade_MenuHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
		Titan_MenuTitle(menu, "Trade -> \"%s\"\n \n", typed);
		for (int i = 0; i < found.Length; i++)
		{
			Trade_AddPlayer(menu, found.Get(i));
		}
		menu.ExitBackButton = true;
		menu.Display(client, MENU_TIME_FOREVER);
	}
	else
	{
		PrintToChat(client, "%s No player on this server is called \"%s\".", CHAT_TAG, typed);
		Trade_Menu(client);
	}
	delete found;
}

static void Trade_AddPlayer(Menu menu, int player)
{
	char id[16], name[MAX_NAME_LENGTH], shown[MAX_NAME_LENGTH];
	IntToString(GetClientUserId(player), id, sizeof(id));
	GetClientName(player, name, sizeof(name));
	TitanMenu_Fit(shown, sizeof(shown), name);
	menu.AddItem(id, shown);
}

void Trade_Menu(int client)
{
	Menu menu = new Menu(Trade_MenuHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "Trade\n \n");
	menu.AddItem("#offers", "Trade Offers");
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != client && Items_IsHuman(i))
		{
			Trade_AddPlayer(menu, i);
		}
	}
	if (menu.ItemCount == 1)
	{
		menu.AddItem("", "There is no one on the server.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = g_Menu[client].storeTrade;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Trade_MenuHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Items_IsHuman(client))
	{
		if (g_Menu[client].storeTrade)
		{
			Store_Menu(client);
		}
		else
		{
			Trade_Menu(client); // from the names a search found to all players
		}
		return 0;
	}
	if (action != MenuAction_Select || !Items_IsHuman(client))
	{
		return 0;
	}
	char info[16];
	menu.GetItem(item, info, sizeof(info));
	if (StrEqual(info, "#offers"))
	{
		if (CommandExists("sm_offers"))
		{
			FakeClientCommand(client, "sm_offers from:sm_to"); // titan-players lists them (#1935)
		}
		else
		{
			Items_OpenWeb(client, "Trading", "/trading");
		}
		return 0;
	}
	int partner = GetClientOfUserId(StringToInt(info));
	if (!Items_IsHuman(partner))
	{
		PrintToChat(client, "%s The trade partner has left the server and is no longer valid.", CHAT_TAG);
		Trade_Menu(client);
		return 0;
	}
	Trade_Send(client, partner);
	return 0;
}

/** Asks `partner`, who is on the server, to trade with `client`. */
void Trade_Send(int client, int partner)
{
	delete g_hTradeTimer[client];
	g_hTradeTimer[client] = CreateTimer(float(TRADE_REQUEST_TIMEOUT), Timer_TradeExpire, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	Trade_Request(partner, client);
	char partnerName[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(partner, partnerName, sizeof(partnerName), C_GREEN2);
	Titan_PrintNamed(client, "%sA trade request was sent to %s%s.", C_GREEN2, partnerName, C_GREEN2);
}

/** The partner's yes/no prompt (legacy Client_TradeRequest). */
static void Trade_Request(int partner, int requester)
{
	Menu menu = new Menu(Trade_RequestHandler);
	char title[256];
	Format(title, sizeof(title), "%N has requested to trade with you! If you accept, your Steam and Titan trade offer links will be sent to them.", requester);
	Titan_WrapText(title, title, sizeof(title));
	Titan_MenuTitle(menu, "%s", title);
	char info[32];
	Format(info, sizeof(info), "yes,%d", GetClientUserId(requester));
	Titan_MenuOffWeapons(menu);
	menu.AddItem(info, "Yes");
	Format(info, sizeof(info), "no,%d", GetClientUserId(requester));
	menu.AddItem(info, "No");
	menu.ExitButton = false;
	menu.Display(partner, TRADE_REQUEST_TIMEOUT);
	PrintToChat(partner, "%sIf you accept the request, your trade offer link will be shared with them.", C_TITANGREY);
	EmitSoundToClient(partner, SOUND_TRADE_ALERT);
}

public int Trade_RequestHandler(Menu menu, MenuAction action, int partner, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select || !Items_IsHuman(partner))
	{
		return 0;
	}
	char info[32];
	menu.GetItem(item, info, sizeof(info));
	char parts[2][16];
	ExplodeString(info, ",", parts, sizeof(parts), sizeof(parts[]));
	int requester = GetClientOfUserId(StringToInt(parts[1]));
	if (!Items_IsHuman(requester))
	{
		PrintToChat(partner, "%sThe request is no longer valid.", C_TITANRED);
		return 0;
	}
	delete g_hTradeTimer[requester]; // answered, yes or no
	if (!StrEqual(parts[0], "yes"))
	{
		char requesterName[TITAN_CHAT_NAME_BYTES], partnerName[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(requester, requesterName, sizeof(requesterName), C_TITANRED);
		TitanChat_StyledName(partner, partnerName, sizeof(partnerName), C_TITANRED);
		Titan_PrintNamed(partner, "%sYou declined %s%s's trade request.", C_TITANRED, requesterName, C_TITANRED);
		Titan_PrintNamed(requester, "%s%s has declined your trade request.", partnerName, C_TITANRED);
		return 0;
	}
	PrintHintText(requester, "%N has accepted your trade request.", partner);
	char requesterName[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(requester, requesterName, sizeof(requesterName), C_GREEN2);
	Titan_PrintNamed(partner, "%sYou accepted %s%s's trade request. Your trade offer links have been shared with them.", C_GREEN2, requesterName, C_GREEN2);
	Trade_AcceptedAsk(requester, partner);
	EmitSoundToClient(requester, SOUND_TRADE_ALERT);
	return 0;
}

#define TRADE_KEY_CHOOSE 7

/** The user id of the player who accepted this one's request. */
static int s_iTradeAccepted[MAXPLAYERS + 1];

/** Opens by itself for the player who asked: 7 and 0, because 1 to 6 are weapon keys. */
static void Trade_AcceptedAsk(int requester, int partner)
{
	s_iTradeAccepted[requester] = GetClientUserId(partner);
	char title[192];
	Format(title, sizeof(title), "%N has accepted your trade request.", partner);
	Titan_WrapText(title, title, sizeof(title));
	Panel panel = new Panel();
	Titan_PanelTitle(panel, title);
	panel.DrawText(" ");
	panel.CurrentKey = TRADE_KEY_CHOOSE;
	panel.DrawItem("Choose how to trade");
	TitanMenu_PageEnd(panel, false, false);
	panel.Send(requester, Trade_AcceptedAskHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Trade_AcceptedAskHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || key != TRADE_KEY_CHOOSE || !Items_IsHuman(client))
	{
		return 0;
	}
	int partner = GetClientOfUserId(s_iTradeAccepted[client]);
	if (!Items_IsHuman(partner))
	{
		PrintToChat(client, "%s The trade partner has left the server and is no longer valid.", CHAT_TAG);
		return 0;
	}
	Trade_AcceptedMenu(client, partner);
	return 0;
}

static void Trade_AcceptedMenu(int requester, int partner)
{
	Menu menu = new Menu(Trade_AcceptedHandler);
	char title[192];
	Format(title, sizeof(title), "%N has accepted your trade request.", partner);
	Titan_WrapText(title, title, sizeof(title));
	Titan_MenuTitle(menu, "%s", title);
	int uid = GetClientUserId(partner);
	char info[32];
	Format(info, sizeof(info), "live,%d", uid);
	menu.AddItem(info, "Send a Live Trade");
	Format(info, sizeof(info), "titan,%d", uid);
	menu.AddItem(info, "Send a Trade Offer (Titan)");
	Format(info, sizeof(info), "steam,%d", uid);
	char hasSteam[4];
	if (g_bApi && TitanAPI_GetString(partner, "inventory.hasSteamTradeUrl", hasSteam, sizeof(hasSteam)) && StrEqual(hasSteam, "1"))
	{
		menu.AddItem(info, "Send a Trade Offer (Steam)");
	}
	else
	{
		menu.AddItem(info, "Trade Offer (Steam): not set", ITEMDRAW_DISABLED);
	}
	Format(info, sizeof(info), "show,%d", uid);
	menu.AddItem(info, "Show Links");
	menu.Display(requester, MENU_TIME_FOREVER);
}

public int Trade_AcceptedHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select || !Items_IsHuman(client))
	{
		return 0;
	}
	char info[32];
	menu.GetItem(item, info, sizeof(info));
	char parts[2][16];
	ExplodeString(info, ",", parts, sizeof(parts), sizeof(parts[]));
	int partner = GetClientOfUserId(StringToInt(parts[1]));
	if (!Items_IsHuman(partner))
	{
		PrintToChat(client, "%s The trade partner has left the server and is no longer valid.", CHAT_TAG);
		return 0;
	}
	if (StrEqual(parts[0], "live"))
	{
		Trade_LiveDialog(client, partner);
	}
	else if (StrEqual(parts[0], "titan"))
	{
		Trade_RequestLinks(client, partner, TradeLink_Titan);
	}
	else if (StrEqual(parts[0], "steam"))
	{
		Trade_RequestLinks(client, partner, TradeLink_Steam);
	}
	else
	{
		Trade_RequestLinks(client, partner, TradeLink_Show);
	}
	return 0;
}

/** Legacy "Send a Live Trade": an ESC dialog that runs cl_trade on the partner. */
static void Trade_LiveDialog(int client, int partner)
{
	KeyValues kv = new KeyValues("menu");
	kv.SetString("title", "Trade Menu, hit ESC");
	kv.SetNum("level", 1);
	kv.SetColor("color", 128, 255, 0, 255);
	kv.SetNum("time", 20);
	char buffer[192];
	Format(buffer, sizeof(buffer), "Trade Menu\nYou'll be trading with: \"%N\"", partner);
	kv.SetString("msg", buffer);
	kv.JumpToKey("1", true);
	kv.SetString("msg", "Press me to trade!");
	Format(buffer, sizeof(buffer), "cl_trade \"%N\"", partner);
	kv.SetString("command", buffer);
	CreateDialog(client, kv, DialogType_Menu);
	delete kv;
}

static void Trade_RequestLinks(int client, int partner, TradeLinkMode mode)
{
	char partnerId[24];
	if (!g_bApi || !TitanAPI_GetSteamId64(partner, partnerId, sizeof(partnerId)))
	{
		Items_Unavailable(client);
		return;
	}
	// The website secret is made server-side: the links stay one round trip away.
	g_Menu[client].tradeSince = GetEngineTime();
	JSONObject payload = new JSONObject();
	payload.SetString("partnerSteamId", partnerId);
	TitanAPI_EmitWithCallback(client, TITAN_EV_ITEMS_TRADE_LINK, payload, TITAN_EV_ITEMS_TRADE_LINK_FLAGS,
		Trade_OnLinks, (GetClientUserId(client) << 2) | view_as<int>(mode));
	delete payload;
	TitanAPI_FlushNow();
}

public void Trade_OnLinks(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	int client = GetClientOfUserId(data >> 2);
	if (!Items_IsHuman(client))
	{
		return;
	}
	if (g_Menu[client].tradeSince > 0.0)
	{
		TitanPerf_Log("trade", "api", g_Menu[client].tradeSince);
		g_Menu[client].tradeSince = 0.0;
	}
	TradeLinkMode mode = view_as<TradeLinkMode>(data & 3);
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null)
	{
		if (StrEqual(code, "FORBIDDEN_TYPE"))
		{
			PrintToChat(client, "%s Trade links are only available on official servers.", CHAT_TAG);
		}
		else if (StrEqual(code, "NOT_PRESENT"))
		{
			PrintToChat(client, "%s Your trade partner is no longer on this server.", CHAT_TAG);
		}
		else
		{
			Items_Unavailable(client);
		}
		return;
	}
	char titanUrl[256];
	char steamUrl[256];
	result.GetString("titanUrl", titanUrl, sizeof(titanUrl));
	result.GetString("steamUrl", steamUrl, sizeof(steamUrl));
	switch (mode)
	{
		case TradeLink_Titan:
		{
			Titan_ShowSite(client, "Trade", titanUrl);
			PrintToChat(client, "%s %s%s", CHAT_TAG, C_BLUE, titanUrl);
		}
		case TradeLink_Steam:
		{
			if (steamUrl[0] != '\0')
			{
				Titan_ShowMOTD(client, "Trade", steamUrl);
				PrintToChat(client, "%s %s%s", CHAT_TAG, C_BLUE, steamUrl);
			}
			else
			{
				PrintToChat(client, "%s Your partner does not have a Steam trade offer link set.", CHAT_TAG);
			}
		}
		default:
		{
			PrintToChat(client, "%s Titan: %s%s", CHAT_TAG, C_BLUE, titanUrl);
			if (steamUrl[0] != '\0')
			{
				PrintToChat(client, "%s Steam: %s%s", CHAT_TAG, C_BLUE, steamUrl);
			}
			else
			{
				PrintToChat(client, "%s Steam: Your partner did not provide us their url.", CHAT_TAG);
			}
		}
	}
}

public Action Timer_TradeExpire(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0)
	{
		g_hTradeTimer[client] = null;
		PrintToChat(client, "%s They did not respond to your trade request.", CHAT_TAG);
	}
	return Plugin_Stop;
}
