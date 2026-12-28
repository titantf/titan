// Breakthroughs (#150): XP for a streak on the server. The plugin only counts
// and says which one was reached (`economy.breakthrough`); the server sets the
// XP, keeps the daily limits and answers with the notice shown here. The goals
// come from the bootstrap (`boosts.breakthroughs`), pure.sp has the defaults.
//
// Kills, assists and damage count within one life, Last Survivor the active
// time of one visit to the server (a map change does not end it), Phantom Siege
// rounds or waves won in a row. AFK players, bots and a player the server plays
// for (titan-autoplay) reach nothing; Idle, zombie and bowling servers have none.
// On Slender Fortress getting out or living to the end is the win, being caught
// the loss; who waited for the next round keeps their streak.
// Kills come from progression.sp and damage from stats.sp, after their filters.

enum
{
	BreakthroughMode_Off = 0,
	BreakthroughMode_PvP,
	BreakthroughMode_MvM
}

#define BREAKTHROUGH_ROUND_MIN_SECONDS 60.0

static int s_iMode;
static int s_iGoal[Breakthrough_Count];
static int s_iMvmGoal[Breakthrough_Count];
/** Whose counters these are: the userid stays the same over a map change. */
static int s_iUser[MAXPLAYERS + 1];
static int s_iStreak[MAXPLAYERS + 1][Breakthrough_Count];
static bool s_bReached[MAXPLAYERS + 1][Breakthrough_Count];
/** A wave runs: the game also sends mvm_wave_failed when it loads a mission. */
static bool s_bWave;
/** Was in the running Slender round, also when the boss has them by now. */
static bool s_bSlenderRound[MAXPLAYERS + 1];

void Breakthroughs_Init()
{
	for (int streak = 0; streak < Breakthrough_Count; streak++)
	{
		s_iGoal[streak] = g_iBreakthroughGoals[streak];
		s_iMvmGoal[streak] = g_iBreakthroughMvmGoals[streak];
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Breakthroughs_OnClientPutInServer(client);
		}
	}
	HookEvent("player_death", Event_BreakthroughDeath);
	HookEvent("player_spawn", Event_BreakthroughSpawn);
	HookEvent("teamplay_round_win", Event_BreakthroughRoundWin);
	HookEvent("mvm_begin_wave", Event_BreakthroughWaveBegin);
	HookEvent("mvm_wave_complete", Event_BreakthroughWaveWon);
	HookEvent("mvm_mission_complete", Event_BreakthroughWaveWon);
	HookEvent("mvm_wave_failed", Event_BreakthroughWaveLost);
}

