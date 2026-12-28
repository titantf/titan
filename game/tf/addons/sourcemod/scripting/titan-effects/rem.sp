// titan-effects: round-end music (legacy titan/item/type/rem.sp). On a round
// win (or MvM mission complete) a random player of the winning team who has a
// REM equipped is picked and one of their REMs plays for everyone; the stock
// win/lose announcer music is blocked. An Encore Ticket (titantf/titan#928,
// held by titan-consumables) comes first: its holder's REM plays, win or lose.

#define REM_DIR_FORMAT "Titan2.1/Content/Items/24/%s.mp3"

Handle g_hRemHud;
/** The last REM played on this map; "" = none (Rem_Silence). */
static char s_sRemPlayed[PLATFORM_MAX_PATH];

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
}

/** Stops the round-end music for one player (Server Music turned off, #218). */
void Rem_Silence(int client)
{
	if (s_sRemPlayed[0] != '\0')
	{
		StopSound(client, SNDCHAN_AUTO, s_sRemPlayed);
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

/** Play one of the client's REMs for everyone; false when none can play. */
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

	SetHudTextParams(-1.0, TITAN_HUD_MUSIC_Y, 10.0, 255, 255, 255, 255, 1, 1.0, 0.5, 1.0);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Effects_IsHuman(i))
		{
			continue;
		}
		if (!(GetClientButtons(i) & IN_SCORE))
		{
			ShowSyncHudText(i, g_hRemHud, "%sPlaying %N's REM\n%s", prefix, client, remName);
		}
		Effects_PrintItemMessage(i, message);
		if (g_Settings[i].music)
		{
			Sound_ToClient(sound, i);
		}
	}
	// One line per REM in the SourceMod log, no player details: shows that round-end REMs play (titantf/titan#118).
	LogMessage("Played REM %s at round end%s", g_sRem[client][slot], encore ? " (encore)" : "");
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
