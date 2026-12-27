// titan-items: one press opens a chest or a supply fragment (#2028). The Yes of
// "Open your chest now?", a press in the chest list, "Use" in the inspect panel,
// "[Open it]" under a chest's contents and "Open another" all come here:
//   1. the check every opening uses (include/titan/chests.inc). After the 18+
//      question its answer runs `sm_chests #open`, and the chest opens.
//   2. a fresh read of the player's copies of that item: rows are grouped, and
//      an id in memory may be of a copy that is gone.
//   3. titan-store opens one copy (store.use, its 3-2-1 and its messages).
//   4. what was inside, with "Open another" while there are more.
// One press opens one chest: a newer press replaces the one before it until the
// chest is sent, and while a chest opens the same one is not opened again.

/** Argument of sm_chests after the 18+ question: open the chest that was asked for. */
#define CHEST_OPEN_ARG "#open"
/** That chest is remembered this long; the question itself closes after 30 seconds. */
#define CHEST_OPEN_REMEMBER 120.0
/** The server takes one item every 5 seconds: the next chest waits for that. */
#define CHEST_OPEN_COOLDOWN 5.1
#define CHEST_OPEN_POLL 0.25
/** After the 3-2-1 of titan-store, counted from the press. */
#define CHEST_OPEN_REVEAL 3.3
/** A result later than this opens no menu: the player may be in a fight by now (#1467). */
#define CHEST_OPEN_LATE 6.0
/** Seconds the result stays on screen. */
#define CHEST_OPEN_RESULT_SECONDS 30
/** Items named in the result: a supply drop fragment gives up to 7. */
#define CHEST_OPEN_LINES 7

enum struct ChestOpenState
{
	int press;                 // counts the presses: an answer to an older one is dropped
	int request;               // Items_RequestData of that press
	float askedAt;             // the press (0 = none, or its chest was sent)
	char itemRef[ITEM_ID_LEN]; // "" = only the name is known (a found chest)
	char name[ITEM_NAME_LEN];
	bool fragment;
	bool fromList;             // "Your chests" goes back to the list
	float usedAt;              // sent to the server, no result yet (0 = nothing opens)
	float lastResultAt;        // the last applied store.use
	int left;                  // copies left after this one
	char lines[900];           // what was inside
}

static ChestOpenState s_Open[MAXPLAYERS + 1];

void ChestOpen_OnClientDisconnect(int client)
{
	ChestOpenState none;
	none.press = s_Open[client].press + 1; // answers still on their way belong to nobody
	s_Open[client] = none;
}

/** Item functions that open here: "Chest", "Chest_..." and the supply fragments. */
bool ChestOpen_IsFunction(const char[] itemFn)
{
	return StrEqual(itemFn, "Chest") || StrContains(itemFn, "Chest_") == 0;
}

bool ChestOpen_IsFragment(const char[] text)
{
	return StrContains(text, "fragment", false) != -1;
}

/** The level-up chests by the name the question has ("Rare Chest"); their ids never change. */
static void ChestOpen_LevelUpRef(const char[] name, char[] itemRef, int maxlen)
{
	static const char names[][] = { "Common Chest", "Uncommon Chest", "Rare Chest", "Epic Chest", "Legendary Chest" };
	static const char refs[][] = { "870", "2515", "2516", "2517", "2518" };
	itemRef[0] = '\0';
	for (int i = 0; i < sizeof(names); i++)
	{
		if (StrEqual(name, names[i], false))
		{
			strcopy(itemRef, maxlen, refs[i]);
			return;
		}
	}
}

/** Open one copy of the item with this name, as the question names it. */
void ChestOpen_ByName(int client, const char[] name)
{
	char itemRef[ITEM_ID_LEN];
	ChestOpen_LevelUpRef(name, itemRef, sizeof(itemRef));
	ChestOpen_ByRef(client, itemRef, name, ChestOpen_IsFragment(name), false);
}

/** Open one copy of this item. */
void ChestOpen_ByRef(int client, const char[] itemRef, const char[] name, bool fragment, bool fromList)
{
	if (!Items_IsHuman(client))
	{
		return;
	}
	if (ChestOpen_IsOpening(client, itemRef, name))
	{
		PrintToChat(client, "%s Your %s is already opening.", CHAT_TAG, fragment ? "fragment" : "chest");
		return;
	}
	// Copies: a caller may pass the texts of this very state ("Open another").
	char ref[ITEM_ID_LEN], shown[ITEM_NAME_LEN];
	strcopy(ref, sizeof(ref), itemRef);
	strcopy(shown, sizeof(shown), name);
	strcopy(s_Open[client].itemRef, sizeof(ChestOpenState::itemRef), ref);
	strcopy(s_Open[client].name, sizeof(ChestOpenState::name), shown);
	s_Open[client].fragment = fragment;
	s_Open[client].fromList = fromList;
	ChestOpen_Start(client);
}

