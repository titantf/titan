// titan-players: account load status (#333, T439). When the API is slow or
// down a player can join with defaults (level 0, no cosmetics) or with the
// copy saved on their last visit. !account shows whether their account data is
// loaded, still loading or failed to load, with a Retry button (titan-api rate
// limits it: TitanAPI_RetryPlayerLoad). A chat line tells the player when the
// load failed, and another when the data arrived after all.
// Included by connect.sp (join messages wait for the same load).

static bool s_bHinted[MAXPLAYERS + 1];

void AccountLoad_Init()
{
	RegConsoleCmd("sm_account", Command_Account, "See whether your account data (level, items, progress) loaded, and retry it");
}

/** A player starts connecting: no failure told yet. */
void AccountLoad_Reset(int client)
{
	s_bHinted[client] = false;
}

/** Live data arrived (TitanAPI_OnPlayerLoaded, not from cache): tell a player who saw the failure line. */
void AccountLoad_OnLiveLoad(int client)
{
	if (!s_bHinted[client] || !Players_IsHuman(client))
	{
		return;
	}
	s_bHinted[client] = false;
	Titan_PrintPlain(client, "Your account data loaded: your level, items and progress are back.");
}

public void TitanAPI_OnPlayerLoadFailed(int client, bool fromCache)
{
	if (!Players_IsHuman(client))
	{
		return;
	}
	bool again = s_bHinted[client];
	s_bHinted[client] = true;
	if (again)
	{
		Titan_PrintPlain(client, "Your account data still didn't load. It keeps retrying by itself; \x07FFD700!account\x07FFFFFF shows the status.");
	}
	else if (fromCache)
	{
		Titan_PrintPlain(client, "Your account data didn't load, so you see the copy saved on your last visit. It retries by itself; type \x07FFD700!account\x07FFFFFF to check or retry.");
	}
	else
	{
		Titan_PrintPlain(client, "Your account data didn't load, so you have level 0 and no cosmetics for now. It retries by itself; type \x07FFD700!account\x07FFFFFF to check or retry.");
	}
}

public Action Command_Account(int client, int args)
{
	if (Players_IsHuman(client))
	{
		AccountLoad_Show(client);
	}
	return Plugin_Handled;
}

/** Status name and the lines under it for the menu title. */
static void AccountLoad_Describe(TitanLoadState state, bool saved, char[] status, int statusLen, char[] detail, int detailLen)
{
	switch (state)
	{
		case TitanLoad_Loaded:
		{
			strcopy(status, statusLen, "Loaded");
			strcopy(detail, detailLen, "Your level, items and progress are loaded.");
		}
		case TitanLoad_Loading:
		{
			strcopy(status, statusLen, "Loading...");
			strcopy(detail, detailLen, saved
				? "You see the copy saved on your last visit\nuntil your live data arrives."
				: "Fetching your level, items and progress.");
		}
		case TitanLoad_Failed:
		{
			strcopy(status, statusLen, "Failed to load");
			strcopy(detail, detailLen, saved
				? "You see the copy saved on your last visit.\nIt retries by itself, or press Retry."
				: "You have level 0 and no cosmetics for now.\nIt retries by itself, or press Retry.");
		}
		default:
		{
			strcopy(status, statusLen, "Not connected");
			strcopy(detail, detailLen, "Your Steam account isn't verified yet.\nTry again in a moment.");
		}
	}
}

static void AccountLoad_Show(int client)
{
	TitanLoadState state = g_bApi ? TitanAPI_GetPlayerLoadState(client) : TitanLoad_None;
	bool saved = g_bApi && TitanAPI_IsPlayerFromCache(client);
	char status[32], detail[160];
	AccountLoad_Describe(state, saved, status, sizeof(status), detail, sizeof(detail));
	if (!g_bApi)
	{
		strcopy(detail, sizeof(detail), "Account data can't load on this server right now.");
	}
	Menu menu = new Menu(Menu_Account);
	Titan_MenuTitle(menu, "Your Account\n \nStatus: %s\n%s\n \n", status, detail);
	menu.AddItem("retry", "Retry now", state == TitanLoad_Failed ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.AddItem("refresh", "Refresh status");
	menu.Display(client, MENU_TIME_FOREVER);
}

/** Pressed Retry: what titan-api did, in chat. */
static void AccountLoad_Retry(int client)
{
	if (!g_bApi)
	{
		Players_Reply(client, "Account data can't load on this server right now.");
		return;
	}
	int wait;
	switch (TitanAPI_RetryPlayerLoad(client, wait))
	{
		case TitanRetry_Started:
		{
			Players_Reply(client, "Loading your account data again...");
		}
		case TitanRetry_Wait:
		{
			Players_Reply(client, "You can retry again in %d s.", wait);
		}
		case TitanRetry_InFlight:
		{
			Players_Reply(client, "Your account data is already loading.");
		}
		case TitanRetry_Loaded:
		{
			Players_Reply(client, "Your account data is already loaded.");
		}
		case TitanRetry_Offline:
		{
			Players_Reply(client, "Titan's servers aren't answering right now. Your data loads by itself once they're back.");
		}
		default:
		{
			Players_Reply(client, "Account data can't load on this server right now.");
		}
	}
}

public int Menu_Account(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[16];
			menu.GetItem(item, info, sizeof(info));
			if (StrEqual(info, "retry"))
			{
				AccountLoad_Retry(client);
			}
			AccountLoad_Show(client);
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}
