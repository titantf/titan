// titan-seasonal: April Fools pranks (legacy titan/event/fools/*): the fake
// `!adminmenu` (every entry rick-rolls) and `!kickadmins`, open to everyone
// all year as before. The MOTD opens the video.

#define RICKROLL_URL "https://www.youtube.com/watch?v=oHg5SJYRHA0"

void Fools_Init()
{
	RegConsoleCmd("sm_adminmenu", Command_FakeAdminMenu, "Admin menu");
	RegConsoleCmd("sm_kickadmins", Command_KickAdmins, "Kick every admin");
}

public Action Command_FakeAdminMenu(int client, int args)
{
	if (!Seasonal_IsHuman(client))
	{
		return Plugin_Handled;
	}
	Menu menu = new Menu(Menu_FakeAdmin);
	menu.SetTitle("Admin Menu:");
	menu.AddItem("", "Player Commands");
	menu.AddItem("", "Server Commands");
	menu.AddItem("", "Voting Commands");
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
	return Plugin_Handled;
}

public int Menu_FakeAdmin(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		Fools_RickRoll(client);
	}
	return 0;
}

public Action Command_KickAdmins(int client, int args)
{
	if (Seasonal_IsHuman(client))
	{
		Fools_RickRoll(client);
	}
	return Plugin_Handled;
}

void Fools_RickRoll(int client)
{
	KeyValues kv = new KeyValues("data");
	kv.SetString("title", "titan.tf");
	kv.SetNum("type", MOTDPANEL_TYPE_URL);
	kv.SetString("msg", RICKROLL_URL);
	kv.SetNum("customsvr", 1);
	ShowVGUIPanel(client, "info", kv);
	delete kv;
}
