// titan-legends: admin commands (root only), logged to the admin log.
// - sm_spawnlegend [legendId|numeral|name] [test]: promote the nearest living
//   BLU robot to the awake legend (or the one named) and put it where the
//   admin aims. Robot servers only (MvM, Attack on Teufort): normal servers
//   have no legend to spawn until the neutral boss of #862 exists, and the
//   command says so. Damage from a forced spawn counts toward the shared pool
//   like any other while the event is live (the legend is awake in the poll);
//   with `test` nothing is reported to the API (no counters, no kill, no wave
//   lost), so admins can try a legend without touching the real pool.
// - sm_despawnlegend: remove the legend robot on this server (no kill reported).
// - sm_legends: the roster of the last poll, with each legend's pool health.

/** Userid of the legend robot spawned with `test` (0 = none); self-clearing: a new robot has a new userid. */
static int s_iTestUserId;

/** The legend robot on this server is a test spawn: its fight is not reported. */
bool Legends_IsTestBoss()
{
	return g_iBoss != 0 && s_iTestUserId != 0 && s_iTestUserId == g_iBossUserId;
}

void Admin_Register()
{
	RegAdminCmd("sm_spawnlegend", Command_SpawnLegend, ADMFLAG_ROOT, "sm_spawnlegend [legend id, numeral or name] [test]: spawn the awake legend where you aim (test: not reported to the pool)");
	RegAdminCmd("sm_despawnlegend", Command_DespawnLegend, ADMFLAG_ROOT, "Remove the legend robot on this server");
	RegAdminCmd("sm_legends", Command_Legends, ADMFLAG_ROOT, "List the legends: pool health and who is awake");
}

/** Index in the poll of the legend an admin named (id, numeral or part of the name); -1 when none. */
static int Admin_Find(const char[] query)
{
	for (int i = 0; i < g_iLegendCount; i++)
	{
		if (StrEqual(query, g_Legends[i].id, false) || StrEqual(query, g_Legends[i].numeral, false))
		{
			return i;
		}
	}
	for (int i = 0; i < g_iLegendCount; i++)
	{
		if (StrContains(g_Legends[i].name, query, false) != -1)
		{
			return i;
		}
	}
	return -1;
}

public bool Admin_TraceFilter(int entity, int contentsMask, any data)
{
	return entity != data && entity > MaxClients;
}

/** Where the admin aims (the world or a prop), false when the trace hits nothing. */
static bool Admin_AimPoint(int client, float point[3])
{
	float eyes[3], angles[3];
	GetClientEyePosition(client, eyes);
	GetClientEyeAngles(client, angles);
	Handle trace = TR_TraceRayFilterEx(eyes, angles, MASK_SOLID, RayType_Infinite, Admin_TraceFilter, client);
	bool hit = TR_DidHit(trace);
	if (hit)
	{
		TR_GetEndPosition(point, trace);
		point[2] += 8.0;
	}
	delete trace;
	return hit;
}

/** The living BLU robot nearest to a point that may be promoted (not a sentry buster); 0 when none. */
static int Admin_NearestRobot(const float point[3])
{
	int best = 0;
	float bestDist = 0.0;
	char text[PLATFORM_MAX_PATH];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsFakeClient(client) || !IsPlayerAlive(client)
			|| GetClientTeam(client) != view_as<int>(TFTeam_Blue))
		{
			continue;
		}
		GetClientModel(client, text, sizeof(text));
		bool buster = StrContains(text, "buster", false) != -1;
		GetClientName(client, text, sizeof(text));
		if (buster || StrContains(text, "buster", false) != -1)
		{
			continue;
		}
		float origin[3];
		GetClientAbsOrigin(client, origin);
		float dist = GetVectorDistance(origin, point);
		if (best == 0 || dist < bestDist)
		{
			best = client;
			bestDist = dist;
		}
	}
	return best;
}

