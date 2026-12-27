// titan-players: the Titan+ rows of the in-game settings menu (settings.sp).

// The titan-plus command of each row. One that needs a text or a colour says
// or asks for it in chat, so nobody needs the website for it (#1954).
enum struct PlusSetting
{
	char key[24];
	char command[16];
}

static const PlusSetting s_PlusSettings[] = {
	{ "trailType", "sm_ctrail" },
	{ "trailColor", "sm_ctc" },
	{ "customTitle", "sm_tag" },
	{ "customTitleColor", "sm_tcolor" },
	{ "chatPrefixColor", "sm_pcolor" },
	{ "targetHudColor", "sm_hudcolor" },
	{ "targetHudStatus", "sm_hudstatus" },
	{ "chatRainbowTag", "sm_chatrainbow" },
	{ "chatRainbowName", "sm_chatrainbow" },
	{ "chatRainbowMessage", "sm_chatrainbow" }
};

/** The Titan+ page has nothing for this player yet but Titan+ itself. */
bool Settings_NeedsPlus(int client)
{
	return !g_Player[client].plus && !TitanSettings_MayUse(client, TitanAccess_Plus);
}

/** "Get Titan+": the !plus menu, or the website where titan-plus does not run. */
void Settings_BuyPlus(int client)
{
	Settings_Saved(client);
	if (CommandExists("sm_plus"))
	{
		FakeClientCommand(client, "sm_plus");
		return;
	}
	Motd_OpenSite(client, "/plus");
	Command_Settings(client, 0);
}

/** The command that changes a Titan+ setting here; false when only the website can. */
static bool Settings_PlusCommand(int def, char[] command, int maxlen)
{
	for (int i = 0; i < sizeof(s_PlusSettings); i++)
	{
		if (StrEqual(s_PlusSettings[i].key, g_TitanSettings[def].key))
		{
			strcopy(command, maxlen, s_PlusSettings[i].command);
			return CommandExists(command);
		}
	}
	return false;
}

/** Picking the row opens titan.tf, so its name says it. */
bool Settings_OpensSite(int def)
{
	char command[24];
	if (Settings_IsPlusPage(g_TitanSettings[def].section))
	{
		return !Settings_PlusCommand(def, command, sizeof(command));
	}
	if (StrEqual(g_TitanSettings[def].key, "mvmUpgradeOrder"))
	{
		return !CommandExists("sm_upgradeorder");
	}
	return g_TitanSettings[def].type == TitanSetting_Colour || g_TitanSettings[def].type == TitanSetting_Text;
}

/** A Titan+ row: the titan-plus command that changes it, else the settings page. */
void Settings_SelectPlus(int client, int def)
{
	char command[24];
	if (!Settings_PlusCommand(def, command, sizeof(command)))
	{
		Motd_OpenSite(client, "/plus/perks");
	}
	else if (StrEqual(command, "sm_ctrail") || StrEqual(command, "sm_hudstatus"))
	{
		// A choice: picking the row takes the next one.
		FakeClientCommand(client, "%s %d", command, TitanSettings_Next(client, def, Settings_Value(client, def)));
	}
	else if (StrEqual(command, "sm_chatrainbow"))
	{
		// "chatRainbowName" -> "name": switches that part.
		FakeClientCommand(client, "sm_chatrainbow %s", g_TitanSettings[def].key[strlen("chatRainbow")]);
	}
	else
	{
		FakeClientCommand(client, "%s", command);
	}
}
