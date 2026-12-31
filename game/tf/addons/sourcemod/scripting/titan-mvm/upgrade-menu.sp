// titan-mvm: the upgrade menu of custom upgrade stations (titantf/titan#787).
//   sm_upgrades   players: every upgrade of the station's current list, by item, bought from a menu
//
// Machine Attacks switches the station to long lists (scripts/ma_pu, SetCustomUpgradesFile) that TF2's stock station
// panel does not lay out well; the Premium Upgrades HUD does, but a player has to install it. The menu is the
// fallback that needs nothing on the player's side. It reads the list the station uses right now (the game rules'
// m_pszCustomUpgradesFile, or the path of the last upgrades_file_changed) and buys through TF2's own upgrade command
// (FakeClientCommandKeyValues "MVM_Upgrade", inside a MvM_UpgradesBegin/Done session, as the station panel does). TF2
// keeps every rule: the price, the cap, which item takes which upgrade, standing in the station, refunds and
// checkpoints. A purchase TF2 turns down leaves the cash; the menu then greys that upgrade out for the item.
//
// The upgrade index TF2 takes is the entry's place in its list: ItemUpgrades first, then
// PlayerUpgrades (CMannVsMachineUpgradeManager). Where each player has their own list (upgrade-lists.sp, #1675)
// the menu shows that player's lists together, and the index is the place in the combined list. Players with a
// custom list or the extended upgrades (upgrade-extended.sp, #1640) get a one-line hint the first time they step into a station on the map.

#include "autoupgrade-names.sp"

#define UPGRADE_MENU_ATTR_LEN 64
#define UPGRADE_GROUP_ITEM 0
#define UPGRADE_GROUP_PLAYER 1
#define UPGRADE_GROUP_CANTEEN 2
#define UPGRADE_SLOT_PLAYER -1
#define UPGRADE_SLOT_CANTEEN 9

#include "upgrade-menu-list.sp"

static bool s_bUpgradeMenuReady;
static char s_sUpgradesPath[PLATFORM_MAX_PATH];
static char s_sUpgradesEvent[PLATFORM_MAX_PATH];
static int s_iMenuSlot[MAXPLAYERS + 1];
static int s_iMenuUser[MAXPLAYERS + 1];
static bool s_bHinted[MAXPLAYERS + 1];
static StringMap s_hRefused[MAXPLAYERS + 1];

/** From UpgradeFiles_OnMapStart: registers once, and forgets the last map's list and hints. */
void UpgradeMenu_OnMapStart()
{
	if (!s_bUpgradeMenuReady)
	{
		s_bUpgradeMenuReady = true;
		g_hUpgrades = new ArrayList(sizeof(UpgradeEntry));
		RegConsoleCmd("sm_upgrades", Command_Upgrades, "Buy MvM upgrades from a menu while you stand in an upgrade station (custom upgrade lists, such as Machine Attacks)");
		HookEventEx("upgrades_file_changed", UpgradeMenu_OnFileChanged);
		HookEntityOutput("func_upgradestation", "OnStartTouch", UpgradeMenu_OnStationTouch);
	}
	s_sUpgradesPath[0] = '\0';
	s_sUpgradesEvent[0] = '\0';
	g_hUpgrades.Clear();
	g_iUpgradesGen++;
	for (int client = 1; client <= MaxClients; client++)
	{
		s_bHinted[client] = false;
	}
}

void UpgradeMenu_OnFileChanged(Event event, const char[] name, bool dontBroadcast)
{
	event.GetString("path", s_sUpgradesEvent, sizeof(s_sUpgradesEvent));
}

void UpgradeMenu_OnStationTouch(const char[] output, int caller, int activator, float delay)
{
	if (activator < 1 || activator > MaxClients || !IsClientInGame(activator) || IsFakeClient(activator))
	{
		return;
	}
	UpgradeMenu_Own(activator);
	if (s_bHinted[activator] || !UpgradeMenu_Refresh())
	{
		return;
	}
	s_bHinted[activator] = true;
	Titan_PrintToChat(activator, "Upgrades missing from the station panel? Close it and type !upgrades for the full list.");
}

public Action Command_Upgrades(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "[titan-mvm] Players open the upgrade menu in game.");
		return Plugin_Handled;
	}
	if (!GameRules_GetProp("m_bPlayingMannVsMachine"))
	{
		Titan_PrintToChat(client, "Upgrade stations are on Mann vs. Machine maps only.");
		return Plugin_Handled;
	}
	if (!UpgradeMenu_Refresh())
	{
		Titan_PrintToChat(client, "This station uses TF2's standard upgrades, and its panel shows all of them.%s", Buffs_On() ? " Cash to spare? Type !buffs." : "");
		return Plugin_Handled;
	}
	UpgradeMenu_Own(client);
