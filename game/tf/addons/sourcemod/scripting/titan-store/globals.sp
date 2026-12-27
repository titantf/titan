// titan-store: shared state, cvars and small helpers.

#define TITAN_STORE_LIBRARY "titan-store"
#define STORE_TAG TITAN_CHAT_TAG
// Catalog ids are item refs: a legacy id (digits) or a 24 hex StoreItem id for
// items made on the new site, so 16 chars cut them short.
#define STORE_ID_LEN 32
/** Bytes of a shop search (/ss). */
#define STORE_SEARCH_LEN 32

/** Bulk discount ×100 per quantity (contract BULK_DISCOUNTS: 1 → 0, 5 → 5, 10 → 15). */
#define STORE_BULK_5 5
#define STORE_BULK_10 15

/** What an item is priced in (#233); an index of the names in Store_CurrencyKey. */
#define CURRENCY_CREDITS 0
#define CURRENCY_GEMS 1
#define CURRENCY_COUNT 2

enum struct CatalogItem
{
	char id[STORE_ID_LEN];
	char quality[24];
	char name[96];
	char type[48];
	char func[48];
	int cur;        // what price is in: CURRENCY_CREDITS or _GEMS (#233)
	int price;      // base price, cents (gems: whole ones)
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

// selected item / navigation (legacy g_iSelectedItemId, g_sPrevious_ShopCategory, g_iPage_Shop)
char g_sSelected[MAXPLAYERS + 1][STORE_ID_LEN];
char g_sCategory[MAXPLAYERS + 1][48];  // list key: Hot / Sale / New / Search or an item type
char g_sSearch[MAXPLAYERS + 1][STORE_SEARCH_LEN];
int g_iPage[MAXPLAYERS + 1];
char g_sBrowseGroup[MAXPLAYERS + 1][48]; // group the Browse menu shows ("" = the list of groups)
int g_iBrowsePage[MAXPLAYERS + 1];     // page of the Browse menu the category was picked on
int g_iInspectSerial[MAXPLAYERS + 1];
bool g_bItemFromCart[MAXPLAYERS + 1];  // the item panel was opened from !cart: Back goes there

Handle g_hHud;

void Globals_Init()
{
	g_cvWebUrl = CreateConVar("titan_store_web_url", "https://titan.tf", "Website base URL for MOTD pages (shop, cart, chests, market…).");
	g_cvPreview = CreateConVar("titan_store_preview", "1", "Run sm_preview <item> (titan-items) when an item is inspected in the shop.", _, true, 0.0, true, 1.0);
	g_cvReopenInventory = CreateConVar("titan_store_reopen_inventory", "1", "Reopen the inventory (sm_inventory) after using a gift card, refund or EXP pack.", _, true, 0.0, true, 1.0);
	AutoExecConfig(true, "titan-store");
	g_hHud = CreateHudSynchronizer();
	LoadTranslations("common.phrases");
	LoadTranslations("titan-store.phrases");
}

void Globals_ResetClient(int client)
{
	g_sSelected[client][0] = '\0';
	g_sCategory[client][0] = '\0';
	g_sSearch[client][0] = '\0';
	g_iPage[client] = 0;
	g_sBrowseGroup[client][0] = '\0';
	g_iBrowsePage[client] = 0;
	g_iInspectSerial[client]++;
}

bool Store_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** The name of a currency in the contract and in the snapshot's wallet. */
void Store_CurrencyKey(int cur, char[] out, int maxlen)
{
	static const char keys[][] = { "credits", "gems" };
	strcopy(out, maxlen, keys[cur]);
}

/** The optional `cur` of a catalog item or a cart line; without it credits. */
int Store_ReadCurrency(JSONObject json, const char[] field)
{
	char key[16];
	if (json.HasKey(field) && !json.IsNull(field))
	{
		json.GetString(field, key, sizeof(key));
	}
	return StrEqual(key, "gems") ? CURRENCY_GEMS : CURRENCY_CREDITS;
}

/** One wallet balance (credits in cents) for a logic check (enough to buy, rollback match); false when unknown. Never shown. */
bool Store_ReadBalance(int client, int cur, int &value)
{
	char key[16], path[32];
	Store_CurrencyKey(cur, key, sizeof(key));
	Format(path, sizeof(path), "wallet.%s", key);
	return g_bApi && TitanAPI_GetInt(client, path, value);
}

/** "$12.50" or "200 gems". */
void Store_PriceText(int client, int cur, int amount, char[] out, int maxlen)
{
	if (cur == CURRENCY_CREDITS)
	{
		Titan_FormatCredits(amount, out, maxlen);
		return;
	}
	char number[24];
	Titan_FormatNumber(amount, number, sizeof(number));
	FormatEx(out, maxlen, "%T", amount == 1 ? "Price gem one" : "Price gem many", client, number);
}

/** Says that the balance does not cover the price. */
void Store_SayNotEnough(int client, int cur)
{
	Store_Hud(client, 2.0, cur == CURRENCY_GEMS ? "Buy no gems" : "Buy no credits");
	Titan_PrintToChat(client, "%t", cur == CURRENCY_GEMS ? "Buy no gems" : "Buy no credits");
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

/** Sale price of one unit (commerce `salePrice`: round(price × (1 − sale))). */
int Store_UnitPrice(const CatalogItem item)
{
	if (item.sale > 0.0)
	{
		// Whole numbers: a float loses cents above about $167,000 (#1902).
		int keep = 10000 - RoundFloat(item.sale * 10000.0);
		return item.price / 10000 * keep + (item.price % 10000 * keep + 5000) / 10000;
	}
	return item.price;
}

/** Contract `bulkTotalCents`, in whole numbers (ten of a $1,000,000 item still fit an int). */
int Store_BulkTotal(int unit, int quantity)
{
	int discount = quantity == 10 ? STORE_BULK_10 : (quantity == 5 ? STORE_BULK_5 : 0);
	int full = unit * quantity;
	return full / 100 * (100 - discount) + (full % 100 * (100 - discount) + 50) / 100;
}

/** What `quantity` copies cost; the bulk discount is for credits only (#233). */
int Store_ItemTotal(const CatalogItem item, int quantity)
{
	return item.cur == CURRENCY_CREDITS ? Store_BulkTotal(Store_UnitPrice(item), quantity) : item.price * quantity;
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
	static const char names[][] = { "Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic", "Holy", "Divine", "Grand", "Sacred", "Exotic", "Corrupted", "Lost", "Iconic", "Titanium" };
	static const char colors[][] = { "7E7E7E", "00AA4C", "008EC1", "ac00e6", "DB9E1C", "FFD700", "1AA691", "6C70E8", "E66E32", "c887ec", "921B54", "7A1515", "0BB2D4", "FF4F9A", "EB4B4B" };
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

/**
 * Legacy PrintItemMessageAll: `phrase` ("Player purchased") with the name and the item in
 * its rarity colour; more than one copy adds a white "(xN)" like legacy Item_Create.
 */
void Store_PrintItemMessageAll(int actor, const char[] phrase, const char[] quality, const char[] name, int quantity = 1)
{
	char color[8], display[128], item[176];
	Store_RarityColor(quality, color, sizeof(color));
	strcopy(display, sizeof(display), name);
	Titan_RemoveHexColors(display, sizeof(display));
	FormatEx(item, sizeof(item), "\x07%s%s", color, display);
	if (quantity > 1)
	{
		Format(item, sizeof(item), "%s \x07FFFFFF(x%d)", item, quantity);
	}
	char actorName[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(actor, actorName, sizeof(actorName), "\x01");
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Store_IsHuman(i) && Store_WantsItemMessages(i))
		{
			Titan_PrintNamed(i, "\x01%t", phrase, actorName, item);
		}
	}
}

/** A menu row in the language of the player the menu is for. */
void Store_AddItem(Menu menu, int client, const char[] info, const char[] phrase, int style = ITEMDRAW_DEFAULT)
{
	char text[128];
	FormatEx(text, sizeof(text), "%T", phrase, client);
	menu.AddItem(info, text, style);
}

/** Titan_ShowLoading with a phrase. */
void Store_ShowLoading(int client, const char[] phrase)
{
	char text[64];
	FormatEx(text, sizeof(text), "%T", phrase, client);
	Titan_ShowLoading(client, text);
}

/** Centered sync HUD line (legacy g_hSucessHUD), hidden while the scoreboard is open. */
void Store_Hud(int client, float holdTime, const char[] phrase)
{
	if (GetClientButtons(client) & IN_SCORE)
	{
		return;
	}
	SetHudTextParams(-1.0, -1.0, holdTime, 255, 255, 255, 255);
	ShowSyncHudText(client, g_hHud, "%T", phrase, client);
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
	Titan_PrintToChat(client, "%t", "Shop offline");
	return false;
}

/** Client of a SteamID64 (0 when gone or titan-api is not loaded). */
int Store_ClientOf(const char[] steamId64)
{
	return g_bApi ? TitanAPI_FindClientBySteamId64(steamId64) : 0;
}
