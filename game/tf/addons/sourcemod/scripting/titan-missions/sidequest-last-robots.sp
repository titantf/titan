// titan-missions: the "Last robot" markers on MvM (#1094). When a wave is
// nearly done, RED sees a marker over each robot left
// (titan_sidequests_last_robots), so nobody has to look for the last one. Not
// on Machine Attacks: there the guide marks what the step needs (#7009).
// The settings and the marker itself are in sidequest-hud.sp.

/** Robots of one wave icon array that the wave still needs killed (support robots do not count). */
static int SideQuestHud_WaveCount(int resource, const char[] counts, const char[] flags)
{
	if (!HasEntProp(resource, Prop_Send, counts) || !HasEntProp(resource, Prop_Send, flags))
	{
		return 0;
	}
	int size = GetEntPropArraySize(resource, Prop_Send, counts);
	int flagSize = GetEntPropArraySize(resource, Prop_Send, flags);
	int left = 0;
	for (int index = 0; index < size && index < flagSize; index++)
	{
		if ((GetEntProp(resource, Prop_Send, flags, _, index) & SQ_MVM_CLASS_NORMAL) != 0)
		{
			left += GetEntProp(resource, Prop_Send, counts, _, index);
		}
	}
	return left;
}

/** An MvM wave runs and it has `limit` or fewer robots left to kill (TF2's wave icons; without them, any running wave). */
static bool SideQuestHud_WaveEnding(int limit)
{
	if (GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		return false;
	}
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource == -1 || !HasEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves"))
	{
		return true;
	}
	if (GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves") != 0)
	{
		return false;
	}
	return SideQuestHud_WaveCount(resource, "m_nMannVsMachineWaveClassCounts", "m_nMannVsMachineWaveClassFlags")
		+ SideQuestHud_WaveCount(resource, "m_nMannVsMachineWaveClassCounts2", "m_nMannVsMachineWaveClassFlags2") <= limit;
}

/**
 * The living robots out of their spawn room into `robots`; 0 when more than
 * `limit` robots are alive (those still in the spawn room count too).
 */
static int SideQuestHud_LastRobots(int[] robots, int limit)
{
	int alive = 0;
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client) || g_bSqBot[client] || GetClientTeam(client) != SideQuest_RobotTeam())
		{
			continue;
		}
		alive++;
		if (alive > limit)
		{
			return 0;
		}
		// TF2 hides robots in their spawn room behind this condition.
		if (!TF2_IsPlayerInCondition(client, TFCond_UberchargedHidden))
		{
			robots[count++] = client;
		}
	}
	return count;
}

/** Every 2 s on MvM: a "Last robot" marker for the players over each robot when the wave is nearly done. */
public Action SideQuestHud_RobotsTimer(Handle timer)
{
	int limit = g_cvSqHudLastRobots != null ? g_cvSqHudLastRobots.IntValue : 0;
	limit = limit > SQ_LAST_ROBOTS_MAX ? SQ_LAST_ROBOTS_MAX : limit;
	int robots[SQ_LAST_ROBOTS_MAX];
	int count = 0;
	if (limit > 0 && g_cvSqEnabled.BoolValue && SideQuestHud_MarkersOn() && QL_IsMvM()
		&& !QL_IsMachineAttacks() && SideQuestHud_WaveEnding(limit))
	{
		count = SideQuestHud_LastRobots(robots, limit);
	}
	float none[3];
	for (int index = 0; index < count; index++)
	{
		SideQuestHud_MarkFor(SQ_ANNOTATION_ID + SQ_ANNOTATION_ROBOTS + index, robots[index], none, "Last robot", Titan_HumanTeam());
	}
	for (int index = count; index < g_iSqHudRobots; index++)
	{
		SideQuestHud_Hide(SQ_ANNOTATION_ID + SQ_ANNOTATION_ROBOTS + index);
	}
	if (count > 0 && g_iSqHudRobots == 0)
	{
		LogMessage("MvM: marking the last %d robots of the wave", count);
	}
	else if (count == 0 && g_iSqHudRobots > 0)
	{
		LogMessage("MvM: last robot markers cleared");
	}
	g_iSqHudRobots = count;
	return Plugin_Continue;
}
