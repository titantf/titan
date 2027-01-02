// titan-missions: the team contract director (#865, #670, #1251), the ONE
// scheduler of every team contract. A draw every titan_sidequests_interval
// starts a kind of sidequest-*.sp or, once one is due (Run_GoalDue), a goal
// contract (run.sp); staff start one with `sm_forcecontract` (`sm_sidequest`
// is its old name, and `goto` is for staff tests). One runs at a time. A draw
// never takes the same kind twice in a row, only kinds this map and server can
// host, and no kind in the blocked game modes. Between MvM waves
// only the no upgrades round may start (#1090). On MvM a new Sentry Buster or
// giant robot can start the matching kind at once (#1086, #1088), with the
// same checks as a draw. Defend the Fort starts at the start of setup (a
// round's, or between MvM waves, #1290) with the checks of a draw but no draw
// interval or last-kind rule, so it can come every round. Titan.TF says also has
// a paid start for staff and for its item (sidequest-simon.sp, #1245).
// The start, the end and the round hooks are in sidequest-lifecycle.sp.

#define SQ_DRAW_CHECK 10.0

/** The team that owns the next side quest: the only team in one-team modes or with humans, else RED and BLU by turns. */
int SideQuest_NextTeam()
{
	int single = QL_SingleTeam();
	if (single != -1)
	{
		return single;
	}
	bool red = SideQuest_CountTeam(view_as<int>(TFTeam_Red)) > 0;
	bool blu = SideQuest_CountTeam(view_as<int>(TFTeam_Blue)) > 0;
	if (red != blu)
	{
		return red ? view_as<int>(TFTeam_Red) : view_as<int>(TFTeam_Blue);
	}
	if (g_iSqLastTeam == view_as<int>(TFTeam_Red))
	{
		return view_as<int>(TFTeam_Blue);
	}
	if (g_iSqLastTeam == view_as<int>(TFTeam_Blue))
	{
		return view_as<int>(TFTeam_Red);
	}
	return GetRandomInt(0, 1) == 0 ? view_as<int>(TFTeam_Red) : view_as<int>(TFTeam_Blue);
}

/**
 * Random team contracts are on and none runs: the first check of everything that starts one by itself.
 * Never on an idle server, where they pay nothing (#1728).
 */
static bool SideQuest_MayStart()
{
	return g_cvSqEnabled.BoolValue && g_cvSqRandom.BoolValue && !Contract_IsRunning() && !QL_IsFarm();
}

/** This server can host kinds now: enough players, and the map and mode are not blocked. */
static bool SideQuest_CanHost()
{
	return SideQuest_CountPlaying() >= g_cvSqMinPlayers.IntValue && !SideQuest_MapBlocked();
}

/** The round is on. MvM between waves: only the no upgrades round may start (#1090). */
static bool SideQuest_RoundReady()
{
	return SideQuestNoUpgrades_CanStart()
		|| (GameRules_GetProp("m_bInSetup") == 0 && GameRules_GetRoundState() == RoundState_RoundRunning);
}

/** Staff (sm_titansays) and the Simon Says item start a kind that pays (#1245): the checks of a draw but its interval and chance. `why` when not. */
bool SideQuest_MayStartPaid(char[] why, int maxlen)
{
	if (!g_cvSqEnabled.BoolValue || QL_IsFarm())
	{
		strcopy(why, maxlen, "the Team Contract is off on this server");
		return false;
	}
	if (Contract_IsRunning())
	{
		strcopy(why, maxlen, "a Team Contract is already running");
		return false;
	}
	if (SideQuest_MapBlocked())
	{
		strcopy(why, maxlen, "the Team Contract does not run in this game mode");
		return false;
	}
	if (!SideQuest_CanHost())
	{
		FormatEx(why, maxlen, "it needs %d players who are not AFK", g_cvSqMinPlayers.IntValue);
		return false;
	}
	if (!SideQuest_RoundReady() || GameRules_GetProp("m_bInWaitingForPlayers") != 0)
	{
		strcopy(why, maxlen, "the round is not on");
		return false;
	}
	return true;
}

