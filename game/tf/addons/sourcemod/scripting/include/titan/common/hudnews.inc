// A few seconds of news at TITAN_HUD_NEWS_Y that never stand on the "Wave 3 of 7" of titan-mvm (titantf/titan#3423). That
// text is another plugin's, so neither takes the other's place: two texts at one height cannot be read. News that comes
// while the wave text shows waits for it, and news that is up when a wave starts goes away and comes back after it.
// One text per plugin and player: a newer one takes the place of an older one.
#if defined _titan_common_hudnews_included
 #endinput
#endif
#define _titan_common_hudnews_included

#include <titan/common/hudplace>

/** How long news stays. */
#define TITAN_NEWS_SECONDS 5.0
/** The wave text of titan-mvm/wave.sp: five seconds, and a moment to fade. */
#define TITAN_NEWS_WAVE_SECONDS 5.6

static Handle s_hNewsHud;
static float s_flNewsWaveEnds;               // engine time the wave text is gone
static float s_flNewsEnds[MAXPLAYERS + 1];   // engine time a player's news is gone
static int s_iNewsUser[MAXPLAYERS + 1];      // whose news that is: a slot gets the next player
static int s_iNewsColor[MAXPLAYERS + 1][4];
static bool s_bNewsWaits[MAXPLAYERS + 1];
static char s_sNews[MAXPLAYERS + 1][192];

/** Once, in OnPluginStart. */
stock void TitanNews_Init()
{
	s_hNewsHud = CreateHudSynchronizer();
	HookEventEx("mvm_begin_wave", TitanNews_OnWave, EventHookMode_PostNoCopy);
}

/** `text` for one player, now or right after the wave text. */
stock void TitanNews_Show(int client, const int color[4], const char[] text)
{
	s_iNewsUser[client] = GetClientUserId(client);
	s_iNewsColor[client] = color;
	strcopy(s_sNews[client], sizeof(s_sNews[]), text);
	TitanNews_Next(client);
}

/** Draws what a player has, or lets it wait. */
static stock void TitanNews_Next(int client)
{
	float wait = s_flNewsWaveEnds - GetEngineTime();
	s_bNewsWaits[client] = wait > 0.0;
	if (s_bNewsWaits[client])
	{
		CreateTimer(wait, TitanNews_Timer, s_iNewsUser[client], TIMER_FLAG_NO_MAPCHANGE);
		return;
	}
	s_flNewsEnds[client] = GetEngineTime() + TITAN_NEWS_SECONDS;
	SetHudTextParamsEx(-1.0, TITAN_HUD_NEWS_Y, TITAN_NEWS_SECONDS, s_iNewsColor[client], { 0, 0, 0, 0 }, 2, 0.1, 0.1, 0.1);
	ShowSyncHudText(client, s_hNewsHud, "%s", s_sNews[client]);
}

public Action TitanNews_Timer(Handle timer, int userId)
{
	int client = GetClientOfUserId(userId);
	// Two texts in one wait: the first timer shows the newer one, the second has nothing left.
	if (client != 0 && IsClientInGame(client) && s_iNewsUser[client] == userId && s_bNewsWaits[client])
	{
		TitanNews_Next(client);
	}
	return Plugin_Stop;
}

public void TitanNews_OnWave(Event event, const char[] name, bool dontBroadcast)
{
	float now = GetEngineTime();
	s_flNewsWaveEnds = now + TITAN_NEWS_WAVE_SECONDS;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_flNewsEnds[client] > now && IsClientInGame(client) && s_iNewsUser[client] == GetClientUserId(client))
		{
			s_flNewsEnds[client] = 0.0;
			ClearSyncHud(client, s_hNewsHud);
			TitanNews_Next(client);
		}
	}
}
