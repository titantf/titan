// titan-store: shared state, cvars and small helpers.

#define TITAN_STORE_LIBRARY "titan-store"
#define STORE_TAG TITAN_CHAT_TAG
// Catalog ids are item refs: a legacy id (digits) or a 24 hex StoreItem id for
// items made on the new site, so 16 chars cut them short.
#define STORE_ID_LEN 32

/** Bulk discount ×100 per quantity (contract BULK_DISCOUNTS: 1 → 0, 5 → 5, 10 → 15). */
#define STORE_BULK_5 5
#define STORE_BULK_10 15

enum struct CatalogItem
{
	char id[STORE_ID_LEN];
	char quality[24];
	char name[96];
	char type[48];
	char func[48];
	int price;      // base price, cents
	float sale;     // 0..1
	int slot;       // loadoutid
	int sold;
	int at;         // createdAt (unix seconds)
	int lmin;       // level range a bought copy rolls in (0 = no level)
	int lmax;
	char parent[16]; // itemRef of the base item of a rarity variant ("" = none)
}

bool g_bApi;

ConVar g_cvWebUrl;
ConVar g_cvPreview;
ConVar g_cvReopenInventory;
ConVar g_cvWebCommands;

// selected item / navigation (legacy g_iSelectedItemId, g_sPrevious_ShopCategory, g_iPage_Shop)
char g_sSelected[MAXPLAYERS + 1][STORE_ID_LEN];
char g_sCategory[MAXPLAYERS + 1][32];
char g_sSearch[MAXPLAYERS + 1][32];
int g_iPage[MAXPLAYERS + 1];
int g_iInspectSerial[MAXPLAYERS + 1];

Handle g_hHud;

void Globals_Init()
{
	g_cvWebUrl = CreateConVar("titan_store_web_url", "https://titan.tf", "Website base URL for MOTD pages (shop, cart, chests, market…).");
	g_cvPreview = CreateConVar("titan_store_preview", "1", "Run sm_preview <item> (titan-items) when an item is inspected in the shop.", _, true, 0.0, true, 1.0);
	g_cvReopenInventory = CreateConVar("titan_store_reopen_inventory", "1", "Reopen the inventory (sm_inventory) after using a gift card, refund or EXP pack.", _, true, 0.0, true, 1.0);
	g_cvWebCommands = CreateConVar("titan_store_web_commands", "1", "Register the web hand-off commands (cards, chests, lottery, market, …). Needs a map change.", _, true, 0.0, true, 1.0);
	AutoExecConfig(true, "titan-store");
	g_hHud = CreateHudSynchronizer();
	LoadTranslations("common.phrases");
}

void Globals_ResetClient(int client)
{
	g_sSelected[client][0] = '\0';
	g_sCategory[client][0] = '\0';
	g_sSearch[client][0] = '\0';
	g_iPage[client] = 0;
	g_iInspectSerial[client]++;
}

bool Store_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** Wallet credits (cents) from the snapshot (economy `wallet.credits`); 0 when unknown. */
int Store_GetCredits(int client)
{
	int cents = 0;
	if (g_bApi)
	{
		TitanAPI_GetInt(client, "wallet.credits", cents);
	}
	return cents;
}

/** Legacy shop title: "$1,234" above $1 000, else "$12.34". */
void Store_FormatWallet(int cents, char[] out, int maxlen)
{
	if (cents >= 100000)
	{
		char whole[24];
		Titan_FormatNumber(cents / 100, whole, sizeof(whole));
		Format(out, maxlen, "$%s", whole);
	}
	else
	{
		Format(out, maxlen, "$%d.%02d", cents / 100, cents % 100);
	}
}

void Store_FormatCents(int cents, char[] out, int maxlen)
{
	Format(out, maxlen, "$%d.%02d", cents / 100, cents % 100);
}

