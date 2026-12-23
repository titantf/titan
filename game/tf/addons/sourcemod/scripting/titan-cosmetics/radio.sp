// titan-cosmetics: the radio (legacy titan/radio/*, `!radio` / `!stopradio` /
// `!listen`, registered by titan/command/fun.sp): the TF2 main menu songs
// played to the player only. Play / stop, next track, repeat and a track
// list; the next song starts when the current one ends (+2.5 s).
//
// Volume (new, not in legacy) is the synced `radioVolume` game setting, 10 to
// 100 % in steps of 10: Volume Up / Down in the menu, `!radiovolume <percent>`,
// !settings -> Sounds and the website. A change reaches the playing song at
// once (SND_CHANGEVOL). It never goes to 0: the engine may drop a silent
// sound, and the next volume change would restart the song. Stop is the mute.

#define RADIO_VOLUME_MIN 10
#define RADIO_VOLUME_MAX 100
#define RADIO_VOLUME_STEP 10

int g_iRadioSong[MAXPLAYERS + 1] = { -1, ... };
int g_iRadioForced[MAXPLAYERS + 1] = { -1, ... };
int g_iRadioPage[MAXPLAYERS + 1];
bool g_bRadioRepeat[MAXPLAYERS + 1];
Handle g_hRadioTimer[MAXPLAYERS + 1];
int g_iRadioVolume[MAXPLAYERS + 1] = { RADIO_VOLUME_MAX, ... };
float g_flRadioEnds[MAXPLAYERS + 1]; // game time at which the playing song ends
static int g_iRadioPlays; // songs started on this map (one log line at map end)

void Radio_Init()
{
	RegConsoleCmd("sm_radio", Command_Radio, "Open the radio");
	RegConsoleCmd("sm_stopradio", Command_Radio, "Open the radio");
	RegConsoleCmd("sm_listen", Command_Radio, "Open the radio");
	RegConsoleCmd("sm_radiovolume", Command_RadioVolume, "Set the radio volume: <percent 10-100>");
	RegConsoleCmd("sm_radiovol", Command_RadioVolume, "Set the radio volume: <percent 10-100>");
}

void Radio_OnDisconnect(int client)
{
	delete g_hRadioTimer[client];
	g_iRadioSong[client] = -1;
	g_iRadioForced[client] = -1;
	g_iRadioPage[client] = 0;
	g_bRadioRepeat[client] = false;
	g_iRadioVolume[client] = RADIO_VOLUME_MAX;
}

/** TIMER_FLAG_NO_MAPCHANGE timers die with the map: forget their handles. */
void Radio_OnMapEnd()
{
	if (g_iRadioPlays > 0)
	{
		LogMessage("titan-cosmetics: %d radio songs played on this map", g_iRadioPlays);
	}
	g_iRadioPlays = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_hRadioTimer[client] = null;
		g_iRadioSong[client] = -1;
	}
}

/** A percent as a valid radio volume: a multiple of the step inside MIN..MAX. */
int Radio_ClampVolume(int percent)
{
	percent = ((percent + RADIO_VOLUME_STEP / 2) / RADIO_VOLUME_STEP) * RADIO_VOLUME_STEP;
	if (percent < RADIO_VOLUME_MIN)
	{
		return RADIO_VOLUME_MIN;
	}
	return percent > RADIO_VOLUME_MAX ? RADIO_VOLUME_MAX : percent;
}

/** The player's radio volume in percent: the synced setting, else the last known value. */
int Radio_GetVolume(int client)
{
	int value;
	if (g_bApi && TitanAPI_GetSetting(client, "radioVolume", value))
	{
		g_iRadioVolume[client] = Radio_ClampVolume(value);
	}
	return g_iRadioVolume[client];
}

/**
 * Change the volume of the song that is playing, if any. Not in its last second
 * or the pause before the next song: the engine starts a sound it cannot find,
 * and the song would play again over the next one.
 */
void Radio_ApplyVolume(int client, int percent)
{
	int song = g_iRadioSong[client];
	if (song > -1 && GetGameTime() < g_flRadioEnds[client] - 1.0)
	{
		EmitSoundToClient(client, g_sRadioFiles[song], SOUND_FROM_PLAYER, SNDCHAN_AUTO, SNDLEVEL_NORMAL,
			SND_CHANGEVOL, float(percent) / 100.0);
	}
}

