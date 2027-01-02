// `!farmshop` (titantf/titan#1754): the menu that sells farm perks for gems and turns them on and off, and the
// player's farm time on the website. The website owns the time and the price (packages/game-contract
// domains/farm-perks.ts): a purchase is one event with one id, so sent twice it is paid once. Time used goes
// there as counters. Titan+ includes every perk, without a price or an end.

#define FARM_READ_EVERY 300.0 // seconds between two reads of the time left
#define FARM_READ_RETRY 30.0
#define FARM_READ_LIMIT 20.0  // a read without an answer for this long is lost
#define FARM_SEND_EVERY 3.0   // seconds between two choices sent
#define FARM_LATE       5.0   // an answer later than this opens no menu over a fight
#define FARM_KILL_KEY   TITAN_COUNTER_FARMKILL ... ":target"
#define TITAN_NOTICE_FARM_TIME "farm.perkTime"

static float s_fNextRead[MAXPLAYERS + 1];
static float s_fReadAt[MAXPLAYERS + 1];  // 0.0 = no read on its way
static int s_iReadEpoch[MAXPLAYERS + 1];
static int s_iEpoch[MAXPLAYERS + 1];     // goes up when an answer brings newer times than a read on its way
static float s_fSentAt[MAXPLAYERS + 1];
static float s_fBuyAt[MAXPLAYERS + 1];   // 0.0 = no purchase on its way
static int s_iBuyPool[MAXPLAYERS + 1];
static int s_iBuyMinutes[MAXPLAYERS + 1];
static int s_iGreeted[MAXPLAYERS + 1];   // user id the join line was for

void FarmShop_Init()
{
	RegConsoleCmd("sm_farmshop", Command_FarmShop, "Farm perks of the Idle server: rate of fire, ammo, god mode, crits, speed, teleport.");
}

void FarmShop_Join(int client)
{
	s_fNextRead[client] = 0.0;
	s_fReadAt[client] = 0.0;
	s_fSentAt[client] = 0.0;
	s_fBuyAt[client] = 0.0;
	s_iEpoch[client]++;
}

bool FarmShop_Online()
{
	return GetFeatureStatus(FeatureType_Native, "TitanAPI_IsOnline") == FeatureStatus_Available && TitanAPI_IsOnline();
}

/** One second of `farmtime:<id>`, for the website. */
void FarmShop_Count(int client, const char[] id)
{
	if (GetFeatureStatus(FeatureType_Native, "TitanAPI_AddCounter") == FeatureStatus_Available)
	{
		char key[32];
		Format(key, sizeof(key), "%s:%s", TITAN_COUNTER_FARMTIME, id);
		TitanAPI_AddCounter(client, key, 1);
	}
}

/** Once a second: read the time when it is due, send a choice that waits. */
void FarmShop_Second(int client)
{
	float now = GetEngineTime();
	if (now >= s_fNextRead[client])
	{
		FarmShop_Read(client);
	}
	if (g_Farm[client].unsent && now - s_fSentAt[client] >= FARM_SEND_EVERY && FarmShop_Online())
	{
		JSONObject payload = new JSONObject();
		payload.SetInt("mask", g_Farm[client].mask);
		payload.SetInt("rate", g_Farm[client].rate);
		if (TitanAPI_Emit(client, TITAN_EV_FARM_PERKS_SET, payload, TITAN_EV_FARM_PERKS_SET_FLAGS))
		{
			g_Farm[client].unsent = false;
			s_fSentAt[client] = now;
		}
		delete payload;
	}
}

void FarmShop_ReadSoon(int client)
{
	s_fNextRead[client] = 0.0;
}

static void FarmShop_Read(int client)
{
	float now = GetEngineTime();
	char steamId[32], path[64];
	if (!FarmShop_Online() || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		s_fNextRead[client] = now + 2.0; // the account is still loading
		return;
	}
	if (s_fReadAt[client] > 0.0 && now - s_fReadAt[client] < FARM_READ_LIMIT)
	{
		return;
	}
	s_fReadAt[client] = now;
	s_iReadEpoch[client] = s_iEpoch[client];
	s_fNextRead[client] = now + FARM_READ_RETRY;
	Format(path, sizeof(path), "/players/%s/farm/perks", steamId);
	StringMap query = new StringMap();
	TitanAPI_Get(path, query, FarmShop_OnRead, GetClientUserId(client));
	delete query;
}

