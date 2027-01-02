// titan-effects: round-end music (legacy titan/item/type/rem.sp). On a round
// win (or MvM mission complete) a random player of the winning team who has a
// REM equipped is picked and one of their REMs plays for everyone who wants
// music and has Round End Music on (Rem_Wants; your own you always hear), at a
// part of their own volume (#5068); the stock
// win/lose announcer music is blocked. An Encore Ticket (titantf/titan#928,
// held by titan-consumables) comes first: its holder's REM plays, win or lose.
// A long one plays on into the next round, until Round Start Music or the
// player's own Round Music begins (Rem_GiveWay, #7064).

#define REM_DIR_FORMAT "Titan2.1/Content/Items/24/%s.mp3"
/** Of the listener's own volume: the whole server hears it, unasked (as Round Start Music). */
#define REM_VOLUME 0.6

Handle g_hRemHud;
/** The last REM played on this map; "" = none (Rem_Silence). */
static char s_sRemPlayed[PLATFORM_MAX_PATH];
/** Who got that REM: turning it off stops it for them (Rem_OnLoadoutChanged). */
static bool s_bRemHears[MAXPLAYERS + 1];
/** Userid of the player whose REM it is. */
static int s_iRemOwner;
/** A first ever join, until their Round End Music was set for it (Rem_NewPlayer). */
static bool s_bRemNew[MAXPLAYERS + 1];

// titan-consumables: whose Encore Ticket counts at this round end (0 = none); clears it.
native int TitanConsumables_TakeEncore();

void Rem_Init()
{
	g_hRemHud = CreateHudSynchronizer();
	HookEvent("teamplay_round_win", Event_Rem);
	HookEvent("mvm_mission_complete", Event_Rem);
	HookEvent("teamplay_broadcast_audio", Event_RemBlockAnnouncer, EventHookMode_Pre);
}

void Rem_OnMapStart()
{
	s_sRemPlayed[0] = '\0';
	for (int client = 1; client <= MaxClients; client++)
	{
		Rem_Reset(client);
	}
}

void Rem_Reset(int client)
{
	s_bRemHears[client] = false;
	s_bRemNew[client] = false;
}

/** Server Music and Custom Item Sounds on, a volume above 0, and it is their own or they hear those of others. */
static bool Rem_Wants(int client, int owner)
{
	return Effects_IsHuman(client) && (client == owner || g_Settings[client].roundEndMusic) && g_Settings[client].music
		&& !g_Settings[client].mute && g_Settings[client].volume > 0.0;
}

/** The settings changed: who turned it off stops hearing it at once. */
void Rem_OnLoadoutChanged(int client)
{
	if (s_bRemHears[client] && !Rem_Wants(client, GetClientOfUserId(s_iRemOwner)))
	{
		Rem_Silence(client);
	}
}

/** The account's settings are here, live and with `key` in them: a change is kept. */
static bool Rem_IsServed(int client, const char[] key, int &value)
{
	return g_bApi && Effects_IsHuman(client) && TitanAPI_IsPlayerLoaded(client) && !TitanAPI_IsPlayerFromCache(client)
		&& TitanAPI_GetSetting(client, key, value);
}

/** Before Start here opens on their first ever join (titan-players/discord.sp), `social.discordInvited` is false. */
void Rem_OnPlayerLoaded(int client)
{
	bool invited;
	s_bRemNew[client] = TitanAPI_GetBool(client, "social.discordInvited", invited) && !invited;
	Rem_NewPlayer(client);
}

/** The mode is known a moment after a map starts: who is new and already here is set now. */
void Rem_OnModeChanged()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Rem_NewPlayer(client);
	}
}

/**
 * New to Titan, on Freak Fortress: the music of others starts off (#5068), as the setting itself, so the menu and
 * the website show it. Once per account: `roundEndMusicTold` says it happened, and their own choice stays.
 */
static void Rem_NewPlayer(int client)
{
	int on, told;
	if (!s_bRemNew[client] || !Rem_IsServed(client, "roundEndMusic", on) || !Rem_IsServed(client, "roundEndMusicTold", told)
		|| GetFeatureStatus(FeatureType_Native, "TitanMode_Is") != FeatureStatus_Available || !TitanMode_Is("freakfortress"))
	{
		return;
	}
	s_bRemNew[client] = false;
	if (told != 0)
	{
		return;
	}
	TitanAPI_SetSetting(client, "roundEndMusicTold", 1);
	if (on != 0)
	{
		g_Settings[client].roundEndMusic = false;
		TitanAPI_SetSetting(client, "roundEndMusic", 0);
		LogMessage("Round End Music starts off for a player who is new to Titan");
	}
}

/** The first time a player hears the REM of another: how to turn it off, once per account. */
static void Rem_Tell(int client)
{
	int told;
	if (Rem_IsServed(client, "roundEndMusicTold", told) && told == 0)
	{
		TitanAPI_SetSetting(client, "roundEndMusicTold", 1);
		PrintToChat(client, "%sA player's music plays when a round ends. To turn it off: !settings round end music", TITAN_PLAIN);
	}
}

/** Stops the round-end music for one player (Server Music turned off, #218). */
void Rem_Silence(int client)
{
	if (s_sRemPlayed[0] != '\0')
	{
		StopSound(client, SNDCHAN_AUTO, s_sRemPlayed);
	}
	s_bRemHears[client] = false;
}

