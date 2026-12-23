// titan-items: shared state, colors and small helpers.

#define C_DEFAULT "\x01"
#define C_WHITE "\x07FFFFFF"
#define C_GREY "\x07CCCCCC"
#define C_TITANGREY "\x07C8CBC2"
#define C_BLUE "\x074BDEFF"
#define C_GREEN2 "\x0764E765"
#define C_RED "\x07FF4040"
#define C_TITANRED "\x07E76464"
#define CHAT_TAG "\x01\x07C8CBC2titan.tf |\x07FFFFFF"

#define ITEM_ID_LEN 32
#define ITEM_NAME_LEN 128
#define ITEM_FN_LEN 128
#define ITEM_TYPE_LEN 64
#define SLOT_KEY_LEN 24
#define INVENTORY_PAGE_SIZE "200"

/** Legacy REFRESHLOADOUT_COOLDOWN. */
#define REFRESH_LOADOUT_COOLDOWN 60.0
/** Connect roll without a session id yet (or after a failed emit): retries, 2 s apart. */
#define CONNECT_ROLL_RETRIES 30
#define CONNECT_ROLL_RETRY_SECONDS 2.0
#define LOADOUT_PRESETS 8
/** A store.use result later than this after the press is not matched to the press (titan-store refused it locally). */
#define USE_RESULT_SECONDS 30.0

/** Local edits of the cached backpack (InvCache_Edit); declared here, actions.sp uses them first. */
enum InvCacheEdit
{
	Edit_Favourite = 0,   // rows/details of one inventory id: favourite = flag
	Edit_Equipped,        // rows/details of one item ref: equipped = flag (details: slot)
	Edit_Consume,         // the row of one inventory id: one copy less
	Edit_UnequipAll       // every row/detail: not equipped (id ignored)
}

bool g_bApi;
bool g_bEffects;

ConVar g_cvWebUrl;
Handle g_hSuccessHud;
GlobalForward g_fwdItemUse;

/** Which backpack list the player last looked at (legacy g_sCustomFilterType). */
enum BackpackView
{
	View_All = 0,
	View_Type,
	View_Rarity,
	View_Search,
	View_Chests
}

/** The inventory row shown in the inspect panel (legacy g_sSelectedItem* globals). */
enum struct SelectedItem
{
	char inventoryId[ITEM_ID_LEN];
	char itemRef[ITEM_ID_LEN];
	char name[ITEM_NAME_LEN];
	char quality[32];
	char type[ITEM_TYPE_LEN];
	char itemFn[ITEM_FN_LEN];
	char description[1024]; // the longest (Legend Egg) is over 512 bytes; wrapped and paged in the panel
	char explanation[256];  // shared text of the item's type (server item-schema)
	char equippedSlot[SLOT_KEY_LEN];
	bool equippable;
	bool favourite;
	bool sellable;
	int sellPriceCents;
	int priceCents;
	int count;
	int level;  // rolled by the server at grant; 0 = no level
	/** Filled from GET .../inventory/:id; false while only the cached backpack row is known. */
	bool detailed;
}

/** Per-player menu state. */
enum struct MenuState
{
	BackpackView view;
	char filter[64];
	int page;
	int listPosition;
	int request;
	/** Opened from the loadout: the slot being filled ("" = none; legacy g_iEquipRegion). */
	char region[SLOT_KEY_LEN];
	bool fromLoadout;
	int loadoutPage;
	float lastRefresh;
	bool awaitLoadout;
	bool announceRefresh;
	char rolledSession[64];
	/** Connect-roll retries left while its timer runs (0 = no timer). */
	int rollRetries;
	/** A backpack list of this plugin is on screen (redrawn when its rows change behind). */
	bool listOpen;
	/** Hash of the rows on screen (Items_Hash), to redraw only on a change. */
	int listSig;
	/** The inspect panel is on screen (redrawn when the item's detail arrives behind). */
	bool inspectOpen;
	/** Page of the item's text shown in the inspect or sell panel (from 0; #1104). */
	int textPage;
	/** When the player pressed the button a server answer is awaited for (titan-perf timings). */
	float waitSince;
	/** The item the player last used (store.use, titan-store): one copy less in the cached pages. */
	char usedId[ITEM_ID_LEN];
	/** When it was used (0 = no use awaited); a chest's roll is timed until the result. */
	float useSince;
	bool useChest;
	/** When trade links were requested (0 = none awaited; titan-perf timing). */
	float tradeSince;
}