#if defined TITAN_BOTS_BUY
	if (IsFakeClient(client))
	{
		UpgradeMenu_BuyShown(client);
		return Plugin_Handled;
	}
#endif
	// A refund, a lost wave or a used canteen makes room again: every new menu asks the station anew.
	delete s_hRefused[client];
	UpgradeMenu_ShowSlots(client);
	return Plugin_Handled;
}

/** Resets a client's menu state when the slot changed hands. */
static void UpgradeMenu_Own(int client)
{
	int user = GetClientUserId(client);
	if (s_iMenuUser[client] == user)
	{
		return;
	}
	s_iMenuUser[client] = user;
	s_bHinted[client] = false;
	delete s_hRefused[client];
}

/** The list the station uses now, loaded when it changed. False on a stock station. */
bool UpgradeMenu_Refresh()
{
	char path[PLATFORM_MAX_PATH];
	if (UpLists_Ready())
	{
		FormatEx(path, sizeof(path), "the lists together (%d)", UpLists_Gen());
		if (!StrEqual(path, s_sUpgradesPath))
		{
			strcopy(s_sUpgradesPath, sizeof(s_sUpgradesPath), path);
			UpgradeMenu_ReadPool();
		}
		return g_hUpgrades.Length > 0;
	}
	if (FindSendPropInfo("CTFGameRulesProxy", "m_pszCustomUpgradesFile") != -1)
	{
		GameRules_GetPropString("m_pszCustomUpgradesFile", path, sizeof(path));
	}
	if (path[0] == '\0')
	{
		strcopy(path, sizeof(path), s_sUpgradesEvent);
	}
	if (path[0] == '\0')
	{
		return false;
	}
	if (StrEqual(path, s_sUpgradesPath))
	{
		return g_hUpgrades.Length > 0;
	}
	strcopy(s_sUpgradesPath, sizeof(s_sUpgradesPath), path);
	g_hUpgrades.Clear();
	g_iUpgradesGen++;
	KeyValues kv = new KeyValues("upgrades");
	if (kv.ImportFromFile(path))
	{
		UpgradeMenu_ParseBlock(kv, "ItemUpgrades", UPGRADE_GROUP_ITEM);
		UpgradeMenu_ParseBlock(kv, "PlayerUpgrades", UPGRADE_GROUP_PLAYER);
	}
	delete kv;
	LogMessage("titan-mvm: upgrade menu loaded %d upgrades from %s", g_hUpgrades.Length, path);
	return g_hUpgrades.Length > 0;
}

static int UpgradeMenu_Slots(int client, int[] slots)
{
	int count = 0;
	TFClassType class = TF2_GetPlayerClass(client);
	if (class != TFClass_Spy)
	{
		slots[count++] = 0;
	}
	slots[count++] = 1;
	slots[count++] = 2;
	if (class == TFClass_Engineer)
	{
		slots[count++] = 5;
	}
	else if (class == TFClass_Spy)
	{
		slots[count++] = 4;
		slots[count++] = 6;
	}
	if (UpgradeMenu_HasCanteen(client))
	{
		slots[count++] = UPGRADE_SLOT_CANTEEN;
	}
	slots[count++] = UPGRADE_SLOT_PLAYER;
	return count;
}

static void UpgradeMenu_SlotName(int client, int slot, char[] name, int size)
{
	TFClassType class = TF2_GetPlayerClass(client);
	switch (slot)
	{
		case 0: strcopy(name, size, "Primary weapon");
		case 1: strcopy(name, size, class == TFClass_Spy ? "Revolver" : "Secondary weapon");
		case 2: strcopy(name, size, "Melee weapon");
		case 4: strcopy(name, size, "Sapper");
		case 5: strcopy(name, size, "Buildings (PDA)");
		case 6: strcopy(name, size, "Cloak watch");
		case UPGRADE_SLOT_CANTEEN: strcopy(name, size, "Canteen");
		default: strcopy(name, size, "Yourself (player upgrades)");
	}
}

static int UpgradeMenu_GroupOf(int slot)
{
	if (slot == UPGRADE_SLOT_PLAYER)
	{
		return UPGRADE_GROUP_PLAYER;
	}
	return slot == UPGRADE_SLOT_CANTEEN ? UPGRADE_GROUP_CANTEEN : UPGRADE_GROUP_ITEM;
}

static bool UpgradeMenu_HasCanteen(int client)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_powerup_bottle")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client)
		{
			return true;
		}
	}
	return false;
}

static int UpgradeMenu_Cash(int client)
{
	return GetEntProp(client, Prop_Send, "m_nCurrency");
}

