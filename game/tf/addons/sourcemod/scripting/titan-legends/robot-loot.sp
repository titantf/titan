// titan-legends: robot loot (#863). Right after `legend.killed` (fight.sp),
// a killed legend robot is reported as `legend.loot` {legendId, life,
// hitters}: the scored damage each human still on the server dealt to that
// robot in pool points (fight.sp's per-player count, at most 150 per hit; on
// x1000 fewer than the HUD's "Your damage", #1464). The API rolls
// the legend's loot for each hitter over its floor, grants it and answers
// each player's drops; each player gets their own line in chat. `life` names
// the robot on this server (kill time and the bot's user id), so a repeat
// pays nothing. The floors, odds and caps are the API's (docs/game/LEGENDS.md).
// The loot for beating the whole legend is paid by the API after the final
// blow and needs nothing from here.
// A Legend Egg's robot (#1075) drops its loot like any other, under the same
// per-life and daily limits; the API's answer is logged for the egg.
// Several legends may die in one frame (#1080, a nuke): each death is queued
// and sent on its own, up to ROBOTLOOT_QUEUE_MAX deaths per frame.

#define ROBOTLOOT_HITTERS_MAX 64
#define ROBOTLOOT_QUEUE_MAX   MAX_LEGENDS_ACTIVE

/* The legend deaths waiting for the next frame, each its own legend.loot. */
static bool s_bLootPending;
static int s_iLootQueued;
static char s_sLootLegend[ROBOTLOOT_QUEUE_MAX][32];
static char s_sLootLife[ROBOTLOOT_QUEUE_MAX][64];
static int s_iLootUserId[ROBOTLOOT_QUEUE_MAX][ROBOTLOOT_HITTERS_MAX];
static int s_iLootDamage[ROBOTLOOT_QUEUE_MAX][ROBOTLOOT_HITTERS_MAX];
static int s_iLootCount[ROBOTLOOT_QUEUE_MAX];
static bool s_bLootEgg[ROBOTLOOT_QUEUE_MAX];

void RobotLoot_Start()
{
	// Pre: runs before Fight_OnPlayerDeath clears the legend's slot (g_iBoss[], g_Boss[]).
	HookEvent("player_death", RobotLoot_OnPlayerDeath, EventHookMode_Pre);
}

/** The legend robot died: keep who hit it, sent next frame (after `legend.killed`). */
public Action RobotLoot_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int userId = event.GetInt("userid");
	int slot = Legends_SlotOfUserId(userId);
	if (!g_bApi || slot == -1 || (event.GetInt("death_flags") & 32)
		|| !Legends_IsObjectId(g_Boss[slot].id) || !Legends_DropsLoot(slot) || s_iLootQueued >= ROBOTLOOT_QUEUE_MAX)
	{
		return Plugin_Continue;
	}
	int q = s_iLootQueued;
	int most = SpawnOpts_PoolMax(g_iBoss[slot]); // points, not the x1000 health
	int count = 0;
	for (int client = 1; client <= MaxClients && count < ROBOTLOOT_HITTERS_MAX; client++)
	{
		int damage = g_iBossDamage[slot][client];
		if (damage > 0 && Legends_IsHuman(client))
		{
			s_iLootUserId[q][count] = GetClientUserId(client);
			s_iLootDamage[q][count] = most > 0 && damage > most ? most : damage;
			count++;
		}
	}
	if (count == 0)
	{
		return Plugin_Continue;
	}
	s_iLootCount[q] = count;
	strcopy(s_sLootLegend[q], sizeof(s_sLootLegend[]), g_Boss[slot].id);
	s_bLootEgg[q] = Legends_IsEggBoss(slot);
	FormatEx(s_sLootLife[q], sizeof(s_sLootLife[]), "%d-%d", GetTime(), userId);
	s_iLootQueued++;
	if (!s_bLootPending)
	{
		s_bLootPending = true;
		RequestFrame(RobotLoot_Send);
	}
	return Plugin_Continue;
}

public void RobotLoot_Send(any unused)
{
	s_bLootPending = false;
	int queued = s_iLootQueued;
	s_iLootQueued = 0;
	for (int q = 0; q < queued; q++)
	{
		RobotLoot_SendOne(q);
	}
}

/** The `legend.loot` of queued death `q`. */
static void RobotLoot_SendOne(int q)
{
	if (!g_bApi || s_iLootCount[q] == 0)
	{
		return;
	}
	JSONArray hitters = new JSONArray();
	char steamId[32];
	for (int i = 0; i < s_iLootCount[q]; i++)
	{
		int client = GetClientOfUserId(s_iLootUserId[q][i]);
		if (client == 0 || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
		{
			continue;
		}
		JSONObject row = new JSONObject();
		row.SetInt("damage", s_iLootDamage[q][i]);
		row.SetString("steamId", steamId);
		hitters.Push(row);
		delete row;
	}
	s_iLootCount[q] = 0;
	if (hitters.Length == 0)
	{
		delete hitters;
		return;
	}
	int count = hitters.Length;
	JSONObject payload = new JSONObject();
	payload.Set("hitters", hitters);
	delete hitters;
	payload.SetString("legendId", s_sLootLegend[q]);
	payload.SetString("life", s_sLootLife[q]);
	if (s_bLootEgg[q])
	{
		LogMessage("Legend egg loot: legend.loot sent for legend %s life %s, %d hitters", s_sLootLegend[q], s_sLootLife[q], count);
	}
	TitanAPI_EmitWithCallback(0, TITAN_EV_LEGEND_LOOT, payload, TITAN_EV_LEGEND_LOOT_FLAGS, RobotLoot_OnResult, s_bLootEgg[q]);
	delete payload;
}

/** Each player's drops, in their own chat (the API's plain line, sanitized). */
public void RobotLoot_OnResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if (data)
	{
		// The egg's loot path: what the API answered (drops, or a limit such as the daily cap).
		LogMessage("Legend egg loot: legend.loot %s status %d code %s", eventId, status, code[0] != '\0' ? code : "-");
	}
	if (status != TitanEvent_Applied || result == null || !result.HasKey("players") || result.IsNull("players"))
	{
		return;
	}
	JSONArray players = view_as<JSONArray>(result.Get("players"));
	if (players == null)
	{
		return;
	}
	char steamId[32], text[256];
	for (int i = 0; i < players.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(players.Get(i));
		if (row == null)
		{
			continue;
		}
		steamId[0] = '\0';
		text[0] = '\0';
		if (row.HasKey("steamId") && !row.IsNull("steamId"))
		{
			row.GetString("steamId", steamId, sizeof(steamId));
		}
		if (row.HasKey("text") && !row.IsNull("text"))
		{
			row.GetString("text", text, sizeof(text));
		}
		delete row;
		int client = steamId[0] != '\0' ? TitanAPI_FindClientBySteamId64(steamId) : 0;
		if (client > 0 && text[0] != '\0')
		{
			TitanAPI_SanitizeRemoteText(text, sizeof(text));
			PrintToChat(client, "\x07FFD700[Legends]\x01 %s", text);
		}
	}
	delete players;
}