SelectedItem g_Selected[MAXPLAYERS + 1];
MenuState g_Menu[MAXPLAYERS + 1];

/** What each inspect-panel key does (filled while the panel is drawn). */
enum InspectAction
{
	Action_None = 0,
	Action_Use,
	Action_Emote,
	Action_Draw,
	Action_Equip,
	Action_Unequip,
	Action_Favourite,
	Action_Delete,
	Action_Back,
	Action_Sell,
	Action_Close,
	Action_More,
	Action_Paint, // a Paint Can: pick the name tag or title to paint (paint.sp)
	Action_Contents // a chest: the items it can give (chestcontents.sp)
}

InspectAction g_InspectKeys[MAXPLAYERS + 1][11];

stock bool Items_IsHuman(int client)
{
	return Titan_IsValidClient(client, false);
}

/** Legacy RemoveHEX of display strings. */
stock void Items_Label(const char[] quality, const char[] name, char[] out, int maxlen)
{
	Format(out, maxlen, "%s %s", quality, name);
	Titan_RemoveHexColors(out, maxlen);
}

/** Legacy ShowSyncHudText(g_hSucessHUD) messages (not while the scoreboard is open). */
stock void Items_Hud(int client, bool error, const char[] text)
{
	SetHudTextParams(-1.0, -1.0, 2.0, 255, error ? 0 : 255, error ? 0 : 255, 255);
	if (!(GetClientButtons(client) & IN_SCORE))
	{
		ShowSyncHudText(client, g_hSuccessHud, "%s", text);
	}
}

/** Legacy Client_LoadingAnimation: the braille spinner (slash frames unless titan_loading_braille is 1). */
stock void Items_Loading(int client)
{
	Titan_ShowLoading(client, "", TitanLoading_Braille);
}

stock void Items_Unavailable(int client)
{
	Titan_HideLoading(client);
	PrintToChat(client, "%s Service temporarily unavailable. Please try again later.", CHAT_TAG);
}

/** Website page (cvar titan_items_web_url + path) in the MOTD. */
stock void Items_OpenWeb(int client, const char[] title, const char[] path)
{
	char base[192];
	g_cvWebUrl.GetString(base, sizeof(base));
	int len = strlen(base);
	if (len > 0 && base[len - 1] == '/')
	{
		base[len - 1] = '\0';
	}
	char url[256];
	Format(url, sizeof(url), "%s%s", base, path);
	Titan_ShowSite(client, title, url);
}

/** "/players/<steamid64>" prefix of the player's read endpoints. */
stock bool Items_PlayerPath(int client, const char[] suffix, char[] out, int maxlen)
{
	char steamId[24];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return false;
	}
	Format(out, maxlen, "/players/%s%s", steamId, suffix);
	return true;
}

/** FNV-1a over `text`, chained from `hash` (change detection of redrawn menus). */
stock int Items_Hash(int hash, const char[] text)
{
	for (int i = 0; text[i] != '\0'; i++)
	{
		hash = (hash ^ (text[i] & 0xFF)) * 16777619;
	}
	return hash;
}

/** Callback data of a read: userid in the high bits, a per-player request token below. */
stock int Items_RequestData(int client)
{
	g_Menu[client].request = (g_Menu[client].request + 1) & 0xFF;
	return (GetClientUserId(client) << 8) | g_Menu[client].request;
}

/** The player of a read, or 0 when gone or superseded by a newer request. */
stock int Items_RequestClient(int data)
{
	int client = GetClientOfUserId(data >> 8);
	if (client == 0 || g_Menu[client].request != (data & 0xFF))
	{
		return 0;
	}
	return client;
}
