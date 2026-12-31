// titan-tf2loadout: !tf2loadout, the "TF2 Loadouts" page of !loadout (#1726):
// the player's saved loadouts for the class they play, last edited first. A
// pick is saved on titan.tf, so it is the same on every server; it counts from
// the next resupply. Loadouts are made on titan.tf.

#define TF2L_MENU_OWN "-"
#define TF2L_MENU_MAKE "+"
#define TF2L_MENU_RANDOM "?"
#define TF2L_MENU_CUSTOM "!"
#define TF2L_MENU_PAGE "/loadout"

/* The class each player's open list is for. */
static int s_iMenuClass[MAXPLAYERS + 1];
/* The list is asked for again after a pick: it does not replace another menu. */
static bool s_bMenuAgain[MAXPLAYERS + 1];

void Menu_Start()
{
	RegConsoleCmd("sm_tf2loadout", Command_Tf2Loadout, "Pick your TF2 loadout from titan.tf for the class you play");
	RegConsoleCmd("sm_tf2loadouts", Command_Tf2Loadout, "Pick your TF2 loadout from titan.tf for the class you play");
}

public Action Command_Tf2Loadout(int client, int args)
{
	if (!Tf2L_IsHuman(client))
	{
		return Plugin_Handled;
	}
	int classType = view_as<int>(TF2_GetPlayerClass(client));
	PvpOff off = Random_Runs() ? PvpOff_Event : Tf2L_Off();
	if (!Tf2L_Ready())
	{
		Titan_PrintToChat(client, "TF2 loadouts are off on this server.");
	}
	else if (!Fetch_IsOn(client))
	{
		Titan_PrintToChat(client, "TF2 loadouts are off at the moment.");
	}
	else if (classType < 1 || classType > 9)
	{
		Titan_PrintToChat(client, "Join a team and pick a class first: a TF2 loadout is for one class.");
	}
	else
	{
		char refused[192];
		Tf2L_RefusedText(off, refused, sizeof(refused));
		if (refused[0] != '\0')
		{
			Titan_PrintToChat(client, "%s", refused);
		}
		s_iMenuClass[client] = classType;
		Menu_Request(client, false);
	}
	return Plugin_Handled;
}

/** Ask titan.tf for the list of the class of s_iMenuClass; `again`: after a pick in it. */
static void Menu_Request(int client, bool again)
{
	char steamId[32], path[96], number[4];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Titan_PrintToChat(client, "Your TF2 loadouts can not be loaded now. Try again in a minute.");
		return;
	}
	Format(path, sizeof(path), "/players/%s/tf2-loadouts/saved", steamId);
	IntToString(s_iMenuClass[client], number, sizeof(number));
	StringMap query = new StringMap();
	query.SetString("classType", number);
	s_bMenuAgain[client] = again;
	if (!again)
	{
		Titan_ShowLoading(client, "Loading your TF2 loadouts");
		Titan_LoadingRetry(client, Menu_Retry);
	}
	TitanAPI_Get(path, query, Menu_OnSaved, GetClientUserId(client));
	delete query;
}

/** "Retry" of the loading panel. */
static void Menu_Retry(int client, any data)
{
	Menu_Request(client, false);
}

/* The most loadouts titan.tf sends for one class: TF2_LOADOUT_LIST_MAX of the game contract. */
#define TF2L_MENU_MAX 50

