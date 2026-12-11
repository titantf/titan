// titan-server: legacy connect flow of core.sp that is not player data.
// - Team auto-assign + class panel (core.sp:1348-1391, Client_ShowClassSelection):
//   MvM / boss modes (VSH, Deathrun, FF2, SF2) put the first human on BLU and
//   everyone else on RED; other modes balance RED/BLU (random on a tie). The
//   class menu of the new team opens one second later. `titan_join_autoteam 0`
//   turns it off.
// - Empty-server reload (core.sp:1580-1584 → titan/update.sp Timer_RestartMap):
//   30 s after the last human left (not on a map change), an empty server
//   changes to the next map (or reloads the current one). `titan_empty_reload 0`
//   turns it off. The join messages live in titan-players (connect.sp).

#define JOIN_EMPTY_RELOAD_DELAY 30.0

ConVar g_cvJoinAutoTeam;
ConVar g_cvEmptyReload;
Handle g_hEmptyReload;

void Join_Init()
{
	g_cvJoinAutoTeam = CreateConVar("titan_join_autoteam", "1", "1 = assign joining players a team and open the class menu (legacy core.sp).", _, true, 0.0, true, 1.0);
	g_cvEmptyReload = CreateConVar("titan_empty_reload", "1", "1 = change map 30 s after the last player left (legacy core.sp).", _, true, 0.0, true, 1.0);
}

void Join_OnMapStart()
{
	g_hEmptyReload = null;   // TIMER_FLAG_NO_MAPCHANGE timers die with the map
}

/** Legacy boss / MvM team rule: the first human defends BLU. */
static bool Join_IsBossOrMvM()
{
	return Server_IsMvM() || Server_TypeContains("VS Saxton Hale") || Server_TypeContains("Deathrun")
		|| Server_TypeContains("Freak Fortress") || Server_TypeContains("Slender Fortress");
}

void Join_OnClientPutInServer(int client)
{
	if (IsFakeClient(client) || !g_cvJoinAutoTeam.BoolValue)
	{
		return;
	}
	int red = 0, blue = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != client && Server_IsHuman(i))
		{
			TFTeam team = TF2_GetClientTeam(i);
			if (team == TFTeam_Blue)
			{
				blue++;
			}
			else if (team == TFTeam_Red)
			{
				red++;
			}
		}
	}
	TFTeam team;
	if (Join_IsBossOrMvM())
	{
		team = blue == 0 ? TFTeam_Blue : TFTeam_Red;
	}
	else if (red != blue)
	{
		team = red > blue ? TFTeam_Blue : TFTeam_Red;
	}
	else
	{
		team = GetRandomInt(0, 1) == 0 ? TFTeam_Red : TFTeam_Blue;
	}
	ChangeClientTeam(client, view_as<int>(team));
	CreateTimer(1.0, Timer_JoinClassPanel, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_JoinClassPanel(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0 && IsClientInGame(client) && !IsFakeClient(client))
	{
		ShowVGUIPanel(client, TF2_GetClientTeam(client) == TFTeam_Blue ? "class_blue" : "class_red");
	}
	return Plugin_Stop;
}

void Join_OnClientDisconnect(int client)
{
	if (IsFakeClient(client) || !g_cvEmptyReload.BoolValue || g_hEmptyReload != null)
	{
		return;
	}
	// The leaving client still counts here; the timer re-checks after 30 s. A map
	// change kills the timer (TIMER_FLAG_NO_MAPCHANGE), so transitions never reload.
	g_hEmptyReload = CreateTimer(JOIN_EMPTY_RELOAD_DELAY, Timer_EmptyReload, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_EmptyReload(Handle timer)
{
	g_hEmptyReload = null;
	if (Server_CountConnectedHumans() != 0)
	{
		return Plugin_Stop;
	}
	char map[PLATFORM_MAX_PATH];
	if (!GetNextMap(map, sizeof(map)) || !IsMapValid(map))
	{
		GetCurrentMap(map, sizeof(map));
	}
	LogMessage("No players on the server: changing to %s.", map);
	ForceChangeLevel(map, "Empty server reload");
	return Plugin_Stop;
}
