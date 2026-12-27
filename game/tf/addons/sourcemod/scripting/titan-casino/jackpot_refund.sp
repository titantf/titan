// titan-casino: jackpot refunds (titantf/titan#1254).
//
// Deposits sit in escrow on the server; this module asks it to give a round
// back with the server-scoped `casino.jackpot.refund`. The event is queued like
// any other, so it survives an API outage and is resent until answered, and
// the server pays each entry of a round once, whatever is replayed:
//   timeout     nobody else entered within titan_jackpot_refund_timeout seconds
//   disconnect  the only entrant left the server (credited offline)
//   restart     a fresh server start (not a plugin reload): every open round
//               of this server from before the start (towers and duels:
//               Casino_CloseLeftOpen, titan-casino.sp)
// Map end is the answer of `casino.mapEnd` (titan-casino.sp). Every refund in
// an answer logs one line
//   [jackpot] refund round=<id> steamid=<steamid64> amount=<cents> coins=<coins> reason=<why>
// (amount: credits of a round from before #1770) and tells the player in chat when they are here; a player who was away gets
// the `casino.jackpot.refunded` notice on their next join. The server's own
// expiry job refunds what the plugin never asked for (lone round after 15 min).

#define JACKPOT_REFUNDED_NOTICE  "casino.jackpot.refunded"
#define JACKPOT_NOTICE_TRIES     20                    // 3 s apart: a minute to get in game

static ConVar s_cvTimeout;
static Handle s_hLoneTimer;
static char s_RefundingRoundId[48];   // asked for, not answered yet: resync must not adopt it
static bool s_SweepOnStart;
static int s_NoticeCents[MAXPLAYERS + 1];
static int s_NoticeCoins[MAXPLAYERS + 1];
static int s_NoticeCount[MAXPLAYERS + 1];
static int s_NoticeTries[MAXPLAYERS + 1];
static char s_NoticeReason[MAXPLAYERS + 1][16];

/** AskPluginLoad2: not late means the server (re)started, not a plugin reload. */
void JackpotRefund_OnLoad(bool late)
{
	s_SweepOnStart = !late;
}

void JackpotRefund_Init()
{
	s_cvTimeout = CreateConVar("titan_jackpot_refund_timeout", "180",
		"Seconds after the first jackpot entry before a round nobody else joined is refunded (0 = off)", _, true, 0.0);
	HookEvent("player_disconnect", Event_JackpotPlayerDisconnect, EventHookMode_Pre);
}

/** The API is there (start or reload): refund what a fresh start left open, else adopt the open round. */
void JackpotRefund_OnApiReady()
{
	if (!s_SweepOnStart)
	{
		Jackpot_Resync();
		return;
	}
	s_SweepOnStart = false;
	JackpotRefund_Emit("restart", "", "");
}

void JackpotRefund_ResetClient(int client)
{
	s_NoticeCents[client] = 0;
	s_NoticeCoins[client] = 0;
	s_NoticeCount[client] = 0;
	s_NoticeTries[client] = 0;
}

/** Jackpot_Reset: no lone round to time out. */
void JackpotRefund_Stop()
{
	s_hLoneTimer = null;   // a running timer sees it is stale (it may already be dead at map end)
}

bool JackpotRefund_IsRefunding(const char[] roundId)
{
	return s_RefundingRoundId[0] != '\0' && StrEqual(roundId, s_RefundingRoundId);
}

/** The open round has `players` entrants (deposit answer, resync): time a lone round out. */
void JackpotRefund_OnEntrants(int players)
{
	if (players != 1)
	{
		s_hLoneTimer = null;
		return;
	}
	int seconds = s_cvTimeout.IntValue;
	if (s_hLoneTimer == null && seconds > 0)
	{
		s_hLoneTimer = CreateTimer(float(seconds), Timer_JackpotLone, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_JackpotLone(Handle timer)
{
	if (timer == s_hLoneTimer)
	{
		s_hLoneTimer = null;
		JackpotRefund_OnLoneTimeout();
	}
	return Plugin_Stop;
}

/** Nobody else joined in time: refund the lone entry (a deposit in flight waits for its answer). */
static void JackpotRefund_OnLoneTimeout()
{
	if (s_Players != 1 || s_RoundId[0] == '\0' || Jackpot_IsDrawing())
	{
		return;
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Jackpot_IsDepositPending(i))
		{
			s_hLoneTimer = CreateTimer(5.0, Timer_JackpotLone, _, TIMER_FLAG_NO_MAPCHANGE);
			return;
		}
	}
	JackpotRefund_Begin("timeout", "");
}

public void Event_JackpotPlayerDisconnect(Event event, const char[] name, bool dontBroadcast)
{
	// player_disconnect, not OnClientDisconnect: it does not fire on a map change.
	int client = GetClientOfUserId(event.GetInt("userid"));
	char steamId[32];
	if (client > 0 && !IsFakeClient(client) && GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)))
	{
		JackpotRefund_OnLeave(steamId);
	}
}

