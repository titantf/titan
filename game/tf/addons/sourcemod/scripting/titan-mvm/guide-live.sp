// titan-mvm: the robots a step of the Machine Attacks guide is about, while they live (#7009). A step
// with `alive` in the guide file has its markers on them, not on a spot of the map: they go with the
// robot and leave when it is down. Included by guide-show.sp, which draws them. guide-hold.sp asks here
// whether the step's robots are really down.

static const char s_sLiveMark[][] = { "", "Destroy this giant robot", "Destroy the boss", "Destroy this tank" }; // by GUIDE_ALIVE_*

static char s_sLiveName[GUIDE_SPOTS][MAX_NAME_LENGTH]; // the robots seen alive last in this step
static int s_iLiveNames;
static bool s_bLiveHeld;         // only robots with these names count: the map already sends the next ones
static float s_fLived;           // when one of them was alive last, 0 for never

/** Another step. */
void Guide_LiveForget()
{
	s_iLiveNames = 0;
	s_bLiveHeld = false;
	s_fLived = 0.0;
}

/** From now on only the robots seen last, and their comebacks, belong to the step. */
void Guide_LiveHold()
{
	s_bLiveHeld = true;
}

/** One of the step's robots lives, or fell less than `quiet` seconds ago. */
bool Guide_LiveStill(float quiet)
{
	return Guide_StillLives(GetGameTime(), s_fLived, quiet);
}

/** What a marker on such a robot says. */
void Guide_LiveText(int alive, char[] text, int maxlen)
{
	strcopy(text, maxlen, s_sLiveMark[alive]);
}

/** The max health of a giant the team can hit now, 0 for everyone else. `boss`: only one with TF2's boss bar. */
static int Guide_LiveGiant(int client, GuideStep step)
{
	if (!IsClientInGame(client) || !IsFakeClient(client) || !IsPlayerAlive(client)
		|| GetClientTeam(client) != view_as<int>(TFTeam_Blue) || GetEntProp(client, Prop_Send, "m_bIsMiniBoss") == 0)
	{
		return 0;
	}
	if (TF2_IsPlayerInCondition(client, TFCond_UberchargedHidden) || TF2_IsPlayerInCondition(client, TFCond_Cloaked)
		|| Titan_IsBusterModel(client))
	{
		return 0; // still in the robots' spawn room, not to be seen, or not part of the fight
	}
	if (step.alive == GUIDE_ALIVE_BOSS && GetEntProp(client, Prop_Send, "m_bUseBossHealthBar") == 0)
	{
		return 0;
	}
	if (s_bLiveHeld && !Guide_LiveNamed(client))
	{
		return 0;
	}
	float pos[3];
	GetClientAbsOrigin(client, pos);
	return Stuck_LaterRoom(pos[2], step.at[2], step.level) ? 0 : GetEntProp(client, Prop_Data, "m_iMaxHealth");
}

static bool Guide_LiveNamed(int client)
{
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	for (int i = 0; i < s_iLiveNames; i++)
	{
		if (StrEqual(name[Guide_NameStart(name)], s_sLiveName[i]))
		{
			return true;
		}
	}
	return false;
}

/** The robots of this step that live now, as entity references. With more than one boss bar the boss is the
 *  toughest: a robot with less than half of its health only helps it. */
int Guide_LiveFind(GuideStep step, int[] found, int max)
{
	int count = 0;
	if (step.alive == GUIDE_ALIVE_TANKS)
	{
		int tank = -1;
		while (count < max && (tank = FindEntityByClassname(tank, "tank_boss")) != -1)
		{
			found[count++] = EntIndexToEntRef(tank);
		}
		s_fLived = count > 0 ? GetGameTime() : s_fLived;
		return count;
	}
	int top = 0;
	int health[MAXPLAYERS + 1];
	for (int client = 1; client <= MaxClients; client++)
	{
		health[client] = Guide_LiveGiant(client, step);
		top = health[client] > top ? health[client] : top;
	}
	for (int client = 1; client <= MaxClients && count < max; client++)
	{
		if (health[client] > 0 && (step.alive != GUIDE_ALIVE_BOSS || health[client] * 2 >= top))
		{
			if (!s_bLiveHeld)
			{
				char name[MAX_NAME_LENGTH];
				GetClientName(client, name, sizeof(name));
				strcopy(s_sLiveName[count], sizeof(s_sLiveName[]), name[Guide_NameStart(name)]);
				s_iLiveNames = count + 1;
			}
			found[count++] = EntIndexToEntRef(client);
		}
	}
	s_fLived = count > 0 ? GetGameTime() : s_fLived;
	return count;
}
