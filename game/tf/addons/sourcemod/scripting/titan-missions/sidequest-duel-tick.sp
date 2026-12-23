// titan-missions: the PvP race of a one-team side quest, each tick (#1274).
// Setup, the shared state and the helpers are in sidequest-duel.sp.

/** One tick of the race. `status` gets both scores. */
int SideQuestDuel_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	int red;
	int blu;
	switch (g_iSqKind)
	{
		case SQ_KIND_MEDIC:
		{
			return SideQuestMedic_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_DEFUSE:
		{
			return SideQuestDefuse_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_SUPPLY:
		{
			return SideQuestSupply_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_FORT:
		{
			return SideQuestFort_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_CAPTURE:
		{
			// Each team's own control point percent (#1277): the other team alone reverts it.
			int owners[4];
			int enemies[4];
			int cappers;
			for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
			{
				g_iSqTeam = team;
				SideQuestZone_CountCappers(owners[team], enemies[team], cappers);
				g_flSqRaceScore[team] = SideQuest_CapturePercentStep(g_flSqRaceScore[team], cappers, enemies[team], SQ_CAPTURE_HOLD, SQ_TICK);
			}
			g_iSqTeam = SQ_TEAM_RED;
			red = owners[SQ_TEAM_RED];
			blu = owners[SQ_TEAM_BLU];
			g_bSqLookCapturing = (red > 0) != (blu > 0);
			SideQuestZone_RingFor(SideQuest_RaceHolder(red, blu), red > 0 && blu > 0);
			SideQuestPoint_Tick(SideQuest_RaceHolder(red, blu), red > 0 && blu > 0);
			SideQuestRace_Status(red, blu, "", status, maxlen);
			return SideQuestDuel_Result(SideQuest_DuelFirst(g_flSqRaceScore[SQ_TEAM_RED] >= g_flSqGoal, g_flSqRaceScore[SQ_TEAM_BLU] >= g_flSqGoal,
				g_flSqRaceScore[SQ_TEAM_RED], g_flSqRaceScore[SQ_TEAM_BLU], timeUp), "no team held the zone long enough", why, whyLen);
		}
		case SQ_KIND_EXTRACT:
		{
			int inside[4];
			int alive[4];
			SideQuestZone_CountTeams(red, blu);
			for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
			{
				g_iSqTeam = team;
				SideQuestExtract_Count(inside[team], alive[team]);
				g_flSqRaceScore[team] = SideQuest_DuelPercent(inside[team], alive[team]);
			}
			g_iSqTeam = SQ_TEAM_RED;
			SideQuestZone_RingFor(SideQuest_RaceHolder(red, blu), red > 0 && blu > 0);
			SideQuestPoint_Tick(SideQuest_RaceHolder(red, blu), red > 0 && blu > 0);
			SideQuestRace_Status(red, blu, " of each team in", status, maxlen);
			return SideQuestDuel_Result(SideQuest_DuelFirst(SideQuest_SquadExtracted(inside[SQ_TEAM_RED], alive[SQ_TEAM_RED]) && blu == 0,
				SideQuest_SquadExtracted(inside[SQ_TEAM_BLU], alive[SQ_TEAM_BLU]) && red == 0, 0.0, 0.0, timeUp),
				"no team got out", why, whyLen);
		}
		case SQ_KIND_DEFEND:
		{
			float keep[3];
			SideQuestDuel_Copy(keep, g_flSqZone);
			for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
			{
				SideQuestDuel_Copy(g_flSqZone, g_flSqDuelSpot[team]);
				SideQuestZone_CountTeams(red, blu);
				int theirs = team == SQ_TEAM_RED ? blu : red;
				int own = team == SQ_TEAM_RED ? red : blu;
				SideQuestPoint_TickAt(g_flSqZone, theirs > 0 ? SideQuest_Enemy(team) : 0, theirs > 0 && own > 0, team - SQ_TEAM_RED);
				g_flSqRaceScore[team] = SideQuest_DuelDefendStep(g_flSqRaceScore[team], own, theirs, SQ_DEFEND_DRAIN, SQ_TICK);
				SideQuestZone_RingFor(team, theirs > 0);
			}
			SideQuestDuel_Copy(g_flSqZone, keep);
			// One control point prop (sidequest-look.sp): it stands on RED's spot, so in RED's colour.
			SideQuestLook_Tick(SQ_TEAM_RED, false);
			SideQuestRace_Status(0, 0, " of the spots left", status, maxlen);
			return SideQuestDuel_Result(SideQuest_DuelSurvive(g_flSqRaceScore[SQ_TEAM_RED] <= 0.0, g_flSqRaceScore[SQ_TEAM_BLU] <= 0.0,
				g_flSqRaceScore[SQ_TEAM_RED], g_flSqRaceScore[SQ_TEAM_BLU], timeUp), "no team outlasted the other", why, whyLen);
		}
		case SQ_KIND_DESTROY, SQ_KIND_CRITS:
		{
			if (g_iSqKind == SQ_KIND_CRITS && !timeUp)
			{
				SideQuestCrits_Give();
			}
			SideQuestRace_Status(0, 0, g_iSqKind == SQ_KIND_CRITS ? " kills" : " destroyed", status, maxlen);
		}
		case SQ_KIND_LINE:
		{
			SideQuestLine_Tick();
			SideQuestRace_Status(0, 0, " over the line", status, maxlen);
		}
		case SQ_KIND_PROTECT, SQ_KIND_ESCORT:
		{
			return SideQuestDuel_TickNpcs(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_LASTSTAND:
		{
			return SideQuestDuel_TickStand(timeUp, status, maxlen, why, whyLen);
		}
	}
	// Destroy, crits and the line: the first team to the goal.
	return SideQuestDuel_Result(SideQuest_DuelFirst(g_flSqRaceScore[SQ_TEAM_RED] >= g_flSqGoal, g_flSqRaceScore[SQ_TEAM_BLU] >= g_flSqGoal,
		g_flSqRaceScore[SQ_TEAM_RED], g_flSqRaceScore[SQ_TEAM_BLU], timeUp), "the clock ran out", why, whyLen);
}

/** Protect and escort: each team's NPC (slot team - 2). */
static int SideQuestDuel_TickNpcs(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	bool down[4];
	bool done[4];
	for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
	{
		int slot = team - SQ_TEAM_RED;
		down[team] = !SideQuestNpc_Standing(slot);
		if (g_iSqKind == SQ_KIND_PROTECT)
		{
			SideQuestNpc_MarkNear(slot, SQ_NEAR);
			g_flSqRaceScore[team] = float(SideQuest_Percent(float(SideQuestNpc_Health(slot)), float(SideQuestNpc_Most(slot))));
			continue;
		}
		float keep[3];
		SideQuestDuel_Copy(keep, g_flSqZone);
		SideQuestDuel_Copy(g_flSqZone, g_flSqDuelSpot[team]);
		SideQuestZone_RingFor(team, false);
		SideQuestDuel_Copy(g_flSqZone, keep);
		if (down[team])
		{
			continue;
		}
		SideQuestNpc_MarkNear(slot, SQ_NEAR);
		float walked = 0.0;
		done[team] = SideQuestEscort_Tick(SideQuestNpc_Get(slot), SideQuestNpc_MarkNear(slot, SQ_ESCORT_FOLLOW), walked, slot);
		g_flSqRaceScore[team] = float(SideQuest_Percent(walked, g_flSqGoal));
	}
	float red = g_flSqRaceScore[SQ_TEAM_RED];
	float blu = g_flSqRaceScore[SQ_TEAM_BLU];
	if (g_iSqKind == SQ_KIND_PROTECT)
	{
		SideQuestRace_Status(0, 0, " Engineer health", status, maxlen);
		return SideQuestDuel_Result(SideQuest_DuelSurvive(down[SQ_TEAM_RED], down[SQ_TEAM_BLU], red, blu, timeUp),
			"no team outlasted the other", why, whyLen);
	}
	SideQuestRace_Status(0, 0, " of the way", status, maxlen);
	if (down[SQ_TEAM_RED] && down[SQ_TEAM_BLU])
	{
		return SideQuestDuel_Result(-1, "both Civilians went down", why, whyLen);
	}
	return SideQuestDuel_Result(SideQuest_DuelFirst(done[SQ_TEAM_RED], done[SQ_TEAM_BLU], red, blu, timeUp),
		"no Civilian got there in time", why, whyLen);
}

/** Last stand: each team's marked player; one who left is replaced, one who died loses it. */
static int SideQuestDuel_TickStand(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	bool down[4];
	float at[3];
	float pos[3];
	int resource = GetPlayerResourceEntity();
	for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
	{
		int client = SideQuestDuel_Marked(team);
		if (client == 0 && !g_bSqDuelDied[team] && SideQuestDuel_Mark(team))
		{
			client = SideQuestDuel_Marked(team);
		}
		down[team] = g_bSqDuelDied[team] || client == 0 || !IsPlayerAlive(client);
		if (down[team])
		{
			g_flSqRaceScore[team] = 0.0;
			continue;
		}
		int most = resource != -1 ? GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client) : 0;
		g_flSqRaceScore[team] = float(SideQuest_Percent(float(GetClientHealth(client)), float(most > 0 ? most : GetClientHealth(client))));
		g_bSqContributor[client] = true; // paid only when the team wins
		GetClientAbsOrigin(client, at);
		for (int mate = 1; mate <= MaxClients; mate++)
		{
			if (mate != client && SideQuest_IsLiving(mate, team))
			{
				GetClientAbsOrigin(mate, pos);
				if (GetVectorDistance(at, pos) <= SQ_LASTSTAND_NEAR)
				{
					g_bSqContributor[mate] = true;
				}
			}
		}
	}
	SideQuestRace_Status(0, 0, " health", status, maxlen);
	return SideQuestDuel_Result(SideQuest_DuelSurvive(down[SQ_TEAM_RED], down[SQ_TEAM_BLU], g_flSqRaceScore[SQ_TEAM_RED],
		g_flSqRaceScore[SQ_TEAM_BLU], timeUp), "no team outlasted the other", why, whyLen);
}

/**
 * Markers, every 2 s. A marker for both teams never starts with "RED " or
 * "BLU " (sidequest-hud.sp sends those to that team alone).
 */
void SideQuestDuel_Markers()
{
	char text[48];
	float none[3];
	switch (g_iSqKind)
	{
		case SQ_KIND_MEDIC:
		{
			SideQuestMedic_Markers();
		}
		case SQ_KIND_DEFUSE:
		{
			SideQuestDefuse_Markers();
		}
		case SQ_KIND_SUPPLY:
		{
			SideQuestSupply_Markers();
		}
		case SQ_KIND_FORT:
		{
			SideQuestFort_Markers();
		}
		case SQ_KIND_CAPTURE, SQ_KIND_EXTRACT, SQ_KIND_LINE:
		{
			// No "%" in an annotation: the client reads "%...%" as a key bind (#1283); "％" draws as one (#1307).
			FormatEx(text, sizeof(text), "%s: RED %d / BLU %d%s", g_iSqKind == SQ_KIND_CAPTURE ? "Capture point" : (g_iSqKind == SQ_KIND_LINE ? "Line" : "Extraction"),
				RoundToFloor(g_flSqRaceScore[SQ_TEAM_RED]), RoundToFloor(g_flSqRaceScore[SQ_TEAM_BLU]), g_iSqKind == SQ_KIND_LINE ? "" : "％");
			SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, 0, g_flSqZone, text);
		}
		case SQ_KIND_DEFEND:
		{
			for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
			{
				FormatEx(text, sizeof(text), "%s's spot: %d％", team == SQ_TEAM_RED ? "RED" : "BLU", RoundToCeil(g_flSqRaceScore[team]));
				SideQuestHud_Mark(SQ_ANNOTATION_ID + 1 + team, 0, g_flSqDuelSpot[team], text);
			}
		}
		case SQ_KIND_PROTECT, SQ_KIND_ESCORT:
		{
			for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
			{
				int slot = team - SQ_TEAM_RED;
				int bot = SideQuestNpc_Get(slot);
				if (bot > 0 && SideQuestNpc_Standing(slot))
				{
					FormatEx(text, sizeof(text), "%s (%s): %d HP", g_iSqKind == SQ_KIND_ESCORT ? "Civilian" : "Engineer", team == SQ_TEAM_RED ? "RED" : "BLU",
						SideQuestNpc_Health(slot));
					SideQuestHud_Mark(SQ_ANNOTATION_ID + slot, bot, none, text);
				}
				if (g_iSqKind == SQ_KIND_ESCORT)
				{
					// Only the team itself sees where its own Civilian goes.
					SideQuestHud_Mark(SQ_ANNOTATION_ID + 2 + slot, 0, g_flSqDuelSpot[team], team == SQ_TEAM_RED ? "RED Civilian's goal" : "BLU Civilian's goal");
				}
			}
		}
		case SQ_KIND_LASTSTAND:
		{
			for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
			{
				int client = SideQuestDuel_Marked(team);
				if (client > 0 && IsPlayerAlive(client))
				{
					FormatEx(text, sizeof(text), "Last stand (%s): %d HP", team == SQ_TEAM_RED ? "RED" : "BLU", GetClientHealth(client));
					SideQuestHud_Mark(SQ_ANNOTATION_ID + team - SQ_TEAM_RED, client, none, text);
					SideQuestDuel_Glow(client, true); // a respawn or a class change resets it
				}
			}
		}
		case SQ_KIND_DESTROY:
		{
			// Each team sees its own targets: "RED target" goes to RED alone.
			int marked[4];
			for (int client = 1; client <= MaxClients; client++)
			{
				if (!IsClientInGame(client) || g_bSqBot[client] || !IsPlayerAlive(client))
				{
					continue;
				}
				int hunter = SideQuest_Enemy(GetClientTeam(client));
				if ((hunter == SQ_TEAM_RED || hunter == SQ_TEAM_BLU) && GetClientTeam(client) > view_as<int>(TFTeam_Spectator)
					&& view_as<int>(TF2_GetPlayerClass(client)) == g_iSqDuelClass[hunter] && marked[hunter] < SQ_ANNOTATION_TARGETS / 2)
				{
					int id = SQ_ANNOTATION_ID + 10 + (hunter - SQ_TEAM_RED) * (SQ_ANNOTATION_TARGETS / 2) + marked[hunter]++;
					SideQuestHud_Mark(id, client, none, hunter == SQ_TEAM_RED ? "RED target" : "BLU target");
				}
			}
		}
	}
}

/** player_death in a race: our NPCs stay down, kills count for the killer's team, a marked player's death decides. */
void SideQuestDuel_OnDeath(Event event)
{
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	int assister = GetClientOfUserId(event.GetInt("assister"));
	int flags = event.GetInt("death_flags");
	if (g_iSqKind == SQ_KIND_ESCORT || g_iSqKind == SQ_KIND_PROTECT)
	{
		SideQuestNpc_OnDeath(victim, flags);
	}
	if ((flags & 32) != 0 || victim <= 0 || victim > MaxClients || !IsClientInGame(victim) || g_bSqBot[victim])
	{
		return; // a Dead Ringer feign, or one of our NPCs
	}
	int team = GetClientTeam(victim);
	if (team != SQ_TEAM_RED && team != SQ_TEAM_BLU)
	{
		return;
	}
	int killers = SideQuest_Enemy(team);
	switch (g_iSqKind)
	{
		case SQ_KIND_DESTROY, SQ_KIND_CRITS:
		{
			if (g_iSqKind == SQ_KIND_DESTROY && view_as<int>(TF2_GetPlayerClass(victim)) != g_iSqDuelClass[killers])
			{
				return;
			}
			if (SideQuestDuel_Credit(killers, victim, attacker, assister) && g_flSqRaceScore[killers] < g_flSqGoal)
			{
				g_flSqRaceScore[killers] += 1.0;
			}
		}
		case SQ_KIND_LASTSTAND:
		{
			if (victim == SideQuestDuel_Marked(team))
			{
				g_bSqDuelDied[team] = true;
				SideQuestDuel_Credit(killers, victim, attacker, assister);
			}
		}
		case SQ_KIND_SUPPLY, SQ_KIND_DEFUSE:
		{
			// A kill at the bomb or the briefcase helps the killer's team.
			int owner = g_iSqTeam;
			g_iSqTeam = killers;
			if (g_iSqKind == SQ_KIND_SUPPLY)
			{
				SideQuestSupply_OnDeath(victim, attacker, assister);
			}
			else
			{
				SideQuestDefuse_OnDeath(victim, attacker, assister);
			}
			g_iSqTeam = owner;
		}
		case SQ_KIND_FORT:
		{
			SideQuestFort_OnDeath(victim, attacker, assister); // a kill near a fort helps that fort's team
		}
	}
}

/** The boss bar in a race: the leading team's progress (both scores are on the HUD line). */
bool SideQuestDuel_BarHealth(int &health, int &most, char[] name, int maxlen)
{
	float best = g_flSqRaceScore[SQ_TEAM_RED] > g_flSqRaceScore[SQ_TEAM_BLU] ? g_flSqRaceScore[SQ_TEAM_RED] : g_flSqRaceScore[SQ_TEAM_BLU];
	health = SideQuest_RaceScoreUnit(g_iSqKind) == SQ_SCORE_PERCENT ? RoundToFloor(best) : SideQuest_Percent(best, g_flSqGoal);
	most = 100;
	strcopy(name, maxlen, "The race leader");
	return health > 0;
}

/** Any end: the marked players lose their outline. */
void SideQuestDuel_End()
{
	for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
	{
		SideQuestDuel_Glow(g_iSqDuelUser[team] != 0 ? GetClientOfUserId(g_iSqDuelUser[team]) : 0, false);
		g_iSqDuelUser[team] = 0;
		g_bSqDuelDied[team] = false;
	}
}