/** The next draw is a full interval away: after a draw and after every end. */
void SideQuest_DelayDraw()
{
	g_flSqNextDraw = GetGameTime() + g_cvSqInterval.FloatValue;
}

/** This game mode or map is on titan_sidequests_blocked (races check it too). */
bool SideQuest_MapBlocked()
{
	char blocked[512];
	char path[PLATFORM_MAX_PATH];
	char map[PLATFORM_MAX_PATH];
	g_cvSqBlocked.GetString(blocked, sizeof(blocked));
	GetCurrentMap(path, sizeof(path));
	GetMapDisplayName(path, map, sizeof(map));
	return SideQuest_IsBlocked(blocked, g_sServerType, map);
}

/** The weight of every kind in the random draw (titan_sidequests_weights over the defaults). */
static void SideQuest_Weights(int weights[SQ_KIND_COUNT])
{
	char list[512];
	g_cvSqWeights.GetString(list, sizeof(list));
	SideQuest_ParseWeights(list, weights);
	weights[SQ_KIND_ESCORT] *= g_iSqCivilianOften; // he is not on every map
}

/** `kind` may start by itself: it fits this mode (#7009) and its weight is not 0. */
bool SideQuest_KindOn(int kind)
{
	int weights[SQ_KIND_COUNT];
	SideQuest_Weights(weights);
	return weights[kind] > 0 && SideQuest_FitsMode(kind, SideQuest_ModeNow());
}

/**
 * May an MvM moment (a new robot, a won wave) start `kind` now? The checks
 * of a random draw: on, nothing running, not the last kind, the draw interval passed, `kind` is on, then the chance.
 */
static bool SideQuest_CanReact(int kind)
{
	if (!SideQuest_MayStart() || kind == g_iSqLastKind || GetGameTime() < g_flSqNextDraw)
	{
		return false;
	}
	if (!SideQuest_KindOn(kind) || !SideQuest_CanHost())
	{
		return false;
	}
	return SideQuest_ChanceHits(g_cvSqChance.IntValue, GetRandomInt(0, 99));
}

/** A Sentry Buster spawned on MvM (#1088): stop the Sentry Buster, while a sentry stands. */
void SideQuest_ReactBuster(int client)
{
	int team = Titan_HumanTeam();
	if (!Titan_IsMvM() || !SideQuestMvM_WaveRunning() || !SideQuestMvM_SentryUp(team) || !SideQuest_CanReact(SQ_KIND_BUSTER))
	{
		return;
	}
	char why[96];
	g_iSqPick = client;
	if (!SideQuest_Begin(SQ_KIND_BUSTER, team, why, sizeof(why)))
	{
		LogMessage("Team contract buster skipped: %s", why);
	}
	g_iSqPick = 0;
}

/** A giant robot spawned on MvM (#1086) and still has most of its health (#1990): the giant hunt that waits for one, else a chance at a new one. */
void SideQuest_ReactGiant(int client)
{
	int team = Titan_HumanTeam();
	if (g_flSqGiantWaitUntil > 0.0 && GetGameTime() <= g_flSqGiantWaitUntil)
	{
		team = g_iSqGiantWaitTeam;
		g_flSqGiantWaitUntil = 0.0;
		g_bContractForced = Contract_IsRunning() ? g_bContractForced : g_bSqGiantWaitForced;
	}
	else if (!Titan_IsMvM() || !SideQuestMvM_WaveRunning() || !SideQuest_CanReact(SQ_KIND_GIANT))
	{
		return;
	}
	char why[96];
	g_iSqPick = client;
	if (!SideQuest_Begin(SQ_KIND_GIANT, team, why, sizeof(why)))
	{
		SideQuest_ForcedEnd();
		LogMessage("Team contract giant skipped: %s", why);
	}
	else if (g_bContractForced)
	{
		Titan_MarkTestRun("a forced Team Contract");
	}
	g_iSqPick = 0;
}

/**
 * Setup began (sidequest-fort.sp, #1290): Defend the Fort, when it is not off
 * in titan_sidequests_weights, nothing runs and the chance hits. A race on PvP,
 * co-op for RED on MvM (SideQuest_Begin picks the mode).
 */
