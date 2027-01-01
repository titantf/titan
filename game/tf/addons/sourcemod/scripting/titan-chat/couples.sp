// titan-chat: built-in weddings (#764), state and tracking. Mongo `Marriage`
// and `MarriageProposal` are the only source of truth: each player's couple
// and open proposals are read fresh (no cache) from GET /players/:id/couple
// when titan-api loads them and after every change (couples_events.sp).
// Commands and menus: couples_menus.sp, the top couples board: couples_board.sp.
//
// Tracking, with the `couple` hot counters (titan-api flushes them at
// disconnect and map change; Couples_OnPlayerUnloading flushes once more):
//   couple:score    +1 for each enemy player a married player kills
//   couple:seconds  +10 every 10 s for each couple with both partners in game
//                   here, on the partner with the lower client index only

#define COUPLE_COUNTER_SCORE TITAN_COUNTER_COUPLE ... ":score"
#define COUPLE_COUNTER_SECONDS TITAN_COUNTER_COUPLE ... ":seconds"
#define COUPLE_TICK_SECONDS 10
#define COUPLE_MAX_INCOMING 10
#define COUPLE_ID 24
#define COUPLE_NAME 64

/** What to do once a fresh state arrives. */
#define COUPLE_AFTER_NONE 0
#define COUPLE_AFTER_COUPLE 1
#define COUPLE_AFTER_PROPOSALS 2
#define COUPLE_AFTER_DIVORCE 3
#define COUPLE_AFTER_ACCEPT 4
#define COUPLE_AFTER_DECLINE 5
#define COUPLE_AFTER_MARRY 6

enum struct CoupleState
{
	bool loaded;
	bool married;
	char partnerId[COUPLE_ID];
	char partnerName[COUPLE_NAME];
	int score;
	int seconds;
	int since;
	int rank;
	int incoming;
	char outgoingId[COUPLE_ID];
	char outgoingName[COUPLE_NAME];
}

CoupleState g_Couple[MAXPLAYERS + 1];
char g_sCoupleInId[MAXPLAYERS + 1][COUPLE_MAX_INCOMING][COUPLE_ID];
char g_sCoupleInName[MAXPLAYERS + 1][COUPLE_MAX_INCOMING][COUPLE_NAME];
/** `!accept <name>` / `!decline <name>` / `!marry <name>`: the name, until the fresh state arrives. */
char g_sCouplePattern[MAXPLAYERS + 1][COUPLE_NAME];
static int g_iCoupleSeq[MAXPLAYERS + 1];

void Couples_Init()
{
	CouplesMenus_Init();
	CouplesBoard_Init();
	HookEvent("player_death", Couples_OnPlayerDeath);
	CreateTimer(float(COUPLE_TICK_SECONDS), Timer_CoupleSeconds, _, TIMER_REPEAT);
}

void Couples_Reset(int client)
{
	CoupleState empty;
	g_Couple[client] = empty;
	g_sCouplePattern[client][0] = '\0';
	g_iCoupleSeq[client]++;
	CouplesBoard_Reset(client);
}

/** The player with this SteamID64 when in game here, else 0. */
int Couples_FindClient(const char[] steamId)
{
	if (!g_bApi || steamId[0] == '\0')
	{
		return 0;
	}
	int client = TitanAPI_FindClientBySteamId64(steamId);
	return Chat_IsHuman(client) ? client : 0;
}

/** The partner of a married player when in game here, else 0. */
int Couples_Partner(int client)
{
	return g_Couple[client].married ? Couples_FindClient(g_Couple[client].partnerId) : 0;
}

/**
 * The name chat lines show: a player in game here gets the chat's full name
 * formatting (format.sp), anyone else the website name, sanitized.
 */
void Couples_ChatName(const char[] steamId, const char[] fallback, char[] out, int maxlen)
{
	int client = Couples_FindClient(steamId);
	if (client > 0)
	{
		Format_Name(client, out, maxlen);
	}
	else
	{
		// Cleaned before the colour goes in: the cleaning takes colour bytes out (#6515).
		strcopy(out, maxlen, fallback);
		TitanAPI_SanitizeRemoteText(out, maxlen);
		Format(out, maxlen, "%s%s", C_BLUE, out);
	}
	StrCat(out, maxlen, C_WHITE);
}

/** These open a menu, so the player sees the loading panel until the state arrives. */
static bool Couples_OpensMenu(int after)
{
	return after == COUPLE_AFTER_COUPLE || after == COUPLE_AFTER_PROPOSALS || after == COUPLE_AFTER_DIVORCE
		|| after == COUPLE_AFTER_MARRY;
}

/** Read the player's couple and proposals again, then do `after` (COUPLE_AFTER_*). */
void Couples_Fetch(int client, int after = COUPLE_AFTER_NONE)
{
	char steamId[COUPLE_ID];
	if (!g_bApi || !Chat_IsHuman(client) || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		if (after != COUPLE_AFTER_NONE && Chat_IsHuman(client))
		{
			Chat_Reply(client, "Service temporarily unavailable.");
		}
		return;
	}
	char path[64];
	Format(path, sizeof(path), "/players/%s/couple", steamId);
	if (Couples_OpensMenu(after))
	{
		Titan_ShowLoading(client);
		Titan_LoadingRetry(client, Couples_Retry, after);
	}
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(++g_iCoupleSeq[client]);
	pack.WriteCell(after);
	TitanAPI_Get(path, null, Couples_OnState, pack);
}