/** Store the new volume (synced to the website and other servers) and apply it at once. */
void Radio_SetVolume(int client, int percent)
{
	percent = Radio_ClampVolume(percent);
	g_iRadioVolume[client] = percent;
	if (g_bApi)
	{
		TitanAPI_SetSetting(client, "radioVolume", percent);
	}
	Radio_ApplyVolume(client, percent);
}

/** The `settings` section changed (website or another server): follow it. */
void Radio_OnSettings(int client)
{
	int before = g_iRadioVolume[client];
	int now = Radio_GetVolume(client);
	if (now != before)
	{
		Radio_ApplyVolume(client, now);
	}
}

void Radio_Duration(int song, char[] out, int maxlen)
{
	int seconds = RoundFloat(g_flRadioDuration[song]);
	Format(out, maxlen, "%02d:%02d", seconds / 60, seconds % 60);
}

public Action Command_RadioVolume(int client, int args)
{
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args < 1)
	{
		Cosmetics_Reply(client, "Radio volume: \x0764E765%d%%\x07FFFFFF. Change it with !radiovolume <%d-%d>.",
			Radio_GetVolume(client), RADIO_VOLUME_MIN, RADIO_VOLUME_MAX);
		return Plugin_Handled;
	}
	char arg[8];
	GetCmdArg(1, arg, sizeof(arg));
	int percent;
	if (StringToIntEx(arg, percent) == 0)
	{
		Cosmetics_Reply(client, "Usage: !radiovolume <%d-%d>", RADIO_VOLUME_MIN, RADIO_VOLUME_MAX);
		return Plugin_Handled;
	}
	Radio_SetVolume(client, percent);
	Cosmetics_Reply(client, "Radio volume: \x0764E765%d%%\x07FFFFFF", g_iRadioVolume[client]);
	return Plugin_Handled;
}

public Action Command_Radio(int client, int args)
{
	if (Cosmetics_IsHuman(client))
	{
		Radio_Menu(client);
	}
	return Plugin_Handled;
}

