// Pose: !pose, !poser or !tauntspeed, a menu with the speed of your taunt (0x holds the pose).
// myst's Titan 2 plugin (2.0) from the old Hub, with its chat lines under the titan.tf tag (#1729).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <tf2>
#include <tf2attributes>
#include <titan/common/tag>

#define UNTAUNT "untaunt"

static const char SPEEDS[][] = { "0.0", "0.1", "0.25", "0.5", "1.0", "1.1", "1.25", "1.5", "2.0" };
static const char LABELS[][] = {
	"0x (Freeze)", "0.1x (Slowest)", "0.25x (Slower)", "0.5x (Slow)", "1x (Normal)",
	"1.1x (Fast)", "1.25x (Fast)", "1.5x (Faster)", "2x (Fastest)"
};

public Plugin myinfo =
{
	name = "Titan 2 - Pose",
	author = "myst",
	description = "Taunt speed menu",
	version = "2.1",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	RegConsoleCmd("sm_poser", Command_Pose, "Set the speed of your taunt");
}

/** titan-cosmetics has !pose and !tauntspeed too: with it these open its menu only. */
public void OnAllPluginsLoaded()
{
	if (!CommandExists("sm_pose"))
	{
		RegConsoleCmd("sm_pose", Command_Pose, "Set the speed of your taunt");
	}
	if (!CommandExists("sm_tauntspeed"))
	{
		RegConsoleCmd("sm_tauntspeed", Command_Pose, "Set the speed of your taunt");
	}
}

public Action Command_Pose(int client, int args)
{
	if (client < 1)
	{
		ReplyToCommand(client, "Only players can use this command.");
		return Plugin_Handled;
	}
	OpenMenu(client, 0);
	return Plugin_Handled;
}

void OpenMenu(int client, int first)
{
	Menu menu = new Menu(Menu_Pose);
	menu.SetTitle("Pose\n \n");
	for (int i = 0; i < sizeof(SPEEDS); i++)
	{
		menu.AddItem(SPEEDS[i], LABELS[i]);
	}
	menu.AddItem(UNTAUNT, "Untaunt");
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

public int Menu_Pose(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[12];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, UNTAUNT))
		{
			TF2_RemoveCondition(client, TFCond_Taunting);
			PrintToChat(client, "%sYou have stopped taunting.", TITAN_TAG);
		}
		else
		{
			TF2Attrib_SetByName(client, "gesture speed increase", StringToFloat(info));
		}
		OpenMenu(client, menu.Selection);
	}
	return 0;
}
