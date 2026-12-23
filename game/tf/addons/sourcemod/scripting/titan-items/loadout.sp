// titan-items: the loadout panel, presets and refresh (legacy
// titan/item/loadout/{menu,function}.sp). The panel reads the cached `loadout`
// section. Equips and unequip-all show at the press (actions.sp); a preset
// switch still reopens the panel when the refreshed section arrives.

#define LOADOUT_ROWS_PER_PAGE 6

void Loadout_Init()
{
	RegConsoleCmd("sm_equip", Command_Loadout, "Your loadout");
	RegConsoleCmd("sm_loadout", Command_Loadout, "Your loadout");
	RegConsoleCmd("sm_lo", Command_Loadout, "Your loadout");
	RegConsoleCmd("sm_ref", Command_RefreshLoadout, "Re-roll random slots and reload your loadout");
	RegConsoleCmd("sm_refresh", Command_RefreshLoadout, "Re-roll random slots and reload your loadout");
	RegConsoleCmd("sm_preset", Command_Preset, "Switch loadout preset: sm_preset <A-H|1-8>");
	RegConsoleCmd("sm_titles", Command_Titles, "Pick the title you show, or None");
	RegConsoleCmd("sm_title", Command_Titles, "Pick the title you show, or None");
	RegConsoleCmd("sm_ragdoll", Command_Ragdoll, "Pick how your body looks when you die, and those of your kills");
	RegConsoleCmd("sm_ragdolls", Command_Ragdoll, "Pick how your body looks when you die, and those of your kills");
}

public Action Command_Loadout(int client, int args)
{
	if (Items_IsHuman(client))
	{
		float startedAt = GetEngineTime();
		Loadout_Menu(client);
		TitanPerf_Log("loadout", "cache", startedAt);
	}
	return Plugin_Handled;
}

/**
 * !titles (#945): the titles you own and None, the same list as the loadout's
 * Title row. Picking one equips it in the active preset (the site shows the
 * same loadout); None empties the slot, so no title shows anywhere.
 */
public Action Command_Titles(int client, int args)
{
	if (Items_IsHuman(client))
	{
		g_Menu[client].fromLoadout = true;
		strcopy(g_Menu[client].region, sizeof(g_Menu[].region), "title");
		Backpack_Open(client, View_Type, "Player Title");
	}
	return Plugin_Handled;
}

/** !ragdoll (#1485): the loadout page with the two Death Ragdoll slots. */
public Action Command_Ragdoll(int client, int args)
{
	if (Items_IsHuman(client))
	{
		Ragdolls_Menu(client);
	}
	return Plugin_Handled;
}

static int Loadout_Pages()
{
	return (Slots_MenuCount() + LOADOUT_ROWS_PER_PAGE - 1) / LOADOUT_ROWS_PER_PAGE;
}

