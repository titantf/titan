// titan-missions: a contract's points sound like TF2's control points (#1570).
// Stock TF2 sounds only (game_sounds.txt), so players download nothing:
//   a team starts capturing   Hologram.Start        from the point
//   contested                 Hologram.Interrupted  from the point
//   falls back, left alone    Hologram.Stop         from the point
//   captured, goal reached    Hologram.Stop from the point, and TF2's own
//                             capture sound (Hud.PointCaptured) for everyone
// with the announcer's "Success!" for the team that did it and the failure line
// for the team that lost it. Those two name no control point: "we have captured
// the control point" would be heard as one of the match's own. The announcer
// also stays silent right after a real point, flag or round event.
// The capture sound takes the place of the generic end sound. The rules are in
// sidequest-point-sound-rules.sp; each kind's tick reports its point here.

#define SQ_POINT_SOUND_START "misc/hologram_start.wav"
#define SQ_POINT_SOUND_BLOCKED "misc/hologram_malfunction.wav"
#define SQ_POINT_SOUND_STOP "misc/hologram_stop.wav"
#define SQ_POINT_SOUND_CAPTURED "ui/scored.wav"
#define SQ_POINT_VO_SUCCESS "vo/announcer_success.mp3"
#define SQ_POINT_VO_FAILURE "vo/announcer_failure.mp3"
#define SQ_POINT_LEVEL 73         // both as in TF2's own Hologram.* entries
#define SQ_POINT_VOLUME 0.7
#define SQ_POINT_REAL_QUIET 6.0   // seconds the announcer leaves to the match
#define SQ_POINT_SLOTS 2          // the defend race has a spot for each team

static const char g_sSqPointEvents[][] =
{
	"teamplay_point_startcapture", "teamplay_point_captured", "teamplay_capture_blocked", "teamplay_flag_event",
	"teamplay_round_win", "teamplay_round_start", "teamplay_setup_finished", "teamplay_overtime_begin"
};

static int s_iSqPointLast[SQ_POINT_SLOTS];      // the state each point last sounded in
static float s_flSqPointAt[SQ_POINT_SLOTS];     // game time of that sound
static float s_flSqPointReal;                   // game time of the match's last own objective event

/** Called once from the plugin start. */
void SideQuestPoint_Init()
{
	for (int i = 0; i < sizeof(g_sSqPointEvents); i++)
	{
		HookEventEx(g_sSqPointEvents[i], SideQuestPoint_OnReal, EventHookMode_PostNoCopy);
	}
}

void SideQuestPoint_OnMapStart()
{
	PrecacheSound(SQ_POINT_SOUND_START, true);
	PrecacheSound(SQ_POINT_SOUND_BLOCKED, true);
	PrecacheSound(SQ_POINT_SOUND_STOP, true);
	PrecacheSound(SQ_POINT_SOUND_CAPTURED, true);
	PrecacheSound(SQ_POINT_VO_SUCCESS, true);
	PrecacheSound(SQ_POINT_VO_FAILURE, true);
	s_flSqPointReal = 0.0;
	SideQuestPoint_End();
	LogMessage("Team contract points use TF2's control point sounds (#1570)");
}

/** The contract ended: the next one's points start silent. */
void SideQuestPoint_End()
{
	for (int slot = 0; slot < SQ_POINT_SLOTS; slot++)
	{
		s_iSqPointLast[slot] = 0;
		s_flSqPointAt[slot] = 0.0;
	}
}

public void SideQuestPoint_OnReal(Event event, const char[] name, bool dontBroadcast)
{
	s_flSqPointReal = GetGameTime();
}

static void SideQuestPoint_Emit(const char[] sound, const float at[3])
{
	float from[3];
	SideQuestDuel_Copy(from, at);
	from[2] += 16.0;
	EmitSoundToAll(sound, SOUND_FROM_WORLD, SNDCHAN_STATIC, SQ_POINT_LEVEL, SND_NOFLAGS, SQ_POINT_VOLUME, SNDPITCH_NORMAL, -1, from);
}