/** Other music of the new round begins for this player: not two tracks at once. */
void Rem_GiveWay(int client)
{
	if (s_bRemHears[client])
	{
		Rem_Silence(client);
	}
}

static bool Rem_Has(int client)
{
	for (int i = 0; i < EFFECT_SLOTS; i++)
	{
		if (g_sRem[client][i][0] != '\0')
		{
			return true;
		}
	}
	return false;
}

/** A REM that can play is equipped (TitanEffects_HasRem, the Encore Ticket's check). */
bool Rem_HasPlayable(int client)
{
	for (int i = 0; i < EFFECT_SLOTS; i++)
	{
		if (g_sRem[client][i][0] != '\0' && Voice_IsSafeName(g_sRem[client][i]))
		{
			return true;
		}
	}
	return false;
}

/** Legacy REM_GetRandomPlayer: a human of `team` with a REM (0 when none). */
static int Rem_RandomPlayer(int team, bool aliveOnly)
{
	int candidates[MAXPLAYERS + 1];
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Effects_IsHuman(i) && GetClientTeam(i) == team && (!aliveOnly || IsPlayerAlive(i)) && Rem_Has(i))
		{
			candidates[count++] = i;
		}
	}
	return count == 0 ? 0 : candidates[GetRandomInt(0, count - 1)];
}

public void Event_Rem(Event event, const char[] name, bool dontBroadcast)
{
	int encore = GetFeatureStatus(FeatureType_Native, "TitanConsumables_TakeEncore") == FeatureStatus_Available
		? TitanConsumables_TakeEncore() : 0;
	if (encore != 0 && Effects_IsHuman(encore) && Rem_Play(encore, true))
	{
		return;
	}
	int winner = GameRules_GetProp("m_bPlayingMannVsMachine") ? 2 : event.GetInt("team");
	int loser = winner == 2 ? 3 : 2;
	int client = Rem_RandomPlayer(winner, true);
	if (client == 0)
	{
		client = Rem_RandomPlayer(winner, false);
	}
	if (client == 0)
	{
		client = Rem_RandomPlayer(loser, true);
	}
	if (client == 0)
	{
		client = Rem_RandomPlayer(loser, false);
	}
	if (client == 0)
	{
		client = Rem_RandomPlayer(1, false);
	}
	if (client != 0)
	{
		Rem_Play(client);
	}
}

/** Play one of the client's REMs for everyone who wants it; false when none can play. */
static bool Rem_Play(int client, bool encore = false)
{
	int slots[EFFECT_SLOTS];
	int count = 0;
	for (int i = 0; i < EFFECT_SLOTS; i++)
	{
		if (g_sRem[client][i][0] != '\0' && Voice_IsSafeName(g_sRem[client][i]))
		{
			slots[count++] = i;
		}
	}
	if (count == 0)
	{
		return false;
	}
	int slot = slots[GetRandomInt(0, count - 1)];
	char remName[EFFECT_NAME_LEN];
	strcopy(remName, sizeof(remName), g_sRemName[client][slot]);
	ReplaceString(remName, sizeof(remName), "REM: ", "");
	Titan_RemoveHexColors(remName, sizeof(remName));
	char color[16];
	TitanItems_RarityColor(g_sRemQuality[client][slot], color, sizeof(color));
	char sound[PLATFORM_MAX_PATH];
	Format(sound, sizeof(sound), REM_DIR_FORMAT, g_sRem[client][slot]);
	strcopy(s_sRemPlayed, sizeof(s_sRemPlayed), sound);
	char message[512], name[TITAN_CHAT_NAME_BYTES], prefix[16];
	TitanChat_StyledName(client, name, sizeof(name), C_WHITE);
	if (encore)
	{
		strcopy(prefix, sizeof(prefix), "Encore! ");
	}
	Format(message, sizeof(message), "%s%sPlaying %s's REM: \x07%s%s", C_WHITE, prefix, name, color, remName);

	SetHudTextParams(-1.0, TITAN_HUD_MUSIC_Y, 5.0, 255, 255, 255, 255, 1, 1.0, 0.5, 1.0);
	Worn_UsedSound(sound); // worn here, also when nobody wants to hear it
	s_iRemOwner = GetClientUserId(client);
	int listeners = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		s_bRemHears[i] = Rem_Wants(i, client);
		if (!s_bRemHears[i])
		{
			continue;
		}
		listeners++;
		if (!(GetClientButtons(i) & IN_SCORE))
		{
			ShowSyncHudText(i, g_hRemHud, "%sPlaying %N's REM\n%s", prefix, client, remName);
		}
		Effects_PrintItemMessage(i, message);
		Sound_ToClient(sound, i, _, REM_VOLUME);
		if (i != client)
		{
			Rem_Tell(i);
		}
	}
	// One line per REM in the SourceMod log, no player details: shows that round-end REMs play (titantf/titan#118), and for how many.
	LogMessage("Played REM %s at round end%s for %d players at %.1f of their volume", g_sRem[client][slot], encore ? " (encore)" : "", listeners, REM_VOLUME);
	return true;
}

public Action Event_RemBlockAnnouncer(Event event, const char[] name, bool dontBroadcast)
{
	char audio[40];
	event.GetString("sound", audio, sizeof(audio));
	if (StrEqual(audio, "Game.YourTeamWon") || StrEqual(audio, "Game.YourTeamLost"))
	{
		return Plugin_Handled;
	}
	return Plugin_Continue;
}