void Breakthroughs_OnMapStart()
{
	s_bWave = false;
	Breakthroughs_ForgetSlenderRound();
	Breakthroughs_ReadMode();
	CreateTimer(1.0, Timer_Breakthroughs, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** Also runs on every map change: only a new player starts at zero. */
void Breakthroughs_OnClientPutInServer(int client)
{
	int userid = GetClientUserId(client);
	if (userid != s_iUser[client])
	{
		s_iUser[client] = userid;
		for (int streak = 0; streak < Breakthrough_Count; streak++)
		{
			s_iStreak[client][streak] = 0;
			s_bReached[client][streak] = false;
		}
		s_bSlenderRound[client] = false;
	}
	Breakthroughs_NewLife(client);
}

/** The goals of the bootstrap `boosts` section; a missing one keeps what it had. */
void Breakthroughs_OnBootstrap()
{
	char path[64], id[32];
	for (int i = 0; i < Breakthrough_Count; i++)
	{
		Format(path, sizeof(path), "boosts.breakthroughs.%d.id", i);
		if (!TitanAPI_GetServerString(path, id, sizeof(id)))
		{
			return;
		}
		int streak = Breakthroughs_Find(id);
		if (streak == -1)
		{
			continue;
		}
		int value;
		Format(path, sizeof(path), "boosts.breakthroughs.%d.goal", i);
		if (TitanAPI_GetServerInt(path, value) && value > 0)
		{
			s_iGoal[streak] = value;
		}
		Format(path, sizeof(path), "boosts.breakthroughs.%d.mvmGoal", i);
		if (TitanAPI_GetServerInt(path, value) && value > 0)
		{
			s_iMvmGoal[streak] = value;
		}
	}
}

/* --------------------------------- counting -------------------------------- */

static void Breakthroughs_ReadMode()
{
	if (Gamemode_IsFarm() || Gamemode_IsZombie() || Gamemode_IsBowling())
	{
		s_iMode = BreakthroughMode_Off;
		return;
	}
	s_iMode = Gamemode_IsMvM() ? BreakthroughMode_MvM : BreakthroughMode_PvP;
}

static int Breakthroughs_Goal(int streak)
{
	return s_iMode == BreakthroughMode_MvM ? s_iMvmGoal[streak] : s_iGoal[streak];
}

/** A real player who plays now: not AFK, and not played by the server. */
static bool Breakthroughs_CanEarn(int client)
{
	return s_iMode != BreakthroughMode_Off && g_bApi && Economy_IsHuman(client)
		&& !Gamemode_IsIdle(client) && !TitanAutoplay_Is(client);
}

/** Robots count in Mann vs. Machine; elsewhere only real players who are not AFK. */
static bool Breakthroughs_IsRealEnemy(int victim)
{
	return s_iMode == BreakthroughMode_MvM || (!IsFakeClient(victim) && !Gamemode_IsIdle(victim));
}

static void Breakthroughs_NewLife(int client)
{
	for (int streak = Breakthrough_GalacticDestroyer; streak <= Breakthrough_MasterOfPrecision; streak++)
	{
		s_iStreak[client][streak] = 0;
		s_bReached[client][streak] = false;
	}
}

/** Adds to a streak and reports it once it reaches its goal. */
static void Breakthroughs_Add(int client, int streak, int amount)
{
	if (s_bReached[client][streak])
	{
		return;
	}
	s_iStreak[client][streak] += amount;
	if (s_iStreak[client][streak] < Breakthroughs_Goal(streak))
	{
		return;
	}
	if (streak == Breakthrough_PhantomSiege)
	{
		s_iStreak[client][streak] = 0; // the next wins start a new streak
	}
	else
	{
		s_bReached[client][streak] = true;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("id", g_sBreakthroughIds[streak]);
	TitanAPI_Emit(client, TITAN_EV_ECONOMY_BREAKTHROUGH, payload, TITAN_EV_ECONOMY_BREAKTHROUGH_FLAGS);
	delete payload;
	TitanAPI_RequestFlush(); // the player waits for it: not with the next 5 s batch
}

/** A counted kill (Event_ProgressionDeath applied its filters); `assister` 0 = nobody. */
void Breakthroughs_OnKill(int attacker, int assister, int victim)
{
	if (!Breakthroughs_IsRealEnemy(victim))
	{
		return;
	}
	if (Breakthroughs_CanEarn(attacker) && IsPlayerAlive(attacker))
	{
		Breakthroughs_Add(attacker, Breakthrough_GalacticDestroyer, 1);
	}
	if (assister != victim && Breakthroughs_CanEarn(assister) && IsPlayerAlive(assister))
	{
		Breakthroughs_Add(assister, Breakthrough_Mastermind, 1);
	}
}

/** Counted damage to an enemy (Hook_StatsTakeDamagePost applied its filters). */
void Breakthroughs_OnDamage(int attacker, int victim, int dealt)
{
	if (s_bReached[attacker][Breakthrough_MasterOfPrecision] || !Breakthroughs_CanEarn(attacker)
		|| !IsPlayerAlive(attacker) || !Breakthroughs_IsRealEnemy(victim))
	{
		return;
	}
	Breakthroughs_Add(attacker, Breakthrough_MasterOfPrecision, dealt);
}

public Action Timer_Breakthroughs(Handle timer)
{
	Breakthroughs_ReadMode(); // sm_servertype can be set after the map start
	Breakthroughs_NoteSlenderRound();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Breakthroughs_CanEarn(client) || GetClientTeam(client) <= view_as<int>(TFTeam_Spectator))
		{
			continue;
		}
		Breakthroughs_Add(client, Breakthrough_LastSurvivor, 1);
	}
	return Plugin_Continue;
}

public void Event_BreakthroughDeath(Event event, const char[] name, bool dontBroadcast)
{
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (victim != 0 && !(event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER))
	{
		Breakthroughs_NewLife(victim);
	}
}

public void Event_BreakthroughSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client != 0)
	{
		Breakthroughs_NewLife(client);
	}
}

/* ------------------------------ rounds and waves --------------------------- */

/** One more win in a row for the winners, a new start for the others. */
static void Breakthroughs_OnResult(int winner, int loser)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Economy_IsHuman(client))
		{
			continue;
		}
		int team = GetClientTeam(client);
		if (team == loser)
		{
			s_iStreak[client][Breakthrough_PhantomSiege] = 0;
		}
		else if (team == winner && Breakthroughs_CanEarn(client))
		{
			Breakthroughs_Add(client, Breakthrough_PhantomSiege, 1);
		}
	}
}

static void Breakthroughs_ForgetSlenderRound()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		s_bSlenderRound[client] = false;
	}
}