void Loadout_Menu(int client)
{
	g_Menu[client].region[0] = '\0';
	int pages = Loadout_Pages();
	int page = g_Menu[client].loadoutPage;
	if (page < 0 || page >= pages)
	{
		page = 0;
		g_Menu[client].loadoutPage = 0;
	}
	Panel panel = new Panel();
	char text[256];
	Format(text, sizeof(text), "Loadout\n%d/%d\n \n", page + 1, pages);
	Titan_PanelTitle(panel, text);

	char key[SLOT_KEY_LEN];
	char label[64];
	char filter[ITEM_TYPE_LEN];
	for (int row = page * LOADOUT_ROWS_PER_PAGE; row < (page + 1) * LOADOUT_ROWS_PER_PAGE; row++)
	{
		if (!Slots_MenuRow(row, key, sizeof(key), label, sizeof(label), filter, sizeof(filter)))
		{
			// Padding rows keep the 6-per-page key layout of the legacy panel.
			panel.DrawText(" ");
			panel.DrawItem(" ", ITEMDRAW_NOTEXT);
			panel.DrawText(" ");
			continue;
		}
		panel.DrawText(label);
		int i = Slots_IndexOf(key);
		if (i < 0 || (!g_bSlotFilled[client][i] && !g_bSlotRandom[client][i]))
		{
			panel.DrawItem("[    ]\n \n");
		}
		else if (!g_bSlotFilled[client][i])
		{
			panel.DrawItem("[↻]\n \n");
		}
		else
		{
			Format(text, sizeof(text), "[%s%s %s]\n \n", g_bSlotRandom[client][i] ? "(↻) " : "", g_sSlotQuality[client][i], g_sSlotName[client][i]);
			Titan_RemoveHexColors(text, sizeof(text));
			panel.DrawItem(text);
		}
	}
	Format(text, sizeof(text), "[Current Preset: %c]", 'A' + g_iPreset[client]);
	panel.DrawItem(text, ITEMDRAW_CONTROL);
	panel.DrawItem(page > 0 ? "[< Prev Page]" : "[Unequip All]", ITEMDRAW_CONTROL);
	panel.DrawItem("[> Next Page]", page + 1 < pages ? ITEMDRAW_CONTROL : ITEMDRAW_DISABLED);
	panel.DrawItem("[Close]", ITEMDRAW_CONTROL);
	panel.Send(client, Loadout_PanelHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Loadout_PanelHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Items_IsHuman(client))
	{
		return 0;
	}
	int page = g_Menu[client].loadoutPage;
	if (key >= 1 && key <= LOADOUT_ROWS_PER_PAGE)
	{
		char slot[SLOT_KEY_LEN];
		char label[64];
		char filter[ITEM_TYPE_LEN];
		if (!Slots_MenuRow(page * LOADOUT_ROWS_PER_PAGE + key - 1, slot, sizeof(slot), label, sizeof(label), filter, sizeof(filter)))
		{
			Loadout_Menu(client);
			return 0;
		}
		g_Menu[client].fromLoadout = true;
		strcopy(g_Menu[client].region, sizeof(g_Menu[].region), slot);
		int i = Slots_IndexOf(slot);
		if (i < 0 || !g_bSlotFilled[client][i] || g_bSlotRandom[client][i])
		{
			Backpack_Open(client, View_Type, filter);
		}
		else
		{
			strcopy(g_Menu[client].filter, sizeof(g_Menu[].filter), filter);
			g_Menu[client].view = View_Type;
			Inspect_OpenByRef(client, g_sSlotRef[client][i]);
		}
	}
	else if (key == 7)
	{
		Items_Loading(client);
		if (Actions_SetPreset(client, (g_iPreset[client] + 1) % LOADOUT_PRESETS))
		{
			g_Menu[client].awaitLoadout = true;
		}
	}
	else if (key == 8)
	{
		if (page > 0)
		{
			g_Menu[client].loadoutPage = page - 1;
			Loadout_Menu(client);
		}
		else
		{
			Loadout_UnequipAllConfirm(client);
		}
	}
	else if (key == 9)
	{
		g_Menu[client].loadoutPage = page + 1;
		Loadout_Menu(client);
	}
	else
	{
		g_Menu[client].loadoutPage = 0;
	}
	return 0;
}

static void Loadout_UnequipAllConfirm(int client)
{
	Panel panel = new Panel();
	Titan_PanelTitle(panel, "Are you sure you want to unequip all loadout slots from this preset?");
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem("Yes");
	panel.DrawItem("No");
	panel.Send(client, Loadout_UnequipAllHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Loadout_UnequipAllHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Items_IsHuman(client))
	{
		return 0;
	}
	if (key == 3)
	{
		Actions_UnequipAll(client); // shows the emptied panel itself
	}
	else if (key == 4)
	{
		Loadout_Menu(client);
	}
	return 0;
}

public Action Command_RefreshLoadout(int client, int args)
{
	if (!Items_IsHuman(client))
	{
		return Plugin_Handled;
	}
	float elapsed = GetEngineTime() - g_Menu[client].lastRefresh;
	if (g_Menu[client].lastRefresh > 0.0 && elapsed < REFRESH_LOADOUT_COOLDOWN)
	{
		ReplyToCommand(client, "%s You can only do this again in %.1f seconds.", CHAT_TAG, REFRESH_LOADOUT_COOLDOWN - elapsed);
		return Plugin_Handled;
	}
	g_Menu[client].lastRefresh = GetEngineTime();
	if (Actions_Reroll(client))
	{
		// The loadout is read once the roll is applied (actions.sp): a read here
		// could answer with the slots before the roll and announce too early.
		g_Menu[client].announceRefresh = true;
		ReplyToCommand(client, "%s Refreshing Loadout..", CHAT_TAG);
	}
	return Plugin_Handled;
}

