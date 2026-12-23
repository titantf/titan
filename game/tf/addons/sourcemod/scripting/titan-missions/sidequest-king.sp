// titan-missions: the King's guard race (#941 item 10). One random living
// human of each team is its King: an outline through walls (TF2's own player
// glow) and a marker with their health. The first team to kill the other
// King wins; its killer, the assister and the winners' guards (alive within
// SQ_NEAR of their own King, the King too) are paid. A King who dies by a
// suicide or a fall with no enemy to credit, leaves or changes team hands the
// crown to another living teammate (or the next one to spawn). The clock
// (titan_sidequests_king_seconds, 180 s) running out with both Kings
// standing fails the race; so does a team left with no humans.

static int s_iSqKingUserId[4]; // index SQ_TEAM_RED, SQ_TEAM_BLU

void SideQuestKing_Reset()
{
	s_iSqKingUserId[SQ_TEAM_RED] = 0;
	s_iSqKingUserId[SQ_TEAM_BLU] = 0;
}

/** A random living human of `team`, 0 when none lives. */
static int SideQuestKing_Pick(int team)
{
	int choices[MAXPLAYERS + 1];
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && !g_bSqBot[client] && GetClientTeam(client) == team && IsPlayerAlive(client))
		{
			choices[count++] = client;
		}
	}
	return count == 0 ? 0 : choices[GetRandomInt(0, count - 1)];
}

/** Crowns `client` King of `team`; `again` tells everyone (the last King is gone). */
static void SideQuestKing_Crown(int team, int client, bool again)
{
	s_iSqKingUserId[team] = GetClientUserId(client);
	SideQuestKills_Glow(client, true);
	char label[8];
	SideQuest_TeamLabel(team, label, sizeof(label));
	Titan_PrintPlain(client, "%sYou are the %s King\x01. Stay alive: your team loses the race if the enemy kills you.", QL_COLOR_MYTHIC, label);
	if (again)
	{
		char name[TITAN_CHAT_NAME_BYTES];
		QL_FormatName(client, name, sizeof(name));
		Titan_PrintNamed(0, "%sCONTRACT RACE\x01: %s\x01 is the new %s King.", QL_COLOR_MYTHIC, name, label);
	}
}

/** The King of `team`, 0 while there is none (gone, changed team, or down without an enemy kill). */
static int SideQuestKing_Get(int team)
{
	int client = GetClientOfUserId(s_iSqKingUserId[team]);
	if (client == 0 || !QL_IsHuman(client) || GetClientTeam(client) != team)
	{
		return 0;
	}
	return client;
}

bool SideQuestKing_Setup(char[] why, int maxlen)
{
	SideQuestKing_Reset();
	for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
	{
		int client = SideQuestKing_Pick(team);
		if (client != 0)
		{
			SideQuestKing_Crown(team, client, false);
		}
	}
	if (s_iSqKingUserId[SQ_TEAM_RED] == 0 && s_iSqKingUserId[SQ_TEAM_BLU] == 0)
	{
		strcopy(why, maxlen, "nobody is alive to crown");
		return false;
	}
	strcopy(g_sSqGoal, SQ_GOAL_LEN, "Kill the other team's King first and keep your own King alive");
	return true;
}

/** Keeps `team`'s King crowned (a new one when the last is gone) and credits the guards. False when the team is empty. */
static bool SideQuestKing_Keep(int team, char[] part, int maxlen)
{
	char label[8];
	SideQuest_TeamLabel(team, label, sizeof(label));
	if (SideQuest_CountTeam(team) == 0)
	{
		return false;
	}
	int king = SideQuestKing_Get(team);
	if (king == 0)
	{
		int gone = GetClientOfUserId(s_iSqKingUserId[team]);
		if (gone != 0)
		{
			SideQuestKills_Glow(gone, false);
		}
		s_iSqKingUserId[team] = 0;
		king = SideQuestKing_Pick(team);
		if (king != 0)
		{
			SideQuestKing_Crown(team, king, true);
		}
	}
	if (king == 0 || !IsPlayerAlive(king))
	{
		FormatEx(part, maxlen, "%s King: next spawn", label);
		return true;
	}
	SideQuestKills_Glow(king, true); // a respawn or another plugin can clear it
	SideQuestKills_Credit(king);
	SideQuestKills_CreditGuards(king, team);
	FormatEx(part, maxlen, "%s King %d HP", label, GetClientHealth(king));
	return true;
}

int SideQuestKing_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	if (g_iSqKillsWinner != 0)
	{
		return SideQuestRace_Decide(g_iSqKillsWinner, why, whyLen);
	}
	char red[32];
	char blu[32];
	if (!SideQuestKing_Keep(SQ_TEAM_RED, red, sizeof(red)) || !SideQuestKing_Keep(SQ_TEAM_BLU, blu, sizeof(blu)))
	{
		strcopy(why, whyLen, "a team has no players left to crown");
		return -1;
	}
	FormatEx(status, maxlen, "%s / %s", red, blu);
	if (timeUp)
	{
		strcopy(why, whyLen, "both Kings survived the clock");
		return -1;
	}
	return 0;
}

/** A King killed by the other team ends the race; any other death of a King passes the crown on. */
void SideQuestKing_OnDeath(int victim, int attacker, int assister)
{
	int userId = GetClientUserId(victim);
	int team = 0;
	if (userId == s_iSqKingUserId[SQ_TEAM_RED])
	{
		team = SQ_TEAM_RED;
	}
	else if (userId == s_iSqKingUserId[SQ_TEAM_BLU])
	{
		team = SQ_TEAM_BLU;
	}
	if (team == 0)
	{
		return;
	}
	SideQuestKills_Glow(victim, false);
	if (!SideQuestKills_IsEnemyKill(victim, attacker))
	{
		s_iSqKingUserId[team] = 0; // a new King is crowned on the next tick
		return;
	}
	int killers = SideQuestKills_Team(attacker);
	SideQuestKills_Credit(attacker);
	if (SideQuestKills_Team(assister) == killers)
	{
		SideQuestKills_Credit(assister);
	}
	char label[8];
	char result[SQ_KILLS_RESULT_LEN];
	SideQuest_TeamLabel(team, label, sizeof(label));
	FormatEx(result, sizeof(result), "the %s King fell", label);
	SideQuestKills_Win(SideQuest_KingWinner(team), result);
}

void SideQuestKing_Markers()
{
	char text[48];
	char label[8];
	float none[3];
	for (int team = SQ_TEAM_RED; team <= SQ_TEAM_BLU; team++)
	{
		int king = SideQuestKing_Get(team);
		if (king == 0 || !IsPlayerAlive(king))
		{
			continue;
		}
		SideQuest_TeamLabel(team, label, sizeof(label));
		FormatEx(text, sizeof(text), "%s King: %d HP", label, GetClientHealth(king));
		SideQuestHud_Mark(SQ_ANNOTATION_ID + 10 + (team - SQ_TEAM_RED), king, none, text);
	}
}
