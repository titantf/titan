// titan-missions: PvP races of the one-team side quests (#1274). With RED and
// BLU on the server (humans on both, not MvM), every side quest is a race
// unless staff named a team (sm_forcecontract <id> red|blue). Both teams get
// the same objective or a mirrored one, and the first team to finish wins the
// reward; the other team fails it. Each team keeps its score in
// g_flSqRaceScore, so the HUD, the side panel and the end line show both.
//   capture    one control point: first to capture it to 100 percent
//   defend     each team its own spot; the first spot taken loses
//   extract    one point: first team all in it while no enemy is
//   destroy    first to kill enough of the other team's most played class
//   crits      both teams boosted: first to the kill count
//   protect    each team its own Engineer: the first to fall loses
//   escort     each team its own Civilian on one route, in opposite ways
//   line       first team with enough players across the line (sidequest-line.sp)
//   laststand  each team one marked player: the first to die loses
//   medic, defuse, supply  in their own files (each team its Medic, one bomb, one case)
//   fort       sidequest-fort.sp: each team its own fort; the first to fall loses
// Survival races (defend, protect, last stand) go to the team with more left
// when the clock runs out; a tie fails. The rules are in sidequest-rules-duel.sp.

float g_flSqDuelSpot[4][3]; // defend: each team's spot; escort: each team's goal
int g_iSqDuelClass[4];      // destroy: the class each team hunts
int g_iSqDuelUser[4];       // last stand: each team's marked player (userid)
bool g_bSqDuelDied[4];      // last stand: that player died

/** A one-team kind running as a RED and BLU race (not a #941 race kind). */
bool SideQuestDuel_Active()
{
	return g_bSqRace && g_iSqKind != SQ_KIND_NONE && !SideQuest_IsRaceKind(g_iSqKind) && !SideQuest_IsKillRace(g_iSqKind);
}

/** Humans of the average team, for goals and health both teams share. */
static int SideQuestDuel_Humans()
{
	return (SideQuest_CountTeam(SQ_TEAM_RED) + SideQuest_CountTeam(SQ_TEAM_BLU) + 1) / 2;
}

static int SideQuestDuel_Health(int base, int perHuman, int most)
{
	int health = base + perHuman * SideQuestDuel_Humans();
	return health > most ? most : health;
}

/** Spawns `team`'s NPC (slot team - 2) at `spot`; false when it could not join. */
static bool SideQuestDuel_Npc(int team, const char[] what, const float spot[3], int health, bool civilian)
{
	char name[32];
	FormatEx(name, sizeof(name), "%s %s", team == SQ_TEAM_RED ? "RED" : "BLU", what);
	int owner = g_iSqTeam;
	g_iSqTeam = team;
	int slot = SideQuestNpc_Spawn(name, spot, health, civilian);
	g_iSqTeam = owner;
	return slot == team - SQ_TEAM_RED;
}

/** Kill credit for `team` (attacker and assister on it become contributors). */
bool SideQuestDuel_Credit(int team, int victim, int attacker, int assister)
{
	int owner = g_iSqTeam;
	g_iSqTeam = team;
	bool counted = SideQuestKinds_Credit(victim, attacker, assister);
	g_iSqTeam = owner;
	return counted;
}

/**
 * The end of a race tick: `winner` a team (won, it becomes g_iSqTeam), -1
 * failed (`fail` and both scores in `why`), 0 still running.
 */
int SideQuestDuel_Result(int winner, const char[] fail, char[] why, int whyLen)
{
	if (winner == 0)
	{
		return 0;
	}
	if (winner > 0)
	{
		char label[8];
		SideQuest_TeamLabel(winner, label, sizeof(label));
		FormatEx(why, whyLen, "%s won the race", label);
		return SideQuestRace_Decide(winner, why, whyLen);
	}
	char score[40];
	SideQuestRace_Score(score, sizeof(score));
	FormatEx(why, whyLen, "%s, %s", fail, score);
	return -1;
}

/** Last stand: marks a random active living human of `team`; false when it has none. */
bool SideQuestDuel_Mark(int team, int skip = 0)
{
	int candidates[MAXPLAYERS + 1];
	int owner = g_iSqTeam;
	g_iSqTeam = team;
	int count = SideQuestLastStand_Candidates(candidates, skip);
	g_iSqTeam = owner;
	int client = SideQuest_LastStandPick(candidates, count, GetRandomInt(0, 9999));
	if (client == 0)
	{
		return false;
	}
	g_iSqDuelUser[team] = GetClientUserId(client);
	SideQuestDuel_Glow(client, true);
	PrintCenterText(client, "LAST STAND: the other team hunts you. Stay alive!");
	return true;
}