public Action Command_SpawnLegend(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "[Legends] Use sm_spawnlegend in game: it spawns where you aim.");
		return Plugin_Handled;
	}
	if (!g_bRobotServer)
	{
		ReplyToCommand(client, "[Legends] This server type has no legend to spawn yet: normal servers get the neutral boss of #862 once it ships. Legends spawn on MvM and Attack on Teufort servers.");
		return Plugin_Handled;
	}
	if (!g_bAttrib)
	{
		ReplyToCommand(client, "[Legends] tf2attributes is not loaded: a legend cannot be built.");
		return Plugin_Handled;
	}
	if (g_iBoss != 0)
	{
		ReplyToCommand(client, "[Legends] A legend is already on this server. Use sm_despawnlegend first.");
		return Plugin_Handled;
	}
	if (!Poll_IsLive())
	{
		ReplyToCommand(client, "[Legends] No legend is awake in the last poll (event off or the API did not answer): nothing to spawn.");
		return Plugin_Handled;
	}

	bool test = false;
	char query[96];
	query[0] = '\0';
	for (int i = 1; i <= args; i++)
	{
		char arg[96];
		GetCmdArg(i, arg, sizeof(arg));
		if (StrEqual(arg, "test", false))
		{
			test = true;
		}
		else
		{
			strcopy(query, sizeof(query), arg);
		}
	}

	Legend legend;
	if (query[0] != '\0')
	{
		int index = Admin_Find(query);
		if (index == -1)
		{
			ReplyToCommand(client, "[Legends] No awake legend matches \"%s\". See sm_legends.", query);
			return Plugin_Handled;
		}
		legend = g_Legends[index];
		if (legend.classType == 0 || legend.health <= 0 || legend.robotHealth <= 0)
		{
			ReplyToCommand(client, "[Legends] %s cannot fight (no pool health left, or no class or robot health).", legend.name);
			return Plugin_Handled;
		}
	}
	else if (!Poll_Pick(legend))
	{
		ReplyToCommand(client, "[Legends] No awake legend can fight right now.");
		return Plugin_Handled;
	}

	float point[3];
	if (!Admin_AimPoint(client, point))
	{
		ReplyToCommand(client, "[Legends] Aim at the ground where the legend should appear.");
		return Plugin_Handled;
	}
	int robot = Admin_NearestRobot(point);
	if (robot == 0)
	{
		ReplyToCommand(client, "[Legends] No living BLU robot to turn into a legend: start a wave first.");
		return Plugin_Handled;
	}

	TeleportEntity(robot, point, NULL_VECTOR, view_as<float>({0.0, 0.0, 0.0}));
	Spawn_Promote(robot, legend);
	s_iTestUserId = test ? g_iBossUserId : 0;

	char title[128];
	Legends_Title(legend, title, sizeof(title));
	ReplyToCommand(client, "[Legends] Spawned %s%s.", title, test ? " (test: nothing is reported to the pool)" : "");
	LogAction(client, -1, "\"%L\" spawned legend %s (%s)%s", client, title, legend.id, test ? " in test mode" : "");
	return Plugin_Handled;
}

public Action Command_DespawnLegend(int client, int args)
{
	if (g_iBoss == 0)
	{
		ReplyToCommand(client, "[Legends] No legend is on this server.");
		return Plugin_Handled;
	}
	char title[128];
	Legends_Title(g_Boss, title, sizeof(title));
	LogAction(client, -1, "\"%L\" removed legend %s (%s)", client, title, g_Boss.id);
	Fight_Despawn("was removed by an admin");
	ReplyToCommand(client, "[Legends] Removed %s.", title);
	return Plugin_Handled;
}

public Action Command_Legends(int client, int args)
{
	if (g_iLegendCount == 0)
	{
		ReplyToCommand(client, "[Legends] None awake in the last poll (event off, or the API has not answered yet).");
		return Plugin_Handled;
	}
	ReplyToCommand(client, "[Legends] %d awake%s:", g_iLegendCount, Poll_IsLive() ? "" : " (the poll is stale)");
	for (int i = 0; i < g_iLegendCount; i++)
	{
		char title[128], pool[16], poolMax[16];
		Legends_Title(g_Legends[i], title, sizeof(title));
		Titan_FormatNumber(g_Legends[i].health, pool, sizeof(pool));
		Titan_FormatNumber(g_Legends[i].maxHealth, poolMax, sizeof(poolMax));
		ReplyToCommand(client, "  %s  id %s  pool %s / %s HP  power %s%s", title, g_Legends[i].id, pool, poolMax,
			g_Legends[i].power, (g_iBoss != 0 && StrEqual(g_Boss.id, g_Legends[i].id)) ? "  [on this server]" : "");
	}
	return Plugin_Handled;
}
