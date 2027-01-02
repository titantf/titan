// Chat lines, commands and the two menus.

/* Chat */
void Pad_PrintToChat(int iClient, const char[] szFormat, any ...)
{
	char szLine[254];
	SetGlobalTransTarget(iClient);
	VFormat(szLine, sizeof(szLine), szFormat, 3);
	Pad_ColourLine(szLine, sizeof(szLine), iClient);
	PrintToChat(iClient, "%s%s", TITAN_TAG, szLine);
}

//What happened, not the answer to a command: no chat tag (#7027).
void Pad_PrintEvent(int iClient, const char[] szFormat, any ...)
{
	char szLine[254];
	SetGlobalTransTarget(iClient);
	VFormat(szLine, sizeof(szLine), szFormat, 3);
	Pad_ColourLine(szLine, sizeof(szLine), iClient);
	PrintToChat(iClient, "%s%s", TITAN_PLAIN, szLine);
}

void Pad_PrintTipToAll(const char[] szFormat, any ...)
{
	char szLine[254];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || IsFakeClient(i))
			continue;

		SetGlobalTransTarget(i);
		VFormat(szLine, sizeof(szLine), szFormat, 2);
		Pad_ColourLine(szLine, sizeof(szLine), i);
		PrintToChat(i, "\x01%sTip |%s %s", TITAN_TAG_COLOR, TITAN_TAG_TEXT_COLOR, szLine);
	}
}

//The colour names in translations/engipads.phrases.txt.
void Pad_ColourLine(char[] szLine, int iMaxLen, int iClient)
{
	ReplaceString(szLine, iMaxLen, "{titanwhite}", TITAN_TAG_TEXT_COLOR);
	ReplaceString(szLine, iMaxLen, "{titanblue}", "\x074BDEFF");
	ReplaceString(szLine, iMaxLen, "{unique}", "\x07FFD700");
	ReplaceString(szLine, iMaxLen, "{green}", "\x073EFF3E");
	ReplaceString(szLine, iMaxLen, "{red}", "\x07FF4040");
	ReplaceString(szLine, iMaxLen, "{blue}", "\x0799CCFF");
	ReplaceString(szLine, iMaxLen, "{teamcolor}", GetClientTeam(iClient) == view_as<int>(TFTeam_Red) ? "\x07FF4040" : "\x0799CCFF");
}

/* Commands */
public Action TogglePadsMenuCmd(int iClient, int nArgs)
{
	if (!iClient)	//if client was the server console
	{
		ReplyToCommand(iClient, "This command can only be used in-game!");
		return Plugin_Handled;
	}

	ShowPadMenu(iClient);
	return Plugin_Handled;
}

public Action ShowPadsInfoCmd(int iClient, int nArgs)
{
	if (!iClient)
	{
		ReplyToCommand(iClient, "This command can only be used in-game!");
		return Plugin_Handled;
	}

	ShowPadInfo(iClient);

	return Plugin_Handled;
}

/* Menus/Panels */
void ShowPadMenu(int iClient)
{
	if (!CheckCommandAccess(iClient, "sm_engipads_override", 0))
	{
		Pad_PrintToChat(iClient, "%t", "padphrase_noaccess");
		return;
	}

	Menu menu = new Menu(MenuHandlerPadMenu);

	char szTranslation[64];

	Format(szTranslation, sizeof(szTranslation), "%T", "padphrase_menutitle", iClient);
	menu.SetTitle(szTranslation);

	Format(szTranslation, sizeof(szTranslation), "%T", "padphrase_menuenable", iClient);
	menu.AddItem("on", szTranslation);

	Format(szTranslation, sizeof(szTranslation), "%T", "padphrase_menudisable", iClient);
	menu.AddItem("off", szTranslation);

	menu.ExitButton = true;

	menu.Display(iClient, MENU_TIME_FOREVER);
}

void ShowPadInfo(int iClient)
{
	Panel panel = new Panel();

	char szTranslation[256];
	Format(szTranslation, sizeof(szTranslation), "%T", "padphrase_infotitle", iClient);
	panel.SetTitle(szTranslation);

	Format(szTranslation, sizeof(szTranslation), "%T", "padphrase_infogeneral", iClient, cvarPads[PadHealth].IntValue);
	panel.DrawItem(szTranslation, ITEMDRAW_RAWLINE);

	if (cvarPads[PadsEnabled].IntValue != EngiPads_JumpOnly)
	{
		Format(szTranslation, sizeof(szTranslation), "%T", "padphrase_infoboost", iClient, cvarPads[BoostDuration].FloatValue, cvarPads[BoostCooldown].FloatValue);
		panel.DrawItem(szTranslation, ITEMDRAW_RAWLINE);
	}

	if (cvarPads[PadsEnabled].IntValue != EngiPads_BoostOnly)
	{
		Format(szTranslation, sizeof(szTranslation), "%T", "padphrase_infojump", iClient, cvarPads[JumpCooldown].FloatValue);
		panel.DrawItem(szTranslation, ITEMDRAW_RAWLINE);
	}

	if (cvarPads[BlockEureka].BoolValue)
	{
		Format(szTranslation, sizeof(szTranslation), "%T", "padphrase_infoeureka", iClient);
		panel.DrawItem(szTranslation, ITEMDRAW_RAWLINE);
	}

	if (cvarPads[JumpBlockSnipers].BoolValue)
	{
		Format(szTranslation, sizeof(szTranslation), "%T", "padphrase_infosniper", iClient);
		panel.DrawItem(szTranslation, ITEMDRAW_RAWLINE);
	}

	if (cvarPads[BoostBlockAiming].BoolValue)
	{
		Format(szTranslation, sizeof(szTranslation), "%T", "padphrase_infoaiming", iClient);
		panel.DrawItem(szTranslation, ITEMDRAW_RAWLINE);
	}

	Format(szTranslation, sizeof(szTranslation), "%T", "padphrase_infoexit", iClient);
	panel.DrawItem(szTranslation, ITEMDRAW_CONTROL);

	panel.Send(iClient, MenuHandlerPadInfo, MENU_TIME_FOREVER);
	delete panel;
}

int MenuHandlerPadMenu(Menu menu, MenuAction iAction, int iClient, int iOption)
{
	if (iAction == MenuAction_Select)
	{
		if (!iOption) //Enabled EngiPads
		{
			Pad_PrintToChat(iClient, "%t", "padphrase_enabled");
		}
		else	//Disabled EngiPads
		{
			Pad_PrintToChat(iClient, "%t", "padphrase_disabled");
		}

		SetClientPadsEnabled(iClient, iOption ? false : true);
	}
	else if (iAction == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

int MenuHandlerPadInfo(Menu menu, MenuAction iAction, int iClient, int iOption)
{
	return 0;	//Only an Exit line. The panel is closed when it is sent.
}
