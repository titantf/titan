// titan-effects: `!music` (titantf/titan#218), the in-game switch of the synced
// `music` game setting ("Server Music", also on titan.tf/settings/game and in
// !settings, Sounds). Off silences every track Titan plays to the player: Spawn
// Music and its seasonal track, Round Start Music, Round Music, Upgrade Station
// Music, Dispenser Music, Ubercharge and Taunt Music, REMs and the radio of titan-cosmetics (told by
// TitanEffects_OnMusicChanged). Voice lines and say sounds are not music and
// keep their own switches. For players who record or stream.

static GlobalForward s_hOnMusicChanged;

void Music_CreateForward()
{
	s_hOnMusicChanged = new GlobalForward("TitanEffects_OnMusicChanged", ET_Ignore, Param_Cell, Param_Cell);
}

void Music_Init()
{
	RegConsoleCmd("sm_music", Command_Music, "Turn the music Titan plays on or off: !music [on/off]");
}

/** Stops what others play to the player; their own music follows the loadout calls. */
void Music_Silence(int client)
{
	Dispenser_Silence(client);
	Rem_Silence(client);
	UberMusic_Silence(client);
}

/** Apply at once and write the synced setting. */
void Music_Set(int client, bool on)
{
	g_Settings[client].music = on;
	if (g_bApi)
	{
		TitanAPI_SetSetting(client, "music", on);
	}
	UpgradeMusic_OnLoadoutChanged(client);
	RoundStart_OnLoadoutChanged(client);
	Rem_OnLoadoutChanged(client);
	SpawnMusic_OnLoadoutChanged(client);
	RoundMusic_OnLoadoutChanged(client);
	if (!on)
	{
		Music_Silence(client);
	}
	Call_StartForward(s_hOnMusicChanged);
	Call_PushCell(client);
	Call_PushCell(on);
	Call_Finish();
}

public Action Command_Music(int client, int args)
{
	if (!Effects_IsHuman(client))
	{
		return Plugin_Handled;
	}
	bool on = !g_Settings[client].music;
	if (args > 0)
	{
		char arg[8];
		GetCmdArg(1, arg, sizeof(arg));
		on = StrEqual(arg, "on", false) || StrEqual(arg, "1");
		if (!on && !StrEqual(arg, "off", false) && !StrEqual(arg, "0"))
		{
			PrintToChat(client, "%s Usage: !music [on/off]", CHAT_TAG);
			return Plugin_Handled;
		}
	}
	Music_Set(client, on);
	if (on)
	{
		PrintToChat(client, "%s Server Music: \x0764E765on\x07FFFFFF.", CHAT_TAG);
	}
	else
	{
		PrintToChat(client, "%s Server Music: \x07FF4040off\x07FFFFFF. Type !music to hear it again.", CHAT_TAG);
	}
	return Plugin_Handled;
}