/** Whether this very item was sent and its result is still awaited. */
static bool ChestOpen_IsOpening(int client, const char[] itemRef, const char[] name)
{
	if (!ChestOpen_IsBusy(client))
	{
		return false;
	}
	return itemRef[0] != '\0' && StrEqual(s_Open[client].itemRef, itemRef) || StrEqual(s_Open[client].name, name, false);
}

/** Whether a chest was sent and its result is still awaited. */
static bool ChestOpen_IsBusy(int client)
{
	return s_Open[client].usedAt > 0.0 && GetEngineTime() - s_Open[client].usedAt < USE_RESULT_SECONDS;
}

/**
 * Another copy of the item that is opening now arrived: "Open another" is in
 * its result, so the question is not asked on top of it.
 */
bool ChestOpen_CountsAnother(int client, const char[] name)
{
	if (!ChestOpen_IsOpening(client, "", name))
	{
		return false;
	}
	if (s_Open[client].left < 1)
	{
		s_Open[client].left = 1;
	}
	return true;
}

/** `sm_chests #open`, which the 18+ question runs after "18 or older": the chest opens now, not the list. */
bool ChestOpen_Resume(int client, int args)
{
	char arg[16];
	if (args != 1 || GetCmdArg(1, arg, sizeof(arg)) <= 0 || !StrEqual(arg, CHEST_OPEN_ARG))
	{
		return false;
	}
	if (s_Open[client].askedAt > 0.0 && GetEngineTime() - s_Open[client].askedAt < CHEST_OPEN_REMEMBER)
	{
		ChestOpen_Start(client);
	}
	else
	{
		Backpack_Open(client, View_Chests, "");
	}
	return true;
}

/** The chest in the state: the check, the wait of the server, then the read. */
static void ChestOpen_Start(int client)
{
	s_Open[client].askedAt = GetEngineTime();
	s_Open[client].press++;
	if (!TitanChest_CanOpen(client, s_Open[client].fragment, "sm_chests " ... CHEST_OPEN_ARG))
	{
		return; // told why, or the 18+ question is on screen
	}
	if (!ChestOpen_MustWait(client))
	{
		ChestOpen_Read(client);
		return;
	}
	Titan_ShowLoading(client, s_Open[client].fragment ? "Opening your next fragment" : "Opening your next chest");
	CreateTimer(CHEST_OPEN_POLL, Timer_ChestOpenWait, ChestOpen_Token(client), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** The chest before this one is still opening, or was opened less than 5 seconds ago. */
static bool ChestOpen_MustWait(int client)
{
	return ChestOpen_IsBusy(client) || (s_Open[client].lastResultAt > 0.0
		&& GetEngineTime() - s_Open[client].lastResultAt < CHEST_OPEN_COOLDOWN);
}

/** Callback data of this press. A list or panel still awaited from the API no longer opens. */
static int ChestOpen_Token(int client)
{
	s_Open[client].request = Items_RequestData(client);
	return (GetClientUserId(client) << 8) | (s_Open[client].press & 0xFF);
}

/** The player of a press, 0 when they left or pressed again. */
static int ChestOpen_Client(int token)
{
	int client = GetClientOfUserId(token >> 8);
	return client != 0 && (s_Open[client].press & 0xFF) == (token & 0xFF) ? client : 0;
}

/** Whether the press still goes on: false, with a line in chat, once it was cancelled or another menu opened. */
static bool ChestOpen_StillWanted(int client)
{
	if (Items_RequestClient(s_Open[client].request) != 0 && Titan_HideLoading(client))
	{
		return true;
	}
	ChestOpen_NotOpened(client);
	return false;
}

static void ChestOpen_NotOpened(int client)
{
	s_Open[client].askedAt = 0.0;
	if (IsClientInGame(client))
	{
		PrintToChat(client, "%s Your %s was not opened. It is still in your backpack.", CHAT_TAG,
			s_Open[client].fragment ? "fragment" : "chest");
	}
}

public Action Timer_ChestOpenWait(Handle timer, int token)
{
	int client = ChestOpen_Client(token);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	if (ChestOpen_MustWait(client))
	{
		return Plugin_Continue;
	}
	if (ChestOpen_StillWanted(client))
	{
		ChestOpen_Read(client);
	}
	return Plugin_Stop;
}

static void ChestOpen_Retry(int client, any data)
{
	ChestOpen_Start(client);
}

/** Read the player's copies of the item: the first is opened, the others are "left". */
static void ChestOpen_Read(int client)
{
	char path[96];
	if (!Items_PlayerPath(client, "/inventory", path, sizeof(path)))
	{
		Items_Unavailable(client);
		return;
	}
	Titan_ShowLoading(client, s_Open[client].fragment ? "Opening your fragment" : "Opening your chest");
	Titan_LoadingRetry(client, ChestOpen_Retry);
	StringMap query = new StringMap();
	if (s_Open[client].itemRef[0] != '\0')
	{
		query.SetString("itemId", s_Open[client].itemRef);
	}
	else
	{
		char search[64];
		strcopy(search, sizeof(search), s_Open[client].name);
		query.SetString("q", search);
	}
	query.SetString("limit", "50");
	TitanAPI_Get(path, query, ChestOpen_OnCopies, ChestOpen_Token(client));
	delete query;
}

public void ChestOpen_OnCopies(int status, JSON body, const char[] error, any token)
{
	int client = ChestOpen_Client(token);
	if (client == 0 || !ChestOpen_StillWanted(client))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_LoadingFailed(client, s_Open[client].fragment ? "Your fragment did not open.\nIt is still in your backpack."
			: "Your chest did not open.\nIt is still in your backpack.");
		return;
	}
	JSONArray rows = view_as<JSONArray>(view_as<JSONObject>(body).Get("items"));
	int count = rows == null ? 0 : rows.Length;
	int copies = 0;
	SelectedItem found;
	for (int i = 0; i < count; i++)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(i));
		if (ChestOpen_Matches(client, row))
		{
			if (copies == 0)
			{
				row.GetString("inventoryId", found.inventoryId, sizeof(found.inventoryId));
				row.GetString("itemRef", found.itemRef, sizeof(found.itemRef));
				row.GetString("name", found.name, sizeof(found.name));
				row.GetString("quality", found.quality, sizeof(found.quality));
				row.GetString("function", found.itemFn, sizeof(found.itemFn));
			}
			copies += row.GetInt("count");
		}
		delete row;
	}
	delete rows;
	if (found.inventoryId[0] == '\0')
	{
		ChestOpen_NotFound(client);
		return;
	}
	ChestOpen_Use(client, found, copies);
}