void Radio_Menu(int client)
{
	g_iRadioPage[client] = 0;
	Menu menu = new Menu(Menu_Radio);
	int song = g_iRadioSong[client];
	int volume = Radio_GetVolume(client);
	if (song > -1)
	{
		char duration[16];
		Radio_Duration(song, duration, sizeof(duration));
		Titan_MenuTitle(menu, "Radio\nNow Playing: %s - %s (%s)\nVolume: %d%%\n \n", g_sRadioNames[song], g_sRadioArtists[song], duration,
			volume);
	}
	else
	{
		Titan_MenuTitle(menu, "Radio\nNow Playing: -\nVolume: %d%%\n \n", volume);
	}
	menu.AddItem("Toggle", song > -1 ? "Stop" : "Play");
	menu.AddItem("Next Track", "Next Track");
	menu.AddItem("Repeat", g_bRadioRepeat[client] ? "Repeat ✓" : "Repeat ✗");
	menu.AddItem("Tracklist", "Tracklist");
	menu.AddItem("VolUp", "Volume Up", volume < RADIO_VOLUME_MAX ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.AddItem("VolDown", "Volume Down", volume > RADIO_VOLUME_MIN ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.Display(client, MENU_TIME_FOREVER);
}

void Radio_Stop(int client)
{
	if (g_iRadioSong[client] > -1)
	{
		StopSound(client, SNDCHAN_AUTO, g_sRadioFiles[g_iRadioSong[client]]);
	}
	g_iRadioSong[client] = -1;
	delete g_hRadioTimer[client];
}

void Radio_Start(int client)
{
	delete g_hRadioTimer[client];
	g_hRadioTimer[client] = CreateTimer(0.1, Timer_PlayRadio, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

public int Menu_Radio(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "Toggle"))
		{
			if (g_iRadioSong[client] > -1)
			{
				Cosmetics_Reply(client, "Stopping radio..");
				Radio_Stop(client);
				Cosmetics_Reply(client, "Radio stopped.");
			}
			else
			{
				Cosmetics_Reply(client, "Tuning in..");
				Radio_Start(client);
			}
			CreateTimer(0.2, Timer_RadioMenu, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
		}
		else if (StrEqual(info, "Next Track"))
		{
			Radio_Stop(client);
			Radio_Start(client);
			CreateTimer(0.2, Timer_RadioMenu, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
		}
		else if (StrEqual(info, "Repeat"))
		{
			g_bRadioRepeat[client] = !g_bRadioRepeat[client];
			Cosmetics_Reply(client, g_bRadioRepeat[client] ? "Turning on repeat.." : "The song will no longer repeat.");
			Radio_Menu(client);
		}
		else if (StrEqual(info, "Tracklist"))
		{
			Radio_Tracklist(client);
		}
		else if (StrEqual(info, "VolUp") || StrEqual(info, "VolDown"))
		{
			int step = StrEqual(info, "VolUp") ? RADIO_VOLUME_STEP : -RADIO_VOLUME_STEP;
			Radio_SetVolume(client, Radio_GetVolume(client) + step);
			Radio_Menu(client);
		}
	}
	return 0;
}

public Action Timer_RadioMenu(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Cosmetics_IsHuman(client))
	{
		Radio_Menu(client);
	}
	return Plugin_Stop;
}

public Action Timer_RadioTracklist(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Cosmetics_IsHuman(client))
	{
		Radio_Tracklist(client);
	}
	return Plugin_Stop;
}

void Radio_Tracklist(int client)
{
	Menu menu = new Menu(Menu_RadioTracklist);
	Titan_MenuTitle(menu, "Radio -> Tracklist\n \n");
	char id[8], label[192], duration[16];
	for (int i = 0; i < sizeof(g_sRadioFiles); i++)
	{
		bool playing = g_iRadioSong[client] == i;
		Radio_Duration(i, duration, sizeof(duration));
		Format(label, sizeof(label), "%s%s - %s (%s)", playing ? ">> " : "", g_sRadioNames[i], g_sRadioArtists[i], duration);
		IntToString(i, id, sizeof(id));
		menu.AddItem(id, label, playing ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, g_iRadioPage[client], MENU_TIME_FOREVER);
}

public int Menu_RadioTracklist(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			Radio_Menu(client);
		}
	}
	else if (action == MenuAction_Select)
	{
		char id[8];
		menu.GetItem(item, id, sizeof(id));
		g_iRadioPage[client] = menu.Selection;
		Radio_Stop(client);
		g_iRadioForced[client] = StringToInt(id);
		Radio_Start(client);
		CreateTimer(0.2, Timer_RadioTracklist, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
	return 0;
}

public Action Timer_PlayRadio(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Stop;
	}
	g_hRadioTimer[client] = null;
	if (!g_bRadioRepeat[client] || g_iRadioSong[client] == -1)
	{
		g_iRadioSong[client] = GetRandomInt(0, sizeof(g_sRadioFiles) - 1);
	}
	if (g_iRadioForced[client] > -1)
	{
		g_iRadioSong[client] = g_iRadioForced[client];
		g_iRadioForced[client] = -1;
	}
	int song = g_iRadioSong[client];
	char duration[16];
	Radio_Duration(song, duration, sizeof(duration));
	Cosmetics_Reply(client, "Now Playing: \x074BDEFF%s\x07FFFFFF - %s (\x0764E765%s\x07FFFFFF)", g_sRadioNames[song], g_sRadioArtists[song], duration);
	PrecacheSound(g_sRadioFiles[song]);
	EmitSoundToClient(client, g_sRadioFiles[song], SOUND_FROM_PLAYER, SNDCHAN_AUTO, SNDLEVEL_NORMAL, SND_NOFLAGS,
		float(Radio_GetVolume(client)) / 100.0);
	g_iRadioPlays++;
	g_flRadioEnds[client] = GetGameTime() + g_flRadioDuration[song];
	g_hRadioTimer[client] = CreateTimer(g_flRadioDuration[song] + 2.5, Timer_PlayRadio, userid, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}
