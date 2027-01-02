// titan-tanks: start, stop and the staff command.

public Action Command_Tanks(int client, int args)
{
	char word[16];
	GetCmdArg(1, word, sizeof(word));
	switch (Rules_ParseWord(word))
	{
		case TanksWord_Start: Control_StartBy(client);
		case TanksWord_Stop: Control_StopBy(client);
		default: Control_Status(client);
	}
	return Plugin_Handled;
}

static void Control_StartBy(int client)
{
	if (g_bOn)
	{
		ReplyToCommand(client, "%sTank battles run already.", TITAN_TAG_PLAIN);
		return;
	}
	char reason[96];
	if (!Server_CanRun(reason, sizeof(reason)))
	{
		ReplyToCommand(client, "%sNot started: %s.", TITAN_TAG_PLAIN, reason);
		return;
	}
	g_bOn = true;
	Tank_Precache();
	Hud_Start();
	Round_Hook();
	if (!Round_IsOver())
	{
		Server_ClearBuildings();
		Round_Begin();
	}
	LogAction(client, -1, "\"%L\" started tank battles", client);
	PrintToChatAll("\x01%sTank battles! Your attack key fires the cannon, and health packs repair you.", TITAN_TAG_TEXT_COLOR);
	if (g_cvWrecks.IntValue > 0)
	{
		PrintToChatAll("\x01%sPlay the map's goal, or be the first team with %d wrecks.", TITAN_TAG_TEXT_COLOR, g_cvWrecks.IntValue);
	}
	ReplyToCommand(client, "%sStarted. It runs until sm_tanks stop or the end of the map.", TITAN_TAG_PLAIN);
}

static void Control_StopBy(int client)
{
	if (!g_bOn)
	{
		ReplyToCommand(client, "%sTank battles do not run.", TITAN_TAG_PLAIN);
		return;
	}
	Control_Stop(true);
	LogAction(client, -1, "\"%L\" stopped tank battles", client);
	PrintToChatAll("%sTank battles are over. Back to the normal game!", TITAN_PLAIN);
	ReplyToCommand(client, "%sStopped, everybody is his class again.", TITAN_TAG_PLAIN);
}

static void Control_Status(int client)
{
	if (g_bOn)
	{
		ReplyToCommand(client, "%sTank battles run: RED %d tanks and %d wrecks, BLU %d tanks and %d wrecks%s.", TITAN_TAG_PLAIN,
			Tanks_Count(TANKS_RED), g_iWrecks[TANKS_RED], Tanks_Count(TANKS_BLU), g_iWrecks[TANKS_BLU],
			g_bLive ? "" : ", waiting for the next round");
		return;
	}
	char reason[96];
	if (Server_CanRun(reason, sizeof(reason)))
	{
		ReplyToCommand(client, "%sOff. It can run here: sm_tanks start.", TITAN_TAG_PLAIN);
	}
	else
	{
		ReplyToCommand(client, "%sOff. It cannot run here: %s.", TITAN_TAG_PLAIN, reason);
	}
}

/** Everything as before: from the command, when nobody is here, at the end of the map and when the plugin unloads. */
void Control_Stop(bool giveBack)
{
	if (!g_bOn)
	{
		return;
	}
	g_bOn = false;
	Round_Unhook();
	Round_End(giveBack);
	Hud_Stop();
	g_iWrecks[TANKS_RED] = 0;
	g_iWrecks[TANKS_BLU] = 0;
}

public void Frame_ControlEmpty()
{
	if (g_bOn)
	{
		LogMessage("Nobody is here: tank battles end");
		Control_Stop(true);
	}
}
