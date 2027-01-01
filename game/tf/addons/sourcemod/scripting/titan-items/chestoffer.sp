// titan-items: "Open your chest now?" (#141). titan-supply asks after a supply
// chest or supply drop fragment (or a found chest) arrives, through
// TitanItems_OfferChest. The level-up panel of titan-economy has "Open it now"
// itself: TitanItems_OpenOfferedChest is that Yes, no second question (#2029). Yes opens
// that chest or fragment at once and shows what was inside (chestopen.sp,
// #2028); No closes. After a No (or a prompt left to close) the same item is not
// offered again for a minute, so the fragments of one supply drop ask once.
// The question and the opening use one check (include/titan/chests.inc, #1670):
// where the chest can't be opened, nothing is asked. A chest opened after Yes
// on a level-up's question leaves one `[chest-offer]` server log line.

/** Seconds the prompt stays up before it closes by itself. */
#define CHEST_OFFER_SECONDS 20
/** Seconds the same item is not offered again after the prompt closed without Yes. */
#define CHEST_OFFER_QUIET 60.0
/** Seconds after Yes on a level-up's question in which an opened chest counts as opened from it. */
#define CHEST_OFFER_OPEN_SECONDS 300.0

static bool g_bChestOfferShown[MAXPLAYERS + 1];
static char g_sChestOfferName[MAXPLAYERS + 1][ITEM_NAME_LEN];
static float g_flChestOfferClosedAt[MAXPLAYERS + 1];
static bool g_bChestOfferLevelUp[MAXPLAYERS + 1];
/** The last Yes on a level-up's question: when (0 = none, or its chest was opened) and for which chest. */
static float g_flLevelUpYesAt[MAXPLAYERS + 1];
static char g_sLevelUpYesName[MAXPLAYERS + 1][ITEM_NAME_LEN];
/** The chest that was sent to open after that Yes, until its result. */
static char g_sLevelUpUsedName[MAXPLAYERS + 1][ITEM_NAME_LEN];

public any Native_OfferChest(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char name[ITEM_NAME_LEN];
	GetNativeString(2, name, sizeof(name));
	bool levelUp = numParams >= 3 && view_as<bool>(GetNativeCell(3)); // older callers pass two
	ChestOffer_Show(client, name, levelUp);
	return 0;
}

public any Native_CanOfferChest(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char name[ITEM_NAME_LEN];
	GetNativeString(2, name, sizeof(name));
	return ChestOffer_CanOffer(client, name);
}

/** "Open it now" of the level-up panel, or after buying one in the shop: the same as Yes on the question. */
public any Native_OpenOfferedChest(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char name[ITEM_NAME_LEN];
	GetNativeString(2, name, sizeof(name));
	if (!ChestOffer_CanOffer(client, name))
	{
		return false;
	}
	strcopy(g_sChestOfferName[client], sizeof(g_sChestOfferName[]), name);
	g_bChestOfferLevelUp[client] = numParams < 3 || view_as<bool>(GetNativeCell(3));
	ChestOffer_Open(client);
	return true;
}

void ChestOffer_OnClientDisconnect(int client)
{
	g_flChestOfferClosedAt[client] = 0.0;
	g_flLevelUpYesAt[client] = 0.0;
	g_sLevelUpUsedName[client][0] = '\0';
}

/** Whether Yes would open this chest, by the check the opening uses (ChestOpen_Start). */
static bool ChestOffer_CanOffer(int client, const char[] name)
{
	return Items_IsHuman(client) && !IsFakeClient(client) && name[0] != '\0'
		&& TitanChest_CanOffer(client, ChestOpen_IsFragment(name));
}

/** Whether the server opens this new chest itself, by the player's setting (#2281): nothing to ask. */
static bool ChestOffer_OpensItself(int client, const char[] name)
{
	int on;
	return !ChestOpen_IsFragment(name) && g_bApi && TitanAPI_GetSetting(client, "autoOpenChests", on) && on != 0;
}

void ChestOffer_Show(int client, const char[] name, bool levelUp)
{
	if (!ChestOffer_CanOffer(client, name) || g_bChestOfferShown[client])
	{
		return;
	}
	if (ChestOffer_OpensItself(client, name))
	{
		return;
	}
	if (ChestOpen_CountsAnother(client, name))
	{
		return; // the result of the one that is opening has "Open another"
	}
	if (g_flChestOfferClosedAt[client] > 0.0 && GetEngineTime() - g_flChestOfferClosedAt[client] < CHEST_OFFER_QUIET
		&& StrEqual(g_sChestOfferName[client], name))
	{
		return;
	}
	g_flChestOfferClosedAt[client] = 0.0;
	strcopy(g_sChestOfferName[client], sizeof(g_sChestOfferName[]), name);
	g_bChestOfferLevelUp[client] = levelUp;
	Menu menu = new Menu(ChestOffer_Handler);
	Titan_MenuTitle(menu, "Open your %s now?\n \n" ... TITAN_WINNINGS_NOTE, name);
	Titan_MenuOffWeapons(menu);
	menu.AddItem("yes", "Yes, open it");
	menu.AddItem("no", "No");
	menu.ExitButton = false;
	if (menu.Display(client, CHEST_OFFER_SECONDS))
	{
		g_bChestOfferShown[client] = true;
	}
}

public int ChestOffer_Handler(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			g_bChestOfferShown[client] = false;
			char info[8];
			menu.GetItem(item, info, sizeof(info));
			if (StrEqual(info, "yes"))
			{
				ChestOffer_Open(client);
			}
			else
			{
				g_flChestOfferClosedAt[client] = GetEngineTime();
			}
		}
		case MenuAction_Cancel:
		{
			g_bChestOfferShown[client] = false;
			// A new player in the slot starts with no quiet period.
			g_flChestOfferClosedAt[client] = item == MenuCancel_Disconnected ? 0.0 : GetEngineTime();
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

/** Yes: open it, no list in between. */
static void ChestOffer_Open(int client)
{
	if (!Items_IsHuman(client))
	{
		return;
	}
	if (g_bChestOfferLevelUp[client])
	{
		// Before the check: the 18+ question may come first (ChestOpen_Resume).
		g_flLevelUpYesAt[client] = GetEngineTime();
		strcopy(g_sLevelUpYesName[client], sizeof(g_sLevelUpYesName[]), g_sChestOfferName[client]);
	}
	ChestOpen_ByName(client, g_sChestOfferName[client]);
}

/** A chest was sent to open (ChestOpen_Use). */
void ChestOffer_OnChestUsed(int client, const char[] name)
{
	g_sLevelUpUsedName[client][0] = '\0';
	if (g_flLevelUpYesAt[client] > 0.0 && GetEngineTime() - g_flLevelUpYesAt[client] < CHEST_OFFER_OPEN_SECONDS)
	{
		strcopy(g_sLevelUpUsedName[client], sizeof(g_sLevelUpUsedName[]), name);
	}
}

/** The result of that chest (Actions_OnUseResult): opened after a level-up's Yes, logged once per Yes. */
void ChestOffer_OnChestResult(int client, bool opened)
{
	if (opened && g_sLevelUpUsedName[client][0] != '\0')
	{
		LogMessage("[chest-offer] #%d opened a chest from the level-up question: offered %s, opened %s",
			GetClientUserId(client), g_sLevelUpYesName[client], g_sLevelUpUsedName[client]);
		g_flLevelUpYesAt[client] = 0.0;
	}
	g_sLevelUpUsedName[client][0] = '\0';
}
