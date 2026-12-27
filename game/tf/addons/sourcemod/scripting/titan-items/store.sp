// titan-items: the store hub menu (legacy titan/item/store.sp). Entries owned
// by other plugins are opened through their chat commands (so this plugin does
// not depend on them); when no plugin registered the command, the website page
// opens in the MOTD (most legacy entries were MOTD pages anyway).

/** "<id>|<label>|<command>|<web path>" in legacy order. */
static const char g_StoreEntries[][] =
{
	"shop|Shop|sm_shop|/shop",
	"backpack|Backpack||/inventory",
	"cart|Cart|sm_cart|/cart",
	"loadout|Loadout||/loadout",
	"chests|Chests||/inventory?category=Chest",
	"gifts|Gifts|sm_gifts|/gifts",
	"promotions|Promotions|sm_promotions|/promotions",
	"market|Marketplace|sm_market|/market",
	"outpost|Outpost|sm_outpost|/outpost",
	"collection|Collection Book|sm_collection|/collection",
	"lottery|Lottery|sm_lottery|/arcade/lottery",
	"trade|Trading||/trading",
	"cards|Trading Cards|sm_cards|/inventory/cards",
	"giveaways|Giveaways|sm_giveaways|/arcade/giveaways",
	"casino|Arcade|sm_casino|/arcade"
};

/** Hub entries behind the 18+ casino gate (include/titan/arcade.inc); chests have their own check (chests.inc). */
static bool Store_IsArcadeEntry(const char[] id)
{
	return StrEqual(id, "lottery") || StrEqual(id, "giveaways") || StrEqual(id, "casino");
}

void Store_Init()
{
	RegConsoleCmd("sm_store", Command_Store, "The store hub");
}

public Action Command_Store(int client, int args)
{
	if (Items_IsHuman(client))
	{
		float startedAt = GetEngineTime();
		Store_Menu(client); // wallet from the snapshot: nothing waits
		TitanPerf_Log("store", "cache", startedAt);
	}
	return Plugin_Handled;
}

void Store_Menu(int client)
{
	g_Menu[client].chestLook = false; // the chest list opens chests again
	Menu menu = new Menu(Store_MenuHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	// From the decimal text, not a cell, so a large balance cannot wrap (#816).
	char cents[24], balance[40];
	if (!g_bApi || !TitanAPI_GetString(client, "wallet.credits", cents, sizeof(cents)))
	{
		cents[0] = '\0';
	}
	Titan_FormatBalance(cents, balance, sizeof(balance));
	int len = strlen(balance);
	if (len >= 9) // "$1,000.00" and up: whole dollars
	{
		balance[len - 3] = '\0';
	}
	Titan_MenuTitle(menu, "Store\nWallet Balance: %s\n \n", balance);
	char parts[4][64];
	for (int i = 0; i < sizeof(g_StoreEntries); i++)
	{
		ExplodeString(g_StoreEntries[i], "|", parts, sizeof(parts), sizeof(parts[]));
		menu.AddItem(g_StoreEntries[i], parts[1]);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, g_Menu[client].storePosition, MENU_TIME_FOREVER);
}

public int Store_MenuHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (!Items_IsHuman(client))
	{
		return 0;
	}
	if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack || item == MenuCancel_Exit)
		{
			g_Menu[client].storePosition = 0;
		}
		if (item == MenuCancel_ExitBack && CommandExists("sm_today"))
		{
			FakeClientCommand(client, "sm_today");
		}
		return 0;
	}
	if (action != MenuAction_Select)
	{
		return 0;
	}
	g_Menu[client].storePosition = menu.Selection; // Back from an entry returns to this screen
	Backpack_LeaveLoadout(client);
	char entry[192];
	menu.GetItem(item, entry, sizeof(entry));
	char parts[4][64];
	ExplodeString(entry, "|", parts, sizeof(parts), sizeof(parts[]));
	if (Store_IsArcadeEntry(parts[0]) && !TitanArcade_CanPlay(client))
	{
		return 0;
	}
	if (StrEqual(parts[0], "backpack"))
	{
		Command_Inventory(client, 0);
	}
	else if (StrEqual(parts[0], "loadout"))
	{
		g_Menu[client].storeLoadout = true;
		Loadout_Find(client, "");
	}
	else if (StrEqual(parts[0], "chests"))
	{
		if (TitanChest_CanOpen(client))
		{
			Backpack_Open(client, View_Chests, "");
		}
	}
	else if (StrEqual(parts[0], "trade"))
	{
		g_Menu[client].storeTrade = true;
		Trade_Menu(client);
	}
	else if (parts[2][0] != '\0' && CommandExists(parts[2]))
	{
		FakeClientCommand(client, parts[2]);
	}
	else
	{
		Items_OpenWeb(client, parts[1], parts[3]);
	}
	return 0;
}
