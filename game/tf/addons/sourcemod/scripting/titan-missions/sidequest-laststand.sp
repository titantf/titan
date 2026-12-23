// titan-missions: the last stand side quest (#1187, Renown's
// renowntf/renown#281 item 14). One random living human of the quest team is
// marked for everyone: TF2's outline (m_bGlowEnabled) and an annotation.
//   won     the marked player is alive when the clock runs out; on MvM also
//           when the team wins the wave (sidequest-lifecycle.sp asks
//           SideQuestLastStand_Standing)
//   failed  the marked player died
// Never marks a player who is AFK (no buttons or aim change for
// SQ_LASTSTAND_IDLE seconds, sampled once a second) or in a spawn room; picks
// again when the marked player leaves or changes team. Quest team humans near
// the marked player contribute, and the marked player too on a win. The rules
// are in sidequest-laststand-rules.sp.

#define SQ_LASTSTAND_IDLE 30.0 // no input this long: AFK
#define SQ_LASTSTAND_NEAR 600.0 // a teammate this close helps

static int s_iSqStandUser;   // userid of the marked player, 0 none
static bool s_bSqStandDied;
static float s_flSqStandActive[MAXPLAYERS + 1]; // game time of the last input seen, 0 unseen
static int s_iSqStandButtons[MAXPLAYERS + 1];
static float s_flSqStandAngles[MAXPLAYERS + 1][3];

void SideQuestLastStand_Init()
{
	CreateTimer(1.0, SideQuestLastStand_ActivityTimer, _, TIMER_REPEAT);
}

void SideQuestLastStand_OnMapStart()
{
	s_iSqStandUser = 0;
	s_bSqStandDied = false;
	for (int client = 0; client <= MaxClients; client++)
	{
		s_flSqStandActive[client] = 0.0;
		s_iSqStandButtons[client] = 0;
	}
}

/** Once a second: a human whose buttons or aim changed is active now. */
public Action SideQuestLastStand_ActivityTimer(Handle timer)
{
	float now = GetGameTime();
	float angles[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client))
		{
			s_flSqStandActive[client] = 0.0;
			continue;
		}
		int buttons = GetClientButtons(client);
		GetClientEyeAngles(client, angles);
		if (s_flSqStandActive[client] <= 0.0 || s_flSqStandActive[client] > now || buttons != s_iSqStandButtons[client]
			|| FloatAbs(angles[0] - s_flSqStandAngles[client][0]) > 0.5 || FloatAbs(angles[1] - s_flSqStandAngles[client][1]) > 0.5)
		{
			s_flSqStandActive[client] = now;
		}
		s_iSqStandButtons[client] = buttons;
		s_flSqStandAngles[client] = angles;
	}
	return Plugin_Continue;
}

/** Inside any func_respawnroom's box. */
static bool SideQuestLastStand_InSpawn(int client)
{
	float pos[3];
	float origin[3];
	float mins[3];
	float maxs[3];
	GetClientAbsOrigin(client, pos);
	int room = -1;
	while ((room = FindEntityByClassname(room, "func_respawnroom")) != -1)
	{
		GetEntPropVector(room, Prop_Data, "m_vecAbsOrigin", origin);
		GetEntPropVector(room, Prop_Data, "m_vecMins", mins);
		GetEntPropVector(room, Prop_Data, "m_vecMaxs", maxs);
		if (pos[0] >= origin[0] + mins[0] && pos[0] <= origin[0] + maxs[0] && pos[1] >= origin[1] + mins[1]
			&& pos[1] <= origin[1] + maxs[1] && pos[2] >= origin[2] + mins[2] - 16.0 && pos[2] <= origin[2] + maxs[2])
		{
			return true;
		}
	}
	return false;
}

/** Living, active humans of the quest team outside spawn rooms, without `skip`. */
int SideQuestLastStand_Candidates(int[] out, int skip)
{
	int count = 0;
	float now = GetGameTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (client != skip && QL_IsHuman(client) && SideQuest_IsLiving(client, g_iSqTeam)
			&& SideQuest_LastStandPickable(true, SideQuest_LastStandIdle(now, s_flSqStandActive[client], SQ_LASTSTAND_IDLE),
				SideQuestLastStand_InSpawn(client)))
		{
			out[count++] = client;
		}
	}
	return count;
}

/** The marked player while in game and on the quest team, else 0. */
static int SideQuestLastStand_Marked()
{
	int client = s_iSqStandUser > 0 ? GetClientOfUserId(s_iSqStandUser) : 0;
	if (client <= 0 || !IsClientInGame(client) || GetClientTeam(client) != g_iSqTeam)
	{
		return 0;
	}
	return client;
}

static void SideQuestLastStand_Glow(int client, bool on)
{
	if (client > 0 && IsClientInGame(client) && HasEntProp(client, Prop_Send, "m_bGlowEnabled"))
	{
		SetEntProp(client, Prop_Send, "m_bGlowEnabled", on ? 1 : 0);
	}
}

/** Takes the outline off the marked player (wherever they are now). */
static void SideQuestLastStand_Unmark()
{
	int client = s_iSqStandUser > 0 ? GetClientOfUserId(s_iSqStandUser) : 0;
	SideQuestLastStand_Glow(client, false);
	s_iSqStandUser = 0;
}