/** `steamId` left the server: refund the round when they were its only entrant. */
static void JackpotRefund_OnLeave(const char[] steamId)
{
	char lone[32];
	if (s_Players == 1 && !Jackpot_IsDrawing() && JackpotRefund_LoneEntrant(lone, sizeof(lone)) && StrEqual(lone, steamId))
	{
		JackpotRefund_Begin("disconnect", steamId);
	}
}

/** The one entrant of the open round (from the deposits this plugin saw). */
static bool JackpotRefund_LoneEntrant(char[] steamId, int maxlen)
{
	StringMapSnapshot snap = s_Deposits.Snapshot();
	bool one = snap.Length == 1;
	if (one)
	{
		snap.GetKey(0, steamId, maxlen);
	}
	delete snap;
	return one;
}

/** Ask the server to refund the open round and forget it here (the pot resets). */
static void JackpotRefund_Begin(const char[] reason, const char[] steamId)
{
	char roundId[48];
	strcopy(roundId, sizeof(roundId), s_RoundId);
	if (!JackpotRefund_Emit(reason, roundId, steamId))
	{
		// No API plugin: try again later; the server's expiry job refunds it otherwise.
		s_hLoneTimer = CreateTimer(30.0, Timer_JackpotLone, _, TIMER_FLAG_NO_MAPCHANGE);
		return;
	}
	strcopy(s_RefundingRoundId, sizeof(s_RefundingRoundId), roundId);
	Jackpot_Reset(false);
}

static bool JackpotRefund_Emit(const char[] reason, const char[] roundId, const char[] steamId)
{
	if (!g_bApi)
	{
		LogMessage("[jackpot] refund not sent (no API) round=%s reason=%s", roundId, reason);
		return false;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("reason", reason);
	if (roundId[0] != '\0')
	{
		payload.SetString("roundId", roundId);
	}
	if (steamId[0] != '\0')
	{
		payload.SetString("steamId", steamId);
	}
	bool queued = TitanAPI_Emit(0, TITAN_EV_CASINO_JACKPOT_REFUND, payload, TITAN_EV_CASINO_JACKPOT_REFUND_FLAGS);
	delete payload;
	if (queued)
	{
		TitanAPI_RequestFlush();
	}
	return queued;
}

/** Answer of `casino.jackpot.refund` (results.sp). */
void JackpotRefund_OnResult(TitanEventStatus status, const char[] code, JSONObject result)
{
	if (status == TitanEvent_Retry)
	{
		return;   // still queued: titan-api resends it
	}
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		s_RefundingRoundId[0] = '\0';
		if (JackpotRefund_Report(result, "refunds") == 0)
		{
			// Nothing was open to refund (drawn, refunded, or a second entry won the race): adopt what is open.
			Jackpot_Resync();
		}
		return;
	}
	LogMessage("[jackpot] refund refused round=%s code=%s", s_RefundingRoundId, code);
	s_RefundingRoundId[0] = '\0';
	if (StrEqual(code, "NOT_REFUNDABLE"))
	{
		// A second entrant made it in first: the round is drawn as usual.
		Jackpot_Resync();
	}
}

/** Answer of `casino.mapEnd` (results.sp): its jackpot refunds. */
void JackpotRefund_OnMapEndResult(TitanEventStatus status, JSONObject result)
{
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		JackpotRefund_Report(result, "jackpot");
	}
}

/**
 * One log line per refund of `result[key]`; a chat line to each player the
 * server says is here. A refunded round still held here (a restart sweep that
 * raced the resync) is forgotten. Returns the number of refunds.
 */
