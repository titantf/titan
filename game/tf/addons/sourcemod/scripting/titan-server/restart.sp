// titan-server: daily restart of empty servers (legacy titan/restart.sp
// Timer_DailyRestart). At 04:50/04:55/04:58/04:59 (server local time) an empty
// server announces the restart; at 05:00 it restarts the server process on
// Mondays (after asking clients to reconnect) and reloads the map otherwise,
// each after a random 1–300 s delay and only while nobody is connected.
// The unused hourly restart (Timer_HourlyRestart, never scheduled) is dropped.

void Restart_OnMapStart()
{
	CreateTimer(1.0, Timer_DailyRestart, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

static void Restart_Announce(const char[] message)
{
	PrintCenterTextAll("%s", message);
	PrintToChatAll("%s\x07FF4040%s", TITAN_CHAT_TAG, message);
}

public Action Timer_DailyRestart(Handle timer)
{
	if (Server_CountConnectedHumans() != 0)
	{
		return Plugin_Continue;
	}
	char clock[8];
	FormatTime(clock, sizeof(clock), "%H%M%S", GetTime());
	int now = StringToInt(clock);
	switch (now)
	{
		case 45000: Restart_Announce("The server will be automatically restarting in 10 minutes.");
		case 45500: Restart_Announce("The server will be automatically restarting in 5 minutes.");
		case 45800: Restart_Announce("The server will be automatically restarting in 2 minutes.");
		case 45900: Restart_Announce("The server will be automatically restarting in 1 minute.");
		case 50000:
		{
			Restart_Announce("Restarting server..");
			char weekday[4];
			FormatTime(weekday, sizeof(weekday), "%w", GetTime());
			if (StringToInt(weekday) == 1)
			{
				for (int i = 1; i <= MaxClients; i++)
				{
					if (Server_IsHuman(i))
					{
						ClientCommand(i, "retry");
					}
				}
				CreateTimer(GetRandomFloat(1.0, 300.0), Timer_AutoRestartServer, _, TIMER_FLAG_NO_MAPCHANGE);
			}
			else
			{
				CreateTimer(GetRandomFloat(1.0, 300.0), Timer_AutoRestartMap, _, TIMER_FLAG_NO_MAPCHANGE);
			}
		}
	}
	return Plugin_Continue;
}

public Action Timer_AutoRestartMap(Handle timer)
{
	if (Server_CountConnectedHumans() != 0)
	{
		CreateTimer(GetRandomFloat(1.0, 300.0), Timer_AutoRestartMap, _, TIMER_FLAG_NO_MAPCHANGE);
		return Plugin_Stop;
	}
	char map[PLATFORM_MAX_PATH];
	g_cvDefaultMap.GetString(map, sizeof(map));
	if (map[0] == '\0' || !IsMapValid(map))
	{
		GetCurrentMap(map, sizeof(map));
	}
	ForceChangeLevel(map, "Daily restart");
	return Plugin_Stop;
}

public Action Timer_AutoRestartServer(Handle timer)
{
	if (Server_CountConnectedHumans() != 0)
	{
		CreateTimer(GetRandomFloat(1.0, 300.0), Timer_AutoRestartServer, _, TIMER_FLAG_NO_MAPCHANGE);
		return Plugin_Stop;
	}
	ServerCommand("_restart");
	return Plugin_Stop;
}