void SideQuest_ReactSetup()
{
	if (!SideQuest_MayStart() || !SideQuestFort_CanStart())
	{
		return;
	}
	if (!SideQuest_KindOn(SQ_KIND_FORT) || !SideQuest_CanHost()
		|| !SideQuest_ChanceHits(g_cvSqChance.IntValue, GetRandomInt(0, 99)))
	{
		return;
	}
	char why[96];
	if (!SideQuest_Begin(SQ_KIND_FORT, SideQuest_NextTeam(), why, sizeof(why)))
	{
		LogMessage("Team contract fort skipped: %s", why);
	}
}

/** A random kind for `team` by its weight, tried until one can start. */
static bool SideQuest_BeginRandom(int team, char[] why, int maxlen)
{
	if (Contract_IsRunning())
	{
		strcopy(why, maxlen, "a Team Contract is already running");
		return false;
	}
	g_iSqTeam = team;
	int weights[SQ_KIND_COUNT];
	SideQuest_Weights(weights);
	bool feasible[SQ_KIND_COUNT];
	SideQuestKinds_Feasible(feasible);
	if (SideQuestNoUpgrades_CanStart())
	{
		for (int kind = 0; kind < SQ_KIND_COUNT; kind++)
		{
			feasible[kind] = feasible[kind] && kind == SQ_KIND_NOUPGRADES; // between waves nothing else starts
		}
	}
	strcopy(why, maxlen, "no Team Contract fits this map and server now");
	for (int tries = 0; tries < SQ_KIND_COUNT; tries++)
	{
		int kind = SideQuest_PickKind(feasible, weights, g_iSqLastKind, GetURandomInt());
		if (kind == SQ_KIND_NONE)
		{
			return false;
		}
		if (SideQuest_Begin(kind, team, why, maxlen))
		{
			return true;
		}
		feasible[kind] = false;
	}
	return false;
}

public Action SideQuest_DrawTimer(Handle timer)
{
	float now = GetGameTime();
	if (g_flSqGiantWaitUntil > 0.0 && now > g_flSqGiantWaitUntil)
	{
		g_flSqGiantWaitUntil = 0.0;
		LogMessage("Team contract giant skipped: no giant spawned within 30 s");
	}
	if (g_flSqNextDraw == 0.0)
	{
		g_flSqNextDraw = now + g_cvSqInterval.FloatValue;
	}
	if (now < g_flSqNextDraw || !SideQuest_MayStart()
		|| SideQuest_WaitsForPlayers(GameRules_GetProp("m_bInWaitingForPlayers") != 0, QL_IsMvM()))
	{
		return Plugin_Continue;
	}
	bool between = SideQuestNoUpgrades_CanStart();
	if (between && (g_iSqLastKind == SQ_KIND_NOUPGRADES || !SideQuest_KindOn(SQ_KIND_NOUPGRADES)))
	{
		return Plugin_Continue; // nothing to draw between waves: the draw waits for the wave
	}
	bool kinds = SideQuest_CanHost();
	bool goal = !between && Run_GoalDue();
	if ((!kinds && !goal) || (kinds && !SideQuest_RoundReady()))
	{
		return Plugin_Continue; // the draw waits until something can start
	}
	SideQuest_DelayDraw();
	if (!SideQuest_ChanceHits(g_cvSqChance.IntValue, GetRandomInt(0, 99)))
	{
		return Plugin_Continue;
	}
	if (goal && SideQuest_ChanceHits(g_cvChance.IntValue, GetRandomInt(0, 99)))
	{
		Run_Start(false);
		return Plugin_Continue;
	}
	if (!kinds)
	{
		return Plugin_Continue;
	}
	char why[96];
	if (!SideQuest_BeginRandom(SideQuest_NextTeam(), why, sizeof(why)))
	{
		LogMessage("Team contract draw skipped: %s", why);
	}
	return Plugin_Continue;
}

/** A start that staff asked for did not happen: the next contract is an ordinary one again. */
static void SideQuest_ForcedEnd()
{
	if (!Contract_IsRunning())
	{
		g_bContractForced = false;
	}
}

