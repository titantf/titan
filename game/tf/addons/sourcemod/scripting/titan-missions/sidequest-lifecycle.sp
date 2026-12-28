// titan-missions: side quest lifecycle (#865, #670). One side quest at a time:
// the start, the tick timer, the end and the plugin, map, client and round
// hooks. A side quest never changes the match result: when it fails only its
// reward is lost. Ends with the round, the map or the plugin. What starts one
// (draws, MvM reactions, sm_forcecontract) is in sidequest-director.sp.
// Players see each one as a team contract (#1251). A race kind (#941,
// sidequest-race.sp) goes to RED and BLU at once; on PvP so does every other
// kind (#1274, sidequest-duel.sp) unless staff named a team, and a boss
// quest is co-op there: both teams' helpers are paid. Titan.TF says always is (#1245).

void SideQuest_Init()
{
	SideQuest_InitState();
	SideQuestNpc_Init();
	SideQuestHud_Init();
	LoadTranslations("common.phrases");
	// #1251: one staff command; sm_sidequest is only its old name (same help, so
	// the docs list it as an alias, not a second command).
	RegAdminCmd("sm_forcecontract", Command_ForceContract, ADMFLAG_GENERIC, "Force-start a team contract on this server now: <escort|protect|defend|destroy|capture|extract|line|crits|noupgrades|giant|money|buster|medic|nest|hotzone|crate|wanted|king|wager|pumpkin|goldrush|ducks|heist|cart|defuse|tank|sniper|supply|laststand|fort|target|quiz|typeword|math|mathlong|class|taunt|build|killtype|pack|memory|seen|unseen|sentence|reverse|simon|goal|random|stop|menu> [red|blue]. Staff tests: goto moves you or the named players to the objective. A forced contract gives no reward. menu opens a menu.");
	RegAdminCmd("sm_sidequest", Command_ForceContract, ADMFLAG_GENERIC, "Force-start a team contract on this server now: <escort|protect|defend|destroy|capture|extract|line|crits|noupgrades|giant|money|buster|medic|nest|hotzone|crate|wanted|king|wager|pumpkin|goldrush|ducks|heist|cart|defuse|tank|sniper|supply|laststand|fort|target|quiz|typeword|math|mathlong|class|taunt|build|killtype|pack|memory|seen|unseen|sentence|reverse|simon|goal|random|stop|menu> [red|blue]. Staff tests: goto moves you or the named players to the objective. A forced contract gives no reward. menu opens a menu.");
	HookEvent("player_death", SideQuest_OnPlayerDeath);
	HookEvent("player_team", Helpers_OnPlayerTeam);
	HookEvent("teamplay_round_win", SideQuest_OnRoundWin);
	HookEvent("teamplay_round_stalemate", SideQuest_OnRoundEnd);
	SideQuestNoUpgrades_Init();
	SideQuestMvM_Init();
	SideQuestRole_Init();
	SideQuestKinds_Init();
	SideQuestBots_Init();
	LogMessage("Team contract questions: either team can answer, in the menu or in chat, and the menu comes back after another one (#1588)");
}