/** Every tick of a point at `at`: `holder` is the team capturing it (0 nobody). Only a change makes a sound. */
void SideQuestPoint_TickAt(const float at[3], int holder, bool contested, int slot = 0)
{
	int state = SideQuest_PointState(holder, contested);
	float now = GetGameTime();
	int change = SideQuest_PointChange(s_iSqPointLast[slot], state, now - s_flSqPointAt[slot]);
	if (change == SQ_POINT_QUIET)
	{
		return;
	}
	s_iSqPointLast[slot] = state;
	s_flSqPointAt[slot] = now;
	switch (change)
	{
		case SQ_POINT_START:
		{
			SideQuestPoint_Emit(SQ_POINT_SOUND_START, at);
		}
		case SQ_POINT_BLOCKED:
		{
			SideQuestPoint_Emit(SQ_POINT_SOUND_BLOCKED, at);
		}
		case SQ_POINT_FALLBACK:
		{
			SideQuestPoint_Emit(SQ_POINT_SOUND_STOP, at);
		}
	}
}

/** The same for the contract's own zone. */
void SideQuestPoint_Tick(int holder, bool contested)
{
	SideQuestPoint_TickAt(g_flSqZone, holder, contested);
}

/** Where the point of the contract that ends now is; `winner` is the team that took it. */
static void SideQuestPoint_Where(int winner, bool timeUp, float at[3])
{
	SideQuestDuel_Copy(at, g_flSqZone);
	switch (g_iSqKind)
	{
		case SQ_KIND_ESCORT:
		{
			if (g_bSqRace)
			{
				SideQuestDuel_Copy(at, g_flSqDuelSpot[winner]);
			}
		}
		case SQ_KIND_DEFEND:
		{
			if (g_bSqRace)
			{
				// Won before the clock: the other team's spot was taken.
				SideQuestDuel_Copy(at, g_flSqDuelSpot[timeUp ? winner : SideQuest_Enemy(winner)]);
			}
		}
		case SQ_KIND_CART:
		{
			SideQuestCart_Where(at);
		}
		case SQ_KIND_HEIST:
		{
			SideQuestHeist_Where(at);
		}
	}
}

/** The announcer's line for each team, for players with mission announcements on. */
static void SideQuestPoint_Announce(int winner, int loser)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client) || !g_bMissions[client])
		{
			continue;
		}
		int team = GetClientTeam(client);
		if (team == winner)
		{
			EmitSoundToClient(client, SQ_POINT_VO_SUCCESS);
		}
		else if (team == loser)
		{
			EmitSoundToClient(client, SQ_POINT_VO_FAILURE);
		}
	}
}

/**
 * The end of the running contract, before its state is cleared. Returns true
 * when a point was taken, held or reached and its sounds played; the generic
 * end sound then stays out.
 */
bool SideQuestPoint_Finish(bool won)
{
	bool timeUp = GetGameTime() >= g_flSqEndsAt;
	int winner = g_iSqTeam;
	int loser = g_bSqRace ? SideQuest_Enemy(g_iSqTeam) : 0;
	if (won)
	{
		if (!SideQuest_PointWon(g_iSqKind, g_bSqRace, timeUp, g_flSqRaceScore[winner]))
		{
			return false;
		}
	}
	else
	{
		// The enemy took the spot the team had to hold: that is a capture too.
		if (g_iSqKind != SQ_KIND_DEFEND || g_bSqRace || g_flSqProgress > 0.0)
		{
			return false;
		}
		winner = SideQuest_Enemy(g_iSqTeam);
		loser = g_iSqTeam;
	}
	float at[3];
	SideQuestPoint_Where(winner, timeUp, at);
	SideQuestPoint_Emit(SQ_POINT_SOUND_STOP, at);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client))
		{
			EmitSoundToClient(client, SQ_POINT_SOUND_CAPTURED);
		}
	}
	bool speaks = SideQuest_PointMaySpeak(GetGameTime(), s_flSqPointReal, SQ_POINT_REAL_QUIET);
	if (speaks)
	{
		SideQuestPoint_Announce(winner, loser);
	}
	LogMessage("Team contract %s: point taken by team %d, played %s and %s, announcer %s", g_sSqKindIds[g_iSqKind], winner,
		SQ_POINT_SOUND_STOP, SQ_POINT_SOUND_CAPTURED, speaks ? "on" : "silent (the match's own objective)");
	return true;
}