public void FarmShop_OnRead(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !IsClientInGame(client) || s_fReadAt[client] == 0.0)
	{
		return;
	}
	s_fReadAt[client] = 0.0;
	if (httpStatus != 200 || body == null)
	{
		return; // again after FARM_READ_RETRY
	}
	if (s_iReadEpoch[client] != s_iEpoch[client] || s_fBuyAt[client] > 0.0)
	{
		s_fNextRead[client] = 0.0; // a purchase changed the time meanwhile
		return;
	}
	s_fNextRead[client] = GetEngineTime() + FARM_READ_EVERY;
	FarmShop_Store(client, view_as<JSONObject>(body));
	FarmShop_Greet(client);
}

/** Keeps what the website says, less the seconds used that it has not counted yet. */
static void FarmShop_Store(int client, JSONObject state)
{
	g_Farm[client].plus = state.GetBool("plus");
	g_Farm[client].gems = state.GetInt("gems");
	g_Farm[client].earned = state.GetInt("earnedToday");
	if (state.HasKey("targetKills"))
	{
		g_Farm[client].killsAll = state.GetInt("targetKills") + TitanAPI_GetPendingCounter(client, FARM_KILL_KEY);
	}
	if (!g_Farm[client].chosen)
	{
		g_Farm[client].mask = state.GetInt("mask") & FARM_ALL_PERKS;
		g_Farm[client].rate = state.GetInt("rate");
		if (g_Farm[client].rate < 1)
		{
			g_Farm[client].rate = FARM_RATE_FIRST;
		}
	}
	JSONArray pools = view_as<JSONArray>(state.Get("pools"));
	if (pools != null)
	{
		char id[16], key[32];
		for (int i = 0; i < pools.Length; i++)
		{
			JSONObject row = view_as<JSONObject>(pools.Get(i));
			row.GetString("id", id, sizeof(id));
			int seconds = row.GetInt("seconds");
			delete row;
			for (int pool = 0; pool < FARM_POOLS; pool++)
			{
				if (StrEqual(id, g_sFarmPoolIds[pool]))
				{
					Format(key, sizeof(key), "%s:%s", TITAN_COUNTER_FARMTIME, id);
					seconds -= TitanAPI_GetPendingCounter(client, key);
					g_iFarmLeft[client][pool] = seconds > 0 ? seconds : 0;
				}
			}
		}
		delete pools;
	}
	g_Farm[client].loaded = true;
}

/** Once per visit: what the player has, or that Titan+ includes it. */
static void FarmShop_Greet(int client)
{
	if (s_iGreeted[client] == g_Farm[client].user)
	{
		return;
	}
	s_iGreeted[client] = g_Farm[client].user;
	if (g_Farm[client].plus)
	{
		Titan_PrintPlain(client, "Titan+ includes every farm perk here, with no time limit. Turn them on in !farmshop.");
		return;
	}
	for (int pool = 0; pool < FARM_POOLS; pool++)
	{
		if (g_iFarmLeft[client][pool] > 0)
		{
			Titan_PrintPlain(client, "You have farm time left. See it in !farmshop.");
			return;
		}
	}
	Titan_PrintPlain(client, "Farm faster here with !farmshop: rate of fire, infinite ammo, god mode and more.");
}

/** An AFK target earned farm time. The state in the notice is newer than any read on its way. */
public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (client <= 0 || data == null || !StrEqual(kind, TITAN_NOTICE_FARM_TIME) || !IsClientInGame(client))
	{
		return;
	}
	int minutes = data.GetInt("seconds") / 60;
	JSONObject state = view_as<JSONObject>(data.Get("state"));
	if (state != null)
	{
		s_iEpoch[client]++;
		FarmShop_Store(client, state);
		delete state;
	}
	LogMessage("Farm perks: a target earned %d minute%s of farm time", minutes, minutes == 1 ? "" : "s");
	Titan_PrintPlain(client, "You earned %d minute%s of all farm perks for standing as a target (%d of 60 today).",
		minutes, minutes == 1 ? "" : "s", g_Farm[client].earned / 60);
}

