// titan-consumables: the Fireworks Finale (titantf/titan#935). A used one waits for
// the end of the round. Then fireworks go up for ROUNDFIRE_SHOTS * ROUNDFIRE_TICK
// seconds from where the user stands, or where they died. Particles and sounds of
// TF2 only: no damage, and the round's own end, music and timer are not touched.
//
// Not the Fireworks Show (fireworks.sp, over the whole map at once) and not the
// Grand Finale (finale.sp, the RTD effect).
//
// One per player at a time. It is kept until a round ends, also when the round
// starts again without a winner, and is lost when the user leaves. When the map ends
// first it is refunded (Results_RefundHeld).
// A burst ends with its time, the next round, the map and the plugin.

#define ROUNDFIRE_SHOTS 7      // 4.2 s: the next round starts after 5 (#7064)
#define ROUNDFIRE_TICK 0.6
#define ROUNDFIRE_PER_TICK 6   // rockets at once, however many players fire
#define ROUNDFIRE_LIFE 4.0     // seconds, longer than each effect below
#define ROUNDFIRE_LAUNCH "weapons/flare_detonator_launch.wav"

static const char s_sRoundFireEffects[][] = {
	"mini_fireworks",
	"utaunt_firework_red_stars3",
	"taunt_conga_fireworks01",
	"utaunt_firework_blue_stars3",
	"taunt_conga_fireworks02",
};

static const char s_sRoundFireSounds[][] = {
	"items/summer/summer_fireworks1.wav",
	"items/summer/summer_fireworks2.wav",
	"items/summer/summer_fireworks3.wav",
	"items/summer/summer_fireworks4.wav",
};

static bool s_bRoundFireArmed[MAXPLAYERS + 1];
static float s_flRoundFireAt[MAXPLAYERS + 1][3]; // where the user used it or died last
static Handle s_hRoundFireTimer;
static int s_iRoundFireShots;                    // done in the running burst
static int s_iRoundFireFrom;                     // places in s_flRoundFireFrom
static int s_iRoundFireNext;
static float s_flRoundFireFrom[MAXPLAYERS + 1][3];

