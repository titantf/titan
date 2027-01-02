// titan-effects: Round Start Music (#305). When a round starts, one random
// player who has it equipped is picked and everyone hears theirs, like REM at
// the round's end. The tracks are TF2's own (stocksounds.sp), so nobody
// downloads anything.
//
// Heard by every player who has Custom Item Sounds and Round Start Music on, at
// a part of their own volume. Spawn Music and Round Music wait until it is over.
// Not in Mann vs. Machine, where the game plays its own music on every wave,
// and not in Slender Fortress, where silence is part of the mode.

/** At most one in this time, so the short rounds of an arena do not repeat it. */
#define ROUNDSTART_COOLDOWN 120.0
/** Of the listener's own volume: the whole server hears it, unasked. */
#define ROUNDSTART_VOLUME 0.6
/** The round's restart is over by then. */
#define ROUNDSTART_DELAY 1.0
#define ROUNDSTART_PREFIX "Round Start Music: "

/** The track that plays, and who hears it. */
static char s_sRoundStartPlaying[EFFECT_FN_LEN];
static bool s_bRoundStartHears[MAXPLAYERS + 1];
static float s_fRoundStartFreeAt;
static Handle s_hRoundStartEnd;

void RoundStart_Init()
{
	HookEvent("teamplay_round_start", Event_RoundStartMusic, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_win", Event_RoundStartMusicOver, EventHookMode_PostNoCopy);
}

void RoundStart_OnMapStart()
{
	// Map-change timers are gone (TIMER_FLAG_NO_MAPCHANGE); forget the handle.
	s_hRoundStartEnd = null;
	s_fRoundStartFreeAt = 0.0;
	s_sRoundStartPlaying[0] = '\0';
	for (int client = 1; client <= MaxClients; client++)
	{
		RoundStart_Reset(client);
	}
}

void RoundStart_Reset(int client)
{
	s_bRoundStartHears[client] = false;
}

/** Whether `client` hears it now (spawn music and round music wait for it). */
bool RoundStart_IsPlaying(int client)
{
	return s_bRoundStartHears[client];
}

public void Event_RoundStartMusic(Event event, const char[] name, bool dontBroadcast)
{
	CreateTimer(ROUNDSTART_DELAY, Timer_RoundStartMusic, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_RoundStartMusic(Handle timer)
{
	if (GetEngineTime() < s_fRoundStartFreeAt || Titan_IsMvM() || TitanSlender_IsRunning()
		|| GameRules_GetProp("m_bInWaitingForPlayers") != 0)
	{
		return Plugin_Stop;
	}
	int client = RoundStart_RandomOwner();
	if (client != 0)
	{
		RoundStart_Play(client);
	}
	return Plugin_Stop;
}

/** A random player in the round who has one equipped (0 when none). */
static int RoundStart_RandomOwner()
{
	int owners[MAXPLAYERS + 1];
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Effects_IsHuman(i) && GetClientTeam(i) > 1 && g_sRoundStartMusic[i][0] != '\0')
		{
			owners[count++] = i;
		}
	}
	return count == 0 ? 0 : owners[GetRandomInt(0, count - 1)];
}

static bool RoundStart_Wants(int client)
{
	return Effects_IsHuman(client) && g_Settings[client].music && g_Settings[client].roundStartMusic
		&& !g_Settings[client].mute && g_Settings[client].volume > 0.0;
}

static void RoundStart_Play(int owner)
{
	RoundStart_StopAll();
	strcopy(s_sRoundStartPlaying, sizeof(s_sRoundStartPlaying), g_sRoundStartMusic[owner]);
	s_fRoundStartFreeAt = GetEngineTime() + ROUNDSTART_COOLDOWN;
	Sound_Precache(s_sRoundStartPlaying);

	char title[EFFECT_NAME_LEN];
	strcopy(title, sizeof(title), g_sRoundStartMusicName[owner]);
	Titan_RemoveHexColors(title, sizeof(title));
	ReplaceString(title, sizeof(title), ROUNDSTART_PREFIX, "");
	char color[16];
	TitanItems_RarityColor(g_sRoundStartMusicQuality[owner], color, sizeof(color));
	char message[512], name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(owner, name, sizeof(name), C_WHITE);
	Format(message, sizeof(message), "%sPlaying %s's Round Start Music: \x07%s%s", C_WHITE, name, color, title);

	SetHudTextParams(-1.0, TITAN_HUD_MUSIC_Y, 10.0, 255, 255, 255, 255, 1, 1.0, 0.5, 1.0);
	int listeners = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!RoundStart_Wants(i))
		{
			continue;
		}
		listeners++;
		s_bRoundStartHears[i] = true;
		Rem_GiveWay(i);
		SpawnMusic_Update(i); // it gives way
		RoundMusic_Update(i);
		EmitSoundToClient(i, s_sRoundStartPlaying, i, SNDCHAN_ROUNDSTART, _, _, g_Settings[i].volume * ROUNDSTART_VOLUME, 100);
		if (!(GetClientButtons(i) & IN_SCORE))
		{
			// The line of REM: a round never starts and ends at once.
			ShowSyncHudText(i, g_hRemHud, "Playing %N's Round Start Music\n%s", owner, title);
		}
		Effects_PrintItemMessage(i, message);
	}
	// Some of the files loop by themselves, so every track is stopped at its end.
	s_hRoundStartEnd = CreateTimer(g_fRoundStartMusicLength[owner], Timer_RoundStartMusicEnd, _, TIMER_FLAG_NO_MAPCHANGE);
	// No player details: shows that the music plays, and for how many.
	LogMessage("Played round start music %s for %d players", s_sRoundStartPlaying, listeners);
}

public Action Timer_RoundStartMusicEnd(Handle timer)
{
	if (timer == s_hRoundStartEnd)
	{
		RoundStart_StopAll();
	}
	return Plugin_Stop;
}

/** The round is over: the round's end has its own music. */
public void Event_RoundStartMusicOver(Event event, const char[] name, bool dontBroadcast)
{
	RoundStart_StopAll();
}

/** The settings changed: who turned it off stops hearing it at once. */
void RoundStart_OnLoadoutChanged(int client)
{
	if (s_bRoundStartHears[client] && !RoundStart_Wants(client))
	{
		RoundStart_Stop(client);
	}
}

static void RoundStart_Stop(int client)
{
	if (s_bRoundStartHears[client] && IsClientInGame(client))
	{
		StopSound(client, SNDCHAN_ROUNDSTART, s_sRoundStartPlaying);
	}
	s_bRoundStartHears[client] = false;
}

/** A pending end timer that no longer owns the handle does nothing. */
void RoundStart_StopAll()
{
	s_hRoundStartEnd = null;
	for (int client = 1; client <= MaxClients; client++)
	{
		RoundStart_Stop(client);
	}
	s_sRoundStartPlaying[0] = '\0';
}