/** `sm_forcecontract` (and its old name `sm_sidequest`): staff force-start, stop or goto (#1251). */
public Action Command_ForceContract(int client, int args)
{
	if (!g_cvSqEnabled.BoolValue)
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "The Team Contract is off on this server (titan_sidequests 0).");
		return Plugin_Handled;
	}
	char arg[16];
	GetCmdArg(1, arg, sizeof(arg));
	if (args < 1)
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "Usage: sm_forcecontract menu, sm_forcecontract <id|random|stop> [red|blue], sm_forcecontract goal [pool key], or sm_forcecontract goto (player).");
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "A contract you force is a test: no reward, and the run is invalid.");
		SideQuest_ReplyIds(client);
		if (SideQuest_IsActive())
		{
			ReplyToCommand(client, TITAN_TAG_PLAIN ... "Running: %s for team %d, %d s left.", g_sSqKindIds[g_iSqKind], g_iSqTeam, SideQuest_Left());
		}
		if (Mission_IsActive())
		{
			ReplyToCommand(client, TITAN_TAG_PLAIN ... "Running: a goal contract (run %s).", g_sMissionKey);
		}
		return Plugin_Handled;
	}
	if (StrEqual(arg, "menu", false))
	{
		SideQuestMenu_Open(client);
		return Plugin_Handled;
	}
	bool goalRuns = Mission_IsActive() || g_bStarting;
	bool goalAsked = StrEqual(arg, CONTRACT_GOAL, false);
	if ((goalAsked || (goalRuns && StrEqual(arg, "stop", false))) && !Run_MayCommand(client))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "You don't have access to goal contracts.");
		return Plugin_Handled;
	}
	if (goalAsked)
	{
		char key[MISSION_KEY_LEN];
		GetCmdArg(2, key, sizeof(key));
		if (key[0] != '\0')
		{
			Run_SetFor(client, key);
		}
		else
		{
			Run_StartFor(client, false);
		}
		return Plugin_Handled;
	}
	if (StrEqual(arg, "stop", false))
	{
		if (goalRuns)
		{
			LogAction(client, -1, "\"%L\" stopped the goal contract (run %s)", client, g_sMissionKey);
			Run_Fail("stopped by staff", false);
			ReplyToCommand(client, TITAN_TAG_PLAIN ... "Team Contract stopped.");
			return Plugin_Handled;
		}
		if (!SideQuest_IsActive())
		{
			ReplyToCommand(client, TITAN_TAG_PLAIN ... "No Team Contract is running.");
			return Plugin_Handled;
		}
		LogAction(client, -1, "\"%L\" stopped team contract \"%s\" (run %s)", client, g_sSqKindIds[g_iSqKind], g_sSqRunKey);
		SideQuest_Finish(-1, "stopped by staff", false);
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "Team Contract stopped.");
		return Plugin_Handled;
	}
	if (StrEqual(arg, "goto", false))
	{
		char pattern[64];
		GetCmdArg(2, pattern, sizeof(pattern));
		if (pattern[0] == '\0')
		{
			strcopy(pattern, sizeof(pattern), "@me");
		}
		SideQuest_Goto(client, pattern);
		return Plugin_Handled;
	}
	if (Contract_IsRunning())
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "A Team Contract is already running (sm_forcecontract stop ends it).");
		return Plugin_Handled;
	}
	int kind = SideQuest_KindFromId(arg);
	bool pickRandom = StrEqual(arg, "random", false);
	if (kind == SQ_KIND_NONE && !pickRandom)
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "Unknown Team Contract \"%s\". Also: goal, random, stop, menu.", arg);
		SideQuest_ReplyIds(client);
		return Plugin_Handled;
	}
	int team = SideQuest_NextTeam();
	char side[8];
	GetCmdArg(2, side, sizeof(side));
	if (QL_SingleTeam() == -1 && StrEqual(side, "red", false))
	{
		team = view_as<int>(TFTeam_Red);
	}
	else if (QL_SingleTeam() == -1 && (StrEqual(side, "blue", false) || StrEqual(side, "blu", false)))
	{
		team = view_as<int>(TFTeam_Blue);
	}
	// #1274: on PvP a one-team kind is a RED and BLU race, unless staff named a team.
	g_bSqForcedTeam = QL_SingleTeam() == -1 && (StrEqual(side, "red", false) || StrEqual(side, "blue", false) || StrEqual(side, "blu", false));
	char why[96];
	g_bContractForced = true; // #1639: it pays nothing
	bool started = pickRandom
		? SideQuest_BeginRandom(team, why, sizeof(why))
		: SideQuest_Begin(kind, team, why, sizeof(why));
	g_bSqForcedTeam = false;
	if (!started)
	{
		SideQuest_ForcedEnd();
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "The Team Contract did not start: %s.", why);
		LogAction(client, -1, "\"%L\" tried to force team contract \"%s\": %s", client, arg, why);
		return Plugin_Handled;
	}
	Titan_MarkTestRun("a forced Team Contract");
	if (g_bSqRace)
	{
		LogAction(client, -1, "\"%L\" forced team contract \"%s\" for RED and BLU (run %s)", client, g_sSqKindIds[g_iSqKind], g_sSqRunKey);
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "Team Contract \"%s\" started for RED and BLU: %s.", g_sSqKindIds[g_iSqKind], g_sSqGoal);
		return Plugin_Handled;
	}
	LogAction(client, -1, "\"%L\" forced team contract \"%s\" for team %d (run %s)", client, g_sSqKindIds[g_iSqKind], g_iSqTeam, g_sSqRunKey);
	ReplyToCommand(client, TITAN_TAG_PLAIN ... "Team Contract \"%s\" started for team %d: %s.", g_sSqKindIds[g_iSqKind], g_iSqTeam, g_sSqGoal);
	return Plugin_Handled;
}

