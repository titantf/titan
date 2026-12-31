// pets_tf2: no sparks of a pet's effect stay in the air (titantf/titan#5186).
// Many Unusual effects have sparks that never fade. A game removes them only when the effect ends the way of
// titan/effect-end.inc (#4448). Two moments did not come to that:
// - A player is no longer sent the effect: too far away, or others are nearer (title.sp). The sparks that their game
//   has then stay where the pet was, one group more each time. So the effect ends for everybody and starts again, at
//   most once in GLOW_AGAIN seconds for a pet.
// - A new round: the game removes every effect by itself. So they end just before it, and come back when it starts.

#define GLOW_AGAIN 5.0  // seconds
#define GLOW_PAUSE 10.0 // seconds without effects at most, when no new round starts after all

static bool s_Lost[MAXPLAYERS + 1];   // a player lost sight of the effects of this pet
static float s_Again[MAXPLAYERS + 1]; // when they may start again
static float s_PausedUntil;
static int s_Round;

/** OnPluginStart. */
void Glow_Init()
{
	HookEvent("teamplay_round_win", Event_GlowWin, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", Event_GlowStart, EventHookMode_PostNoCopy);
}

/** OnMapStart: the game time begins again. */
void Glow_MapStart()
{
	s_PausedUntil = 0.0;
	for (int i = 1; i <= MaxClients; i++)
	{
		s_Lost[i] = false;
		s_Again[i] = 0.0;
	}
}

/** No effect may start now: a new round would take it. */
bool Glow_Paused()
{
	return GetGameTime() < s_PausedUntil;
}

void Glow_Lost(int owner)
{
	s_Lost[owner] = true;
}

/** The effects of this pet have ended. */
void Glow_Forget(int owner)
{
	s_Lost[owner] = false;
}

/** Timer_Titles: the effects that a player lost sight of start again, while the server has room for old and new. */
void Glow_Renew()
{
	float now = GetGameTime();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!s_Lost[i] || now < s_Again[i])
			continue;
		if (FreeEdicts() <= (g_MvM ? PET_RESERVE_MVM : PET_RESERVE) + 2 * ACT_ROOM + MINIHAT_LIMIT + 1)
			return;
		s_Lost[i] = false;
		s_Again[i] = now + GLOW_AGAIN;
		Title_Renew(i);
		Hats_Renew(i);
	}
}

public void Event_GlowWin(Event event, const char[] name, bool dontBroadcast)
{
	CreateTimer(Titan_EffectsRoundEnd(), Timer_GlowRoundEnd, s_Round, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_GlowRoundEnd(Handle timer, int round)
{
	if (round != s_Round) // the new round came sooner
		return Plugin_Stop;
	s_PausedUntil = GetGameTime() + GLOW_PAUSE;
	for (int i = 1; i <= MaxClients; i++)
	{
		Title_Renew(i);
		Hats_Renew(i);
	}
	StrayLook_Dim();
	return Plugin_Stop;
}

public void Event_GlowStart(Event event, const char[] name, bool dontBroadcast)
{
	s_Round++;
	if (!Glow_Paused())
		return;
	s_PausedUntil = 0.0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i))
			continue;
		Hats_Keep(i);
		Title_Keep(i);
	}
}