void SideQuest_OnMapStart()
{
	g_iSqKind = SQ_KIND_NONE;
	g_iSqLastKind = SQ_KIND_NONE;
	g_bSqRace = false;
	g_bSqCoop = false;
	g_bSqForcedTeam = false;
	g_hSqTimer = null;
	g_flSqNextDraw = 0.0;
	SideQuestZone_OnMapStart();
	SideQuestCrate_OnMapStart();
	SideQuestKills_OnMapStart();
	SideQuestPickups_OnMapStart();
	SideQuestNpc_OnMapStart();
	SideQuestHud_OnMapStart();
	SideQuestBar_OnMapStart();
	SideQuestEscort_Reset();
	SideQuestMvM_OnMapStart();
	SideQuestRole_OnMapStart();
	SideQuestKinds_OnMapStart();
	SideQuestBots_OnMapStart();
	CreateTimer(SQ_DRAW_CHECK, SideQuest_DrawTimer, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** The settings are read here: map start runs before the server's config. */
void SideQuest_OnConfigsExecuted()
{
	SideQuestNpc_CheckModel();
	CreateTimer(10.0, SideQuestCoop_LogPool, _, TIMER_FLAG_NO_MAPCHANGE);
}

/** Map end: no chat, the quest is recorded as failed and the fake clients leave. */
void SideQuest_OnMapEnd()
{
	SideQuest_Finish(-1, "the map ended", true);
	g_hSqTimer = null;
}

void SideQuest_OnPluginEnd()
{
	if (SideQuest_IsActive())
	{
		SideQuestHud_Clear();
	}
	SideQuestKinds_End();
	SideQuestNpc_OnPluginEnd();
	SideQuestBots_OnPluginEnd();
	TitanSpots_Cleanup();
}

void SideQuest_OnClientDisconnect(int client)
{
	SideQuestHeist_OnClientDisconnect(client); // a leaving carrier drops the briefcase first
	SideQuestAsk_OnClientDisconnect(client);
	SideQuestSimon_OnClientDisconnect(client);
	SideQuestRole_OnClientDisconnect(client);
	SideQuestBots_OnClientDisconnect(client);
	g_bSqContributor[client] = false;
	Helpers_Clear(client);
	g_bSqCritGiven[client] = false;
	g_bSqBot[client] = false;
}

/** Starts `kind` for `team`. False and `why` when it cannot run here now. */
bool SideQuest_Begin(int kind, int team, char[] why, int maxlen)
{
	if (Contract_IsRunning())
	{
		strcopy(why, maxlen, "a team contract is already running");
		return false;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bSqContributor[client] = false;
		Helpers_Clear(client);
	}
	g_iSqTeam = team;
	g_iSqKind = kind;
	char single[8];
	int mode = SideQuest_PlayMode(kind, SideQuestRace_Allowed(single, sizeof(single)), g_bSqForcedTeam);
	if (mode == SQ_MODE_RACE && !SideQuest_DuelFits(kind, GetClientCount(false), g_iSqNpcCount, SQ_MAX_NPCS, MaxClients))
	{
		mode = SQ_MODE_TEAM; // #1274: no slot for a second NPC, so `team` plays it alone
	}
	g_bSqRace = mode == SQ_MODE_RACE;
	g_bSqCoop = mode == SQ_MODE_COOP || (!g_bSqRace && SideQuest_IsAskKind(kind)); // #1663: everyone who does it is paid
	g_iSqTargetClass = 0;
	g_bSqBarWarned = false;
	SideQuestMvM_Reset();
	bool ready = !SideQuestRole_AllAfk(false, why, maxlen) && SideQuestKinds_Setup(why, maxlen); // #1957
	g_iSqPick = 0;
	if (!ready)
	{
		SideQuestNpc_RemoveAll();
		SideQuestEscort_Reset();
		SideQuestMvM_Reset();
		SideQuestKinds_End();
		g_iSqKind = SQ_KIND_NONE;
		g_bSqCoop = false;
		LogMessage("Team contract %s skipped for team %d: %s", g_sSqKindIds[kind], team, why);
		return false;
	}
	g_flSqGiantWaitUntil = 0.0;
	g_iSqSeconds = SideQuest_KindSeconds(kind);
	g_iSqStartedAt = GetTime();
	g_flSqEndsAt = GetGameTime() + float(g_iSqSeconds);
	Contract_RunKey(g_iSqStartedAt, g_sSqRunKey, sizeof(g_sSqRunKey));
	g_iSqLastKind = kind;
	if (!g_bSqRace)
	{
		g_iSqLastTeam = team; // a race is both teams': the turn stays
	}
	g_flSqNextLabel = 0.0;
	SideQuestApi_Start();
	SideQuestHud_Announce();
	if (g_hSqTimer == null)
	{
		g_hSqTimer = CreateTimer(SQ_TICK, SideQuest_TickTimer, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	LogMessage("Team contract %s started for team %d (run %s): %s", g_sSqKindIds[kind], team, g_sSqRunKey, g_sSqGoal);
	return true;
}

/**
 * Ends the running side quest: `result` > 0 won, SQ_RESULT_OFF called off
 * (#1957: a team is all AFK, #1960: only bots took part, #1245: the round ended during Titan.TF says; nobody is paid and nobody lost), else failed (`why`).
 * `silent` skips the chat (map end). The API gets the end either way. A win
 * faster than the site pays waits for that second first (#1990): it is settled
 * here and a later tick ends it, so nobody reads of a reward that never comes.
 */
void SideQuest_Finish(int result, const char[] why, bool silent)
{
	if (!SideQuest_IsActive())
	{
		return;
	}
	if (result > 0 && SideQuestBots_Alone())
	{
		SideQuest_Finish(SQ_RESULT_OFF, "no active player took part", silent); // #1960: bots win nothing alone
		return;
	}
	if (result > 0 && !silent && GetTime() - g_iSqStartedAt < SideQuest_LeastSeconds(g_iSqKind))
	{
		SideQuestMvM_Settle(result, why);
		return;
	}
	bool won = result > 0;
	bool off = result == SQ_RESULT_OFF;
	int contributors[MAXPLAYERS + 1];
	int count = 0;
	for (int client = 1; !off && client <= MaxClients && count < 64; client++)
	{
		// A won race pays the winning team (g_iSqTeam); a failed one lists both teams' helpers.
		// A co-op boss quest (#1274) pays every helper of both teams.
		int team = QL_IsHuman(client) ? GetClientTeam(client) : 0;
		bool both = g_bSqCoop || (g_bSqRace && !won);
		if (g_bSqContributor[client] && (team == g_iSqTeam || (both && team > view_as<int>(TFTeam_Spectator))))
		{
			contributors[count++] = client;
		}
	}
	if (off)
	{
		SideQuestHud_AnnounceOff(why);
	}
	else if (!silent)
	{
		SideQuestHud_AnnounceEnd(won, why, contributors, count);
	}
	SideQuestApi_Complete(won, contributors, count);
	SideQuestBots_End();
	SideQuestHud_Clear();
	SideQuestCrits_End();
	SideQuestNpc_RemoveAll();
	SideQuestEscort_Reset();
	SideQuestKinds_End();
	if (won && g_bContractForced)
	{
		LogMessage("Team contract %s won as a staff test, paying nothing to %d contributors (run %s): %s", g_sSqKindIds[g_iSqKind],
			count, g_sSqRunKey, why);
	}
	else if (won)
	{
		// #1251: the payout line; the API grants it and each player's
		// `teamcontracts.rewarded` notice logs again (notices.sp).
		LogMessage("Team contract %s won, paying %d XP each to %d contributors (run %s): %s", g_sSqKindIds[g_iSqKind],
			TitanTeamContract_Xp(g_sSqKindIds[g_iSqKind]), count, g_sSqRunKey, why);
	}
	else if (off)
	{
		LogMessage("Team contract %s called off (run %s): %s", g_sSqKindIds[g_iSqKind], g_sSqRunKey, why);
	}
	else
	{
		LogMessage("Team contract %s failed (%d contributors, run %s): %s", g_sSqKindIds[g_iSqKind], count, g_sSqRunKey, why);
	}
	SideQuestMvM_Reset();
	g_iSqKind = SQ_KIND_NONE;
	g_bSqCoop = false;
	g_bContractForced = false;
	SideQuest_DelayDraw();
}

public Action SideQuest_TickTimer(Handle timer)
{
	if (!SideQuest_IsActive())
	{
		g_hSqTimer = null;
		return Plugin_Stop;
	}
	char status[160];
	char why[96];
	if (g_iSqSettled == 0 && g_iSqKillsWinner == 0 && SideQuestRole_AllAfk(true, why, sizeof(why)))
	{
		SideQuest_Finish(SQ_RESULT_OFF, why, false);
		return Plugin_Continue;
	}
	bool timeUp = GetGameTime() >= g_flSqEndsAt;
	int result = SideQuestKinds_Tick(timeUp, status, sizeof(status), why, sizeof(why));
	if (result != 0)
	{
		SideQuest_Finish(result, why, false);
		return Plugin_Continue;
	}
	SideQuestBots_Tick();
	SideQuestHud_Tick(status);
	SideQuestBar_Tick();
	if (GetGameTime() >= g_flSqNextLabel)
	{
		g_flSqNextLabel = GetGameTime() + 2.0;
		SideQuestKinds_Markers();
	}
	return Plugin_Continue;
}

public void SideQuest_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int dead = GetClientOfUserId(event.GetInt("userid"));
	if (Titan_IsForcedRobot(dead) && !g_bSqBot[dead])
	{
		return; // a robot staff brought in or changed (#1639)
	}
	if (SideQuest_IsKillRace(g_iSqKind))
	{
		SideQuestKills_OnDeath(event); // kill races (#941) read the whole event
		return;
	}
	if (SideQuestDuel_Active())
	{
		SideQuestDuel_OnDeath(event); // PvP races of the one-team kinds (#1274)
		return;
	}
	if (g_iSqKind == SQ_KIND_ESCORT || g_iSqKind == SQ_KIND_PROTECT || g_iSqKind == SQ_KIND_MEDIC)
	{
		SideQuestNpc_OnDeath(GetClientOfUserId(event.GetInt("userid")), event.GetInt("death_flags"));
	}
	if (g_iSqKind != SQ_KIND_DESTROY && g_iSqKind != SQ_KIND_GIANT && g_iSqKind != SQ_KIND_BUSTER && g_iSqKind != SQ_KIND_CRITS
		&& g_iSqKind != SQ_KIND_DEFUSE && g_iSqKind != SQ_KIND_TANK && g_iSqKind != SQ_KIND_SNIPER && g_iSqKind != SQ_KIND_SUPPLY
		&& g_iSqKind != SQ_KIND_LASTSTAND && g_iSqKind != SQ_KIND_FORT)
	{
		return;
	}
	SideQuestKinds_OnDeath(GetClientOfUserId(event.GetInt("userid")), GetClientOfUserId(event.GetInt("attacker")),
		GetClientOfUserId(event.GetInt("assister")), event.GetInt("death_flags"));
}

/**
 * The quest's team won the round. In MvM a lost wave is a round won for BLU, also when
 * Attack on Teufort has the players there (#4155).
 */
static bool SideQuest_TeamWon(Event event)
{
	return event.GetInt("team") == (Titan_IsMvM() ? SQ_TEAM_RED : g_iSqTeam);
}

/**
 * A round win. The no upgrades round is won with the wave. On MvM a won wave
 * decides the money magnet, a lost one fails any quest.
 */
public void SideQuest_OnRoundWin(Event event, const char[] name, bool dontBroadcast)
{
	g_flSqGiantWaitUntil = 0.0;
	if (!SideQuest_IsActive())
	{
		return;
	}
	if (g_iSqKind == SQ_KIND_SIMON)
	{
		SideQuest_Finish(SQ_RESULT_OFF, "the round ended", false); // #1245: nobody lost
		return;
	}
	bool won = SideQuest_TeamWon(event);
	if (g_iSqKind == SQ_KIND_NOUPGRADES)
	{
		SideQuest_Finish(won ? 1 : -1, won ? "the wave was won" : "the wave was lost", false);
		return;
	}
	if (g_iSqKind == SQ_KIND_LASTSTAND && Titan_IsMvM() && won && SideQuestLastStand_Standing())
	{
		SideQuest_Finish(1, "the marked teammate lived through the wave", false); // #1187: MvM wins with the robots cleared
		return;
	}
	if (g_iSqKind == SQ_KIND_FORT && g_iSqSettled == 0 && (!Titan_IsMvM() || won))
	{
		// #1290: the round's end is the fort's clock: a fort that stood wins (a race: the one with more left).
		char fortStatus[96];
		char fortWhy[96];
		int fortResult = SideQuestKinds_Tick(true, fortStatus, sizeof(fortStatus), fortWhy, sizeof(fortWhy));
		if (fortResult == 0)
		{
			fortResult = -1;
			strcopy(fortWhy, sizeof(fortWhy), "the round ended");
		}
		SideQuest_Finish(fortResult, fortWhy, false);
		return;
	}
	if (SideQuestCoop_RoundOver(Titan_IsMvM() && !won ? "the wave was lost" : "the round ended"))
	{
		return;
	}
	if (Titan_IsMvM() && g_iSqSettled == 0)
	{
		if (!won)
		{
			SideQuest_Finish(-1, "the wave was lost", false);
			return;
		}
		if (g_iSqKind == SQ_KIND_MONEY)
		{
			g_bSqWaveOver = true;
		}
	}
	SideQuest_LastTick();
}

/**
 * The last tick of a quest that the round ends: a goal met, or a clock that ran out, since the
 * tick before still counts. A giant or buster gone with its wave is no kill: a kill is settled.
 */
static void SideQuest_LastTick()
{
	char status[160];
	char why[96];
	int result = SideQuestKinds_Tick(GetGameTime() >= g_flSqEndsAt, status, sizeof(status), why, sizeof(why));
	bool robot = g_iSqKind == SQ_KIND_GIANT || g_iSqKind == SQ_KIND_BUSTER;
	if (result == 0 || (robot && g_iSqSettled == 0))
	{
		result = -1;
		strcopy(why, sizeof(why), "the round ended");
	}
	SideQuest_Finish(result, why, false);
}

/** A stalemate ends the quest; one already decided keeps its result. */
public void SideQuest_OnRoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	g_flSqGiantWaitUntil = 0.0;
	if (!SideQuest_IsActive())
	{
		return;
	}
	if (g_iSqKind == SQ_KIND_SIMON)
	{
		SideQuest_Finish(SQ_RESULT_OFF, "the round ended", false); // #1245: nobody lost
		return;
	}
	if (g_iSqSettled == 0 && SideQuestCoop_RoundOver("the round ended"))
	{
		return;
	}
	SideQuest_LastTick();
}
