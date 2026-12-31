// titan-casino: towers (legacy titan/casino/tower.sp, 1 475 lines of unrolled
// per-row switch statements, here table-driven). This file holds the run
// state and the requests and results; towers_panel.sp draws it.
//
// `!towers` → difficulty menu → `casino.towers.start` (15 Lucky Coins, #1770; the
// rows cleared pay credits). The server owns the ladder: each staircase pick is a
// `casino.towers.step` whose result says whether it was safe and which columns
// held bombs; the full layout is revealed when the run ends. "Claim" is
// `casino.towers.cashout`. The panel is redrawn every second (legacy
// Timer_TowerHUD) while no request is in flight. Keys 4/5/6 are the staircases
// (1-3 stay free for the weapons: the panel is open while you fight), 7 claims
// or leaves, and 0 only closes the panel: `!towers` opens it again (#1915).

#define TOWERS_MAX_ROWS     10
#define TOWERS_LUCKY_COINS  15

enum struct TowerRun
{
	char runId[32];
	bool playing;
	bool pending;
	bool hidden;               // closed with 0: the run goes on, !towers shows it again
	int difficulty;            // 1 easy, 2 medium, 3 hard
	int totalRows;
	int columns;
	int cleared;
	int payouts[TOWERS_MAX_ROWS];    // credits (cents) for claiming after row r + 1
	int bombMask[TOWERS_MAX_ROWS];   // revealed bombs per row (bit c-1 = column c)
}

TowerRun g_TowerRun[MAXPLAYERS + 1];
static float s_SentAt[MAXPLAYERS + 1];   // GetEngineTime() of the press whose result is pending (perf log)

static const char s_Difficulty[][] = { "", "easy", "medium", "hard" };
static const char s_DifficultyUpper[][] = { "", "EASY", "MEDIUM", "HARD" };
static const char s_DifficultyTitle[][] = { "", "Easy", "Medium", "Hard" };

void Towers_Init()
{
	RegConsoleCmd("sm_tow", Command_Towers, "Play towers (15 Lucky Coins)");
	RegConsoleCmd("sm_tower", Command_Towers, "Play towers (15 Lucky Coins)");
	RegConsoleCmd("sm_towers", Command_Towers, "Play towers (15 Lucky Coins)");
	Towers_ResetAll();
}

void Towers_ResetAll()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		Towers_ResetClient(i);
	}
}

void Towers_ResetClient(int client)
{
	g_TowerRun[client].runId[0] = '\0';
	g_TowerRun[client].playing = false;
	g_TowerRun[client].pending = false;
	g_TowerRun[client].hidden = false;
	g_TowerRun[client].difficulty = 0;
	g_TowerRun[client].totalRows = 0;
	g_TowerRun[client].columns = 0;
	g_TowerRun[client].cleared = 0;
	for (int r = 0; r < TOWERS_MAX_ROWS; r++)
	{
		g_TowerRun[client].payouts[r] = 0;
		g_TowerRun[client].bombMask[r] = 0;
	}
}

/** What claiming now pays in credits (cents): nothing before the first row. */
int Towers_CurrentPayout(int client)
{
	int cleared = g_TowerRun[client].cleared;
	if (cleared <= 0)
	{
		return 0;
	}
	return g_TowerRun[client].payouts[cleared > TOWERS_MAX_ROWS ? TOWERS_MAX_ROWS - 1 : cleared - 1];
}

public Action Command_Towers(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	Towers_Command(client);
	return Plugin_Handled;
}

void Towers_Command(int client)
{
	if (!Casino_IsHuman(client))
	{
		return;
	}
	// Every answer here is local (snapshot + run state); the difficulty menu opens at once.
	float startedAt = GetEngineTime();
	int left = Casino_MapTimeLeft();
	if (g_TowerRun[client].playing)
	{
		g_TowerRun[client].hidden = false;
		Towers_ShowPanel(client);
	}
	else if (left <= 5 && left > 0)
	{
		Casino_Reply(client, "Towers is no longer available. Please wait for the next map.");
	}
	else if (g_TowerRun[client].pending)
	{
		Casino_Reply(client, "Your towers game is being processed…");
	}
	else if (Casino_LuckyCoins(client) < TOWERS_LUCKY_COINS)
	{
		Casino_Reply(client, "You need %d Lucky Coins for each attempt at towers.", TOWERS_LUCKY_COINS);
	}
	else if (Casino_RequireOnline(client))
	{
		Towers_ShowDifficulty(client);
	}
	TitanPerf_Log("towers", "cache", startedAt);
}

