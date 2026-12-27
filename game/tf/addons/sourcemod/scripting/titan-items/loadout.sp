// titan-items: the loadout commands, presets and refresh (legacy
// titan/item/loadout/{menu,function}.sp). The screens are in loadout_views.sp
// and read the cached `loadout` section. Equips and unequip-all show at the press (actions.sp); a preset
// switch still reopens the panel when the refreshed section arrives.

void Loadout_Init()
{
	RegConsoleCmd("sm_equip", Command_Loadout, "Your loadout, or the slots of a name: sm_loadout [name]");
	RegConsoleCmd("sm_loadout", Command_Loadout, "Your loadout, or the slots of a name: sm_loadout [name]");
	RegConsoleCmd("sm_lo", Command_Loadout, "Your loadout, or the slots of a name: sm_loadout [name]");
	RegConsoleCmd("sm_ref", Command_RefreshLoadout, "Re-roll random slots and reload your loadout");
	RegConsoleCmd("sm_refresh", Command_RefreshLoadout, "Re-roll random slots and reload your loadout");
	RegConsoleCmd("sm_preset", Command_Preset, "Pick a loadout preset, or switch to one by its name or letter: sm_preset [name]");
	RegConsoleCmd("sm_titles", Command_Titles, "Pick the title you show, or None: sm_titles [name]");
	RegConsoleCmd("sm_title", Command_Titles, "Pick the title you show, or None: sm_titles [name]");
	RegConsoleCmd("sm_ragdoll", Command_Ragdoll, "Pick how your body looks when you die, and those of your kills");
	RegConsoleCmd("sm_ragdolls", Command_Ragdoll, "Pick how your body looks when you die, and those of your kills");
}

/** `!loadout` opens the groups of slots; `!loadout trail` that slot, or the list of what fits (#1914). */
public Action Command_Loadout(int client, int args)
{
	if (Items_IsHuman(client))
	{
		float startedAt = GetEngineTime();
		g_Menu[client].storeLoadout = false;
		char name[TITAN_SEARCH_LEN];
		GetCmdArgString(name, sizeof(name));
		StripQuotes(name);
		TrimString(name);
		Loadout_Find(client, name);
		TitanPerf_Log("loadout", "cache", startedAt);
	}
	return Plugin_Handled;
}

/**
 * !titles (#945): the titles you own and None, the same list as the loadout's
 * Title row. Picking one equips it in the active preset (the site shows the
 * same loadout); None empties the slot, so no title shows anywhere. Text after
 * the command ("!titles boss") lists only the titles that fit it.
 */
public Action Command_Titles(int client, int args)
{
	if (Items_IsHuman(client))
	{
		Loadout_SetView(client, LoadoutView_Home);
		g_Menu[client].storeLoadout = false;
		g_Menu[client].fromLoadout = true;
		g_Menu[client].titleList = true;
		strcopy(g_Menu[client].region, sizeof(g_Menu[].region), "title");
		Backpack_OpenTyped(client, args, View_Type, "Player Title");
	}
	return Plugin_Handled;
}

/** !ragdoll (#1485): the list of the two Death Ragdoll slots. */
public Action Command_Ragdoll(int client, int args)
{
	if (Items_IsHuman(client))
	{
		g_Menu[client].storeLoadout = false;
		Ragdolls_Menu(client);
	}
	return Plugin_Handled;
}

void Loadout_UnequipAllConfirm(int client)
{
	Panel panel = new Panel();
	Titan_PanelTitle(panel, "Are you sure you want to unequip\nall loadout slots from this\npreset?");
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
		if (Actions_UnequipAll(client)) // shows the emptied panel itself
		{
			Loadout_PutWeaponsAway(client);
		}
	}
	else if (key == 4)
	{
		Loadout_Menu(client);
	}
	return 0;
}

/** "Unequip All" is for the weapons in the hands too (#1851); a TF2 loadout is not part of the preset. */
static void Loadout_PutWeaponsAway(int client)
{
	if (TitanOwnWeapon_Has())
	{
		TitanRobotWeapons_PutAway(client);
	}
	if (TitanTf2Loadout_FindSlots(client) != 0)
	{
		PrintToChat(client, "%s Your TF2 loadout is still in use. !tf2loadout turns it off.", CHAT_TAG);
	}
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
		PrintToChat(client, "%s You can only do this again in %.1f seconds.", CHAT_TAG, REFRESH_LOADOUT_COOLDOWN - elapsed);
		return Plugin_Handled;
	}
	g_Menu[client].lastRefresh = GetEngineTime();
	if (Actions_Reroll(client))
	{
		// The loadout is read once the roll is applied (actions.sp): a read here
		// could answer with the slots before the roll and announce too early.
		g_Menu[client].announceRefresh = true;
		PrintToChat(client, "%s Refreshing Loadout..", CHAT_TAG);
	}
	return Plugin_Handled;
}

/** `!preset` lists the presets; `!preset medic` or `!preset B` switches at once (#2024). */
public Action Command_Preset(int client, int args)
{
	if (!Items_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char name[TITAN_PRESET_NAME_LEN];
	GetCmdArgString(name, sizeof(name));
	StripQuotes(name);
	TrimString(name);
	g_Menu[client].storeLoadout = false;
	Loadout_SetView(client, LoadoutView_Home); // where Back and a pick go
	if (name[0] == '\0')
	{
		Presets_Menu(client);
		return Plugin_Handled;
	}
	if (Actions_SetPresetByName(client, name))
	{
		PrintToChat(client, "%s Refreshing Loadout..", CHAT_TAG);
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
		if (g_Menu[client].announcePreset)
		{
			char name[TITAN_PRESET_NAME_LEN];
			Slots_PresetName(client, name, sizeof(name));
			PrintToChat(client, "%s Loadout preset: %s%s%s.", CHAT_TAG, C_BLUE, name, C_WHITE);
			PrintHintText(client, "Loadout preset: %s", name);
		}
		else
		{
			PrintToChat(client, "%s Loadout Refreshed.", CHAT_TAG);
			PrintHintText(client, "Loadout Refreshed.");
		}
		g_Menu[client].announcePreset = false;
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
