
// ---------------------------------------------------------------------------
// Only in idle-farm-scenes of game/tests/plugin-cost.sh: farm.sh puts this at the end of its copy of
// achievement_strange.sp. Bots are players there. Nothing here runs by itself, so the numbers of the plugin stay its own.
//
//   pcf_farm <strange 0|1> <perks 0|1> <AFK players in each team>
//   pcf_count   what the farm did since then, for the log of the scene
// ---------------------------------------------------------------------------

bool g_bTestStrange;
bool g_bTestAfk[MAXPLAYERS + 1];
int g_iTestReads;

void Test_FarmInit()
{
	RegServerCmd("pcf_farm", Command_TestFarm);
	RegServerCmd("pcf_count", Command_TestCount);
}

/** In place of TitanAfk_Is: titan-players never says it of a bot. */
bool Test_IsAfk(int client)
{
	return g_bTestAfk[client];
}

/** In place of TF2Attrib_GetSOCAttribs: a strange weapon with three parts, after the real question. */
int Test_StrangeCounts(int weapon, int[] ids, float[] values)
{
	static const int attributes[] = { 214, 292, 379, 380, 381, 382, 383, 384 }; // a count, what it counts, and so on
	int count = TF2Attrib_GetSOCAttribs(weapon, ids, values);
	if (!g_bTestStrange)
	{
		return count;
	}
	g_iTestReads++;
	for (int i = 0; i < sizeof(attributes); i++)
	{
		ids[i] = attributes[i];
		values[i] = i % 2 == 0 ? view_as<float>(1234 + i) : float(i == 1 ? 0 : 9 + i);
	}
	return sizeof(attributes);
}

Action Command_TestFarm(int args)
{
	int perks = GetCmdArgInt(2), afk = GetCmdArgInt(3), players[2];
	g_bTestStrange = GetCmdArgInt(1) != 0;
	g_iTestReads = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		int team = IsClientInGame(client) && !IsFakeClient(client) ? TeamIndex(GetClientTeam(client)) : -1;
		if (team == -1)
		{
			continue;
		}
		g_Farm[client].loaded = true; // as after the website's answer
		g_Farm[client].chosen = true;
		g_Farm[client].mask = perks != 0 ? FARM_ALL_PERKS : 0;
		g_Farm[client].rate = FARM_RATE_FIRST;
		for (int pool = FARM_POOL_ALL + 1; pool < FARM_POOLS; pool++)
		{
			g_iFarmLeft[client][pool] = 36000;
		}
		g_bTestAfk[client] = players[team]++ < afk;
		if (g_bTestAfk[client])
		{
			StartIdle(client);
		}
		else if (g_IsIdle[client])
		{
			ReturnFromIdle(client);
		}
		FarmPerks_Refresh(client);
	}
	return Plugin_Handled;
}

Action Command_TestCount(int args)
{
	int players, perks, afk, spot;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || IsFakeClient(client))
		{
			continue;
		}
		players++;
		perks += g_Farm[client].applied == FARM_ALL_PERKS ? 1 : 0;
		afk += g_IsIdle[client] ? 1 : 0;
		spot += g_IsIdle[client] && FarmSpot_On(client) ? 1 : 0;
	}
	PrintToServer("PCS adds farm: %d players, strange weapons read %d times, %d players with all perks, %d AFK, %d of them on the target spot",
		players, g_iTestReads, perks, afk, spot);
	return Plugin_Handled;
}
