// Amplifier menu (included by ../Amplifier.sp): !amp, its help and the tip to Engineers.

void ConditionName(TFCond cond, char[] name, int size)
{
	if (cond == TFCond_Buffed)
	{
		strcopy(name, size, "mini-crits");
	}
	else if (IsCrit(cond))
	{
		strcopy(name, size, "crits");
	}
	else
	{
		strcopy(name, size, "a buff");
	}
}

public Action Cmd_Amp(int client, int args)
{
	if (client == 0 || !IsClientInGame(client))
	{
		ReplyToCommand(client, "%sThe Amplifier is in-game only.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (!MayBuild(client))
	{
		PrintToChat(client, "%sIn MvM only players on %s can build an Amplifier.", TITAN_TAG, Titan_HumansOnBlu() ? "BLU" : "RED");
		return Plugin_Handled;
	}
	char title[64];
	FormatEx(title, sizeof(title), "Engineer: your second building (now: %s)", BUILDINGS[view_as<int>(g_bWants[client])]);
	Panel panel = new Panel();
	panel.SetTitle(title);
	panel.DrawItem(BUILDINGS[0]);
	panel.DrawItem(BUILDINGS[1]);
	panel.DrawItem("What the Amplifier does");
	panel.Send(client, Panel_Choice, 20);
	delete panel;
	return Plugin_Handled;
}

public int Panel_Choice(Menu menu, MenuAction action, int client, int item)
{
	if (action != MenuAction_Select || !IsClientInGame(client))
	{
		return 0;
	}
	switch (item)
	{
		case 1:
		{
			g_bWants[client] = false;
			Account_Save(client);
			PrintToChat(client, "%sYou build a Dispenser again. One you have now stays as it is.", TITAN_TAG);
		}
		case 2:
		{
			g_bWants[client] = true;
			Account_Save(client);
			PrintToChat(client, "%sYour next Dispenser is an Amplifier. !amp to change it back.", TITAN_TAG);
		}
		case 3:
		{
			ShowHelp(client);
		}
	}
	return 0;
}

void ShowHelp(int client)
{
	char name[16];
	ConditionName(Condition(), name, sizeof(name));
	PrintToChat(client, "%sThe Amplifier takes your Dispenser's place: no healing or ammo. Teammates within %d units of it get %s.", TITAN_TAG, g_cvDistance.IntValue, name);
	PrintToChat(client, "%sEach teammate costs it %d metal a second, it gets %d back; hit it with your wrench for more. A sapper stops it. !amp to choose.", TITAN_TAG, g_cvMetal.IntValue, g_cvRegen.IntValue);
}

public Action Timer_Announce(Handle timer)
{
	for (int c = 1; c <= MaxClients; c++)
	{
		if (IsClientInGame(c) && !IsFakeClient(c) && !g_bWants[c] && TF2_GetPlayerClass(c) == TFClass_Engineer && MayBuild(c))
		{
			PrintToChat(c, "%sEngineers: type !amp to build an Amplifier in place of your Dispenser.", TITAN_PLAIN);
		}
	}
	return Plugin_Continue;
}
