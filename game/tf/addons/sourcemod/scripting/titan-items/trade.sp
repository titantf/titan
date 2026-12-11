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
	static const char commands[][] = { "sm_to", "sm_trade", "sm_trader", "sm_trading", "sm_tradeoffer", "sm_tradeoffers" };
	for (int i = 0; i < sizeof(commands); i++)
	{
		RegConsoleCmd(commands[i], Command_Trade, "Send a trade request to a player on this server");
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

public Action Command_Trade(int client, int args)
{
	if (Items_IsHuman(client))
	{
		Trade_Menu(client);
	}
	return Plugin_Handled;
}

void Trade_Menu(int client)
{
	Menu menu = new Menu(Trade_MenuHandler);
	menu.SetTitle("Trade\n \n");
	menu.AddItem("#offers", "Trade Offers");
	char id[16];
	char name[MAX_NAME_LENGTH];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != client && Items_IsHuman(i))
		{
			IntToString(GetClientUserId(i), id, sizeof(id));
			GetClientName(i, name, sizeof(name));
			menu.AddItem(id, name);
		}
	}
	if (menu.ItemCount == 1)
	{
		menu.AddItem("", "There is no one on the server.", ITEMDRAW_DISABLED);
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Trade_MenuHandler(Menu menu, MenuAction action, int client, int item)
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
	char info[16];
	menu.GetItem(item, info, sizeof(info));
	if (StrEqual(info, "#offers"))
	{
		Items_OpenWeb(client, "Trading", "/trading");
		return 0;
	}
	int partner = GetClientOfUserId(StringToInt(info));
	if (!Items_IsHuman(partner))
	{
		PrintToChat(client, "%s The trade partner has left the server and is no longer valid.", CHAT_TAG);
		Trade_Menu(client);
		return 0;
	}
	delete g_hTradeTimer[client];
	g_hTradeTimer[client] = CreateTimer(float(TRADE_REQUEST_TIMEOUT), Timer_TradeExpire, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	Trade_Request(partner, client);
	PrintToChat(client, "%sA trade request was sent to %N.", C_GREEN2, partner);
	return 0;
}

/** The partner's yes/no prompt (legacy Client_TradeRequest). */
static void Trade_Request(int partner, int requester)
{
	Menu menu = new Menu(Trade_RequestHandler);
	menu.SetTitle("%N has requested to trade with you! If you accept,\nyour Steam and Titan trade offer links will be sent to them.", requester);
	char info[32];
	Format(info, sizeof(info), "yes,%d", GetClientUserId(requester));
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
	if (!StrEqual(parts[0], "yes"))
	{
		PrintToChat(partner, "%sYou declined %N's trade request.", C_TITANRED, requester);
		PrintToChat(requester, "%s%N has declined your trade request.", C_TITANRED, partner);
		return 0;
	}
	delete g_hTradeTimer[requester];
	PrintHintText(requester, "%N has accepted your trade request.", partner);
	PrintToChat(partner, "%sYou accepted %N's trade request. Your trade offer links have been shared with them.", C_GREEN2, requester);
	Trade_AcceptedMenu(requester, partner);
	EmitSoundToClient(requester, SOUND_TRADE_ALERT);
	return 0;
}

static void Trade_AcceptedMenu(int requester, int partner)
{
	Menu menu = new Menu(Trade_AcceptedHandler);
	menu.SetTitle("%N has accepted your trade request.", partner);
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
		menu.AddItem(info, "not set - Send a Trade Offer (Steam)", ITEMDRAW_DISABLED);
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
			Titan_ShowMOTD(client, "Trade", titanUrl);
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
