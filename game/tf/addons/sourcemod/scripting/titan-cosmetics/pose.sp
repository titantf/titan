// titan-cosmetics: the taunt poser (legacy titan/misc/pose.sp): stop taunting
// or change the taunt animation speed (`gesture speed increase`), also with
// `!tauntspeed 0.5`.

static const char g_sPoseSpeeds[][] = { "-1.0", "0.0", "0.1", "0.25", "0.5", "0.75", "1.0", "1.25", "1.5", "1.75", "2.0", "3.0", "4.0", "5.0", "10.0" };
static const char g_sPoseLabels[][] = { "-1x", "0x", "0.1x", "0.25x", "0.5x", "0.75x", "1x", "1.25x", "1.5x", "1.75x", "2x", "3x", "4x", "5x", "10x" };

#define POSE_SPEED_MIN -1.0
#define POSE_SPEED_MAX 10.0

void Pose_Init()
{
	RegConsoleCmd("sm_pose", Command_PoseMenu, "Open the taunt poser, or set the taunt speed: sm_tauntspeed [speed]");
	RegConsoleCmd("sm_poses", Command_PoseMenu, "Open the taunt poser, or set the taunt speed: sm_tauntspeed [speed]");
	RegConsoleCmd("sm_tauntspeed", Command_PoseMenu, "Open the taunt poser, or set the taunt speed: sm_tauntspeed [speed]");
}

public Action Command_PoseMenu(int client, int args)
{
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args > 0 && Pose_Typed(client))
	{
		return Plugin_Handled;
	}
	g_bPoseFirst[client] = true;
	Pose_Menu(client, 0);
	return Plugin_Handled;
}

/** The speed after the command, "0.5" or "0.5x". False when it is not one, after an example. */
static bool Pose_Typed(int client)
{
	char text[12];
	GetCmdArg(1, text, sizeof(text));
	int len = strlen(text);
	if (len > 1 && (text[len - 1] == 'x' || text[len - 1] == 'X'))
	{
		text[--len] = '\0';
	}
	float speed;
	if (len == 0 || StringToFloatEx(text, speed) != len || !(speed >= POSE_SPEED_MIN && speed <= POSE_SPEED_MAX))
	{
		Cosmetics_Reply(client, "Type a speed from %.0f to %.0f, for example !tauntspeed 0.5.", POSE_SPEED_MIN, POSE_SPEED_MAX);
		return false;
	}
	if (Pose_SetSpeed(client, speed))
	{
		Cosmetics_Reply(client, "Your taunts now play at %sx speed.", text);
	}
	return true;
}

static bool Pose_SetSpeed(int client, float speed)
{
	if (!g_bAttrib)
	{
		Cosmetics_Reply(client, "The taunt speed can't be changed on this server right now.");
		return false;
	}
	TF2Attrib_SetByName(client, "gesture speed increase", speed);
	return true;
}

void Pose_Menu(int client, int position)
{
	Menu menu = new Menu(Menu_Pose);
	Titan_MenuTitle(menu, "Taunt Poser\n \n");
	menu.AddItem("Taunts", "» Taunts");
	menu.AddItem("Untaunt", "Untaunt");
	for (int i = 0; i < sizeof(g_sPoseSpeeds); i++)
	{
		menu.AddItem(g_sPoseSpeeds[i], g_sPoseLabels[i]);
	}
	menu.ExitBackButton = !g_bPoseFirst[client]; // opened from !taunt
	menu.DisplayAt(client, position, MENU_TIME_FOREVER);
}

public int Menu_Pose(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Taunt_Menu(client, 0);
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
			if (TF2_IsPlayerInCondition(client, TFCond_Taunting))
			{
				TF2_RemoveCondition(client, TFCond_Taunting);
				Cosmetics_Reply(client, "You have stopped taunting.");
			}
			else
			{
				Cosmetics_Reply(client, "You are not taunting.");
			}
			Pose_Menu(client, menu.Selection);
		}
		else
		{
			if (Pose_SetSpeed(client, StringToFloat(info)))
			{
				Cosmetics_Reply(client, "Your taunts now play at %sx speed.", info);
			}
			Pose_Menu(client, menu.Selection);
		}
	}
	return 0;
}