/** The row is the item that was asked for, never one that only looks like it. */
static bool ChestOpen_Matches(int client, JSONObject row)
{
	char text[ITEM_NAME_LEN];
	row.GetString("function", text, sizeof(text));
	if (!ChestOpen_IsFunction(text) || ChestOpen_IsFragment(text) != s_Open[client].fragment)
	{
		return false;
	}
	if (s_Open[client].itemRef[0] != '\0')
	{
		row.GetString("itemRef", text, sizeof(text));
		return StrEqual(text, s_Open[client].itemRef);
	}
	row.GetString("name", text, sizeof(text));
	return StrEqual(text, s_Open[client].name, false);
}

/** No copy left: say so and show the chests there are. */
static void ChestOpen_NotFound(int client)
{
	s_Open[client].askedAt = 0.0;
	PrintToChat(client, "%s You don't have that %s anymore.", CHAT_TAG, s_Open[client].fragment ? "fragment" : "chest");
	if (!s_Open[client].fragment)
	{
		Backpack_Open(client, View_Chests, "");
	}
}

/** Send one copy to titan-store: it checks again, plays the 3-2-1 and says why when it refuses. */
static void ChestOpen_Use(int client, SelectedItem item, int copies)
{
	s_Open[client].askedAt = 0.0;
	if (!LibraryExists(TITAN_STORE_LIBRARY))
	{
		PrintToChat(client, "%s This item cannot be used right now.", CHAT_TAG);
		return;
	}
	if (!TitanStore_UseItem(client, item.inventoryId, item.itemFn, item.name, item.quality))
	{
		return;
	}
	float now = GetEngineTime();
	strcopy(s_Open[client].itemRef, sizeof(ChestOpenState::itemRef), item.itemRef);
	s_Open[client].usedAt = now;
	s_Open[client].left = copies > 1 ? copies - 1 : 0;
	s_Open[client].lines[0] = '\0';
	// Its result takes the copy out of the pages in memory (Actions_OnUseResult).
	g_Menu[client].useSince = now;
	g_Menu[client].useChest = !s_Open[client].fragment;
	strcopy(g_Menu[client].usedId, sizeof(g_Menu[].usedId), item.inventoryId);
	if (!s_Open[client].fragment)
	{
		ChestOffer_OnChestUsed(client, item.name);
	}
}