/** The player's saved loadouts for the class of s_iMenuClass. */
public void Menu_OnSaved(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (!Tf2L_IsHuman(client))
	{
		return;
	}
	if (s_bMenuAgain[client] && GetClientMenu(client) != MenuSource_None)
	{
		return;
	}
	if (!s_bMenuAgain[client] && !Titan_HideLoading(client))
	{
		return; // cancelled, or another menu is open by now
	}
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("loadouts"))
	{
		if (s_bMenuAgain[client])
		{
			Titan_PrintToChat(client, "Your TF2 loadouts can not be loaded now. Try again in a minute.");
		}
		else
		{
			Titan_LoadingFailed(client, "Your TF2 loadouts can not be\nloaded now.");
		}
		return;
	}
	char className[16];
	Titan_ClassName(view_as<TFClassType>(s_iMenuClass[client]), className, sizeof(className));
	className[0] = CharToUpper(className[0]);
	JSONArray saved = view_as<JSONArray>(root.Get("loadouts"));
	Menu menu = new Menu(Menu_OnPick);
	char note[48];
	if (saved.Length == 0)
	{
		note = ": none yet";
	}
	else if (saved.Length >= TF2L_MENU_MAX)
	{
		// Older ones may be missing, so it says where they are (#4288).
		note = "\nShows 50 at most, all on titan.tf";
	}
	Titan_MenuTitle(menu, "Loadout -> TF2 Loadouts\n%s%s", className, note);
	bool inUse = false;
	for (int i = 0; i < saved.Length; i++)
	{
		JSONObject one = view_as<JSONObject>(saved.Get(i));
		char slug[24], name[64], row[80];
		one.GetString("slug", slug, sizeof(slug));
		one.GetString("name", name, sizeof(name));
		bool active = one.GetBool("active");
		delete one;
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		TitanMenu_Fit(row, sizeof(row), name, active ? TITAN_MENU_WIDTH - 9 : TITAN_MENU_WIDTH);
		if (active)
		{
			inUse = true;
			StrCat(row, sizeof(row), " (in use)");
		}
		menu.AddItem(slug, row);
	}
	delete saved;
	menu.AddItem(TF2L_MENU_OWN, inUse ? "Your own TF2 items" : "Your own TF2 items (in use)");
	if (inUse && s_iMenuClass[client] == view_as<int>(TF2_GetPlayerClass(client)) && Menu_HasRandom(client, s_iMenuClass[client]))
	{
		menu.AddItem(TF2L_MENU_RANDOM, "Random slots");
	}
	if (Menu_HasCustom(s_iMenuClass[client]))
	{
		menu.AddItem(TF2L_MENU_CUSTOM, "Custom weapons"); // #886
	}
	menu.AddItem(TF2L_MENU_MAKE, "Make one on titan.tf");
	menu.ExitBackButton = CommandExists("sm_loadout");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_OnPick(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Tf2L_IsHuman(client))
	{
		FakeClientCommand(client, "sm_loadout");
	}
	else if (action == MenuAction_Select)
	{
		char slug[24];
		menu.GetItem(item, slug, sizeof(slug));
		if (StrEqual(slug, TF2L_MENU_MAKE))
		{
			Menu_OpenPage(client);
		}
		else if (StrEqual(slug, TF2L_MENU_RANDOM))
		{
			Menu_ShowRandom(client, s_iMenuClass[client]);
		}
		else if (StrEqual(slug, TF2L_MENU_CUSTOM))
		{
			Menu_ShowCustom(client, s_iMenuClass[client]);
		}
		else
		{
			Menu_Save(client, slug);
		}
	}
	return 0;
}

/** The page where TF2 loadouts are made, signed in (include/titan/site.inc). */
void Menu_OpenPage(int client)
{
	char url[160];
	ConVar site = FindConVar("titan_site_url");
	if (site != null)
	{
		site.GetString(url, sizeof(url));
	}
	if (url[0] == '\0')
	{
		strcopy(url, sizeof(url), "https://titan.tf");
	}
	StrCat(url, sizeof(url), TF2L_MENU_PAGE);
	Titan_ShowSite(client, "TF2 Loadouts", url);
}

/** The pick goes to titan.tf, which answers with the player's loadouts. */
static void Menu_Save(int client, const char[] slug)
{
	char steamId[32];
	if (Fetch_IsPicking(client))
	{
		Titan_PrintToChat(client, "Your last pick is still being saved. Try again in a moment.");
		return;
	}
	if (!g_bApi || GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available
		|| !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Titan_PrintToChat(client, "Your pick could not be saved. Try again in a minute.");
		return;
	}
	JSONObject body = new JSONObject();
	body.SetString("steamId", steamId);
	body.SetInt("classType", s_iMenuClass[client]);
	if (StrEqual(slug, TF2L_MENU_OWN))
	{
		body.SetNull("slug");
	}
	else
	{
		body.SetString("slug", slug);
	}
	Fetch_SetPicking(client, true);
	TitanAPI_Post("/tf2-loadout", body, Menu_OnSavedPick, GetClientUserId(client));
	delete body;
}

public void Menu_OnSavedPick(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (!Tf2L_IsHuman(client))
	{
		return;
	}
	Fetch_SetPicking(client, false);
	if (!Fetch_Take(client, httpStatus, body, error))
	{
		Titan_PrintToChat(client, "Your pick could not be saved. Try again in a minute.");
		return;
	}
	Tf2Loadout loadout;
	if (Fetch_Loadout(client, s_iMenuClass[client], loadout))
	{
		Titan_PrintToChat(client, "TF2 loadout: %s. You get it at your next resupply.", loadout.name);
		if (view_as<int>(TF2_GetPlayerClass(client)) == s_iMenuClass[client]
			&& (TitanOwnWeapon_Slots(client) & Give_WeaponSlots(client)) != 0)
		{
			Titan_PrintToChat(client, "You chose your own TF2 weapon for some slots, and that stays. To change it: !loadout, then Weapons.");
		}
	}
	else
	{
		Titan_PrintToChat(client, "You use your own TF2 items again from your next resupply.");
	}
	if (GetClientMenu(client) == MenuSource_None)
	{
		Menu_Request(client, true); // the same list, with the pick marked
	}
}