/** Last stand: `team`'s marked player while in game and on the team, else 0. */
int SideQuestDuel_Marked(int team)
{
	int client = g_iSqDuelUser[team] != 0 ? GetClientOfUserId(g_iSqDuelUser[team]) : 0;
	return client > 0 && IsClientInGame(client) && GetClientTeam(client) == team ? client : 0;
}

void SideQuestDuel_Glow(int client, bool on)
{
	if (client > 0 && IsClientInGame(client) && HasEntProp(client, Prop_Send, "m_bGlowEnabled"))
	{
		SetEntProp(client, Prop_Send, "m_bGlowEnabled", on ? 1 : 0);
	}
}

void SideQuestDuel_Copy(float to[3], const float from[3])
{
	to[0] = from[0];
	to[1] = from[1];
	to[2] = from[2];
}

/** Sets up the race of g_iSqKind for both teams. False (and `why`) when it cannot run here now. */
bool SideQuestDuel_Setup(char[] why, int maxlen)
{
	g_flSqRaceScore[SQ_TEAM_RED] = 0.0;
	g_flSqRaceScore[SQ_TEAM_BLU] = 0.0;
	if (!SideQuestRace_Allowed(why, maxlen))
	{
		return false;
	}
	g_iSqTeam = SQ_TEAM_RED; // the winner once known
	float spot[3];
	int humans = SideQuestDuel_Humans();
	switch (g_iSqKind)
	{
		case SQ_KIND_CAPTURE, SQ_KIND_EXTRACT:
		{
			if (!SideQuestZone_Find(spot, 0))
			{
				strcopy(why, maxlen, "no free spot on this map");
				return false;
			}
			SideQuestZone_Set(spot);
			g_flSqGoal = 100.0; // capture: percent, as on a TF2 control point (#1277)
			if (g_iSqKind == SQ_KIND_CAPTURE)
			{
				strcopy(g_sSqGoal, SQ_GOAL_LEN, "Race: capture the marked control point first; the enemy on it reverts yours");
			}
			else
			{
				strcopy(g_sSqGoal, SQ_GOAL_LEN, "Race: the first team all in the extraction point, with no enemy in it, wins");
			}
		}
		case SQ_KIND_DEFEND:
		{
			for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
			{
				g_iSqTeam = team;
				bool found = SideQuestZone_Find(spot, 1);
				SideQuestDuel_Copy(g_flSqDuelSpot[team], spot);
				g_flSqRaceScore[team] = 100.0;
				if (!found)
				{
					g_iSqTeam = SQ_TEAM_RED;
					strcopy(why, maxlen, "no free spot on this map");
					return false;
				}
			}
			g_iSqTeam = SQ_TEAM_RED;
			SideQuestZone_Set(g_flSqDuelSpot[SQ_TEAM_RED]);
			g_flSqGoal = 100.0;
			strcopy(g_sSqGoal, SQ_GOAL_LEN, "Race: keep the other team off your spot and take theirs");
		}
		case SQ_KIND_DESTROY:
		{
			for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
			{
				g_iSqTeam = team;
				g_iSqDuelClass[team] = SideQuestKinds_TargetClass();
			}
			g_iSqTeam = SQ_TEAM_RED;
			if (g_iSqDuelClass[SQ_TEAM_RED] == 0 || g_iSqDuelClass[SQ_TEAM_BLU] == 0)
			{
				strcopy(why, maxlen, "a team is empty");
				return false;
			}
			g_iSqTargetClass = g_iSqDuelClass[SQ_TEAM_RED];
			g_flSqGoal = float(SideQuest_ScaledCount(4, 1, humans, 20));
			FormatEx(g_sSqGoal, SQ_GOAL_LEN, "Race: the first team to destroy %d of the other team's most played class wins", RoundToFloor(g_flSqGoal));
		}
		case SQ_KIND_CRITS:
		{
			g_iSqCritCond = SideQuest_CritsCond(g_cvSqCritsCond.IntValue, false);
			g_flSqGoal = float(SideQuest_CritsKills(humans));
			FormatEx(g_sSqGoal, SQ_GOAL_LEN, "Race: both teams get %s; the first to %d kills wins", g_iSqCritCond == SQ_CRITS_FULL ? "crits" : "mini-crits",
				RoundToFloor(g_flSqGoal));
		}
		case SQ_KIND_LINE:
		{
			if (!SideQuestLine_Setup())
			{
				strcopy(why, maxlen, "no route for a line on this map's nav mesh");
				return false;
			}
			g_flSqGoal = float(SideQuest_ScaledCount(g_iSqLineAllowed, 1, humans, 12));
			FormatEx(g_sSqGoal, SQ_GOAL_LEN, "Race: the first team to get %d players over the line alive wins", RoundToFloor(g_flSqGoal));
		}
		case SQ_KIND_PROTECT, SQ_KIND_ESCORT:
		{
			return SideQuestDuel_SetupNpcs(why, maxlen);
		}
		case SQ_KIND_LASTSTAND:
		{
			if (!SideQuestDuel_Mark(SQ_TEAM_RED) || !SideQuestDuel_Mark(SQ_TEAM_BLU))
			{
				strcopy(why, maxlen, "a team has no living, active player outside a spawn room");
				return false;
			}
			g_flSqGoal = 100.0;
			g_flSqRaceScore[SQ_TEAM_RED] = 100.0;
			g_flSqRaceScore[SQ_TEAM_BLU] = 100.0;
			strcopy(g_sSqGoal, SQ_GOAL_LEN, "Race: keep your marked player alive and kill theirs");
		}
		case SQ_KIND_MEDIC:
		{
			return SideQuestMedic_Setup(why, maxlen);
		}
		case SQ_KIND_DEFUSE:
		{
			return SideQuestDefuse_Setup(why, maxlen);
		}
		case SQ_KIND_SUPPLY:
		{
			return SideQuestSupply_Setup(why, maxlen);
		}
		case SQ_KIND_FORT:
		{
			return SideQuestFort_Setup(why, maxlen);
		}
		default:
		{
			strcopy(why, maxlen, "this kind has no PvP race");
			return false;
		}
	}
	return true;
}

