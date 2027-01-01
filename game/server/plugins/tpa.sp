// tpa: !tpa <player> asks a living player whether you may teleport to them; "Allow" throws the game's teleport
// spell at them for you. After "Teleport Request" 1.2.11 by Pelipoika, with the same menus.
//
// The old build remembered who asked as a slot number and never checked it again: when that player left, "Allow"
// teleported whoever had the slot by then (titantf/titan#6106). Here every menu holds the user ID of the player it
// is about, so an old menu answers for its own request, and a player who left is said to have left.
//
// Only on trade, surf, jump and Sandbox maps: their map configs load it from plugins/disabled, and
// unload_gamemodes.cfg unloads it. Built by game/server/setup.sh with TITAN_GAMEMODES=1.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <titan/version>
#include <titan/common/tag>

#define MENU_SECONDS 60
#define SPELL "tf_projectile_spelltransposeteleport"

public Plugin myinfo =
{
	name = "Teleport Request",
	author = "Pelipoika, titan.tf",
	description = "!tpa asks a player whether you may teleport to them",
	version = TITAN_VERSION,
	url = "https://github.com/titantf/titan"
};

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	RegConsoleCmd("sm_tpa", Command_Tpa, "Ask a player whether you may teleport to them: !tpa <player>");
}

public Action Command_Tpa(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "%s!tpa works in the game only.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (args > 0)
	{
		char name[MAX_NAME_LENGTH];
		GetCmdArg(1, name, sizeof(name));
		int target = FindTarget(client, name, true, false);
		if (target > 0 && target != client)
		{
			Ask(client, target);
			return Plugin_Handled;
		}
	}
	ShowStart(client);
	return Plugin_Handled;
}

static void ShowStart(int client)
{
	Menu menu = new Menu(Menu_Start);
	menu.SetTitle("Teleport Menu");
	menu.AddItem("", "Go To Player");
	menu.Display(client, MENU_SECONDS);
}

public int Menu_Start(Menu menu, MenuAction action, int client, int option)
{
	if (action == MenuAction_Select)
	{
		ShowPlayers(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

static void ShowPlayers(int client)
{
	Menu menu = new Menu(Menu_Players);
	menu.SetTitle("Go To Player");
	char user[12], name[MAX_NAME_LENGTH];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != client && IsClientInGame(i) && !IsFakeClient(i) && IsPlayerAlive(i))
		{
			IntToString(GetClientUserId(i), user, sizeof(user));
			GetClientName(i, name, sizeof(name));
			menu.AddItem(user, name);
		}
	}
	if (menu.ItemCount == 0)
	{
		delete menu;
		PrintToChat(client, "%sNobody else is alive right now.", TITAN_TAG);
		return;
	}
	menu.Display(client, MENU_SECONDS);
}

public int Menu_Players(Menu menu, MenuAction action, int client, int option)
{
	if (action == MenuAction_Select)
	{
		int target = PlayerOfItem(menu, option);
		if (target == 0)
		{
			PrintToChat(client, "%sThey left the server.", TITAN_TAG);
		}
		else
		{
			Ask(client, target);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/** Both answers hold the user ID of the player who asks. */
static void Ask(int client, int target)
{
	char user[12];
	IntToString(GetClientUserId(client), user, sizeof(user));
	Menu menu = new Menu(Menu_Answer);
	menu.SetTitle("%N wants to teleport to you.", client);
	menu.AddItem(user, "Allow");
	menu.AddItem(user, "Deny");
	menu.Display(target, MENU_SECONDS);
	PrintToChat(client, "%sA request has been sent to %N.", TITAN_TAG_NAMES, target);
}

public int Menu_Answer(Menu menu, MenuAction action, int client, int option)
{
	if (action == MenuAction_Select)
	{
		int asker = PlayerOfItem(menu, option);
		if (asker == 0)
		{
			PrintToChat(client, "%sThey left the server.", TITAN_TAG);
		}
		else if (option != 0)
		{
			PrintToChat(asker, "%s%N has denied your request.", TITAN_TAG_NAMES, client);
		}
		else
		{
			Allow(client, asker);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

static void Allow(int client, int asker)
{
	int team = GetClientTeam(client);
	if (team <= view_as<int>(TFTeam_Spectator))
	{
		PrintToChat(client, "%sNobody can teleport to a spectator.", TITAN_TAG);
		return;
	}
	if (!IsPlayerAlive(client))
	{
		// The spell lands where the body fell, which can be in a wall or outside the map.
		PrintToChat(client, "%sYou are dead right now. %N can ask again once you are alive.", TITAN_TAG_NAMES, asker);
		PrintToChat(asker, "%s%N has accepted your request, but is dead. Ask again once they are alive.", TITAN_TAG_NAMES, client);
		return;
	}
	if (!IsPlayerAlive(asker))
	{
		PrintToChat(client, "%s%N is dead right now. They can ask again.", TITAN_TAG_NAMES, asker);
		PrintToChat(asker, "%s%N has accepted your request, but you are dead. Ask again once you are alive.", TITAN_TAG_NAMES, client);
		return;
	}
	int spell = CreateEntityByName(SPELL);
	if (spell == -1)
	{
		PrintToChat(client, "%sThe server is too full for a teleport right now, try again in a moment.", TITAN_TAG);
		return;
	}
	SetEntPropEnt(spell, Prop_Send, "m_hOwnerEntity", asker);
	SetEntPropEnt(spell, Prop_Send, "m_hThrower", asker);
	SetEntProp(spell, Prop_Send, "m_iTeamNum", team, 1);
	SetEntProp(spell, Prop_Send, "m_nSkin", team - 2);
	DispatchSpawn(spell);
	// The spell takes its owner to where it lands: a little above the player and to one side.
	float pos[3];
	GetClientAbsOrigin(client, pos);
	pos[1] -= 60.0;
	pos[2] += 40.0;
	TeleportEntity(spell, pos, NULL_VECTOR, NULL_VECTOR);
	PrintToChat(asker, "%s%N has accepted your request.", TITAN_TAG_NAMES, client);
}

/** The player a menu item is about; 0 when they left the server. */
static int PlayerOfItem(Menu menu, int option)
{
	char user[12];
	menu.GetItem(option, user, sizeof(user));
	int client = GetClientOfUserId(StringToInt(user));
	return client > 0 && IsClientInGame(client) ? client : 0;
}