/** The ids of every kind that fits this mode, for the command's replies: short lines, chat cuts a long one. */
static void SideQuest_ReplyIds(int client)
{
	char line[160] = "";
	for (int kind = 0; kind < SQ_KIND_COUNT; kind++)
	{
		bool fits = SideQuest_FitsMode(kind, SideQuest_ModeNow());
		Format(line, sizeof(line), "%s%s%s", line, !fits || line[0] == '\0' ? "" : ", ", fits ? g_sSqKindIds[kind] : "");
		if (strlen(line) > 100 || (kind == SQ_KIND_COUNT - 1 && line[0] != '\0'))
		{
			ReplyToCommand(client, TITAN_TAG_PLAIN ... "Ids: %s", line);
			line[0] = '\0';
		}
	}
}

/**
 * Staff and test helper: puts the living players `pattern` names around the
 * running quest's objective (the Civilian, an Engineer or the zone).
 */
static void SideQuest_Goto(int client, const char[] pattern)
{
	float spot[3];
	if (!SideQuest_IsActive() || !SideQuestNpc_ObjectiveSpot(spot))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "No Team Contract with a spot to go to is running.");
		return;
	}
	int targets[MAXPLAYERS];
	char label[MAX_TARGET_LENGTH];
	bool labelIsPhrase;
	int count = ProcessTargetString(pattern, client, targets, sizeof(targets), COMMAND_FILTER_ALIVE, label, sizeof(label), labelIsPhrase);
	if (count <= 0)
	{
		ReplyToTargetError(client, count);
		return;
	}
	float zero[3];
	int moved = 0;
	for (int i = 0; i < count; i++)
	{
		if (g_bSqBot[targets[i]])
		{
			continue;
		}
		float turn = 6.2832 * float(moved) / float(count);
		float at[3];
		at[0] = spot[0] + 90.0 * Cosine(turn);
		at[1] = spot[1] + 90.0 * Sine(turn);
		at[2] = spot[2] + 8.0;
		TeleportEntity(targets[i], at, NULL_VECTOR, zero);
		moved++;
	}
	ReplyToCommand(client, TITAN_TAG_PLAIN ... "Moved %d player(s) to the Team Contract.", moved);
	LogAction(client, -1, "\"%L\" moved %d player(s) to the %s objective of the team contract", client, moved, g_sSqKindIds[g_iSqKind]);
}