static void UpgradeMenu_ShowSlots(int client)
{
	Menu menu = new Menu(UpgradeMenu_OnSlot);
	Titan_MenuTitle(menu, "Upgrades ($%d)\nStand in a station to buy", UpgradeMenu_Cash(client));
	int slots[8];
	int count = UpgradeMenu_Slots(client, slots);
	char info[8], name[64];
	for (int i = 0; i < count; i++)
	{
		IntToString(slots[i], info, sizeof(info));
		UpgradeMenu_SlotName(client, slots[i], name, sizeof(name));
		menu.AddItem(info, name);
	}
	Buffs_AddItem(menu);
	menu.Display(client, MENU_TIME_FOREVER);
}

int UpgradeMenu_OnSlot(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		if (Buffs_Chosen(client, info))
		{
			return 0;
		}
		s_iMenuSlot[client] = StringToInt(info);
		UpgradeMenu_ShowUpgrades(client, 0);
	}
	return 0;
}

static void UpgradeMenu_ShowUpgrades(int client, int first)
{
	if (!UpgradeMenu_Refresh())
	{
		Titan_PrintToChat(client, "The station is back to TF2's standard upgrades.");
		return;
	}
	int slot = s_iMenuSlot[client];
	int group = UpgradeMenu_GroupOf(slot);
	char name[64], info[UPGRADE_MENU_ATTR_LEN + 24], text[192], step[24], rest[48];
	UpgradeMenu_SlotName(client, slot, name, sizeof(name));
	Menu menu = new Menu(UpgradeMenu_OnUpgrade);
	Titan_MenuTitle(menu, "%s ($%d)", name, UpgradeMenu_Cash(client));
	menu.ExitBackButton = true;
	int view = UpLists_MenuView(client);
	char carried[1024];
	UpExt_Carried(client, carried, sizeof(carried));
	UpgradeEntry entry;
	for (int i = 0; i < g_hUpgrades.Length; i++)
	{
		g_hUpgrades.GetArray(i, entry);
		if (entry.group != group || !(entry.lists & view) || !UpExt_Fits(client, i, slot, carried))
		{
			continue;
		}
		FormatEx(info, sizeof(info), "%d:%d:%s", g_iUpgradesGen, i, entry.attr);
		UpgradeMenu_FormatStep(entry.increment, step, sizeof(step));
		AutoName_Of(entry.attr, name, sizeof(name));
		name[0] = CharToUpper(name[0]);
		bool refused = UpgradeMenu_IsRefused(client, slot, i);
		// A greyed one says so in place of its price: with both it ran off the screen (#2853).
		FormatEx(rest, sizeof(rest), refused ? "%s - can't buy" : "%s ($%d)", step, UpgradeMenu_Price(client, entry, slot));
		MenuRow_Text(name, rest, text, sizeof(text));
		menu.AddItem(info, text, refused ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	if (menu.ItemCount == 0)
	{
		delete menu;
		Titan_PrintToChat(client, "This station has no upgrades for that.");
		UpgradeMenu_ShowSlots(client);
		return;
	}
	Titan_FitMenu(menu, "upgrades menu");
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

int UpgradeMenu_OnUpgrade(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		UpgradeMenu_ShowSlots(client);
	}
	else if (action == MenuAction_Select)
	{
		char info[UPGRADE_MENU_ATTR_LEN + 24];
		menu.GetItem(item, info, sizeof(info));
		int first = GetMenuSelectionPosition();
		UpgradeMenu_Choose(client, info);
		UpgradeMenu_ShowUpgrades(client, first);
	}
	return 0;
}

/** Info is "gen:index:attribute"; a list that changed since is searched by attribute. */
static void UpgradeMenu_Choose(int client, const char[] info)
{
	char parts[3][UPGRADE_MENU_ATTR_LEN];
	if (ExplodeString(info, ":", parts, sizeof(parts), sizeof(parts[]), true) != 3 || !UpgradeMenu_Refresh())
	{
		return;
	}
	int index = StringToInt(parts[1]);
	int group = UpgradeMenu_GroupOf(s_iMenuSlot[client]);
	int view = UpLists_MenuView(client);
	UpgradeEntry entry;
	if (StringToInt(parts[0]) == g_iUpgradesGen)
	{
		g_hUpgrades.GetArray(index, entry);
		if (!(entry.lists & view))
		{
			// The menu was open while they took another list or class.
			Titan_PrintToChat(client, "Your upgrade list changed and no longer has that upgrade.");
			return;
		}
	}
	else
	{
		index = -1;
		for (int i = 0; i < g_hUpgrades.Length && index == -1; i++)
		{
			g_hUpgrades.GetArray(i, entry);
			if (entry.group == group && entry.lists & view && StrEqual(entry.attr, parts[2]))
			{
				index = i;
			}
		}
		if (index == -1)
		{
			Titan_PrintToChat(client, "The station's list changed and no longer has that upgrade.");
			return;
		}
	}
	UpgradeMenu_Buy(client, index);
}

static void UpgradeMenu_Buy(int client, int index)
{
	WaveAfk_Touch(client);
	UpgradeEntry entry;
	g_hUpgrades.GetArray(index, entry);
	int slot = s_iMenuSlot[client];
	if (!IsPlayerAlive(client) || GetClientTeam(client) != Mvm_HumanTeam() || !GetEntProp(client, Prop_Send, "m_bInUpgradeZone")) // the test's bots buy too
	{
		Titan_PrintToChat(client, "Stand in an upgrade station to buy.");
		return;
	}
	int cash = UpgradeMenu_Cash(client), cost = UpgradeMenu_Price(client, entry, slot);
	if (cash < cost)
	{
		Titan_PrintToChat(client, "That costs $%d and you have $%d.", cost, cash);
		return;
	}
	if (!UpExt_FitsNow(client, index, slot))
	{
		Titan_PrintToChat(client, "That upgrade does nothing on this item.");
		return; // the menu was open while they changed their loadout
	}
	if (Disposable_Refuses(client, entry.attr))
	{
		UpgradeMenu_SetRefused(client, slot, index);
		return;
	}
	UpLists_OwnCommand(true);
	KeyValues kv = new KeyValues("MvM_UpgradesBegin");
	FakeClientCommandKeyValues(client, kv);
	delete kv;
	kv = new KeyValues("MVM_Upgrade");
	kv.JumpToKey("upgrade", true);
	kv.SetNum("itemslot", slot);
	kv.SetNum("upgrade", index);
	kv.SetNum("count", 1);
	kv.Rewind();
	FakeClientCommandKeyValues(client, kv);
	delete kv;
	kv = new KeyValues("MvM_UpgradesDone");
	kv.SetNum("num_upgrades", 0);
	FakeClientCommandKeyValues(client, kv);
	delete kv;
	UpLists_OwnCommand(false);
	int spent = cash - UpgradeMenu_Cash(client);
	if (spent <= 0 && cost > 0)
	{
		UpgradeMenu_SetRefused(client, slot, index);
		Titan_PrintToChat(client, "The station turned that down: it does not fit this item, or it is maxed.");
		return;
	}
	char name[AUTO_NAME_LEN];
	AutoName_Of(entry.attr, name, sizeof(name));
	Titan_PrintToChat(client, "Bought %s for $%d ($%d left).", name, spent, cash - spent);
}

#if defined TITAN_BOTS_BUY
/** Test server only (game/tests/upgrade-lists.sh): a bot has no menu, so it buys one of everything the menu shows. */
static void UpgradeMenu_BuyShown(int client)
{
	int slots[8];
	int count = UpgradeMenu_Slots(client, slots);
	int view = UpLists_MenuView(client);
	char carried[1024];
	UpExt_Carried(client, carried, sizeof(carried));
	UpgradeEntry entry;
	for (int s = 0; s < count; s++)
	{
		s_iMenuSlot[client] = slots[s];
		for (int i = 0; i < g_hUpgrades.Length; i++)
		{
			g_hUpgrades.GetArray(i, entry);
			if (entry.group == UpgradeMenu_GroupOf(slots[s]) && entry.lists & view && UpExt_Fits(client, i, slots[s], carried))
			{
				SetEntProp(client, Prop_Send, "m_nCurrency", 30000);
				UpgradeMenu_Buy(client, i);
				Upgrade_LogBought(client, i, entry.attr, slots[s], 30000 - UpgradeMenu_Cash(client), entry.cost);
			}
		}
	}
}
#endif

/** Per list, class, item slot, the weapon in it, and upgrade. */
static void UpgradeMenu_RefusedKey(int client, int slot, int index, char[] key, int size)
{
	int item = -1;
	if (slot >= 0 && slot <= 2)
	{
		int weapon = AutoUpgrade_WeaponIn(client, slot);
		if (weapon != -1)
		{
			item = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
		}
	}
	FormatEx(key, size, "%d:%d:%d:%d:%d", g_iUpgradesGen, view_as<int>(TF2_GetPlayerClass(client)), slot, item, index);
}

static bool UpgradeMenu_IsRefused(int client, int slot, int index)
{
	if (s_hRefused[client] == null)
	{
		return false;
	}
	char key[32];
	UpgradeMenu_RefusedKey(client, slot, index, key, sizeof(key));
	return s_hRefused[client].ContainsKey(key);
}

static void UpgradeMenu_SetRefused(int client, int slot, int index)
{
	if (s_hRefused[client] == null)
	{
		s_hRefused[client] = new StringMap();
	}
	char key[32];
	UpgradeMenu_RefusedKey(client, slot, index, key, sizeof(key));
	s_hRefused[client].SetValue(key, true);
}
