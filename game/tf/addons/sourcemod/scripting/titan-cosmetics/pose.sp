// titan-cosmetics: the taunt poser (legacy titan/misc/pose.sp): stop taunting
// or change the taunt animation speed (`gesture speed increase`).

static const char g_sPoseSpeeds[][] = { "-1.0", "0.0", "0.1", "0.25", "0.5", "0.75", "1.0", "1.25", "1.5", "1.75", "2.0", "3.0", "4.0", "5.0", "10.0" };
static const char g_sPoseLabels[][] = { "-1x", "0x", "0.1x", "0.25x", "0.5x", "0.75x", "1x", "1.25x", "1.5x", "1.75x", "2x", "3x", "4x", "5x", "10x" };

void Pose_Init()
{
	RegConsoleCmd("sm_pose", Command_PoseMenu, "Open the taunt poser");
	RegConsoleCmd("sm_poses", Command_PoseMenu, "Open the taunt poser");
	RegConsoleCmd("sm_tauntspeed", Command_PoseMenu, "Open the taunt poser");
}

public Action Command_PoseMenu(int client, int args)
{
	if (Cosmetics_IsHuman(client))
	{
		Pose_Menu(client, 0);
	}
	return Plugin_Handled;
}

void Pose_Menu(int client, int position)
{
	Menu menu = new Menu(Menu_Pose);
	menu.SetTitle("Taunt Poser\n \n");
	menu.AddItem("Taunts", "» Taunts");
	menu.AddItem("Untaunt", "Untaunt");
	for (int i = 0; i < sizeof(g_sPoseSpeeds); i++)
	{
		menu.AddItem(g_sPoseSpeeds[i], g_sPoseLabels[i]);
	}
	if (position > 0)
	{
		menu.DisplayAt(client, position, MENU_TIME_FOREVER);
	}
	else
	{
		menu.Display(client, MENU_TIME_FOREVER);
	}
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
		if (StrEqual(info, "Taunts"))
		{
			Taunt_Menu(client, 0);
		}
		else if (StrEqual(info, "Untaunt"))
		{
			TF2_RemoveCondition(client, TFCond_Taunting);
			Cosmetics_Reply(client, "You have stopped taunting.");
		}
		else
		{
			if (g_bAttrib)
			{
				TF2Attrib_SetByName(client, "gesture speed increase", StringToFloat(info));
			}
			Pose_Menu(client, menu.Selection);
		}
	}
	return 0;
}