/** The result of a store.use (Actions_OnUseResult). A refused one is explained by titan-store. */
void ChestOpen_OnResult(int client, bool applied, JSONObject result)
{
	float now = GetEngineTime();
	if (applied)
	{
		s_Open[client].lastResultAt = now;
	}
	if (s_Open[client].usedAt == 0.0)
	{
		return; // another item
	}
	float since = now - s_Open[client].usedAt;
	s_Open[client].usedAt = 0.0;
	if (!applied || result == null)
	{
		LogMessage("[chests] #%d: one press, not opened", GetClientUserId(client));
		return;
	}
	ChestOpen_ReadLines(client, result);
	LogMessage("[chests] #%d: one press, opened, %d left", GetClientUserId(client), s_Open[client].left);
	if (since > CHEST_OPEN_LATE)
	{
		return; // titan-store said in chat what was inside
	}
	int token = (GetClientUserId(client) << 8) | (s_Open[client].press & 0xFF);
	float wait = CHEST_OPEN_REVEAL - since;
	CreateTimer(wait > 0.1 ? wait : 0.1, Timer_ChestOpenResult, token, TIMER_FLAG_NO_MAPCHANGE);
}

static void ChestOpen_ReadLines(int client, JSONObject result)
{
	char name[ITEM_NAME_LEN], quality[32], label[ITEM_NAME_LEN + 32], cut[96], lines[900];
	JSONArray items = view_as<JSONArray>(result.Get("items"));
	int count = items == null ? 0 : items.Length;
	for (int i = 0; i < count && i < CHEST_OPEN_LINES; i++)
	{
		JSONObject granted = view_as<JSONObject>(items.Get(i));
		granted.GetString("name", name, sizeof(name));
		granted.GetString("quality", quality, sizeof(quality));
		delete granted;
		Items_Label(quality, name, label, sizeof(label));
		strcopy(cut, sizeof(cut), label);
		Format(lines, sizeof(lines), "%s\n⤷ " ... FIT_NAME, lines, cut);
	}
	delete items;
	if (count > CHEST_OPEN_LINES)
	{
		Format(lines, sizeof(lines), "%s\nand %d more", lines, count - CHEST_OPEN_LINES);
	}
	strcopy(s_Open[client].lines, sizeof(ChestOpenState::lines), lines);
}

public Action Timer_ChestOpenResult(Handle timer, int token)
{
	int client = ChestOpen_Client(token);
	// Not over a menu the player opened meanwhile: titan-store said in chat what was inside.
	if (client != 0 && Items_IsHuman(client) && GetClientMenu(client) == MenuSource_None)
	{
		ChestOpen_ResultMenu(client);
	}
	return Plugin_Stop;
}

static void ChestOpen_ResultMenu(int client)
{
	char name[96], label[48];
	strcopy(name, sizeof(name), s_Open[client].name);
	Titan_RemoveHexColors(name, sizeof(name));
	Menu menu = new Menu(ChestOpen_ResultHandler);
	Titan_MenuTitle(menu, FIT_NAME ... " opened%s\n \n", name, s_Open[client].lines);
	if (s_Open[client].left > 0)
	{
		FormatEx(label, sizeof(label), "Open another (%d left)", s_Open[client].left);
		menu.AddItem("again", label);
	}
	if (s_Open[client].fromList)
	{
		menu.AddItem("list", "Your chests");
	}
	int on;
	if (!s_Open[client].fragment && g_bApi && TitanAPI_GetSetting(client, "autoOpenChests", on) && on == 0)
	{
		menu.AddItem("auto", "Open new chests by themselves"); // #2281
	}
	menu.AddItem("close", "Close");
	menu.ExitButton = false;
	Titan_FitMenu(menu, "chest result");
	menu.Display(client, CHEST_OPEN_RESULT_SECONDS);
}

public int ChestOpen_ResultHandler(Menu menu, MenuAction action, int client, int item)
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
	char info[8];
	menu.GetItem(item, info, sizeof(info));
	if (StrEqual(info, "again"))
	{
		ChestOpen_ByRef(client, s_Open[client].itemRef, s_Open[client].name, s_Open[client].fragment, s_Open[client].fromList);
	}
	else if (StrEqual(info, "list"))
	{
		if (g_Menu[client].view == View_Chests)
		{
			Backpack_ProcessPrevious(client); // the page it was opened from
		}
		else
		{
			Backpack_Open(client, View_Chests, "");
		}
	}
	else if (StrEqual(info, "auto") && g_bApi)
	{
		TitanAPI_SetSetting(client, "autoOpenChests", 1);
		Titan_PrintToChat(client, "%s", "New chests now open by themselves. Turn it off in !settings.");
	}
	return 0;
}
