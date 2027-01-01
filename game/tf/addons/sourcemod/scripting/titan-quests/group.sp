// Group contracts (titantf/titan#196): daily contracts everyone on this server,
// a team or a party fills together. The contracts and the totals of this server
// and its teams come from the bootstrap section `groupQuests`, the player's own
// part, reward and party from the snapshot section `groupQuests`. Points go to
// the API as `groupquest:<id>` (teams: `groupquest:<id>:<red|blue>`); it keeps
// the shared counter, completes the contract once and pays the members
// (notice `groupquests.completed`).
//
// The totals here are the API's of the last bootstrap (every 5 min) plus what
// was counted since, so they only decide what is shown and when to stop sending.

#define GROUP_MAX 12
#define GROUP_DAY_SECONDS 86400
#define GROUP_LABEL "group contract"

enum
{
	GroupScope_Server,
	GroupScope_Team,
	GroupScope_Party
}

enum struct GroupQuest
{
	char id[QUEST_ID_LEN];
	char description[QUEST_DESC_LEN]; // sanitised remote text
	char code[64];                    // law module code
	int scope;                        // GroupScope_*
	int goal;
	int minPart;                      // points a player must add to be paid
	bool hard;
	bool ready;                       // its rule was sent and can be read
	int total;                        // this server, or RED
	int totalBlue;
}

/** What one player has in one contract: index = client * GROUP_MAX + slot. */
enum struct GroupPart
{
	int mine;                         // on this server, for RED, or in the party
	int mineBlue;
	int party;                        // points of the whole party
	bool paid;                        // paid today
	int rewardXp;
	int rewardGems;
	int rewardBattlepassXp;
}

GroupQuest g_Group[GROUP_MAX];
LawCompiledFilter g_GroupFilter[GROUP_MAX];
GroupPart g_GroupPart[(MAXPLAYERS + 1) * GROUP_MAX];

static int s_iCount;
static int s_iDay;                               // UTC day of the totals
static bool s_bInParty[MAXPLAYERS + 1];

int Group_Count()
{
	return s_iCount;
}

int Group_Part(int client, int slot)
{
	return client * GROUP_MAX + slot;
}

bool Group_InParty(int client)
{
	return s_bInParty[client];
}

/** Seconds until every contract starts again from zero, at 00:00 UTC. */
int Group_SecondsLeft()
{
	return GROUP_DAY_SECONDS - Quest_Now() % GROUP_DAY_SECONDS;
}

/** Points of the group the player is in: the server, their team or their party. */
int Group_Total(int client, int slot)
{
	int total = g_Group[slot].total;
	if (g_Group[slot].scope == GroupScope_Party)
	{
		total = Group_InParty(client) ? g_GroupPart[Group_Part(client, slot)].party : 0;
	}
	else if (g_Group[slot].scope == GroupScope_Team && GetClientTeam(client) == view_as<int>(TFTeam_Blue))
	{
		total = g_Group[slot].totalBlue;
	}
	return total > g_Group[slot].goal ? g_Group[slot].goal : total;
}

/** The player's own points in that group. */
int Group_Mine(int client, int slot)
{
	int part = Group_Part(client, slot);
	if (g_Group[slot].scope == GroupScope_Party && !Group_InParty(client))
	{
		return 0;
	}
	bool blue = g_Group[slot].scope == GroupScope_Team && GetClientTeam(client) == view_as<int>(TFTeam_Blue);
	return blue ? g_GroupPart[part].mineBlue : g_GroupPart[part].mine;
}

/** Can it get points in this game mode and on this map? */
bool Group_FitsMap(int slot)
{
	return g_Group[slot].ready && Objective_IsLocal(g_GroupFilter[slot], g_sServerType) && Law_CodeFitsMap(g_Group[slot].code);
}

/** The counter of a contract; `team` 0 for a server or party one. */
static void Group_Key(int slot, int team, char[] out, int maxlen)
{
	FormatEx(out, maxlen, "%s:%s%s", TITAN_COUNTER_GROUPQUEST, g_Group[slot].id,
		team == view_as<int>(TFTeam_Red) ? ":red" : (team == view_as<int>(TFTeam_Blue) ? ":blue" : ""));
}

