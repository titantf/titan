// titan-players: AFK players sit out arena modes (#1210). On Slender Fortress,
// VS Saxton Hale / Freak Fortress, Deathrun, Dodgeball, Prop Hunt and The Hidden
// (#3844: it picks the Hidden from RED and BLU), and on the arena maps of Class
// Wars, Minigames and MW2, a player marked AFK (idle system or !afk) moves to
// spectator. The mode plugins only spawn, queue and
// count players on RED/BLU (SF2 IsClientParticipating and its queue, the
// FF2/VSH boss queue, the Deathrun activator pick, Dodgeball and
// arena last-player checks), so an AFK player no longer spawns, can't be
// picked as boss or activator and doesn't count as a team's last player.
// Moving, `!afk` again or picking a team brings them back with
// "jointeam auto" (the mode's own team rules apply); they play from the next
// round. Every skip and return is a "titan-players: arena AFK" log line.
// Where a bot can play the mode for the player (titan-autoplay, #1417) they
// stay on their team instead.
// Freak Fortress 2 clears its bosses at a round's start only on RED and BLU, so
// a boss who goes to spectator also stops being one here, as FF2's own
// "spectate" command does it. Else they still were a boss in the next round,
// next to the new one, and could not join a team (#3268).
// Who got out of a Slender Fortress round has won it only while they are on the
// team, so they stay as a ghost until the round is over (#3469).
// A prop in Prop Hunt hides by standing still, so a living one stays until the round
// is over; who is still AFK when the next one starts sits out then.

native int FF2_GetBossIndex(int client);
native int FF2R_CreateBoss(int client); // without a config it removes the boss

/** After the round's end, when everybody has their XP for it. */
#define ARENA_AFK_ROUND_OVER 1.0
#define ARENA_AFK_GAMETYPE 4 // m_nGameType: TF_GAMETYPE_ARENA

static bool g_bArenaBenched[MAXPLAYERS + 1];
static bool g_bArenaAnnounced;

/** Only Freak Fortress 2 has these. Call from AskPluginLoad2. */
void ArenaAfk_MarkOptional()
{
	MarkNativeAsOptional("FF2_GetBossIndex");
	MarkNativeAsOptional("FF2R_CreateBoss");
}