// ---------------------------------------------------------------------------
// Buying
// ---------------------------------------------------------------------------

void FarmShop_Buy(int client, int pool, int minutes)
{
	if (s_fBuyAt[client] > 0.0)
	{
		Titan_PrintToChat(client, "Your last purchase is still on its way.");
		return;
	}
	if (!FarmPerks_Ready() || !FarmShop_Online())
	{
		Titan_PrintToChat(client, "The farm shop is closed right now. Nothing was spent.");
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetInt("minutes", minutes);
	payload.SetString("perk", g_sFarmPoolIds[pool]);
	s_fBuyAt[client] = GetEngineTime();
	s_iBuyPool[client] = pool;
	s_iBuyMinutes[client] = minutes;
	bool sent = TitanAPI_EmitWithCallback(client, TITAN_EV_FARM_PERKS_BUY, payload, TITAN_EV_FARM_PERKS_BUY_FLAGS,
		FarmShop_OnBought, GetClientUserId(client));
	delete payload;
	if (!sent)
	{
		s_fBuyAt[client] = 0.0;
		Titan_PrintToChat(client, "The farm shop is closed right now. Nothing was spent.");
	}
}

public void FarmShop_OnBought(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userId)
{
	int client = GetClientOfUserId(userId);
	if (status == TitanEvent_Retry || client == 0 || !IsClientInGame(client) || s_fBuyAt[client] == 0.0)
	{
		return; // left meanwhile, or the map changed: the next read brings the time
	}
	bool late = GetEngineTime() - s_fBuyAt[client] > FARM_LATE;
	int pool = s_iBuyPool[client];
	s_fBuyAt[client] = 0.0;
	s_iEpoch[client]++;
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		FarmShop_Refused(client, code);
		s_fNextRead[client] = 0.0;
		return;
	}
	// The website switches on what was bought.
	g_Farm[client].mask |= pool == FARM_POOL_ALL ? FARM_ALL_PERKS : 1 << (pool - 1);
	g_Farm[client].unsent = g_Farm[client].chosen;
	JSONObject state;
	if (result != null)
	{
		state = view_as<JSONObject>(result.Get("state"));
	}
	if (state == null)
	{
		s_fNextRead[client] = 0.0;
		return;
	}
	FarmShop_Store(client, state);
	delete state;
	char time[24], gems[16];
	Farm_MinutesText(s_iBuyMinutes[client], time, sizeof(time));
	Titan_FormatNumber(result.GetInt("costGems"), gems, sizeof(gems));
	LogMessage("Farm perks: %s of %s bought for %s gems", time, g_sFarmPoolIds[pool], gems);
	Titan_PrintToChat(client, "You bought %s of %s for %s gems. It runs only while you play here.", time, g_sFarmPoolNames[pool], gems);
	FarmPerks_Refresh(client);
	if (!late)
	{
		FarmShop_Page(client, pool);
	}
}

static void FarmShop_Refused(int client, const char[] code)
{
	if (StrEqual(code, "INSUFFICIENT_FUNDS"))
	{
		Titan_PrintToChat(client, "You do not have enough gems for that.");
	}
	else if (StrEqual(code, "PLUS_INCLUDED"))
	{
		Titan_PrintToChat(client, "Titan+ includes every farm perk. Nothing was spent.");
	}
	else
	{
		Titan_PrintToChat(client, "The farm shop could not do that. Nothing was spent.");
	}
}

/** The player switched something: it works at once and is kept on the account. */
void FarmShop_Choose(int client, int mask, int rate)
{
	g_Farm[client].mask = mask;
	g_Farm[client].rate = rate;
	g_Farm[client].chosen = true;
	g_Farm[client].unsent = true;
	FarmPerks_Refresh(client);
}