static int Group_Pending(int client, int slot, int team)
{
	char key[64];
	Group_Key(slot, team, key, sizeof(key));
	return TitanAPI_GetPendingCounter(client, key);
}

/* ------------------------------- bootstrap ------------------------------- */

static int Group_ServerInt(int item, const char[] field)
{
	char path[96];
	FormatEx(path, sizeof(path), "groupQuests.items.%d.%s", item, field);
	int value;
	return TitanAPI_GetServerInt(path, value) ? value : 0;
}

static bool Group_ServerString(int item, const char[] field, char[] out, int maxlen)
{
	char path[96];
	FormatEx(path, sizeof(path), "groupQuests.items.%d.%s", item, field);
	if (!TitanAPI_GetServerString(path, out, maxlen))
	{
		out[0] = '\0';
	}
	return out[0] != '\0';
}

/** A rule that did not come yet (values kept from the last run only) counts nothing until it does. */
static void Group_ReadFilter(int slot)
{
	char path[64];
	FormatEx(path, sizeof(path), "groupQuests.items.%d.filter", slot);
	JSONObject filter = view_as<JSONObject>(TitanAPI_GetServerJSON(path));
	bool sent = filter != null;
	g_Group[slot].ready = Law_CompileFilter(filter, g_GroupFilter[slot]);
	if (sent && !g_Group[slot].ready)
	{
		Law_ReportUnread(GROUP_LABEL, g_Group[slot].id, g_Group[slot].description);
	}
	delete filter;
}

/** What players of this server counted that the API's totals don't have yet. */
static void Group_AddPending(int slot)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client) || g_Group[slot].scope == GroupScope_Party)
		{
			continue;
		}
		if (g_Group[slot].scope == GroupScope_Server)
		{
			g_Group[slot].total += Group_Pending(client, slot, 0);
			continue;
		}
		g_Group[slot].total += Group_Pending(client, slot, view_as<int>(TFTeam_Red));
		g_Group[slot].totalBlue += Group_Pending(client, slot, view_as<int>(TFTeam_Blue));
	}
}

/** The bootstrap came: read the contracts and this server's totals again. */
void Group_LoadServer()
{
	Group_CheckDay();
	int day;
	bool today = TitanAPI_GetServerInt("groupQuests.day", day) && day == s_iDay;
	char id[QUEST_ID_LEN], scope[16], hard[8];
	int before = s_iCount;
	bool changed = false;
	s_iCount = 0;
	for (int slot = 0; slot < GROUP_MAX; slot++)
	{
		if (!Group_ServerString(slot, "id", id, sizeof(id)))
		{
			break;
		}
		changed = changed || !StrEqual(id, g_Group[slot].id);
		strcopy(g_Group[slot].id, QUEST_ID_LEN, id);
		Group_ServerString(slot, "description", g_Group[slot].description, QUEST_DESC_LEN);
		TitanAPI_SanitizeRemoteText(g_Group[slot].description, QUEST_DESC_LEN);
		Group_ServerString(slot, "code", g_Group[slot].code, 64);
		Group_ServerString(slot, "scope", scope, sizeof(scope));
		g_Group[slot].scope = StrEqual(scope, "party") ? GroupScope_Party
			: (StrEqual(scope, "team") ? GroupScope_Team : GroupScope_Server);
		g_Group[slot].goal = Group_ServerInt(slot, "goal");
		if (g_Group[slot].goal < 1)
		{
			g_Group[slot].goal = 1;
		}
		g_Group[slot].minPart = Group_ServerInt(slot, "minPart");
		Group_ServerString(slot, "hard", hard, sizeof(hard));
		g_Group[slot].hard = StrEqual(hard, "true") || StrEqual(hard, "1");
		bool team = g_Group[slot].scope == GroupScope_Team;
		g_Group[slot].total = today ? Group_ServerInt(slot, team ? "progressRed" : "progress") : 0;
		g_Group[slot].totalBlue = today && team ? Group_ServerInt(slot, "progressBlue") : 0;
		Group_ReadFilter(slot);
		Group_AddPending(slot);
		s_iCount++;
	}
	if (!changed && s_iCount == before)
	{
		return; // what the players counted here since their snapshot stays
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		Group_LoadPlayer(client);
		if (before > 0 && QL_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			TitanAPI_RefreshPlayer(client, "groupQuests");
		}
	}
}

