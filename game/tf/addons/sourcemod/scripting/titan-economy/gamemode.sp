// Game mode detection used by the XP rules (legacy titan/stock/gamemode.sp):
// map prefixes and the `sm_servertype` cvar.

bool Gamemode_MapContains(const char[] needle)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return StrContains(map, needle, false) != -1;
}

bool Gamemode_ServerTypeContains(const char[] needle)
{
	char type[64];
	Economy_GetServerType(type, sizeof(type));
	return StrContains(type, needle, false) != -1;
}

bool Gamemode_IsMvM()
{
	return Gamemode_MapContains("mvm_") || Gamemode_ServerTypeContains("Attack on Teufort");
}

bool Gamemode_PlayingMvM()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

bool Gamemode_IsMachineAttacks()
{
	return Gamemode_MapContains("mvm_ma_");
}

bool Gamemode_IsBowling()
{
	return Gamemode_MapContains("bowl_");
}

bool Gamemode_IsZombie()
{
	return Gamemode_ServerTypeContains("Zombie");
}

/** Idle / sandbox servers never award kill progression (legacy g_bIsFarmMode). */
bool Gamemode_IsFarm()
{
	return Gamemode_ServerTypeContains("Idle") || Gamemode_ServerTypeContains("Sandbox");
}

/** MvM wave counters (tf_objective_resource). */
int Gamemode_MvMWave(bool total)
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource == -1)
	{
		return 0;
	}
	return GetEntProp(resource, Prop_Send, total ? "m_nMannVsMachineMaxWaveCount" : "m_nMannVsMachineWaveCount");
}

/** Legacy giant robot detection by bot name. */
bool Gamemode_IsGiantBot(int bot)
{
	char name[MAX_NAME_LENGTH];
	GetClientName(bot, name, sizeof(name));
	return StrContains(name, "Giant") != -1 || StrContains(name, "Super") != -1
		|| StrContains(name, "Major") != -1 || StrContains(name, "Colonel") != -1
		|| StrContains(name, "Titan") != -1;
}

/** Humans in game (legacy GetPlayerCount). */
int Gamemode_HumanCount()
{
	return Titan_CountPlayers();
}

bool Gamemode_IsIdle(int client)
{
	return g_bIdle && IdleSys_IsClientIdle(client);
}
