// titan-store: using miscellaneous items (legacy titan/item/type/misc.sp +
// misc/**): chests (generic + seasonal), supply fragments, gift cards, Titan+
// gift, EXP packs, refund, mystery bundle, backpack expander, quest alter and
// cheat codes (the server records the code; titan-cheats applies the effect).
//
// The server consumes the unit and applies the effect (`store.use`); the
// plugin plays the legacy 3-2-1 opening animation while the event is in
// flight and reveals the result once both the animation and the `applied`
// result are there. Nothing is shown as won before `applied`.

#define USE_COOLDOWN 5.0
/** The opening animation (3-2-1); titan-api's wait line goes on after it. */
#define USE_ANIMATION_SECONDS 3.0
/** A result later than this opens no menu: the player may be in a fight by now (#1467). */
#define USE_LATE_SECONDS 6.0
#define SOUND_CRATE "ui/itemcrate_smash_ultrarare_fireworks.wav"
#define SOUND_HOLIDAY "ui/item_open_holiday_crate.wav"
#define SOUND_UNWRAP "ui/item_gift_wrap_unwrap.wav"
#define SOUND_WRAP "ui/item_gift_wrap_use.wav"

enum UseKind
{
	Use_None = 0,
	Use_Chest,
	Use_Fragment,
	Use_GiftCard,
	Use_PlusGift,
	Use_ExpPack,
	Use_Refund,
	Use_Mystery,
	Use_Expander,
	Use_QuestAlter,
	Use_CheatCode
}

/** Library and convar of titan-cheats (the plugin that applies cheat code effects). */
#define USE_CHEATS_LIBRARY "titan-cheats"
#define USE_CHEATS_SHARED_CVAR "titan_cheats_shared"

Handle g_hChestHud;
Handle g_hCountdownHud;

float g_flLastUse[MAXPLAYERS + 1];
char g_sUseEvent[MAXPLAYERS + 1][80];
char g_sUseFunction[MAXPLAYERS + 1][48];
char g_sUseName[MAXPLAYERS + 1][96];
char g_sUseQuality[MAXPLAYERS + 1][24];
int g_iUseCountdown[MAXPLAYERS + 1];   // 3..1 while animating, 0 when done
JSONObject g_UseResult[MAXPLAYERS + 1]; // applied result waiting for the animation
Handle g_hUseTimer[MAXPLAYERS + 1];
bool g_bUseFromShop[MAXPLAYERS + 1];   // used right after buying it: the shop stays open, not the inventory (#2029)

void Use_Init()
{
	g_hChestHud = CreateHudSynchronizer();
	g_hCountdownHud = CreateHudSynchronizer();
	RegAdminCmd("sm_store_use", Command_StoreUse, ADMFLAG_CHEATS, "Debug: use an inventory item by id: sm_store_use <inventoryId>");
}

void Use_OnMapStart()
{
	PrecacheSound(SOUND_CRATE, true);
	PrecacheSound(SOUND_HOLIDAY, true);
	PrecacheSound(SOUND_UNWRAP, true);
	PrecacheSound(SOUND_WRAP, true);
	for (int i = 1; i <= MaxClients; i++)
	{
		g_hUseTimer[i] = null; // timers die with the map (TIMER_FLAG_NO_MAPCHANGE)
	}
}

void Use_ResetClient(int client)
{
	g_flLastUse[client] = 0.0;
	g_sUseEvent[client][0] = '\0';
	g_iUseCountdown[client] = 0;
	delete g_UseResult[client];
	Titan_ClearTimer(g_hUseTimer[client]);
}

void Use_Cleanup()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		delete g_UseResult[i];
	}
}