/* -------------------------------- snapshot -------------------------------- */

void Group_ResetClient(int client)
{
	s_bInParty[client] = false;
	for (int slot = 0; slot < GROUP_MAX; slot++)
	{
		Group_ClearPart(client, slot);
	}
}

static void Group_ClearPart(int client, int slot)
{
	int part = Group_Part(client, slot);
	g_GroupPart[part].mine = 0;
	g_GroupPart[part].mineBlue = 0;
	g_GroupPart[part].party = 0;
	g_GroupPart[part].paid = false;
	g_GroupPart[part].rewardXp = 0;
	g_GroupPart[part].rewardGems = 0;
	g_GroupPart[part].rewardBattlepassXp = 0;
}

static int Group_PlayerInt(int client, int item, const char[] field)
{
	char path[96];
	FormatEx(path, sizeof(path), "groupQuests.items.%d.%s", item, field);
	int value;
	return TitanAPI_GetInt(client, path, value) ? value : 0;
}

static int Group_Find(const char[] id)
{
	for (int slot = 0; slot < s_iCount; slot++)
	{
		if (StrEqual(g_Group[slot].id, id))
		{
			return slot;
		}
	}
	return -1;
}

/** The player's own part, reward and party, from their `groupQuests` section. */
void Group_LoadPlayer(int client)
{
	Group_CheckDay();
	Group_ResetClient(client);
	if (!QL_IsHuman(client) || !TitanAPI_IsPlayerLoaded(client))
	{
		return;
	}
	int value;
	// The time itself is the end of the day the section was made: a party goes on (#3789).
	s_bInParty[client] = TitanAPI_GetInt(client, "groupQuests.partyEndsAt", value) && value > 0;
	bool today = TitanAPI_GetInt(client, "groupQuests.day", value) && value == s_iDay;
	char path[96];
	char id[QUEST_ID_LEN];
	for (int item = 0; item < GROUP_MAX; item++)
	{
		FormatEx(path, sizeof(path), "groupQuests.items.%d.id", item);
		if (!TitanAPI_GetString(client, path, id, sizeof(id)) || id[0] == '\0')
		{
			break;
		}
		int slot = Group_Find(id);
		if (slot != -1)
		{
			Group_ReadPart(client, slot, item, today);
		}
	}
}

static void Group_ReadPart(int client, int slot, int item, bool today)
{
	int part = Group_Part(client, slot);
	g_GroupPart[part].rewardXp = Group_PlayerInt(client, item, "reward.xp");
	g_GroupPart[part].rewardGems = Group_PlayerInt(client, item, "reward.gems");
	g_GroupPart[part].rewardBattlepassXp = Group_PlayerInt(client, item, "reward.battlepassXp");
	char path[96];
	bool paid;
	FormatEx(path, sizeof(path), "groupQuests.items.%d.paid", item);
	g_GroupPart[part].paid = today && TitanAPI_GetBool(client, path, paid) && paid;
	if (g_Group[slot].scope == GroupScope_Team)
	{
		g_GroupPart[part].mine = Group_Pending(client, slot, view_as<int>(TFTeam_Red))
			+ (today ? Group_PlayerInt(client, item, "mineRed") : 0);
		g_GroupPart[part].mineBlue = Group_Pending(client, slot, view_as<int>(TFTeam_Blue))
			+ (today ? Group_PlayerInt(client, item, "mineBlue") : 0);
		return;
	}
	bool party = g_Group[slot].scope == GroupScope_Party;
	int pending = Group_Pending(client, slot, 0);
	g_GroupPart[part].mine = pending + (today ? Group_PlayerInt(client, item, "mine") : 0);
	g_GroupPart[part].party = party ? pending + (today ? Group_PlayerInt(client, item, "party") : 0) : 0;
}