public Action Command_Preset(int client, int args)
{
	if (!Items_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char arg[4];
	GetCmdArg(1, arg, sizeof(arg));
	int preset = -1;
	if (args == 1 && strlen(arg) == 1)
	{
		int c = CharToUpper(arg[0]);
		if (c >= 'A' && c <= 'H')
		{
			preset = c - 'A';
		}
		else if (c >= '1' && c <= '8')
		{
			preset = c - '1';
		}
	}
	if (preset < 0)
	{
		ReplyToCommand(client, "%s Usage: !preset <A|B|C|D|E|F|G|H>", CHAT_TAG);
		return Plugin_Handled;
	}
	if (Actions_SetPreset(client, preset))
	{
		ReplyToCommand(client, "%s Refreshing Loadout..", CHAT_TAG);
	}
	return Plugin_Handled;
}

/**
 * Legacy connect: random-from-favourites slots are re-rolled once per
 * connection (not on map changes; the session id survives those). Any load
 * counts, cached or live, in either order: the roll is keyed by the session
 * id alone. Without a session id yet (or when the emit fails) it retries.
 */
void Loadout_OnPlayerLoaded(int client)
{
	Loadout_ConnectRoll(client);
}

/** titan-items (re)loaded mid-session: that session counts as rolled. */
void Loadout_AdoptSession(int client)
{
	char session[64];
	if (TitanAPI_GetSessionId(client, session, sizeof(session)))
	{
		strcopy(g_Menu[client].rolledSession, sizeof(g_Menu[].rolledSession), session);
	}
}

/** Emit the connect roll once per session; false when it must be retried. */
static bool Loadout_TryConnectRoll(int client)
{
	char session[64];
	if (!g_bApi || !TitanAPI_GetSessionId(client, session, sizeof(session)))
	{
		return false;
	}
	if (StrEqual(session, g_Menu[client].rolledSession))
	{
		return true;
	}
	JSONObject payload = new JSONObject();
	bool sent = TitanAPI_Emit(client, TITAN_EV_ITEMS_LOADOUT_REROLL, payload, TITAN_EV_ITEMS_LOADOUT_REROLL_FLAGS);
	delete payload;
	if (sent)
	{
		strcopy(g_Menu[client].rolledSession, sizeof(g_Menu[].rolledSession), session);
	}
	return sent;
}

static void Loadout_ConnectRoll(int client)
{
	if (!Items_IsHuman(client) || Loadout_TryConnectRoll(client) || g_Menu[client].rollRetries > 0)
	{
		return;
	}
	g_Menu[client].rollRetries = CONNECT_ROLL_RETRIES;
	CreateTimer(CONNECT_ROLL_RETRY_SECONDS, Timer_ConnectRoll, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE | TIMER_REPEAT);
}

public Action Timer_ConnectRoll(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !Items_IsHuman(client))
	{
		return Plugin_Stop;
	}
	if (Loadout_TryConnectRoll(client) || --g_Menu[client].rollRetries <= 0)
	{
		g_Menu[client].rollRetries = 0;
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

/** The refreshed loadout section arrived. */
void Loadout_OnSectionUpdated(int client)
{
	if ((g_Menu[client].announceRefresh || g_Menu[client].awaitLoadout) && g_Menu[client].waitSince > 0.0)
	{
		TitanPerf_Log("loadout", "api", g_Menu[client].waitSince);
		g_Menu[client].waitSince = 0.0;
	}
	if (g_Menu[client].announceRefresh)
	{
		g_Menu[client].announceRefresh = false;
		PrintHintText(client, "Loadout Refreshed.");
		PrintToChat(client, "%s Loadout Refreshed.", CHAT_TAG);
	}
	if (g_Menu[client].awaitLoadout)
	{
		g_Menu[client].awaitLoadout = false;
		if (Titan_HideLoading(client))
		{
			Loadout_Menu(client);
		}
	}
}