/** Contract `useKindOf`. */
UseKind Use_KindOf(const char[] fn)
{
	if (StrEqual(fn, "Chest") || StrContains(fn, "Chest_") == 0 && StrContains(fn, "_Fragment") == -1)
	{
		return Use_Chest;
	}
	if (StrEqual(fn, "Chest_SupplyDrop_Fragment") || StrEqual(fn, "Chest_SupplyChest_Fragment"))
	{
		return Use_Fragment;
	}
	if (StrEqual(fn, "Item_BackpackExpander"))
	{
		return Use_Expander;
	}
	if (StrEqual(fn, "Item_Refund"))
	{
		return Use_Refund;
	}
	if (StrEqual(fn, "Item_Mystery"))
	{
		return Use_Mystery;
	}
	if (StrEqual(fn, "Item_QuestAlter"))
	{
		return Use_QuestAlter;
	}
	if (StrContains(fn, "Item_Gift") != -1)
	{
		return StrContains(fn, "Plus") != -1 ? Use_PlusGift : Use_GiftCard;
	}
	if (StrContains(fn, "Item_EXPPack", false) == 0)
	{
		return Use_ExpPack;
	}
	if (StrContains(fn, "Item_CheatCode_", false) == 0)
	{
		return Use_CheatCode;
	}
	return Use_None;
}

/**
 * Payload `sharedCheats`: this server can run a shared cheat code now
 * (titan-cheats loaded, `titan_cheats_shared` on, not MvM, not dodgeball).
 * The server also refuses shared codes on servers tagged mvm or dodgeball.
 */
static bool Use_SharedCheatsAllowed()
{
	ConVar cv = FindConVar(USE_CHEATS_SHARED_CVAR);
	if (!LibraryExists(USE_CHEATS_LIBRARY) || cv == null || !cv.BoolValue)
	{
		return false;
	}
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (StrContains(map, "mvm_", false) != -1 || StrContains(map, "tfdb_", false) != -1
		|| GameRules_GetProp("m_bPlayingMannVsMachine") != 0)
	{
		return false;
	}
	ConVar type = FindConVar("sm_servertype");
	if (type != null)
	{
		char value[64];
		type.GetString(value, sizeof(value));
		if (StrContains(value, "Dodgeball") != -1 || StrContains(value, "Attack on Teufort") != -1)
		{
			return false;
		}
	}
	return true;
}

public Action Command_StoreUse(int client, int args)
{
	if (!Store_IsHuman(client) || args < 1)
	{
		ReplyToCommand(client, "Usage: sm_store_use <inventoryId>");
		return Plugin_Handled;
	}
	char inventoryId[32];
	GetCmdArg(1, inventoryId, sizeof(inventoryId));
	// debug path: the server decides the kind; no animation
	Use_Start(client, inventoryId, "Item_Debug", "item", "Common", true);
	return Plugin_Handled;
}

/**
 * titan-items' inventory "Use" button (forward TitanItems_OnItemUse): the
 * miscellaneous items this plugin uses (chests, supply fragments, gift cards,
 * EXP packs, ...). Without this hook nothing in game could open them (#922).
 * Other items (consumables) stay with their own plugin.
 */
public Action TitanItems_OnItemUse(int client, const char[] inventoryId, const char[] itemRef, const char[] type, const char[] itemFunction)
{
	if (!Store_IsHuman(client) || Use_KindOf(itemFunction) == Use_None)
	{
		return Plugin_Continue;
	}
	char name[96] = "item", quality[24] = "Common";
	CatalogItem item;
	if (Catalog_Find(itemRef, item))
	{
		strcopy(name, sizeof(name), item.name);
		strcopy(quality, sizeof(quality), item.quality);
	}
	// Use_Start tells the player why when it refuses (cooldown, offline, ...).
	Use_Start(client, inventoryId, itemFunction, name, quality);
	return Plugin_Handled;
}

