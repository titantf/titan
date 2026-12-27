// titan-effects: `!volume` / `!vol` (issue #738), the in-game way to set the
// synced `volume` game setting (#668), the same one as titan.tf/settings/game
// and Titan Launcher. It scales every Titan item sound this plugin plays to the
// player (battle cries, medic calls, taunt / ubercharge reactions, death
// cries, REM, dispenser themes: sound.sp), not the game's own sounds. 0 to 100 %; out of
// range numbers are clamped. The cache follows the website and other servers
// through the `settings` section update (Cache_Load).

#define VOLUME_MIN 0
#define VOLUME_MAX 100

void Volume_Init()
{
	RegConsoleCmd("sm_volume", Command_Volume, "Set the volume of Titan sounds: <percent 0-100>");
	RegConsoleCmd("sm_vol", Command_Volume, "Set the volume of Titan sounds: <percent 0-100>");
}

/** The viewer's volume in percent, from the cached setting. */
int Volume_Get(int client)
{
	return RoundFloat(g_Settings[client].volume * 100.0);
}

/** Clamp, apply at once and write the synced setting. */
void Volume_Set(int client, int percent)
{
	if (percent < VOLUME_MIN)
	{
		percent = VOLUME_MIN;
	}
	else if (percent > VOLUME_MAX)
	{
		percent = VOLUME_MAX;
	}
	g_Settings[client].volume = float(percent) / 100.0;
	if (g_bApi)
	{
		TitanAPI_SetSetting(client, "volume", percent);
	}
}

public Action Command_Volume(int client, int args)
{
	if (!Effects_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args < 1)
	{
		PrintToChat(client, "%s Volume: \x0764E765%d%%\x07FFFFFF. Change it with !volume <%d-%d>.",
			CHAT_TAG, Volume_Get(client), VOLUME_MIN, VOLUME_MAX);
		return Plugin_Handled;
	}
	char arg[16];
	GetCmdArg(1, arg, sizeof(arg));
	TrimString(arg);
	int len = strlen(arg);
	if (len > 0 && arg[len - 1] == '%')
	{
		arg[len - 1] = '\0';
		len--;
	}
	int percent;
	if (len == 0 || StringToIntEx(arg, percent) != len)
	{
		PrintToChat(client, "%s Usage: !volume <%d-%d>", CHAT_TAG, VOLUME_MIN, VOLUME_MAX);
		return Plugin_Handled;
	}
	Volume_Set(client, percent);
	PrintToChat(client, "%s Volume: \x0764E765%d%%\x07FFFFFF.", CHAT_TAG, Volume_Get(client));
	return Plugin_Handled;
}