/** 00:00 UTC passed: every contract starts again from zero, a party one too (#3789). */
void Group_CheckDay()
{
	int day = Quest_Now() / GROUP_DAY_SECONDS;
	if (day == s_iDay)
	{
		return;
	}
	s_iDay = day;
	for (int slot = 0; slot < s_iCount; slot++)
	{
		g_Group[slot].total = 0;
		g_Group[slot].totalBlue = 0;
		for (int client = 1; client <= MaxClients; client++)
		{
			int part = Group_Part(client, slot);
			g_GroupPart[part].paid = false;
			g_GroupPart[part].mine = 0;
			g_GroupPart[part].mineBlue = 0;
			g_GroupPart[part].party = 0;
		}
	}
}

/* -------------------------------- progress -------------------------------- */

/** One law event of a loaded player. True when it filled a contract: send it now. */
bool Group_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	if (s_iCount == 0)
	{
		return false;
	}
	Group_CheckDay();
	bool filled = false;
	for (int slot = 0; slot < s_iCount; slot++)
	{
		if (!g_Group[slot].ready || !StrEqual(code, g_Group[slot].code))
		{
			continue;
		}
		int team = g_Group[slot].scope == GroupScope_Team ? GetClientTeam(client) : 0;
		if ((g_Group[slot].scope == GroupScope_Team && team <= view_as<int>(TFTeam_Spectator))
			|| (g_Group[slot].scope == GroupScope_Party && !Group_InParty(client)))
		{
			continue;
		}
		int room = g_Group[slot].goal - Group_Total(client, slot);
		if (room <= 0 || !Law_TaskMatches(g_GroupFilter[slot], GROUP_LABEL, g_Group[slot].description, code, client, amount, client2, extra, g_sServerType))
		{
			continue;
		}
		Group_Add(client, slot, team, amount > room ? room : amount);
		filled = filled || amount >= room;
	}
	return filled;
}

static void Group_Add(int client, int slot, int team, int points)
{
	char key[64];
	Group_Key(slot, team, key, sizeof(key));
	TitanAPI_AddCounter(client, key, points);

	int part = Group_Part(client, slot);
	int before = Group_Mine(client, slot);
	if (team == view_as<int>(TFTeam_Blue))
	{
		g_Group[slot].totalBlue += points;
		g_GroupPart[part].mineBlue += points;
	}
	else
	{
		g_GroupPart[part].mine += points;
		if (g_Group[slot].scope == GroupScope_Party)
		{
			g_GroupPart[part].party += points;
		}
		else
		{
			g_Group[slot].total += points;
		}
	}
	// Told once, not on every point: a group contract moves all the time.
	if (g_bNotify[client] && !g_GroupPart[part].paid && before < g_Group[slot].minPart && before + points >= g_Group[slot].minPart)
	{
		Titan_PrintToChat(client, "Group contract '%s': you added enough. You are paid when it is full.", g_Group[slot].description);
	}
}

/** Notice `groupquests.completed`: the API paid this player. */
void Group_OnCompleted(int client, JSONObject data)
{
	char id[QUEST_ID_LEN], description[QUEST_DESC_LEN], xp[16], reward[96];
	data.GetString("questId", id, sizeof(id));
	data.GetString("description", description, sizeof(description));
	TitanAPI_SanitizeRemoteText(description, sizeof(description));
	int slot = Group_Find(id);
	Group_CheckDay();
	// One of yesterday can be paid after 00:00 UTC: today's is still open (#6497).
	if (slot != -1 && (!data.HasKey("day") || data.GetInt("day") == s_iDay))
	{
		g_GroupPart[Group_Part(client, slot)].paid = true;
	}
	QL_Number(data.GetInt("xp"), xp, sizeof(xp));
	FormatEx(reward, sizeof(reward), "%s XP", xp);
	int passXp = data.GetInt("battlepassXp");
	int gems = data.GetInt("gems");
	if (passXp > 0)
	{
		Format(reward, sizeof(reward), "%s and %d Battle Pass XP", reward, passXp);
	}
	if (gems > 0)
	{
		Format(reward, sizeof(reward), "%s and %d Gems", reward, gems);
	}
	Titan_PrintToChat(client, "Group contract '%s' is full. You earned %s.", description, reward);
	EmitSoundToClient(client, QUEST_SOUND_COMPLETE);
}