/** TitanStore_UseItem: validate locally, emit `store.use`, start the animation. */
bool Use_Start(int client, const char[] inventoryId, const char[] fn, const char[] name, const char[] quality, bool force = false)
{
	UseKind kind = Use_KindOf(fn);
	if (kind == Use_None && !force)
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use not here");
		return false;
	}
	float elapsed = GetEngineTime() - g_flLastUse[client];
	if (g_flLastUse[client] > 0.0 && elapsed < USE_COOLDOWN)
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use wait", USE_COOLDOWN - elapsed);
		return false;
	}
	if (g_iUseCountdown[client] > 0 || g_sUseEvent[client][0] != '\0')
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use still opening");
		return false;
	}
	if ((kind == Use_Chest || kind == Use_Fragment) && !TitanChest_CanOpen(client, kind == Use_Fragment))
	{
		return false;
	}
	if (kind == Use_CheatCode && !LibraryExists(USE_CHEATS_LIBRARY))
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use no cheats");
		return false;
	}
	if (!Store_RequireOnline(client))
	{
		return false;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("inventoryId", inventoryId);
	if (kind == Use_CheatCode)
	{
		payload.SetBool("sharedCheats", Use_SharedCheatsAllowed());
	}
	char eventId[80];
	bool queued = TitanAPI_EmitEx(client, TITAN_EV_STORE_USE, payload, TITAN_EV_STORE_USE_FLAGS, eventId, sizeof(eventId));
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "%t", "Use offline");
		return false;
	}
	g_flLastUse[client] = GetEngineTime();
	g_bUseFromShop[client] = false;
	strcopy(g_sUseEvent[client], sizeof(g_sUseEvent[]), eventId);
	strcopy(g_sUseFunction[client], sizeof(g_sUseFunction[]), fn);
	strcopy(g_sUseName[client], sizeof(g_sUseName[]), name);
	strcopy(g_sUseQuality[client], sizeof(g_sUseQuality[]), quality);
	delete g_UseResult[client];
	if (kind == Use_Chest || kind == Use_Fragment)
	{
		Use_StartAnimation(client, kind);
	}
	return true;
}

/* -------------------------------- animation ------------------------------- */