static int JackpotRefund_Report(JSONObject result, const char[] key)
{
	if (result == null || !result.HasKey(key) || result.IsNull(key))
	{
		return 0;
	}
	JSONArray list = view_as<JSONArray>(result.Get(key));
	int count = list.Length;
	char roundId[48], steamId[32], reason[16];
	for (int i = 0; i < count; i++)
	{
		JSONObject refund = view_as<JSONObject>(list.Get(i));
		refund.GetString("roundId", roundId, sizeof(roundId));
		refund.GetString("steamId", steamId, sizeof(steamId));
		refund.GetString("reason", reason, sizeof(reason));
		int cents = refund.GetInt("amountCents");
		int coins = refund.HasKey("coins") ? refund.GetInt("coins") : 0;
		LogMessage("[jackpot] refund round=%s steamid=%s amount=%d coins=%d reason=%s", roundId, steamId, cents, coins, reason);
		PrintToServer("[jackpot] refund round=%s steamid=%s amount=%d coins=%d reason=%s", roundId, steamId, cents, coins, reason);
		if (refund.GetBool("notify"))
		{
			JackpotRefund_Queue(Casino_ClientOf(steamId), cents, coins, reason, true);
		}
		if (s_RoundId[0] != '\0' && StrEqual(roundId, s_RoundId) && !Jackpot_IsDrawing())
		{
			Jackpot_Reset(false);
		}
		delete refund;
	}
	delete list;
	return count;
}

/** "25 Lucky Coins", "$1.50" (a round from before #1770) or both. */
static void JackpotRefund_AmountText(int cents, int coins, char[] out, int maxlen)
{
	if (cents <= 0)
	{
		Casino_CoinsText(coins, out, maxlen);
		return;
	}
	Titan_FormatCredits(cents, out, maxlen);
	if (coins > 0)
	{
		char text[40];
		Casino_CoinsText(coins, text, sizeof(text));
		Format(out, maxlen, "%s and %s", out, text);
	}
}

static void JackpotRefund_Tell(int client, int cents, int coins, const char[] reason, int count)
{
	if (!Casino_IsHuman(client))
	{
		return;
	}
	char amount[72];
	JackpotRefund_AmountText(cents, coins, amount, sizeof(amount));
	if (count > 1)
	{
		Casino_Reply(client, "Your jackpot deposits (%s%s%s) were given back while you were away.", CASINO_BLUE, amount, CASINO_WHITE);
		return;
	}
	char why[40] = "the round was closed";
	if (StrEqual(reason, "timeout"))
	{
		strcopy(why, sizeof(why), "nobody else joined");
	}
	else if (StrEqual(reason, "disconnect"))
	{
		strcopy(why, sizeof(why), "you left the server");
	}
	else if (StrEqual(reason, "map_end"))
	{
		strcopy(why, sizeof(why), "the map changed");
	}
	else if (StrEqual(reason, "restart"))
	{
		strcopy(why, sizeof(why), "the server restarted");
	}
	Casino_Reply(client, "Your jackpot deposit of %s%s%s was given back: %s.", CASINO_BLUE, amount, CASINO_WHITE, why);
}

/**
 * One chat line for a refund: now when `client` is in game and `now` is set,
 * else once they are (a map-end answer can arrive while they load, notices
 * arrive on join and are summed into one line).
 */
static void JackpotRefund_Queue(int client, int cents, int coins, const char[] reason, bool now)
{
	if (client <= 0 || client > MaxClients || !IsClientConnected(client) || IsFakeClient(client))
	{
		return;
	}
	if (now && s_NoticeCount[client] == 0 && Casino_IsHuman(client))
	{
		JackpotRefund_Tell(client, cents, coins, reason, 1);
		return;
	}
	s_NoticeCents[client] += cents;
	s_NoticeCoins[client] += coins;
	strcopy(s_NoticeReason[client], sizeof(s_NoticeReason[]), reason);
	if (s_NoticeCount[client]++ == 0)
	{
		s_NoticeTries[client] = 0;
		CreateTimer(3.0, Timer_JackpotNotice, GetClientUserId(client), TIMER_REPEAT);
	}
}

/** A refund made while the player was away, sent on their join: one chat line once they are in game. */
public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (client <= 0 || data == null || !StrEqual(kind, JACKPOT_REFUNDED_NOTICE))
	{
		return;
	}
	char reason[16];
	data.GetString("reason", reason, sizeof(reason));
	JackpotRefund_Queue(client, data.GetInt("amountCents"), data.HasKey("coins") ? data.GetInt("coins") : 0, reason, false);
}

public Action Timer_JackpotNotice(Handle timer, int userId)
{
	int client = GetClientOfUserId(userId);
	if (client <= 0 || s_NoticeCount[client] == 0)
	{
		return Plugin_Stop;
	}
	if (!Casino_IsHuman(client) && ++s_NoticeTries[client] < JACKPOT_NOTICE_TRIES)
	{
		return Plugin_Continue;
	}
	JackpotRefund_Tell(client, s_NoticeCents[client], s_NoticeCoins[client], s_NoticeReason[client], s_NoticeCount[client]);
	JackpotRefund_ResetClient(client);
	return Plugin_Stop;
}