/** Protect and escort: one Engineer or Civilian a team (slot 0 RED, slot 1 BLU). */
static bool SideQuestDuel_SetupNpcs(char[] why, int maxlen)
{
	float spot[3];
	if (GetClientCount(false) + 2 >= MaxClients)
	{
		strcopy(why, maxlen, "the server is full");
		return false;
	}
	if (g_iSqKind == SQ_KIND_PROTECT)
	{
		int health = SideQuestDuel_Health(400, 50, 1200);
		for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
		{
			g_iSqTeam = team;
			bool found = SideQuestZone_FindSafe(spot, 1);
			g_iSqTeam = SQ_TEAM_RED;
			if (!found)
			{
				strcopy(why, maxlen, "no free spot out of the other team's reach and sight (#1091)");
				return false;
			}
			spot[2] += 8.0;
			if (!SideQuestDuel_Npc(team, "Engineer", spot, health, false))
			{
				strcopy(why, maxlen, "the Engineers could not join");
				return false;
			}
		}
		g_flSqGoal = 100.0;
		g_flSqRaceScore[SQ_TEAM_RED] = 100.0;
		g_flSqRaceScore[SQ_TEAM_BLU] = 100.0;
		strcopy(g_sSqGoal, SQ_GOAL_LEN, "Race: keep your Engineer alive and take theirs down");
		return true;
	}
	if (!g_bSqCivilianReady)
	{
		strcopy(why, maxlen, "the Civilian is not on this map, he comes on about 1 map in 4");
		return false;
	}
	float goal[3];
	if (!SideQuestZone_FindSafeRoute(spot, goal, 1200.0))
	{
		strcopy(why, maxlen, "no start spot out of the enemy's reach and sight (#1091)");
		return false;
	}
	if (!SideQuestEscort_BuildPath(spot, goal))
	{
		strcopy(why, maxlen, "no walkable route on this map's nav mesh");
		return false;
	}
	// RED's Civilian walks from RED's end to BLU's (lane 0), BLU's the other way (lane 1).
	SideQuestDuel_Copy(g_flSqDuelSpot[SQ_TEAM_RED], goal);
	SideQuestDuel_Copy(g_flSqDuelSpot[SQ_TEAM_BLU], spot);
	SideQuestZone_Set(goal);
	int health = SideQuestDuel_Health(300, 75, 1500);
	if (!SideQuestDuel_Npc(SQ_TEAM_RED, "Civilian", spot, health, true) || !SideQuestDuel_Npc(SQ_TEAM_BLU, "Civilian", goal, health, true))
	{
		strcopy(why, maxlen, "the Civilians could not join");
		return false;
	}
	g_flSqGoal = g_flSqPathLength;
	strcopy(g_sSqGoal, SQ_GOAL_LEN, "Race: walk your Civilian to the other team's side first, and stop theirs");
	return true;
}