static void Towers_ShowDifficulty(int client)
{
	Menu menu = new Menu(Towers_DifficultyHandler);
	Titan_MenuTitle(menu, "Towers -> Select Difficulty\nA game costs %d Lucky Coins\nRows, share of bombs, prize at the top\n \n" ... TITAN_WINNINGS_NOTE, TOWERS_LUCKY_COINS);
	menu.AddItem("1", "Easy: 8 rows, 1/3 bombs, $4.60");
	menu.AddItem("2", "Medium: 6 rows, 1/2 bombs, $12");
	menu.AddItem("3", "Hard: 5 rows, 2/3 bombs, $45");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Towers_DifficultyHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack && Casino_IsHuman(client))
	{
		Menu_ShowHub(client);
	}
	else if (action == MenuAction_Select)
	{
		char info[4];
		menu.GetItem(param, info, sizeof(info));
		int difficulty = StringToInt(info);
		if (difficulty < 1 || difficulty > 3)
		{
			return 0;
		}
		if (g_TowerRun[client].pending)
		{
			// A second difficulty menu picked while the first start is in flight.
			Casino_Reply(client, "Your towers game is being processed…");
			return 0;
		}
		JSONObject payload = new JSONObject();
		payload.SetString("difficulty", s_Difficulty[difficulty]);
		char eventId[80];
		if (Casino_Emit(client, TITAN_EV_CASINO_TOWERS_START, payload, TITAN_EV_CASINO_TOWERS_START_FLAGS, eventId, sizeof(eventId)))
		{
			g_TowerRun[client].pending = true;
			s_SentAt[client] = GetEngineTime();
			// Instant feedback; the server takes the Lucky Coins and builds the tower.
			Casino_Reply(client, "Starting your towers game…");
		}
		delete payload;
	}
	return 0;
}

static int Towers_DifficultyIndex(const char[] name)
{
	for (int i = 1; i <= 3; i++)
	{
		if (StrEqual(name, s_Difficulty[i]))
		{
			return i;
		}
	}
	return 1;
}

/**
 * casino.towers.step (column 1..3) or casino.towers.cashout (column 0) for the
 * current run. On send the panel is redrawn at once with its keys disabled, so
 * the press shows before the server's answer.
 */
void Towers_Emit(int client, const char[] type, TitanEmitFlags flags, int column)
{
	float startedAt = GetEngineTime();
	JSONObject payload = new JSONObject();
	payload.SetString("runId", g_TowerRun[client].runId);
	if (column > 0)
	{
		payload.SetInt("column", column);
	}
	char eventId[80];
	if (Casino_Emit(client, type, payload, flags, eventId, sizeof(eventId)))
	{
		g_TowerRun[client].pending = true;
		s_SentAt[client] = startedAt;
		Towers_ShowPanel(client);
		TitanPerf_Log("towers-step", "cache", startedAt);
	}
	delete payload;
}

/* --------------------------------- results --------------------------------- */

void Towers_OnStartResult(int client, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (client == 0)
	{
		return;
	}
	if (g_TowerRun[client].pending)
	{
		TitanPerf_Log("towers", "api", s_SentAt[client]);
	}
	g_TowerRun[client].pending = false;
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (StrEqual(code, "NOT_ENOUGH_LUCKY_COINS"))
		{
			Casino_Reply(client, "You need %d Lucky Coins for each attempt at towers.", TOWERS_LUCKY_COINS);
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
	char runId[32], difficulty[16];
	result.GetString("runId", runId, sizeof(runId));
	if (StrEqual(runId, g_TowerRun[client].runId))
	{
		return;
	}
	result.GetString("difficulty", difficulty, sizeof(difficulty));
	Towers_ResetClient(client);
	strcopy(g_TowerRun[client].runId, sizeof(TowerRun::runId), runId);
	g_TowerRun[client].playing = true;
	g_TowerRun[client].difficulty = Towers_DifficultyIndex(difficulty);
	g_TowerRun[client].totalRows = result.GetInt("totalRows");
	g_TowerRun[client].columns = result.GetInt("columns");
	JSONArray payouts = view_as<JSONArray>(result.Get("payouts"));
	for (int r = 0; r < payouts.Length && r < TOWERS_MAX_ROWS; r++)
	{
		g_TowerRun[client].payouts[r] = payouts.GetInt(r);
	}
	delete payouts;
	int refunded = result.GetInt("replacedRefundCoins");
	if (refunded > 0)
	{
		char coins[40];
		Casino_CoinsText(refunded, coins, sizeof(coins));
		Casino_Reply(client, "Your previous towers game was cancelled and you got %s back.", coins);
	}
	Casino_Chat(client, "%sYou have %s%d%s Lucky Coins remaining.", CASINO_GREY, CASINO_LIGHTYELLOW, result.GetInt("luckyCoins"), CASINO_GREY);
	Casino_Chat(client, "You are playing on %s%s%s.", CASINO_BLUE, s_DifficultyTitle[g_TowerRun[client].difficulty], CASINO_WHITE);
	Towers_ShowPanel(client);
}

/**
 * Common head of the step and cashout results: false when there is nothing
 * to apply (refused, with the player told why and an ended run dropped; no
 * body; or the answer of another run).
 */
static bool Towers_ResultApplies(int client, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (g_TowerRun[client].pending)
	{
		TitanPerf_Log("towers-step", "api", s_SentAt[client]);
	}
	g_TowerRun[client].pending = false;
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (StrEqual(code, "RUN_NOT_ACTIVE") || StrEqual(code, "RUN_NOT_FOUND"))
		{
			Casino_Reply(client, "This towers game has already ended.");
			Towers_ResetClient(client);
			return false;
		}
		Casino_ReplyFailure(client, status, code);
		return false;
	}
	if (result == null)
	{
		return false;
	}
	char runId[32];
	result.GetString("runId", runId, sizeof(runId));
	return StrEqual(runId, g_TowerRun[client].runId);
}

