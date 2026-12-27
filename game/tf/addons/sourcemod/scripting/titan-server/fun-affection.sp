// titan-server: !hug and !kiss (legacy titan/command/fun.sp). The player says
// "*hugs X*", or "*hugs X back*" when X did it to them in the last 35 s.
//
// No name opens a menu of the players here; a name with spaces needs no quotes,
// and a name that fits several players shows only those (#1915).

/** Longest typed name that is looked at. */
#define AFFECTION_TYPED_LEN 48

static void Fun_Affection(int client, bool hug)
{
	if (!Server_IsHuman(client) || !Fun_Ready(client))
	{
		return;
	}
	char typed[AFFECTION_TYPED_LEN];
	GetCmdArgString(typed, sizeof(typed));
	StripQuotes(typed);
	TrimString(typed);
	if (typed[0] == '@' || typed[0] == '#')
	{
		int target = FindTarget(client, typed, false, false); // @me, @aim or #userid: it answers itself
		if (target != -1)
		{
			Affection_Do(client, target, hug);
		}
		return;
	}
	ArrayList found = Affection_Find(client, typed);
	if (found.Length == 0 && typed[0] != '\0')
	{
		Titan_PrintToChat(client, "No other player here is called %s.", typed);
		typed[0] = '\0';
		delete found;
		found = Affection_Find(client, typed);
	}
	if (found.Length == 0)
	{
		Titan_PrintToChat(client, "There is nobody else here to %s.", hug ? "hug" : "kiss");
	}
	else if (found.Length == 1 && typed[0] != '\0')
	{
		Affection_Do(client, found.Get(0), hug);
	}
	else
	{
		Affection_Menu(client, found, typed, hug);
	}
	delete found;
}

/**
 * The other players whose name fits `typed` ("" for all), as client indexes:
 * a name that starts with it or has a word that does first, players before
 * bots. A whole name that is the same is the only hit.
 */
static ArrayList Affection_Find(int client, const char[] typed)
{
	ArrayList found = new ArrayList();
	char name[MAX_NAME_LENGTH];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i == client || !IsClientInGame(i) || IsClientSourceTV(i) || IsClientReplay(i))
		{
			continue;
		}
		int fit = TitanFit_Word;
		if (typed[0] != '\0')
		{
			Titan_CleanClientName(i, name, sizeof(name));
			if (StrEqual(name, typed, false))
			{
				found.Clear();
				found.Push(i);
				return found;
			}
			fit = TitanSearch_Fit(name, typed);
			if (fit == TitanFit_None && StrContains(name, typed, false) != -1)
			{
				fit = TitanFit_Inside; // a name or a search of signs only
			}
		}
		if (fit != TitanFit_None)
		{
			found.Push((TitanFit_Word - fit) * 2000 + (IsFakeClient(i) ? 1000 : 0) + i);
		}
	}
	found.Sort(Sort_Ascending, Sort_Integer);
	for (int i = 0; i < found.Length; i++)
	{
		found.Set(i, found.Get(i) % 1000);
	}
	return found;
}

static void Affection_Menu(int client, ArrayList targets, const char[] typed, bool hug)
{
	MenuHandler handler = Menu_Kiss;
	if (hug)
	{
		handler = Menu_Hug;
	}
	Menu menu = new Menu(handler);
	char info[16], name[MAX_NAME_LENGTH], shown[MAX_NAME_LENGTH];
	if (typed[0] == '\0')
	{
		Titan_MenuTitle(menu, "%s a player", hug ? "Hug" : "Kiss");
	}
	else
	{
		TitanMenu_Fit(shown, sizeof(shown), typed, 14);
		Titan_MenuTitle(menu, "%s a player -> %s", hug ? "Hug" : "Kiss", shown);
	}
	for (int i = 0; i < targets.Length; i++)
	{
		int target = targets.Get(i);
		IntToString(GetClientUserId(target), info, sizeof(info));
		Titan_CleanClientName(target, name, sizeof(name));
		TitanMenu_Fit(shown, sizeof(shown), name);
		menu.AddItem(info, shown);
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_Hug(Menu menu, MenuAction action, int client, int item)
{
	Affection_Picked(menu, action, client, item, true);
	return 0;
}

public int Menu_Kiss(Menu menu, MenuAction action, int client, int item)
{
	Affection_Picked(menu, action, client, item, false);
	return 0;
}

static void Affection_Picked(Menu menu, MenuAction action, int client, int item, bool hug)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select && Server_IsHuman(client) && Fun_Ready(client))
	{
		char info[16];
		menu.GetItem(item, info, sizeof(info));
		int target = GetClientOfUserId(StringToInt(info));
		if (target == 0 || !IsClientInGame(target))
		{
			Titan_PrintToChat(client, "That player left.");
			return;
		}
		Affection_Do(client, target, hug);
	}
}

static void Affection_Do(int client, int target, bool hug)
{
	if (target == client)
	{
		ReplyToCommand(client, "%sYou can't %s yourself.", TITAN_TAG_PLAIN, hug ? "hug" : "kiss");
		return;
	}
	char name[MAX_NAME_LENGTH];
	Titan_CleanClientName(target, name, sizeof(name));
	int theirs = hug ? g_iHugTarget[target] : g_iKissTarget[target];
	bool back = theirs != 0 && theirs == GetClientUserId(client);
	FakeClientCommand(client, "say *%s %s%s*", hug ? "hugs" : "kisses", name, back ? " back" : "");
	if (hug)
	{
		g_iHugTarget[client] = GetClientUserId(target);
	}
	else
	{
		g_iKissTarget[client] = GetClientUserId(target);
	}
	DataPack pack;
	CreateDataTimer(FUN_REPLY_SECONDS, Timer_FunForget, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(hug);
	Fun_Used(client);
}

public Action Timer_FunForget(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	bool hug = view_as<bool>(pack.ReadCell());
	if (client > 0)
	{
		if (hug)
		{
			g_iHugTarget[client] = 0;
		}
		else
		{
			g_iKissTarget[client] = 0;
		}
	}
	return Plugin_Stop;
}

public Action Command_Hug(int client, int args)
{
	Fun_Affection(client, true);
	return Plugin_Handled;
}

public Action Command_Kiss(int client, int args)
{
	Fun_Affection(client, false);
	return Plugin_Handled;
}
