// `play_time`: one point for every full minute a human is on RED or BLU, AFK
// or not (#799). A second counts when it is seen, so map loads, a stalled
// server, time out of the round (spectators, who waits in Slender Fortress,
// #1747) and time the server plays for an AFK player (#1417) add nothing; they pause the minute, they do not reset it.
//
// The seconds belong to the userid in the slot, not to the connection: every
// map change disconnects and reconnects each client with the same userid, so
// the part minute carries over (#726). A new player in the slot has another
// userid and starts at 0.
//
// `play_active` (#2089) is the same minute without the seconds a player is AFK
// (titan/afk): the First steps of a new player ask for it.
//
// In the zombie modes a `play_time` minute is all human or all zombie, and alive (Playtime_Pot, #5206).

/** Seconds played toward the next `play_time` point, and the userid they belong to. */
static int s_iPlayedSeconds[MAXPLAYERS + 1][PLAYTIME_POTS];
static int s_iPlayedUserId[MAXPLAYERS + 1][PLAYTIME_POTS];
static int s_iActiveSeconds[MAXPLAYERS + 1];
static int s_iActiveUserId[MAXPLAYERS + 1];

void Playtime_Init()
{
	CreateTimer(1.0, Playtime_Tick, _, TIMER_REPEAT);
}

public Action Playtime_Tick(Handle timer)
{
	bool zombies = GetFeatureStatus(FeatureType_Native, "TitanMode_Is") == FeatureStatus_Available && TitanMode_Is("zombie-mod");
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client) || GetClientTeam(client) < view_as<int>(TFTeam_Red) || TitanAutoplay_Is(client)
			|| Round_Side(client) == LawSide_Out)
		{
			continue;
		}
		int pot = Playtime_Pot(zombies, IsPlayerAlive(client), GetClientTeam(client));
		if (Playtime_Step(GetClientUserId(client), s_iPlayedUserId[client][pot], s_iPlayedSeconds[client][pot]))
		{
			Law_Fire(client, 0, LAW_PLAY_TIME);
		}
		if (!TitanAfk_Is(client)
			&& Playtime_Step(GetClientUserId(client), s_iActiveUserId[client], s_iActiveSeconds[client]))
		{
			Law_Fire(client, 0, LAW_PLAY_ACTIVE);
		}
	}
	return Plugin_Continue;
}