/** Retry on the loading panel: `after` is the menu it was for. */
static void Couples_Retry(int client, any after)
{
	Couples_Fetch(client, after);
}

public void Couples_OnState(int status, JSON body, const char[] error, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int seq = pack.ReadCell();
	int after = pack.ReadCell();
	delete pack;
	if (client == 0)
	{
		return;
	}
	bool menu = Couples_OpensMenu(after);
	if (menu && !Titan_HideLoading(client))
	{
		return;
	}
	bool ok = status == 200 && body != null;
	if (ok && seq == g_iCoupleSeq[client])
	{
		Couples_Read(client, view_as<JSONObject>(body));
	}
	if (after == COUPLE_AFTER_NONE)
	{
		return;
	}
	if (!ok && menu)
	{
		Titan_LoadingFailed(client, "Your couple did not load.");
		return;
	}
	if (!ok)
	{
		Chat_Reply(client, "Service temporarily unavailable.");
		return;
	}
	CouplesMenus_After(client, after);
}

static void Couples_ReadPartner(JSONObject obj, const char[] key, char[] id, char[] name)
{
	id[0] = '\0';
	name[0] = '\0';
	if (!obj.HasKey(key) || obj.IsNull(key))
	{
		return;
	}
	JSONObject partner = view_as<JSONObject>(obj.Get(key));
	partner.GetString("steamId", id, COUPLE_ID);
	partner.GetString("name", name, COUPLE_NAME);
	TitanAPI_SanitizeRemoteText(name, COUPLE_NAME);
	delete partner;
}

static void Couples_Read(int client, JSONObject obj)
{
	CoupleState state;
	state.loaded = true;
	if (obj.HasKey("couple") && !obj.IsNull("couple"))
	{
		JSONObject couple = view_as<JSONObject>(obj.Get("couple"));
		Couples_ReadPartner(couple, "partner", state.partnerId, state.partnerName);
		state.married = state.partnerId[0] != '\0';
		state.score = couple.GetInt("score");
		state.seconds = couple.GetInt("seconds");
		state.since = couple.GetInt("since");
		state.rank = couple.GetInt("rank");
		delete couple;
	}
	Couples_ReadPartner(obj, "outgoing", state.outgoingId, state.outgoingName);
	JSONArray incoming = obj.HasKey("incoming") ? view_as<JSONArray>(obj.Get("incoming")) : null;
	int count = incoming == null ? 0 : incoming.Length;
	for (int i = 0; i < count && state.incoming < COUPLE_MAX_INCOMING; i++)
	{
		JSONObject item = view_as<JSONObject>(incoming.Get(i));
		int n = state.incoming;
		item.GetString("steamId", g_sCoupleInId[client][n], COUPLE_ID);
		item.GetString("name", g_sCoupleInName[client][n], COUPLE_NAME);
		TitanAPI_SanitizeRemoteText(g_sCoupleInName[client][n], COUPLE_NAME);
		delete item;
		if (g_sCoupleInId[client][n][0] != '\0')
		{
			state.incoming++;
		}
	}
	delete incoming;
	g_Couple[client] = state;
}

/** Counters added here but not flushed yet, so `!couple` shows the score of this round too. */
int Couples_Pending(int client, const char[] key)
{
	int total = TitanAPI_GetPendingCounter(client, key);
	int partner = Couples_Partner(client);
	if (partner > 0)
	{
		total += TitanAPI_GetPendingCounter(partner, key);
	}
	return total;
}

void Couples_OnPlayerLoaded(int client)
{
	if (Chat_IsHuman(client))
	{
		Couples_Fetch(client);
	}
}

void Couples_OnPlayerUnloading(int client)
{
	if (g_bApi && Chat_IsHuman(client) && g_Couple[client].married)
	{
		TitanAPI_FlushCounters(client);
	}
}

public void Couples_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bApi || (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER) || TitanNoPay_Is())
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (victim == 0 || attacker == 0 || victim == attacker || !Chat_IsHuman(attacker)
		|| !g_Couple[attacker].married || !IsClientInGame(victim)
		|| GetClientTeam(attacker) == GetClientTeam(victim))
	{
		return;
	}
	TitanAPI_AddCounter(attacker, COUPLE_COUNTER_SCORE, 1);
}

/** Both partners in game here: count the time together on the lower client index only. */
public Action Timer_CoupleSeconds(Handle timer)
{
	if (!g_bApi)
	{
		return Plugin_Continue;
	}
	char steamId[COUPLE_ID];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Chat_IsHuman(client) || !g_Couple[client].married)
		{
			continue;
		}
		int partner = Couples_Partner(client);
		if (partner <= client || !g_Couple[partner].married
			|| !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId))
			|| !StrEqual(g_Couple[partner].partnerId, steamId))
		{
			continue;
		}
		TitanAPI_AddCounter(client, COUPLE_COUNTER_SECONDS, COUPLE_TICK_SECONDS);
	}
	return Plugin_Continue;
}

/** "12.3 h" from seconds, one decimal, rounded down. */
void Couples_Hours(int seconds, char[] out, int maxlen)
{
	int tenths = seconds > 0 ? seconds / 360 : 0;
	char whole[16];
	Titan_FormatNumber(tenths / 10, whole, sizeof(whole));
	Format(out, maxlen, "%s.%d h", whole, tenths % 10);
}
