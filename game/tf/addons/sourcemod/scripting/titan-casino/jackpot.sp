// titan-casino: jackpot (legacy titan/casino/jackpot.sp).
//
// Played with Lucky Coins (#1770).
// One round per server, keyed by a plugin-chosen round id. Each deposit is an
// escrowed `casino.jackpot.deposit`; the countdown (15 s after the 2nd entrant,
// reset by every deposit) ends with the server-scoped `casino.jackpot.draw`.
// The server picks the winner (provably fair, weighted by deposit) and pays the
// pot; the plugin slides the names to the winner (jackpot_slide.sp), reveals
// them and resets the round 5 s later. A plugin reload re-adopts the open
// round from `GET /casino/jackpot/current`. The !jackpot answers: jackpot_command.sp.
// Refunds of a lone round (timeout, disconnect) and on restart: jackpot_refund.sp.

#define JACKPOT_COUNTDOWN     15
#define JACKPOT_RESET_SECONDS 5.0
#define JACKPOT_MAX_DRAW_TRIES 6

char s_RoundId[48];                     // also read by jackpot_refund.sp (with s_Players, s_Deposits)
static int s_TotalCoins;
int s_Players;
static int s_TimeLeft;
static bool s_Selecting;
static bool s_HasWinner;
static int s_WinnerUserId;
static char s_WinnerName[MAX_NAME_LENGTH];
static int s_WinnerChanceBp;
static int s_DrawTries;                 // draws the server was asked for; one that could not be sent is not a try
StringMap s_Deposits;                   // steamId64 → Lucky Coins (entrants of the open round)
static bool s_PendingDeposit[MAXPLAYERS + 1];
static float s_DepositAt[MAXPLAYERS + 1];  // GetEngineTime() of the press, for "jackpot api"
static float s_ResyncAt;                    // GetEngineTime() of the open /current read, for "jackpot bg"
static Handle s_hHud;
static Handle s_hCountdown;
static Handle s_hHudTimer;

void Jackpot_Init()
{
	static const char aliases[][] = { "sm_dep", "sm_deposit", "sm_jp", "sm_jack", "sm_pot", "sm_jackpot" };
	for (int i = 0; i < sizeof(aliases); i++)
	{
		RegConsoleCmd(aliases[i], Command_Jackpot, "Enter the jackpot with Lucky Coins: !jackpot [coins]");
	}
	s_Deposits = new StringMap();
	s_hHud = CreateHudSynchronizer();
#if defined JACKPOT_SLIDE_TEST
	RegServerCmd("sm_jackpot_slidetest", Command_SlideTest, "<winner userid> <result after seconds> (test builds only)");
#endif
	Jackpot_Reset(false);
}