/** Bomb columns (1-based) as a bit mask (bit c-1 = column c). */
static int Towers_BombMask(JSONArray bombs)
{
	int mask = 0;
	for (int b = 0; b < bombs.Length; b++)
	{
		mask |= 1 << (bombs.GetInt(b) - 1);
	}
	return mask;
}

/** Store the revealed layout (array of { bombs: [columns] }). */
static void Towers_ApplyLayout(int client, JSONObject result)
{
	if (result.IsNull("layout"))
	{
		return;
	}
	JSONArray layout = view_as<JSONArray>(result.Get("layout"));
	for (int r = 0; r < layout.Length && r < TOWERS_MAX_ROWS; r++)
	{
		JSONObject row = view_as<JSONObject>(layout.Get(r));
		JSONArray bombs = view_as<JSONArray>(row.Get("bombs"));
		g_TowerRun[client].bombMask[r] = Towers_BombMask(bombs);
		delete bombs;
		delete row;
	}
	delete layout;
}

static void Towers_AnnounceWin(int client, int payoutCents, int level)
{
	char name[TITAN_CHAT_NAME_BYTES], money[24];
	Casino_Name(client, name, sizeof(name));
	Casino_Money(payoutCents, money, sizeof(money));
	Casino_ChatAll("%s has successfully mined %s$%s%s from a %sLevel %d tower%s in %s mode.", name, CASINO_BLUE, money, CASINO_WHITE, CASINO_GREEN, level, CASINO_WHITE, s_DifficultyUpper[g_TowerRun[client].difficulty]);
}

void Towers_OnStepResult(int client, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (client == 0 || !Towers_ResultApplies(client, status, code, result))
	{
		return;
	}
	int row = g_TowerRun[client].cleared;
	if (row < TOWERS_MAX_ROWS)
	{
		JSONArray bombs = view_as<JSONArray>(result.Get("rowBombs"));
		int mask = Towers_BombMask(bombs);
		delete bombs;
		g_TowerRun[client].bombMask[row] = mask;
	}
	g_TowerRun[client].cleared = result.GetInt("cleared");
	char state[16];
	result.GetString("status", state, sizeof(state));
	Towers_ApplyLayout(client, result);
	if (StrEqual(state, "lost"))
	{
		char name[TITAN_CHAT_NAME_BYTES], money[24];
		Casino_Name(client, name, sizeof(name));
		Casino_Money(Towers_CurrentPayout(client), money, sizeof(money));
		Casino_ChatAll("%s fell off from a %sLevel %d tower%s after mining %s$%s%s in %s mode.", name, CASINO_GREEN, g_TowerRun[client].cleared + 1, CASINO_WHITE, CASINO_BLUE, money, CASINO_WHITE, s_DifficultyUpper[g_TowerRun[client].difficulty]);
		Casino_SoundFrom(client, CASINO_SND_BOO);
		Towers_ShowGameOver(client);
		Towers_ResetClient(client);
	}
	else if (StrEqual(state, "cashedOut"))
	{
		int payout = result.GetInt("payoutCents");
		Towers_ShowSuccess(client, payout);
		Towers_AnnounceWin(client, payout, g_TowerRun[client].cleared);
		Towers_ResetClient(client);
	}
	else
	{
		Towers_RefreshPanel(client);
	}
}

void Towers_OnCashoutResult(int client, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (client == 0 || !Towers_ResultApplies(client, status, code, result))
	{
		return;
	}
	int payout = result.GetInt("payoutCents");
	int cleared = result.GetInt("cleared");
	if (cleared > 0)
	{
		Towers_ShowSuccess(client, payout);
		Towers_AnnounceWin(client, payout, cleared);
	}
	else
	{
		char coins[40];
		Casino_CoinsText(result.GetInt("refundedCoins"), coins, sizeof(coins));
		Casino_Reply(client, "You left the tower before the first row and got %s back.", coins);
	}
	Towers_ResetClient(client);
}