/** Sale price of one unit (commerce `salePrice`: round(price × (1 − sale))). */
int Store_UnitPrice(const CatalogItem item)
{
	if (item.sale > 0.0)
	{
		return RoundFloat(float(item.price) * (1.0 - item.sale));
	}
	return item.price;
}

/** Contract `bulkTotalCents`. */
int Store_BulkTotal(int unit, int quantity)
{
	int discount = quantity == 10 ? STORE_BULK_10 : (quantity == 5 ? STORE_BULK_5 : 0);
	return RoundFloat(float(unit) * float(quantity) * float(100 - discount) / 100.0);
}

/** "Rare Fancy Hat" with hex colour codes removed (legacy RemoveHEX). */
void Store_DisplayName(const char[] quality, const char[] name, char[] out, int maxlen)
{
	Format(out, maxlen, "%s %s", quality, name);
	Titan_RemoveHexColors(out, maxlen);
}

/** Legacy GetRarityColor (hex, no "#"). */
void Store_RarityColor(const char[] rarity, char[] out, int maxlen)
{
	static const char names[][] = { "Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic", "Holy", "Divine", "Grand", "Sacred", "Exotic", "Corrupted", "Lost", "Titanium" };
	static const char colors[][] = { "7E7E7E", "00AA4C", "008EC1", "ac00e6", "DB9E1C", "FFD700", "1AA691", "6C70E8", "E66E32", "c887ec", "921B54", "7A1515", "332075", "EB4B4B" };
	for (int i = 0; i < sizeof(names); i++)
	{
		if (StrEqual(rarity, names[i]))
		{
			strcopy(out, maxlen, colors[i]);
			return;
		}
	}
	strcopy(out, maxlen, "7E7E7E");
}

/** Item notifications go only to players who did not turn them off (`itemNotifications`). */
bool Store_WantsItemMessages(int client)
{
	int enabled = 1;
	if (g_bApi)
	{
		TitanAPI_GetSetting(client, "itemNotifications", enabled);
	}
	return enabled != 0;
}

/** Legacy PrintItemMessageAll("<name> has <verb>: <item>") in the item's rarity colour. */
void Store_PrintItemMessageAll(int actor, const char[] verb, const char[] quality, const char[] name)
{
	char color[8], display[128];
	Store_RarityColor(quality, color, sizeof(color));
	strcopy(display, sizeof(display), name);
	Titan_RemoveHexColors(display, sizeof(display));
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Store_IsHuman(i) && Store_WantsItemMessages(i))
		{
			PrintToChat(i, "\x01%N \x07FFFFFFhas %s: \x07%s%s", actor, verb, color, display);
		}
	}
}

/** Centered sync HUD line (legacy g_hSucessHUD), hidden while the scoreboard is open. */
void Store_Hud(int client, float holdTime, const char[] text)
{
	if (GetClientButtons(client) & IN_SCORE)
	{
		return;
	}
	SetHudTextParams(-1.0, -1.0, holdTime, 255, 255, 255, 255);
	ShowSyncHudText(client, g_hHud, "%s", text);
}

/** Full website URL for a path (cvar base + path). */
void Store_WebUrl(const char[] path, char[] out, int maxlen)
{
	g_cvWebUrl.GetString(out, maxlen);
	int len = strlen(out);
	if (len > 0 && out[len - 1] == '/')
	{
		out[len - 1] = '\0';
	}
	StrCat(out, maxlen, path);
}

/** Store actions need the API online (FailIfOffline): explain politely otherwise. */
bool Store_RequireOnline(int client)
{
	if (g_bApi && TitanAPI_IsOnline())
	{
		return true;
	}
	Titan_PrintToChat(client, "Service temporarily unavailable. Please try again in a moment.");
	return false;
}

/** Client of a SteamID64 (0 when gone or titan-api is not loaded). */
int Store_ClientOf(const char[] steamId64)
{
	return g_bApi ? TitanAPI_FindClientBySteamId64(steamId64) : 0;
}