void Jackpot_OnMapStart()
{
	// TIMER_FLAG_NO_MAPCHANGE timers die at map end; recreate the HUD tick.
	s_hHudTimer = CreateTimer(1.0, Timer_JackpotHud, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

void Jackpot_OnDisconnect(int client)
{
	s_PendingDeposit[client] = false;
}

/** Forget the local round (the server refunds or already settled it). */
void Jackpot_Reset(bool announce)
{
	s_RoundId[0] = '\0';
	s_TotalCoins = 0;
	s_Players = 0;
	s_TimeLeft = 0;
	s_Selecting = false;
	s_HasWinner = false;
	s_WinnerUserId = 0;
	s_WinnerName[0] = '\0';
	s_DrawTries = 0;
	s_Deposits.Clear();
	Slide_Stop();
	for (int i = 1; i <= MaxClients; i++)
	{
		s_PendingDeposit[i] = false;
	}
	s_hCountdown = null;
	JackpotRefund_Stop();
	if (announce)
	{
		Casino_ChatAll("Jackpot has reset.");
		Casino_ChatAll("A new jackpot round has started.");
	}
}

int Jackpot_DepositOf(int client)
{
	char steamId[32];
	int coins = 0;
	if (TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		s_Deposits.GetValue(steamId, coins);
	}
	return coins;
}

float Jackpot_Chance(int coins)
{
	return s_TotalCoins > 0 ? 100.0 * float(coins) / float(s_TotalCoins) : 0.0;
}

/** The server is picking the winner of the open round: no deposits until the next one. */
bool Jackpot_IsDrawing()
{
	return s_Selecting;
}

/** A deposit of `client` awaits its result. */
bool Jackpot_IsDepositPending(int client)
{
	return s_PendingDeposit[client];
}

bool Jackpot_Deposit(int client, int coins, float startedAt)
{
	if (s_RoundId[0] == '\0')
	{
		Format(s_RoundId, sizeof(s_RoundId), "jp%d%05d", GetTime(), GetURandomInt() % 100000);
	}
	JSONObject payload = new JSONObject();
	payload.SetString("roundId", s_RoundId);
	payload.SetInt("coins", coins);
	char eventId[80];
	bool sent = Casino_Emit(client, TITAN_EV_CASINO_JACKPOT_DEPOSIT, payload, TITAN_EV_CASINO_JACKPOT_DEPOSIT_FLAGS, eventId, sizeof(eventId));
	if (sent)
	{
		s_PendingDeposit[client] = true;
		s_DepositAt[client] = startedAt;
	}
	delete payload;
	return sent;
}

void Jackpot_OnDepositResult(int client, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (client > 0)
	{
		if (s_PendingDeposit[client])
		{
			TitanPerf_Log("jackpot", "api", s_DepositAt[client]);
		}
		s_PendingDeposit[client] = false;
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (client == 0)
		{
			return;
		}
		if (StrEqual(code, "ROUND_MISMATCH") || StrEqual(code, "ROUND_CLOSED"))
		{
			Casino_Reply(client, "The jackpot round changed. Please try again in a moment. You were not charged.");
			Jackpot_Resync();
		}
		else if (StrEqual(code, "ALREADY_ENTERED"))
		{
			Casino_Reply(client, "You're already in this jackpot round!");
		}
		else if (StrEqual(code, "ROUND_FULL"))
		{
			Casino_Reply(client, "This jackpot round is full (32 players). Please wait for the next round.");
		}
		else
		{
			Casino_ReplyFailure(client, status, code);
		}
		return;
	}
	if (result == null)
	{
		return;
	}
	char roundId[48];
	result.GetString("roundId", roundId, sizeof(roundId));
	if (s_RoundId[0] == '\0')
	{
		strcopy(s_RoundId, sizeof(s_RoundId), roundId);
	}
	else if (!StrEqual(roundId, s_RoundId))
	{
		return;
	}
	int deposit = result.GetInt("depositCoins");
	s_TotalCoins = result.GetInt("totalCoins");
	s_Players = result.GetInt("entrants");
	if (client > 0)
	{
		char steamId[32];
		if (TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
		{
			s_Deposits.SetValue(steamId, deposit);
		}
	}
	if (result.GetBool("started"))
	{
		Casino_ChatAll("A new jackpot round has started.");
	}
	char total[40];
	Casino_CoinsText(s_TotalCoins, total, sizeof(total));
	if (client > 0)
	{
		char name[TITAN_CHAT_NAME_BYTES];
		Casino_Name(client, name, sizeof(name));
		Casino_ChatAll("%s has entered the jackpot. The pot now holds %s%s%s with %i %s.", name, CASINO_BLUE, total, CASINO_WHITE, s_Players,
			s_Players == 1 ? "player" : "players");
	}
	if (s_Players >= 2)
	{
		Jackpot_StartCountdown();
	}
	JackpotRefund_OnEntrants(s_Players);
}

static void Jackpot_StartCountdown()
{
	s_TimeLeft = JACKPOT_COUNTDOWN;
	Casino_ClearTimer(s_hCountdown);
	s_hCountdown = CreateTimer(1.0, Timer_JackpotCountdown, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_JackpotCountdown(Handle timer)
{
	if (timer != s_hCountdown)
	{
		return Plugin_Stop;
	}
	s_TimeLeft--;
	if (s_TimeLeft < -1)
	{
		s_hCountdown = null;
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

public Action Timer_JackpotHud(Handle timer)
{
	if (timer != s_hHudTimer)
	{
		return Plugin_Stop;
	}
	if (s_Players < 2)
	{
		return Plugin_Continue;
	}
	if (!s_Selecting)
	{
		if (s_TimeLeft == 10 || s_TimeLeft == 5)
		{
			Casino_ChatAll("%i seconds left in the jackpot!", s_TimeLeft);
		}
		else if (s_TimeLeft == 0)
		{
			Casino_ChatAll("Jackpot is now closed, a winner is being selected.");
		}
		if (s_TimeLeft < 0)
		{
			Jackpot_BeginDraw();
		}
	}
	char total[40], mine[40];
	Casino_CoinsText(s_TotalCoins, total, sizeof(total));
	bool idle = Casino_IsIdleServer();
	int left = s_TimeLeft < 0 ? 0 : s_TimeLeft;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Casino_IsHuman(i) || !Casino_NotInScore(i))
		{
			continue;
		}
		int deposit = Jackpot_DepositOf(i);
		if (deposit <= 0)
		{
			continue;
		}
		if (!s_Selecting)
		{
			Casino_CoinsText(deposit, mine, sizeof(mine));
			if (idle)
			{
				// The strange display has the left edge there (docs/game/HUD.md).
				SetHudTextParams(-1.0, TITAN_HUD_TOP_Y, 1.1, 255, 255, 255, 255);
				ShowSyncHudText(i, s_hHud, "Time left: %i %s   Players: %i\nJackpot: %s\nChance: %.2f%% (%s)", left,
					left == 1 ? "second" : "seconds", s_Players, total, Jackpot_Chance(deposit), mine);
				continue;
			}
			SetHudTextParams(0.02, -1.0, 1.1, 255, 255, 255, 255);
			ShowSyncHudText(i, s_hHud, "Time left: %i %s\nJackpot: %s\nPlayers: %i\nChance: %.2f%% (%s)", left,
				left == 1 ? "second" : "seconds", total, s_Players, Jackpot_Chance(deposit), mine);
		}
	}
	return Plugin_Continue;
}

static void Jackpot_BeginDraw()
{
	s_Selecting = true;
	Casino_ClearTimer(s_hCountdown);
	// The row of names on screen: every entrant still here, who also watches it.
	Slide_Stop();
	char steamId[32];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Casino_IsHuman(i) && Jackpot_DepositOf(i) > 0 && TitanAPI_GetSteamId64(i, steamId, sizeof(steamId)))
		{
			Slide_AddEntrant(i, steamId, true);
			Casino_SoundTo(i, SND_JACKPOT_SHUFFLE);
			Casino_SoundTo(i, SND_JACKPOT_SHUFFLE);
		}
	}
	Slide_Start(s_hHud);
	Jackpot_EmitDraw();
}

static void Jackpot_EmitDraw()
{
	if (s_RoundId[0] == '\0')
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("roundId", s_RoundId);
	bool sent = g_bApi && TitanAPI_Emit(0, TITAN_EV_CASINO_JACKPOT_DRAW, payload, TITAN_EV_CASINO_JACKPOT_DRAW_FLAGS);
	delete payload;
	if (sent)
	{
		s_DrawTries++;
		return;
	}
	// Not sent (offline): no result comes, so ask again until the server is back (#3921).
	CreateTimer(5.0, Timer_JackpotRetryDraw, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_JackpotRetryDraw(Handle timer)
{
	if (s_Selecting && !s_HasWinner)
	{
		Jackpot_EmitDraw();
	}
	return Plugin_Stop;
}

void Jackpot_OnDrawResult(TitanEventStatus status, const char[] code, JSONObject result)
{
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		if (result == null)
		{
			return;
		}
		char roundId[48];
		result.GetString("roundId", roundId, sizeof(roundId));
		if (!StrEqual(roundId, s_RoundId) || s_HasWinner)
		{
			return;
		}
		char winnerSteamId[32];
		result.GetString("winnerSteamId", winnerSteamId, sizeof(winnerSteamId));
		result.GetString("winnerName", s_WinnerName, sizeof(s_WinnerName));
		int winner = Casino_ClientOf(winnerSteamId);
		if (winner > 0)
		{
			GetClientName(winner, s_WinnerName, sizeof(s_WinnerName));
		}
		Slide_CleanName(s_WinnerName);
		s_WinnerUserId = winner > 0 ? GetClientUserId(winner) : 0;
		s_TotalCoins = result.GetInt("totalCoins");
		s_WinnerChanceBp = result.GetInt("chanceBp");
		Slide_Land(winnerSteamId, s_WinnerName);
		return;
	}
	if (status == TitanEvent_Rejected && (StrEqual(code, "ROUND_CLOSED") || StrEqual(code, "ROUND_NOT_FOUND") || StrEqual(code, "NOT_ENOUGH_ENTRANTS")))
	{
		Casino_ChatAll("The jackpot could not be drawn. Deposits of the open round are refunded at map end.");
		Jackpot_Reset(false);
		return;
	}
	if (s_DrawTries < JACKPOT_MAX_DRAW_TRIES)
	{
		CreateTimer(5.0, Timer_JackpotRetryDraw, _, TIMER_FLAG_NO_MAPCHANGE);
	}
	else
	{
		Casino_ChatAll("The jackpot draw is delayed. Deposits of the open round are refunded at map end if it cannot be drawn.");
	}
}

/** The row stopped on the winner (jackpot_slide.sp): tell everyone. */
void Jackpot_OnSlideLanded()
{
	if (s_HasWinner || !s_Selecting)
	{
		return;
	}
	s_HasWinner = true;
	char total[40];
	Casino_CoinsText(s_TotalCoins, total, sizeof(total));
	// The styled name when the winner is here (#747); the API name otherwise. The slide row keeps the plain name.
	int winner = GetClientOfUserId(s_WinnerUserId);
	char name[TITAN_CHAT_NAME_BYTES];
	FormatEx(name, sizeof(name), "%s%s", CASINO_GREEN, s_WinnerName);
	if (winner > 0 && Casino_IsHuman(winner))
	{
		Casino_Name(winner, name, sizeof(name));
	}
	Casino_ChatAll("JACKPOT! %s %shas won the jackpot of %s%s %swith a %.2f%% chance of winning! Jackpot resets in 5 seconds..", name, CASINO_WHITE, CASINO_BLUE, total, CASINO_WHITE, float(s_WinnerChanceBp) / 100.0);
	if (winner > 0)
	{
		Casino_SoundFrom(winner, CASINO_SND_CHEER);
	}
	CreateTimer(JACKPOT_RESET_SECONDS, Timer_JackpotReset, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_JackpotReset(Handle timer)
{
	if (s_HasWinner)
	{
		Jackpot_Reset(true);
	}
	return Plugin_Stop;
}

/** Adopt this server's open round (plugin reload, ROUND_MISMATCH). */
void Jackpot_Resync()
{
	if (!g_bApi)
	{
		return;
	}
	s_ResyncAt = GetEngineTime();
	TitanAPI_Get("/casino/jackpot/current", null, Jackpot_OnCurrent);
}

public void Jackpot_OnCurrent(int httpStatus, JSON body, const char[] error, any data)
{
	// ~310 ms from HK; nobody waits on it (commands answer from the round kept in memory).
	TitanPerf_Log("jackpot", "bg", s_ResyncAt);
	if (httpStatus != 200 || body == null || s_Selecting)
	{
		return;
	}
	JSONObject root = view_as<JSONObject>(body);
	if (!root.HasKey("round") || root.IsNull("round"))
	{
		return;
	}
	JSONObject round = view_as<JSONObject>(root.Get("round"));
	char roundId[48];
	round.GetString("roundId", roundId, sizeof(roundId));
	// A round without Lucky Coins is one of credits from before #1770: the server refunds it.
	int total = round.HasKey("totalCoins") ? round.GetInt("totalCoins") : 0;
	if (total <= 0 || JackpotRefund_IsRefunding(roundId))
	{
		delete round;
		return;
	}
	strcopy(s_RoundId, sizeof(s_RoundId), roundId);
	s_TotalCoins = total;
	s_Deposits.Clear();
	JSONArray entries = view_as<JSONArray>(round.Get("entries"));
	char steamId[32];
	for (int i = 0; i < entries.Length; i++)
	{
		JSONObject entry = view_as<JSONObject>(entries.Get(i));
		entry.GetString("steamId", steamId, sizeof(steamId));
		s_Deposits.SetValue(steamId, entry.GetInt("coins"));
		delete entry;
	}
	s_Players = entries.Length;
	delete entries;
	delete round;
	if (s_Players >= 2 && s_hCountdown == null)
	{
		Jackpot_StartCountdown();
	}
	JackpotRefund_OnEntrants(s_Players);
}

#if defined JACKPOT_SLIDE_TEST
/** Test builds only (jackpot_slide.sp): an open round of `players` that is being drawn. */
void Jackpot_TestDraw(int players)
{
	Jackpot_Reset(false);
	strcopy(s_RoundId, sizeof(s_RoundId), "slidetest");
	s_Selecting = true;
	s_TotalCoins = 1000;
	s_Players = players;
}

/** Test builds only: the draw result, as Jackpot_OnDrawResult takes it from the API. */
void Jackpot_TestWinner(int userId, const char[] name)
{
	strcopy(s_WinnerName, sizeof(s_WinnerName), name);
	s_WinnerUserId = userId;
	s_WinnerChanceBp = 10000 / (s_Players > 0 ? s_Players : 1);
}
#endif