void RoundFire_Init()
{
	HookEvent("teamplay_round_win", RoundFire_OnRoundEnd, EventHookMode_PostNoCopy);
	HookEventEx("teamplay_round_stalemate", RoundFire_OnRoundEnd, EventHookMode_PostNoCopy);
	HookEventEx("arena_win_panel", RoundFire_OnRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", RoundFire_OnRoundStart, EventHookMode_PostNoCopy);
}

void RoundFire_Precache()
{
	for (int i = 0; i < sizeof(s_sRoundFireEffects); i++)
	{
		Titan_PrecacheParticle(s_sRoundFireEffects[i]);
	}
	for (int i = 0; i < sizeof(s_sRoundFireSounds); i++)
	{
		PrecacheSound(s_sRoundFireSounds[i]);
	}
	PrecacheSound(ROUNDFIRE_LAUNCH);
}

/** Refusals before the consume: the Fireworks Finale is not spent. */
bool RoundFire_CheckUsable(int client)
{
	if (s_bRoundFireArmed[client])
	{
		Titan_PrintPlain(client, "\x07FF4040Your Fireworks Finale already waits for the end of the round. The item was not consumed.");
		return false;
	}
	return true;
}

/** Applied consume. False = refund. */
bool RoundFire_Apply(int client)
{
	if (s_bRoundFireArmed[client])
	{
		return false;
	}
	s_bRoundFireArmed[client] = true;
	GetClientAbsOrigin(client, s_flRoundFireAt[client]);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s got a \x0700AA4CFireworks Finale\x01 ready for the end of the round!", name);
	LogMessage("Fireworks Finale: %L has one ready", client);
	return true;
}

public void RoundFire_OnRoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	// arena_win_panel comes with teamplay_round_win: nobody is armed the second time.
	int before = s_iRoundFireFrom;
	if (s_hRoundFireTimer == null)
	{
		before = 0;
		s_iRoundFireFrom = 0;
		s_iRoundFireNext = 0;
	}
	char user[TITAN_CHAT_NAME_BYTES];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!s_bRoundFireArmed[client])
		{
			continue;
		}
		s_bRoundFireArmed[client] = false;
		if (!Cons_IsHuman(client) || s_iRoundFireFrom >= sizeof(s_flRoundFireFrom))
		{
			continue;
		}
		if (IsPlayerAlive(client))
		{
			GetClientAbsOrigin(client, s_flRoundFireAt[client]);
		}
		s_flRoundFireFrom[s_iRoundFireFrom++] = s_flRoundFireAt[client];
		TitanChat_StyledName(client, user, sizeof(user));
		Titan_PrintPlainAll("The \x0700AA4CFireworks Finale\x01 of %s\x01 goes up!", user);
		LogMessage("Fireworks Finale: the one of %L goes up at %.0f %.0f %.0f", client, s_flRoundFireAt[client][0], s_flRoundFireAt[client][1], s_flRoundFireAt[client][2]);
	}
	if (s_iRoundFireFrom == before)
	{
		return;
	}
	s_iRoundFireShots = 0;
	if (s_hRoundFireTimer == null)
	{
		s_hRoundFireTimer = CreateTimer(ROUNDFIRE_TICK, Timer_RoundFire, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_RoundFire(Handle timer)
{
	int rockets = s_iRoundFireFrom < ROUNDFIRE_PER_TICK ? s_iRoundFireFrom : ROUNDFIRE_PER_TICK;
	for (int i = 0; i < rockets && Cons_HasRoom(); i++)
	{
		RoundFire_Rocket(s_iRoundFireNext % s_iRoundFireFrom);
		s_iRoundFireNext++;
	}
	if (++s_iRoundFireShots >= ROUNDFIRE_SHOTS)
	{
		s_hRoundFireTimer = null;
		LogMessage("Fireworks Finale: over, %d players fired", s_iRoundFireFrom);
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

/** One rocket: a launch on the ground and a burst above it, under the ceiling. */
static void RoundFire_Rocket(int from)
{
	float ground[3], sky[3];
	ground = s_flRoundFireFrom[from];
	ground[2] += 40.0;
	sky[0] = ground[0] + GetRandomFloat(-140.0, 140.0);
	sky[1] = ground[1] + GetRandomFloat(-140.0, 140.0);
	sky[2] = ground[2] + GetRandomFloat(170.0, 380.0);
	TR_TraceRayFilter(ground, sky, MASK_SOLID, RayType_EndPoint, Cons_TraceIgnorePlayers);
	if (TR_DidHit())
	{
		float hit[3];
		TR_GetEndPosition(hit);
		for (int i = 0; i < 3; i++)
		{
			sky[i] = ground[i] + (hit[i] - ground[i]) * 0.85; // in the room, not in the wall
		}
	}
	EmitSoundToAll(ROUNDFIRE_LAUNCH, SOUND_FROM_WORLD, SNDCHAN_AUTO, SNDLEVEL_NORMAL, SND_NOFLAGS, 0.6, SNDPITCH_NORMAL, -1, ground);
	Cons_Particle(sky, s_sRoundFireEffects[GetRandomInt(0, sizeof(s_sRoundFireEffects) - 1)], ROUNDFIRE_LIFE);
	EmitSoundToAll(s_sRoundFireSounds[GetRandomInt(0, sizeof(s_sRoundFireSounds) - 1)], SOUND_FROM_WORLD, SNDCHAN_AUTO, SNDLEVEL_NORMAL, SND_NOFLAGS, 0.8, SNDPITCH_NORMAL, -1, sky);
}

/** Somebody who is dead at the round end fires from where they died. */
void RoundFire_OnDeath(int client)
{
	if (s_bRoundFireArmed[client])
	{
		GetClientAbsOrigin(client, s_flRoundFireAt[client]);
	}
}

/** The burst of the last round is over; the ones that wait are kept. */
public void RoundFire_OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	if (s_hRoundFireTimer != null)
	{
		Titan_ClearTimer(s_hRoundFireTimer);
		LogMessage("Fireworks Finale: stopped by the next round");
	}
}

/** The one of `client` waits for the end of the round. */
bool RoundFire_IsArmed(int client)
{
	return s_bRoundFireArmed[client];
}

void RoundFire_ResetClient(int client)
{
	if (s_bRoundFireArmed[client])
	{
		s_bRoundFireArmed[client] = false;
		LogMessage("Fireworks Finale: the one of slot %d is gone, the user left or the map ended", client);
	}
}

/** TIMER_FLAG_NO_MAPCHANGE closes the timer. */
void RoundFire_OnMapEnd()
{
	s_hRoundFireTimer = null;
	for (int client = 1; client <= MaxClients; client++)
	{
		RoundFire_ResetClient(client);
	}
}