static void Breakthroughs_NoteSlenderRound()
{
	if (!TitanSlender_RoundRuns(TitanSlender_Round()))
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && TitanSlender_InRound(client))
		{
			s_bSlenderRound[client] = true;
		}
	}
}

/** BLU are the caught and the waiting players there, so the teams say nothing. */
static void Breakthroughs_SlenderResult(int winner)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!s_bSlenderRound[client] || !Economy_IsHuman(client))
		{
			continue;
		}
		if (!TitanSlender_Won(winner, TitanSlender_InRound(client)))
		{
			s_iStreak[client][Breakthrough_PhantomSiege] = 0;
		}
		else if (Breakthroughs_CanEarn(client))
		{
			Breakthroughs_Add(client, Breakthrough_PhantomSiege, 1);
		}
	}
}

public void Event_BreakthroughRoundWin(Event event, const char[] name, bool dontBroadcast)
{
	int red = view_as<int>(TFTeam_Red), blue = view_as<int>(TFTeam_Blue);
	int winner = event.GetInt("team");
	if (s_iMode == BreakthroughMode_MvM)
	{
		// Some Machine Attacks maps end a lost wave themselves: the robots win the round. A lost wave is a
		// round won for BLU also when the players are on BLU (#4155).
		if (winner == blue)
		{
			Breakthroughs_WaveEnd(false);
		}
		return;
	}
	bool counts = (winner == red || winner == blue) && Round_Seconds() >= BREAKTHROUGH_ROUND_MIN_SECONDS;
	if (TitanSlender_IsRunning())
	{
		if (counts)
		{
			Breakthroughs_SlenderResult(winner);
		}
		Breakthroughs_ForgetSlenderRound();
		return;
	}
	if (!counts)
	{
		return;
	}
	int loser = winner == red ? blue : red;
	if (Titan_CountPlayers(loser) > 0)
	{
		Breakthroughs_OnResult(winner, loser);
	}
}

public void Event_BreakthroughWaveBegin(Event event, const char[] name, bool dontBroadcast)
{
	s_bWave = true;
}

/** The last wave can end with only the mission event; a wave counts once. */
public void Event_BreakthroughWaveWon(Event event, const char[] name, bool dontBroadcast)
{
	Breakthroughs_WaveEnd(true);
}

public void Event_BreakthroughWaveLost(Event event, const char[] name, bool dontBroadcast)
{
	Breakthroughs_WaveEnd(false);
}

/** The players are RED, or BLU on Attack on Teufort (#4648). */
static void Breakthroughs_WaveEnd(bool won)
{
	if (!s_bWave)
	{
		return;
	}
	s_bWave = false;
	int side = Titan_HumanTeam();
	Breakthroughs_OnResult(won ? side : -1, won ? -1 : side);
}

/* ---------------------------------- notice --------------------------------- */

/** The server paid it: `economy.breakthrough` { id, name, xp }. */
void Breakthroughs_OnNotice(int client, JSONObject data)
{
	if (!Economy_IsHuman(client) || data == null)
	{
		return;
	}
	char id[32], what[64], xp[16];
	if (!data.GetString("id", id, sizeof(id)) || !data.GetString("name", what, sizeof(what)))
	{
		return;
	}
	TitanAPI_SanitizeRemoteText(what, sizeof(what));
	Titan_FormatNumber(data.GetInt("xp"), xp, sizeof(xp));

	char color[16], prefix[512], text[512];
	Display_RarityColor("Legendary", color, sizeof(color));
	Display_Notification(client, "unlocked", prefix, sizeof(prefix));
	Format(text, sizeof(text), "%s\x07%s%s", prefix, color, what);
	Display_ItemMessage(client, text);

	int streak = Breakthroughs_Find(id);
	if (streak == -1)
	{
		Titan_PrintPlain(client, "\x07ADFF2FBreakthrough %s: +%s XP.", what, xp);
	}
	else
	{
		char goal[64];
		Breakthroughs_Describe(streak, Breakthroughs_Goal(streak), s_iMode == BreakthroughMode_MvM, goal, sizeof(goal));
		Titan_PrintPlain(client, "\x07ADFF2FBreakthrough %s, %s: +%s XP.", what, goal, xp);
	}

	int mode = g_iLevelUpMode[client];
	if (Display_NotInScore(client) && (mode == 1 || mode == 3))
	{
		Format(text, sizeof(text), "BREAKTHROUGH %s\n+%s XP", what, xp);
		TitanNews_Show(client, { 247, 247, 3, 255 }, text);
	}
	LevelUp_Sound(client, LEVELUP_SOUND_DEFAULT);
}
