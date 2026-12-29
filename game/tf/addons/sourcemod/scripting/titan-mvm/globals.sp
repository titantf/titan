// titan-mvm: shared state, cached settings, the holiday calendar (bootstrap
// `seasonal.active.*`, overridden by titan-seasonal's `titan_force_holiday`)
// and MvM helpers.

native int AOT_GetHumanTeam(); // Attack on Teufort: the side all humans play in its team mode, 0 in its other modes

bool g_bApi;
bool g_bLate; // the plugin was loaded in the middle of a map

bool g_bWaveNotifications[MAXPLAYERS + 1];
bool g_bTankNotifications[MAXPLAYERS + 1];
bool g_bLowPerformance[MAXPLAYERS + 1]; // is not sent the fire of charged robots (titan/lowperf.inc)

bool g_bAprilFools;
bool g_bHalloween;
bool g_bChristmas;

void Mvm_ResetClient(int client)
{
	g_bWaveNotifications[client] = true;
	g_bTankNotifications[client] = true;
	g_bLowPerformance[client] = false;
}

bool Mvm_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/**
 * From OnClientDisconnect: nobody stays, not even a player who still joins. What was voted ends here, not in a
 * timer: an empty server sleeps. The next group votes for itself (#3165, #3630).
 */
bool Mvm_LastLeaves(int client)
{
	if (IsFakeClient(client))
	{
		return false;
	}
	for (int other = 1; other <= MaxClients; other++)
	{
		if (other != client && IsClientConnected(other) && !IsFakeClient(other))
		{
			return false;
		}
	}
	return true;
}

/** From AskPluginLoad2: Attack on Teufort is not on every server. */
void Mvm_MarkOptional()
{
	MarkNativeAsOptional("AOT_GetHumanTeam");
	MarkNativeAsOptional("FF2_GetBossIndex"); // heads-bosses.sp
	MarkNativeAsOptional("FF2_GetBossSpecial");
	MarkNativeAsOptional("FF2_GetRoundState");
	TitanSlender_MarkOptional(); // heads-slender.sp
}

/** The team of the humans who fight the wave: RED, or BLU when Attack on Teufort has all humans there (#3538). */
int Mvm_HumanTeam()
{
	if (GetFeatureStatus(FeatureType_Native, "AOT_GetHumanTeam") == FeatureStatus_Available
		&& AOT_GetHumanTeam() == view_as<int>(TFTeam_Blue))
	{
		return view_as<int>(TFTeam_Blue);
	}
	return view_as<int>(TFTeam_Red);
}

/** The team of the wave's robots: the other one. */
int Mvm_RobotTeam()
{
	return Mvm_HumanTeam() == view_as<int>(TFTeam_Blue) ? view_as<int>(TFTeam_Red) : view_as<int>(TFTeam_Blue);
}

/** A human who fights the wave. */
bool Mvm_IsDefender(int client)
{
	return Mvm_IsHuman(client) && GetClientTeam(client) == Mvm_HumanTeam();
}

void Mvm_LoadSettings(int client)
{
	if (!g_bApi || !Mvm_IsHuman(client))
	{
		return;
	}
	g_bLowPerformance[client] = Titan_IsLowPerformance(client);
	int value = 1;
	g_bWaveNotifications[client] = !TitanAPI_GetSetting(client, "waveNotifications", value) || value != 0;
	value = 1;
	g_bTankNotifications[client] = !TitanAPI_GetSetting(client, "tankNotifications", value) || value != 0;
}

/** Legacy force values (titan/admin/holiday.sp sm_fh): 3/4 April Fools, 7/8 Halloween, 9–11 Christmas. */
int Holiday_Forced()
{
	ConVar cv = FindConVar("titan_force_holiday");
	return cv == null ? 0 : cv.IntValue;
}

bool Holiday_Server(const char[] key)
{
	char path[64];
	Format(path, sizeof(path), "seasonal.active.%s", key);
	int value = 0;
	return g_bApi && TitanAPI_GetServerInt(path, value) && value != 0;
}

/** Cache the holidays that change MvM models (refreshed on every bootstrap). */
void Holiday_Load()
{
	int forced = Holiday_Forced();
	if (forced >= 1)
	{
		g_bAprilFools = forced == 3 || forced == 4;
		g_bHalloween = forced == 7 || forced == 8;
		g_bChristmas = forced >= 9 && forced <= 11;
		return;
	}
	g_bAprilFools = Holiday_Server("aprilFools");
	g_bHalloween = Holiday_Server("halloween");
	g_bChristmas = Holiday_Server("christmas");
}

bool Mvm_MapContains(const char[] needle)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return StrContains(map, needle, false) != -1;
}

bool Mvm_ServerTypeContains(const char[] needle)
{
	static ConVar cv = null;
	if (cv == null)
	{
		cv = FindConVar("sm_servertype");
	}
	if (cv == null)
	{
		return false;
	}
	char type[64];
	cv.GetString(type, sizeof(type));
	return StrContains(type, needle, false) != -1;
}

bool Mvm_Playing()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

/** Legacy g_bIsMvM: mvm_ maps or the Attack on Teufort server type. */
bool Mvm_IsMvM()
{
	return Mvm_MapContains("mvm_") || Mvm_IsAOT();
}

bool Mvm_IsAOT()
{
	return Mvm_ServerTypeContains("Attack on Teufort");
}

/** Legacy g_bIsMvMSpecial: Machine Attacks, 30 waves, L6F (no wave announcement). */
bool Mvm_IsSpecial()
{
	return Mvm_MapContains("mvm_ma_") || Mvm_MapContains("mvm_adventure_of_30wave") || Mvm_MapContains("mvm_l6f");
}

int Mvm_ObjectiveResource()
{
	return FindEntityByClassname(-1, "tf_objective_resource");
}

int Mvm_CurrentWave()
{
	int resource = Mvm_ObjectiveResource();
	return resource == -1 ? 0 : GetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveCount");
}

int Mvm_TotalWaves()
{
	int resource = Mvm_ObjectiveResource();
	return resource == -1 ? 0 : GetEntProp(resource, Prop_Send, "m_nMannVsMachineMaxWaveCount");
}

/** Current popfile name without path / extension ("mvm_bigrock_advanced1"). */
void Mvm_Popfile(char[] out, int maxlen)
{
	out[0] = '\0';
	char path[PLATFORM_MAX_PATH];
	Mvm_PopPath(path, sizeof(path));
	int slash = FindCharInString(path, '/', true);
	strcopy(out, maxlen, path[slash + 1]);
	int dot = FindCharInString(out, '.', true);
	if (dot != -1)
	{
		out[dot] = '\0';
	}
}
