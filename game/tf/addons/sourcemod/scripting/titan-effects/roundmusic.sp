// titan-effects: Round Music (#305). The equipped Round Music loops for its owner
// only, while they are alive and outside their spawn room and the round runs.
// It stops when they die, change team, disconnect, or the round or the map
// ends. The tracks are TF2's own (stocksounds.sp), so nobody downloads
// anything, but the `mute` and volume settings count as for every item sound.
//
// It plays at a part of the volume, as footsteps and voices matter more, and
// waits for Upgrade Station Music and Round Start Music. In Slender Fortress it
// stays quiet: there you listen for the boss.

// A stop message silences only one playing copy of a sample (#650): the loop
// timer can start the next copy just before the last one ends, so two.
#define ROUNDMUSIC_STOPS 2
#define ROUNDMUSIC_CHECK_SECONDS 0.5
/** Of the owner's own volume. */
#define ROUNDMUSIC_VOLUME 0.5

/** The sample playing and the volume it was started at; "" = silent. */
char g_sRoundMusicPlaying[MAXPLAYERS + 1][EFFECT_FN_LEN];
float g_fRoundMusicVolume[MAXPLAYERS + 1];
/** The track announced on this map: not again after every death. */
char g_sRoundMusicShown[MAXPLAYERS + 1][EFFECT_FN_LEN];
Handle g_hRoundMusicTimer[MAXPLAYERS + 1];

void RoundMusic_Init()
{
	HookEvent("player_death", Event_RoundMusicDeath);
	HookEvent("player_team", Event_RoundMusicTeam);
	HookEvent("teamplay_round_win", Event_RoundMusicOver, EventHookMode_PostNoCopy);
}

void RoundMusic_OnMapStart()
{
	// Map-change timers are gone (TIMER_FLAG_NO_MAPCHANGE); forget their handles.
	for (int client = 1; client <= MaxClients; client++)
	{
		RoundMusic_Reset(client);
	}
	CreateTimer(ROUNDMUSIC_CHECK_SECONDS, Timer_RoundMusicCheck, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

void RoundMusic_Reset(int client)
{
	g_hRoundMusicTimer[client] = null;
	g_sRoundMusicPlaying[client][0] = '\0';
	g_sRoundMusicShown[client][0] = '\0';
}

public Action Timer_RoundMusicCheck(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_sRoundMusic[client][0] != '\0' || g_sRoundMusicPlaying[client][0] != '\0')
		{
			RoundMusic_Update(client);
		}
	}
	return Plugin_Continue;
}

public void Event_RoundMusicDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client != 0 && !(event.GetInt("death_flags") & 32)) // not a Dead Ringer feign
	{
		RoundMusic_Stop(client);
	}
}

public void Event_RoundMusicTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client != 0)
	{
		RoundMusic_Stop(client);
	}
}

/** The round is over: the round's end has its own music. */
public void Event_RoundMusicOver(Event event, const char[] name, bool dontBroadcast)
{
	RoundMusic_StopAll();
}

/** The loadout or the settings changed: play, restart or stop to match. */
void RoundMusic_OnLoadoutChanged(int client)
{
	if (g_sRoundMusicPlaying[client][0] != '\0'
		&& (!StrEqual(g_sRoundMusic[client], g_sRoundMusicPlaying[client])
			|| g_Settings[client].volume != g_fRoundMusicVolume[client]))
	{
		RoundMusic_Stop(client);
	}
	RoundMusic_Update(client);
}

/** The round runs; an arena's and sudden death's running state is "stalemate". */
static bool RoundMusic_RoundRuns()
{
	RoundState state = GameRules_GetRoundState();
	return (state == RoundState_RoundRunning || state == RoundState_Stalemate) && !TitanSlender_IsRunning();
}

/** `client` has one, wants to hear it and is in the fight. */
static bool RoundMusic_MayPlay(int client)
{
	return g_sRoundMusic[client][0] != '\0' && g_Settings[client].music && !g_Settings[client].mute && g_Settings[client].volume > 0.0
		&& IsPlayerAlive(client) && GetClientTeam(client) > 1 && RoundMusic_RoundRuns()
		&& !UpgradeMusic_IsPlaying(client) && !RoundStart_IsPlaying(client)
		&& !SpawnMusic_InOwnSpawn(client);
}

/** Starts or stops the music to match where the player is. */
void RoundMusic_Update(int client)
{
	if (!Effects_IsHuman(client))
	{
		return;
	}
	if (!RoundMusic_MayPlay(client))
	{
		RoundMusic_Stop(client);
		return;
	}
	if (g_sRoundMusicPlaying[client][0] != '\0')
	{
		return;
	}
	strcopy(g_sRoundMusicPlaying[client], sizeof(g_sRoundMusicPlaying[]), g_sRoundMusic[client]);
	g_fRoundMusicVolume[client] = g_Settings[client].volume;
	if (!StrEqual(g_sRoundMusicShown[client], g_sRoundMusic[client]))
	{
		strcopy(g_sRoundMusicShown[client], sizeof(g_sRoundMusicShown[]), g_sRoundMusic[client]);
		RoundMusic_Announce(client);
		// No player details: shows that the music plays, once per track and map.
		LogMessage("Round music started: %s", g_sRoundMusic[client]);
	}
	RoundMusic_Play(client);
	if (g_fRoundMusicLength[client] > 0.0)
	{
		g_hRoundMusicTimer[client] = CreateTimer(g_fRoundMusicLength[client], Timer_RoundMusicLoop, GetClientUserId(client), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

static void RoundMusic_Announce(int client)
{
	char color[16];
	TitanItems_RarityColor(g_sRoundMusicQuality[client], color, sizeof(color));
	char title[EFFECT_NAME_LEN];
	strcopy(title, sizeof(title), g_sRoundMusicName[client]);
	Titan_RemoveHexColors(title, sizeof(title));
	char message[256];
	Format(message, sizeof(message), "%sNow Playing: \x07%s%s", C_WHITE, color, title);
	Effects_PrintItemMessage(client, message);
}

static void RoundMusic_Play(int client)
{
	Rem_GiveWay(client);
	Sound_Precache(g_sRoundMusicPlaying[client]);
	EmitSoundToClient(client, g_sRoundMusicPlaying[client], client, SNDCHAN_ROUNDMUSIC, _, _, g_fRoundMusicVolume[client] * ROUNDMUSIC_VOLUME, 100);
}

public Action Timer_RoundMusicLoop(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || g_hRoundMusicTimer[client] != timer || g_sRoundMusicPlaying[client][0] == '\0')
	{
		return Plugin_Stop;
	}
	RoundMusic_Play(client);
	return Plugin_Continue;
}

/**
 * Stops the loop and the playing copies. The pending timer is not killed (see
 * Dispenser_Stop, #50): a timer that no longer owns its slot stops itself.
 */
void RoundMusic_Stop(int client)
{
	if (client < 1 || client > MaxClients)
	{
		return;
	}
	g_hRoundMusicTimer[client] = null;
	if (g_sRoundMusicPlaying[client][0] != '\0' && IsClientInGame(client))
	{
		for (int i = 0; i < ROUNDMUSIC_STOPS; i++)
		{
			StopSound(client, SNDCHAN_ROUNDMUSIC, g_sRoundMusicPlaying[client]);
		}
	}
	g_sRoundMusicPlaying[client][0] = '\0';
}

void RoundMusic_StopAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		RoundMusic_Stop(client);
	}
}