static void SideQuestLastStand_Mark(int client)
{
	s_iSqStandUser = GetClientUserId(client);
	SideQuestLastStand_Glow(client, true);
	char player[MAX_NAME_LENGTH];
	Titan_CleanClientName(client, player, sizeof(player));
	if (QL_IsMvM())
	{
		FormatEx(g_sSqGoal, sizeof(g_sSqGoal), "Keep %s alive through the wave", player);
	}
	else
	{
		FormatEx(g_sSqGoal, sizeof(g_sSqGoal), "Keep %s alive until the clock runs out", player);
	}
	PrintCenterText(client, "LAST STAND: every enemy sees you. Stay alive!");
}

bool SideQuestLastStand_CanStart()
{
	int candidates[MAXPLAYERS + 1];
	return SideQuestLastStand_Candidates(candidates, 0) > 0;
}

bool SideQuestLastStand_Setup(char[] why, int maxlen)
{
	SideQuestLastStand_Unmark();
	s_bSqStandDied = false;
	int candidates[MAXPLAYERS + 1];
	int count = SideQuestLastStand_Candidates(candidates, 0);
	int client = SideQuest_LastStandPick(candidates, count, GetRandomInt(0, 9999));
	if (client == 0)
	{
		strcopy(why, maxlen, "no living, active teammate outside a spawn room");
		return false;
	}
	SideQuestLastStand_Mark(client);
	g_flSqGoal = 1.0;
	g_flSqProgress = 1.0;
	return true;
}

int SideQuestLastStand_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	int client = SideQuestLastStand_Marked();
	if (client == 0 && !s_bSqStandDied)
	{
		// Left or changed team: another teammate takes the mark, no fail.
		SideQuestLastStand_Unmark();
		int candidates[MAXPLAYERS + 1];
		int count = SideQuestLastStand_Candidates(candidates, 0);
		client = SideQuest_LastStandPick(candidates, count, GetRandomInt(0, 9999));
		if (client == 0)
		{
			strcopy(why, whyLen, "no teammate was left to mark");
			return -1;
		}
		SideQuestLastStand_Mark(client);
		LogMessage("Team contract laststand: the marked player left, %N is marked now", client);
	}
	bool alive = client > 0 && IsPlayerAlive(client);
	int result = SideQuest_LastStandResult(alive, s_bSqStandDied, timeUp);
	if (result < 0)
	{
		g_flSqProgress = 0.0;
		strcopy(why, whyLen, "the marked teammate died");
		return -1;
	}
	float at[3];
	float other[3];
	GetClientAbsOrigin(client, at);
	int near = 0;
	for (int mate = 1; mate <= MaxClients; mate++)
	{
		if (mate != client && QL_IsHuman(mate) && SideQuest_IsLiving(mate, g_iSqTeam))
		{
			GetClientAbsOrigin(mate, other);
			if (GetVectorDistance(at, other) <= SQ_LASTSTAND_NEAR)
			{
				g_bSqContributor[mate] = true;
				near++;
			}
		}
	}
	char player[MAX_NAME_LENGTH];
	Titan_CleanClientName(client, player, sizeof(player));
	FormatEx(status, maxlen, "%s %d HP, %d teammate%s near", player, GetClientHealth(client), near, near == 1 ? "" : "s");
	if (result > 0)
	{
		g_bSqContributor[client] = true;
	}
	return result;
}

void SideQuestLastStand_Markers()
{
	int client = SideQuestLastStand_Marked();
	if (client > 0 && IsPlayerAlive(client))
	{
		char text[48];
		float none[3];
		FormatEx(text, sizeof(text), "Last stand: %d HP", GetClientHealth(client));
		SideQuestHud_Mark(SQ_ANNOTATION_ID + 10, client, none, text);
		SideQuestLastStand_Glow(client, true); // a respawn or a class change resets it
	}
}

void SideQuestLastStand_OnDeath(int victim, int attacker, int assister)
{
	if (victim > 0 && victim == SideQuestLastStand_Marked())
	{
		s_bSqStandDied = true;
		LogMessage("Team contract laststand: %N died (attacker %d, assister %d)", victim, attacker, assister);
	}
}

bool SideQuestLastStand_BarHealth(int &health, int &most, char[] name, int maxlen)
{
	int client = SideQuestLastStand_Marked();
	if (client == 0 || !IsPlayerAlive(client))
	{
		return false;
	}
	health = GetClientHealth(client);
	int resource = GetPlayerResourceEntity();
	most = resource != -1 ? GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client) : health;
	strcopy(name, maxlen, "The marked teammate");
	return health > 0;
}

/** The marked player is in game, on the team and alive (MvM: a won wave wins the quest). */
bool SideQuestLastStand_Standing()
{
	int client = SideQuestLastStand_Marked();
	return client > 0 && IsPlayerAlive(client) && !s_bSqStandDied;
}

void SideQuestLastStand_End()
{
	if (s_iSqStandUser != 0)
	{
		SideQuestLastStand_Unmark();
	}
	s_bSqStandDied = false;
}
