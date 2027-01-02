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
// A Legend Egg's robot drops nothing (#1974): eggs are for fun and on sale.
// Several legends may die in one frame (#1080, a nuke): each death is queued
// and sent on its own, up to ROBOTLOOT_QUEUE_MAX deaths per frame.

#define ROBOTLOOT_HITTERS_MAX 64
#define ROBOTLOOT_TAG_BYTES   32 // room in a chat line for the Legends tag
#define ROBOTLOOT_QUEUE_MAX   MAX_LEGENDS_ACTIVE

/* The legend deaths waiting for the next frame, each its own legend.loot. */
static bool s_bLootPending;
static int s_iLootQueued;
static char s_sLootLegend[ROBOTLOOT_QUEUE_MAX][32];
static char s_sLootLife[ROBOTLOOT_QUEUE_MAX][64];
static int s_iLootUserId[ROBOTLOOT_QUEUE_MAX][ROBOTLOOT_HITTERS_MAX];
static int s_iLootDamage[ROBOTLOOT_QUEUE_MAX][ROBOTLOOT_HITTERS_MAX];
static int s_iLootCount[ROBOTLOOT_QUEUE_MAX];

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
	JSONObject payload = new JSONObject();
	payload.Set("hitters", hitters);
	delete hitters;
	payload.SetString("legendId", s_sLootLegend[q]);
	payload.SetString("life", s_sLootLife[q]);
	TitanAPI_EmitWithCallback(0, TITAN_EV_LEGEND_LOOT, payload, TITAN_EV_LEGEND_LOOT_FLAGS, RobotLoot_OnResult);
	TitanAPI_RequestFlush(); // players wait to see their drops: not with the next 5 s batch (#1516)
	delete payload;
}

/** Each player's drops, in their own chat: the API's plain line, sanitized, each item in its rarity colour (#1854). */
public void RobotLoot_OnResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	// A duplicate is told too (#6912): the loot was given, but the first answer never arrived.
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null || !result.HasKey("players")
		|| result.IsNull("players"))
	{
		return;
	}
	JSONArray players = view_as<JSONArray>(result.Get("players"));
	if (players == null)
	{
		return;
	}
	char steamId[32], text[256], plain[256];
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
		JSONArray drops = null;
		if (row.HasKey("drops") && !row.IsNull("drops"))
		{
			drops = view_as<JSONArray>(row.Get("drops"));
		}
		delete row;
		int client = steamId[0] != '\0' ? TitanAPI_FindClientBySteamId64(steamId) : 0;
		if (client > 0 && text[0] != '\0')
		{
			TitanAPI_SanitizeRemoteText(text, sizeof(text));
			strcopy(plain, sizeof(plain), text);
			RobotLoot_Paint(drops, text, sizeof(text) - ROBOTLOOT_TAG_BYTES);
			PrintToChat(client, TITAN_PLAIN ... "%s", text);
			LogMessage("legend loot told \"%L\": " ... TITAN_LEGENDS_TAG_PLAIN ... "%s", client, plain);
		}
		delete drops;
	}
	delete players;
}

/** Each drop of the line in the colour of its rarity; the line names them in this order. */
static void RobotLoot_Paint(JSONArray drops, char[] text, int maxlen)
{
	char name[96], quality[32];
	int at = 0;
	for (int i = 0; drops != null && i < drops.Length; i++)
	{
		JSONObject drop = view_as<JSONObject>(drops.Get(i));
		if (drop == null)
		{
			continue;
		}
		// Credits and gems have no rarity.
		if (drop.HasKey("name") && !drop.IsNull("name") && drop.HasKey("quality") && !drop.IsNull("quality"))
		{
			drop.GetString("name", name, sizeof(name));
			drop.GetString("quality", quality, sizeof(quality));
			TitanAPI_SanitizeRemoteText(name, sizeof(name));
			at = TitanRarity_PaintIn(text, maxlen, at, quality, name, TITAN_TAG_TEXT_COLOR);
		}
		delete drop;
	}
}