static void Use_StartAnimation(int client, UseKind kind)
{
	char text[64];
	if (kind == Use_Fragment)
	{
		FormatEx(text, sizeof(text), "%T", StrContains(g_sUseFunction[client], "SupplyDrop") != -1 ? "Opening supply drop" : "Opening supply chest", client);
		char sound[64];
		strcopy(sound, sizeof(sound), GetRandomInt(1, 2) == 1 ? SOUND_UNWRAP : SOUND_WRAP);
		EmitSoundToClient(client, sound);
		EmitSoundToClient(client, sound);
	}
	else
	{
		FormatEx(text, sizeof(text), "%T", "Opening chest", client);
		bool holiday = StrContains(g_sUseFunction[client], "Winter") != -1;
		EmitSoundToClient(client, holiday ? SOUND_HOLIDAY : SOUND_CRATE);
		// legacy: the "Nice" winter chests were only heard by the opener
		if (StrContains(g_sUseFunction[client], "_Nice") == -1)
		{
			EmitSoundToAll(holiday ? SOUND_HOLIDAY : SOUND_CRATE, client);
		}
	}
	if (!(GetClientButtons(client) & IN_SCORE))
	{
		SetHudTextParams(-1.0, TITAN_HUD_NEWS_Y, USE_ANIMATION_SECONDS, 255, 255, 255, 255);
		ShowSyncHudText(client, g_hChestHud, "%s..", text);
	}
	if (GetFeatureStatus(FeatureType_Native, "TitanAPI_SetWaitText") == FeatureStatus_Available)
	{
		TitanAPI_SetWaitText(client, text, USE_ANIMATION_SECONDS);
	}
	g_iUseCountdown[client] = 3;
	Use_ShowCountdown(client);
	Titan_ClearTimer(g_hUseTimer[client]);
	g_hUseTimer[client] = CreateTimer(1.0, Timer_UseCountdown, GetClientUserId(client), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

static void Use_ShowCountdown(int client)
{
	if (GetClientButtons(client) & IN_SCORE)
	{
		return;
	}
	SetHudTextParams(-1.0, -1.0, 1.0, 255, 255, 255, 255);
	ShowSyncHudText(client, g_hCountdownHud, "%d", g_iUseCountdown[client]);
}

public Action Timer_UseCountdown(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	g_iUseCountdown[client]--;
	if (g_iUseCountdown[client] > 0)
	{
		Use_ShowCountdown(client);
		return Plugin_Continue;
	}
	g_hUseTimer[client] = null;
	if (g_UseResult[client] != null)
	{
		Use_Reveal(client, g_UseResult[client]);
		delete g_UseResult[client];
	}
	return Plugin_Stop;
}

/* --------------------------------- results -------------------------------- */

void Use_OnResult(const char[] eventId, const char[] steamId64, TitanEventStatus status,
                  const char[] code, JSONObject result)
{
	int client = Store_ClientOf(steamId64);
	if (client == 0 || status == TitanEvent_Retry)
	{
		return; // Retry: still queued, the wait line stays and the real result follows
	}
	// A duplicate is shown too: the server applied it, but its first answer never arrived.
	bool mine = StrEqual(g_sUseEvent[client], eventId);
	bool late = !mine || GetEngineTime() - g_flLastUse[client] > USE_LATE_SECONDS;
	if (mine)
	{
		g_sUseEvent[client][0] = '\0';
	}
	if (!IsClientInGame(client))
	{
		return; // The map changed meanwhile: nothing can be shown yet, the item is in the backpack (#1939)
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (mine)
		{
			g_iUseCountdown[client] = 0;
			Titan_ClearTimer(g_hUseTimer[client]);
		}
		Use_ShowFailure(client, status, code);
		return;
	}
	if (result == null)
	{
		return;
	}
	if (mine && g_iUseCountdown[client] > 0)
	{
		char json[8192];
		result.ToString(json, sizeof(json));
		delete g_UseResult[client];
		g_UseResult[client] = JSONObject.FromString(json);
		return;
	}
	Use_Reveal(client, result, late);
}

static void Use_ShowFailure(int client, TitanEventStatus status, const char[] code)
{
	if (status == TitanEvent_Expired)
	{
		Titan_PrintToChat(client, "%t", "Use timeout");
	}
	else if (status == TitanEvent_Offline || status == TitanEvent_Dropped)
	{
		Titan_PrintToChat(client, "%t", "Use offline");
	}
	else if (StrEqual(code, "COOLDOWN"))
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use too soon");
	}
	else if (StrEqual(code, "NOT_OWNED") || StrEqual(code, "ITEM_NOT_FOUND") || StrEqual(code, "ITEM_GONE"))
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use item gone");
	}
	else if (StrEqual(code, "BACKPACK_LIMIT"))
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use backpack limit");
	}
	else if (StrEqual(code, "CHEST_EMPTY"))
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use chest empty");
	}
	else if (StrEqual(code, "SHARED_ACTIVE"))
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use cheat running");
	}
	else if (StrEqual(code, "SHARED_COOLDOWN"))
	{
		int until = 0;
		int left = g_bApi && TitanAPI_GetServerInt("cheats.cooldownUntil", until) ? until - TitanAPI_Now() : 0;
		if (left > 1)
		{
			Titan_PrintPlain(client, "\x07FF4040%t", "Use cheat wait", left);
		}
		else
		{
			Titan_PrintPlain(client, "\x07FF4040%t", "Use cheat not yet");
		}
	}
	else if (StrEqual(code, "SHARED_DISABLED"))
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use cheats off");
	}
	else if (StrEqual(code, "CHEAT_CAPPED"))
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use cheat capped");
	}
	else if (StrEqual(code, "BUDGET_EXCEEDED"))
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use server limit");
	}
	else if (StrEqual(code, "RATE_LIMITED"))
	{
		Titan_PrintPlain(client, "\x07FF4040%t", "Use server busy");
	}
	else
	{
		LogMessage("Item use of %N refused: %s", client, code);
		Titan_PrintPlain(client, "\x07FF4040%t", "Use not here");
	}
}
