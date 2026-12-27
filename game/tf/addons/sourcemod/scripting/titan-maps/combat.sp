// titan-maps: kills, deaths and assists with where they happened
// (`maps.kills`). A death becomes one row when the victim is a tracked human
// and the killer is a tracked human, the victim itself (suicide) or the
// world: any kill in which a bot killed or died is left out, and so are Dead
// Ringer feign deaths and deaths while rounds do not count (waiting for
// players, MvM). Rows wait in a buffer and go out at MAP_KILLS_PER_EVENT rows,
// every COMBAT_FLUSH seconds, at round end and before any player unloads (so
// every listed player is still on the server when the event is written).
// A kill with a Strange weapon of a TF2 loadout names the weapon (#1886): the site
// keeps its count. Not on idle servers, where the site counts none (titan/nopay).
// Also keeps each player's most kills in one life this round for the round's
// record (`maps.round.end` players[].bestLife).

// A crash loses what waits here.
#define COMBAT_FLUSH 10.0

/** Rows not sent yet (JSON objects in the contract's MapKillRow shape). */
JSONArray g_hKillRows;

int g_iLifeKills[MAXPLAYERS + 1];
int g_iRoundBestLife[MAXPLAYERS + 1];

void Combat_Init()
{
	g_hKillRows = new JSONArray();
	HookEvent("player_death", Event_CombatDeath);
	CreateTimer(COMBAT_FLUSH, Timer_CombatFlush, _, TIMER_REPEAT);
}

void Combat_ResetClient(int client)
{
	g_iLifeKills[client] = 0;
	g_iRoundBestLife[client] = 0;
}

void Combat_OnRoundStart()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iLifeKills[client] = 0;
		g_iRoundBestLife[client] = 0;
	}
}

/**
 * One side of a kill row (MapKillSide): class, SteamID64, team and position.
 * Null when the client is not a tracked human on RED or BLU with a class.
 */
JSONObject Combat_Side(int client)
{
	char steamId[24];
	if (!Maps_Earns(client) || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return null;
	}
	int class = view_as<int>(TF2_GetPlayerClass(client));
	int team = GetClientTeam(client);
	if (class < 1 || class > 9 || !Maps_IsPlayingTeam(team))
	{
		return null;
	}
	int pos[3];
	Maps_Position(client, pos);
	return Payload_KillSide(steamId, class, team, pos);
}

public void Event_CombatDeath(Event event, const char[] name, bool dontBroadcast)
{
	if ((event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER) != 0)
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (victim <= 0)
	{
		return;
	}
	Combat_EndLife(victim);
	int attackerId = event.GetInt("attacker");
	int killer = GetClientOfUserId(attackerId);
	if ((attackerId != 0 && killer == 0) || !g_bMapValid || !Maps_RoundsCount())
	{
		// A killer who left in the same frame cannot be named.
		return;
	}
	Combat_AddRow(victim, killer == victim ? 0 : killer, GetClientOfUserId(event.GetInt("assister")),
		TitanTf2Loadout_KillWeapon(event, killer));
}

/** Buffers one row; killer 0 = suicide or world. `weapon`: item number of what killed. */
void Combat_AddRow(int victim, int killer, int assister, int weapon)
{
	JSONObject victimSide = Combat_Side(victim);
	if (victimSide == null)
	{
		return;
	}
	JSONObject killerSide = null;
	if (killer > 0)
	{
		killerSide = Combat_Side(killer);
		if (killerSide == null)
		{
			delete victimSide;
			return;
		}
		g_iLifeKills[killer]++;
	}
	char assisterId[24];
	if (assister <= 0 || assister == victim || !Maps_Earns(assister) || !TitanAPI_GetSteamId64(assister, assisterId, sizeof(assisterId)))
	{
		assisterId[0] = '\0';
	}
	JSONObject row = Payload_KillRow(victimSide, killerSide, assisterId);
	delete victimSide;
	delete killerSide;
	if (killer > 0 && !TitanNoPay_Is() && TitanTf2Loadout_CountKill(killer, weapon))
	{
		row.SetInt("strangeWeapon", weapon);
	}
	g_hKillRows.Push(row);
	delete row;
	if (g_hKillRows.Length >= MAP_KILLS_PER_EVENT)
	{
		Combat_Flush();
	}
}

/** A life ended (death, unload): keeps the round's best life of the player. */
void Combat_EndLife(int client)
{
	if (g_iLifeKills[client] > g_iRoundBestLife[client])
	{
		g_iRoundBestLife[client] = g_iLifeKills[client];
	}
	g_iLifeKills[client] = 0;
}

/** Most kills in one life this round, the life still going included. */
int Combat_RoundBestLife(int client)
{
	return g_iLifeKills[client] > g_iRoundBestLife[client] ? g_iLifeKills[client] : g_iRoundBestLife[client];
}

public Action Timer_CombatFlush(Handle timer)
{
	Combat_Flush();
	return Plugin_Continue;
}

/** Sends the buffered rows (one event) and starts an empty buffer. */
void Combat_Flush()
{
	if (g_hKillRows.Length == 0)
	{
		return;
	}
	Events_Kills(g_hKillRows);
	g_hKillRows.Clear();
}

/** Map start: rows of the previous map are never sent under the new map's name. */
void Combat_OnMapStart()
{
	g_hKillRows.Clear();
	Combat_OnRoundStart();
}