void ArenaAfk_Init()
{
	AddCommandListener(ArenaAfk_OnJoinTeam, "jointeam");
	AddCommandListener(ArenaAfk_OnJoinTeam, "autoteam");
	HookEvent("teamplay_round_start", ArenaAfk_OnRoundStart, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_win", ArenaAfk_OnRoundWin, EventHookMode_PostNoCopy);
}

void ArenaAfk_OnMapStart()
{
	g_bArenaAnnounced = false;
}

void ArenaAfk_OnClientReset(int client)
{
	g_bArenaBenched[client] = false;
}

/** Arena-style modes: no late spawns, one boss or activator, last-player rules. */
static bool ArenaAfk_IsArena()
{
	if (!Players_IsNormalMode() || Players_ServerTypeContains("Dodgeball") || Players_ServerTypeContains("The Hidden"))
	{
		return true;
	}
	char mode[64];
	ArenaAfk_Mode(mode, sizeof(mode));
	return ArenaAfk_OneLife(GameRules_GetProp("m_nGameType") == ARENA_AFK_GAMETYPE, mode);
}

static void ArenaAfk_Mode(char[] mode, int maxlen)
{
	ConVar cv = FindConVar("sm_servertype");
	if (cv == null)
	{
		strcopy(mode, maxlen, "?");
		return;
	}
	cv.GetString(mode, maxlen);
}

/** Out through the exit of a Slender Fortress round that still runs. The mode forgets it in spectator. */
static bool ArenaAfk_GotOut(int client)
{
	return TitanSlender_RoundRuns(TitanSlender_Round()) && SF2_DidClientEscape(client);
}

/** A living prop in Prop Hunt: to stand still is how they hide, and the round has a time limit. */
static bool ArenaAfk_Hides(int client)
{
	return IsPlayerAlive(client) && GetClientTeam(client) == view_as<int>(TFTeam_Red) && Players_ServerTypeContains("Prop Hunt");
}

/** Called by Idle_SetAway once the player is AFK. */
void ArenaAfk_OnAway(int client)
{
	if (!ArenaAfk_IsArena() || GetClientTeam(client) <= view_as<int>(TFTeam_Spectator))
	{
		return;
	}
	if (TitanAutoplay_Will(client))
	{
		LogMessage("titan-players: arena AFK stays %L: autoplay plays for them (#1417)", client);
		return;
	}
	if (ArenaAfk_GotOut(client))
	{
		LogMessage("titan-players: arena AFK stays %L: got out, sits out when the round is over (#3469)", client);
		return;
	}
	if (ArenaAfk_Hides(client))
	{
		LogMessage("titan-players: arena AFK stays %L: a living prop, sits out from the next round", client);
		return;
	}
	ArenaAfk_Bench(client, "went AFK");
}

/** Called by Idle_SetBack once the player is back. */
void ArenaAfk_OnBack(int client)
{
	if (!g_bArenaBenched[client])
	{
		return;
	}
	g_bArenaBenched[client] = false;
	if (GetClientTeam(client) != view_as<int>(TFTeam_Spectator))
	{
		return;
	}
	char mode[64];
	ArenaAfk_Mode(mode, sizeof(mode));
	LogMessage("titan-players: arena AFK back %L, rejoins a team (mode=%s, #1210)", client, mode);
	FakeClientCommandEx(client, "jointeam auto");
}

static bool ArenaAfk_IsFF2Boss(int client)
{
	return GetFeatureStatus(FeatureType_Native, "FF2_GetBossIndex") == FeatureStatus_Available
		&& GetFeatureStatus(FeatureType_Native, "FF2R_CreateBoss") == FeatureStatus_Available
		&& FF2_GetBossIndex(client) >= 0;
}

static void ArenaAfk_Bench(int client, const char[] why)
{
	int team = GetClientTeam(client);
	bool alive = IsPlayerAlive(client);
	g_bArenaBenched[client] = true;
	ChangeClientTeam(client, view_as<int>(TFTeam_Spectator));
	bool boss = ArenaAfk_IsFF2Boss(client);
	if (boss)
	{
		FF2R_CreateBoss(client); // after the move: FF2 gives a living player new weapons
	}
	char mode[64];
	ArenaAfk_Mode(mode, sizeof(mode));
	LogMessage("titan-players: arena AFK skip %L %s: team %d -> spectator, alive=%d, boss=%d; no spawn, boss or activator pick, round count (mode=%s, #1210)",
		client, why, team, alive, boss, mode);
	Titan_PrintToChat(client, "You are AFK, so you sit out the rounds in spectator. Move or type !afk to play again.");
}

/** A player who picks a team by hand is back (the mode's team rules still apply). */
public Action ArenaAfk_OnJoinTeam(int client, const char[] command, int argc)
{
	if (Players_IsHuman(client) && g_bArenaBenched[client])
	{
		g_bArenaBenched[client] = false;
		Idle_Return(client);
	}
	return Plugin_Continue;
}

/** Fallback before the mode picks its boss and players: bench anyone AFK still on a team. */
public void ArenaAfk_OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	if (!ArenaAfk_IsArena())
	{
		return;
	}
	if (!g_bArenaAnnounced)
	{
		g_bArenaAnnounced = true;
		char mode[64];
		ArenaAfk_Mode(mode, sizeof(mode));
		LogMessage("titan-players: arena AFK skip on (mode=%s): AFK players sit out in spectator (#1210)", mode);
	}
	ArenaAfk_BenchAll("is AFK at round start");
}

/** Slender Fortress: who got out and went AFK sits out from now on. */
public void ArenaAfk_OnRoundWin(Event event, const char[] name, bool dontBroadcast)
{
	if (TitanSlender_IsRunning())
	{
		CreateTimer(ARENA_AFK_ROUND_OVER, Timer_ArenaAfkRoundOver, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_ArenaAfkRoundOver(Handle timer)
{
	if (TitanSlender_Round() == TitanSlender_Outro)
	{
		ArenaAfk_BenchAll("is AFK after the round");
	}
	return Plugin_Stop;
}

static void ArenaAfk_BenchAll(const char[] why)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Players_IsHuman(i) && Idle_IsIdle(i) && GetClientTeam(i) > view_as<int>(TFTeam_Spectator)
			&& !TitanAutoplay_Will(i))
		{
			ArenaAfk_Bench(i, why);
		}
	}
}
