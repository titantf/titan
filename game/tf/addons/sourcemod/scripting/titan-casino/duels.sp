// titan-casino: coinflip and betrayal rock-paper-scissors duels
// (legacy titan/casino/coinflip.sp + rps.sp). This file holds the duel state,
// the choice tables and the helpers every duel step shares.
//
// Flow (both games): `!coinbet` / `!rpsbet <coins>` → pick an opponent who
// has as many → pick a side (rps: then the bluff "tell your opponent what you
// chose") → `casino.duel.create` escrows the challenger's stake → the opponent
// gets a 30 s menu: run away (`casino.duel.cancel` withdraw) or answer
// (`casino.duel.accept`: the server escrows, flips / compares and pays).
// The challenger's 30 s timer cancels an unanswered challenge ("expired").
// Both sides put in the same Lucky Coins and the winner gets all (#1770); 0 is a free game.
// Practice modes (flip for fun, rps vs AI) are local and move nothing.
//
// Steps: duels_entry.sp (game menus, practice), duels_challenge.sp (the
// challenger's setup and casino.duel.create), duels_opponent.sp (the challenge
// reaching the opponent, accept, expiry), duels_results.sp (cancel and accept
// results).

enum DuelGame
{
	Duel_Coinflip = 0,
	Duel_Rps
};

enum DuelRole
{
	Role_None = 0,
	Role_Challenger,
	Role_Opponent
};

#define DUEL_EXPIRE_SECONDS 30.0
#define DUEL_MAX_COINS      100000
#define DUEL_SETTLE_SECONDS 10.0 // the one who answered left: wait this long for the result

enum struct DuelSetup
{
	DuelGame game;
	int betCoins;
	int targetUserId;
	int choice;        // coinflip: 1 heads / 2 tails; rps: 1 rock / 2 paper / 3 scissors
	bool pending;      // create emitted, waiting for the server
}

enum struct DuelState
{
	char duelId[32];
	DuelGame game;
	DuelRole role;
	int peerUserId;
	int stakeCoins;
	bool pending;      // accept / cancel emitted
	bool accepting;    // it is the accept: its result settles the duel
	Handle expireTimer;
}

DuelSetup g_DuelSetup[MAXPLAYERS + 1];
DuelState g_Duel[MAXPLAYERS + 1];

// Choice tables, index = DuelSetup.choice (0 unused).
char g_sCoinSides[3][] = { "", "heads", "tails" };
char g_sCoinSideNames[3][] = { "", "Heads", "Tails" };
char g_sRpsKeys[4][] = { "", "rock", "paper", "scissors" };
char g_sRpsNames[4][] = { "", "Rock", "Paper", "Scissors" };
char g_sRpsUpper[4][] = { "", "ROCK", "PAPER", "SCISSORS" };

void Duels_Init()
{
	static const char coin[][] = { "sm_coin", "sm_coins", "sm_random", "sm_toss", "sm_flip", "sm_flips", "sm_flipc", "sm_flipcoin", "sm_coinf", "sm_coinflip" };
	for (int i = 0; i < sizeof(coin); i++)
	{
		RegConsoleCmd(coin[i], Command_Coinflip, "Coinflip: flip for fun or start a duel: sm_coinflip [coins]");
	}
	static const char rps[][] = { "sm_rps", "sm_rock", "sm_stone", "sm_paper", "sm_scissor", "sm_scissors" };
	for (int i = 0; i < sizeof(rps); i++)
	{
		RegConsoleCmd(rps[i], Command_Rps, "Betrayal rock, paper, scissors: sm_rps [coins]");
	}
	RegConsoleCmd("sm_coinbet", Command_CoinBet, "Start a coinflip duel for Lucky Coins: !coinbet [coins]");
	RegConsoleCmd("sm_rpsbet", Command_RpsBet, "Start an rps duel for Lucky Coins: !rpsbet [coins]");
	Duels_ResetAll();
}

void Duels_ResetAll()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		Duels_ClearSetup(i);
		Duels_ClearState(i);
	}
}

void Duels_ClearSetup(int client)
{
	g_DuelSetup[client].game = Duel_Coinflip;
	g_DuelSetup[client].betCoins = 0;
	g_DuelSetup[client].targetUserId = 0;
	g_DuelSetup[client].choice = 0;
	g_DuelSetup[client].pending = false;
}

void Duels_ClearState(int client)
{
	g_Duel[client].duelId[0] = '\0';
	g_Duel[client].role = Role_None;
	g_Duel[client].peerUserId = 0;
	g_Duel[client].stakeCoins = 0;
	g_Duel[client].pending = false;
	g_Duel[client].accepting = false;
	Casino_ClearTimer(g_Duel[client].expireTimer);
}

/** Setting up a challenge or taking part in an open duel. */
bool Duels_InDuel(int client)
{
	return g_Duel[client].role != Role_None || g_DuelSetup[client].pending;
}

/** `client` (0 when not in game) is a participant of the duel `duelId`. */
bool Duels_Holds(int client, const char[] duelId)
{
	return client > 0 && StrEqual(g_Duel[client].duelId, duelId);
}

/** What a duel is for: "25 Lucky Coins", or "fun" without a stake. */
void Duels_StakeText(int coins, char[] out, int maxlen)
{
	if (coins <= 0)
	{
		strcopy(out, maxlen, "fun");
		return;
	}
	Casino_CoinsText(coins, out, maxlen);
}

/** The DuelGame of a wire `game` value ("coinflip" or "rps"). */
DuelGame Duels_GameOf(const char[] game)
{
	return StrEqual(game, "coinflip") ? Duel_Coinflip : Duel_Rps;
}

void Duels_GameName(DuelGame game, char[] out, int maxlen)
{
	strcopy(out, maxlen, game == Duel_Coinflip ? "COINFLIP BATTLE" : "BETRAYAL ROCK, PAPER, SCISSORS BATTLE");
}

/** Index (1 rock, 2 paper, 3 scissors) of a wire rps choice, 0 when empty or unknown. */
int Duels_RpsIndex(const char[] key)
{
	for (int i = 1; i < sizeof(g_sRpsKeys); i++)
	{
		if (key[0] != '\0' && StrEqual(key, g_sRpsKeys[i]))
		{
			return i;
		}
	}
	return 0;
}

/**
 * One menu item per choice of `game` (Heads / Tails, or Rock / Paper /
 * Scissors). The item info is the choice index, or the wire key when `keyInfo`.
 */
void Duels_AddChoiceItems(Menu menu, DuelGame game, bool keyInfo = false)
{
	bool coin = game == Duel_Coinflip;
	int count = coin ? sizeof(g_sCoinSides) : sizeof(g_sRpsKeys);
	char info[16];
	for (int i = 1; i < count; i++)
	{
		if (keyInfo)
		{
			strcopy(info, sizeof(info), coin ? g_sCoinSides[i] : g_sRpsKeys[i]);
		}
		else
		{
			IntToString(i, info, sizeof(info));
		}
		menu.AddItem(info, coin ? g_sCoinSideNames[i] : g_sRpsNames[i]);
	}
}

void Duels_CoinSound(int client)
{
	for (int i = 0; i < 5; i++)
	{
		Casino_SoundTo(client, SND_COIN);
		Casino_SoundFrom(client, SND_COIN);
	}
}

void Duels_OnDisconnect(int client)
{
	// The server cancels the leaver's open duels on `session.end`; tell the peer.
	// With an answer on its way the result tells them (#6500): it settled the duel, or it was too late.
	int peer = GetClientOfUserId(g_Duel[client].peerUserId);
	if (Duels_Holds(peer, g_Duel[client].duelId))
	{
		if (g_Duel[client].accepting)
		{
			if (g_Duel[peer].expireTimer == null)
			{
				g_Duel[peer].expireTimer = CreateTimer(DUEL_SETTLE_SECONDS, Timer_DuelExpire, GetClientUserId(peer), TIMER_FLAG_NO_MAPCHANGE);
			}
		}
		else if (!g_Duel[peer].accepting)
		{
			Casino_Reply(peer, "The opponent is no longer valid.");
			Duels_ClearState(peer);
		}
	}
	Duels_ClearSetup(client);
	Duels_ClearState(client);
}

/** Cancel the client's open duel (challenger or opponent). */
void Duels_EmitCancel(int client, const char[] reason)
{
	if (g_Duel[client].duelId[0] == '\0')
	{
		Duels_ClearSetup(client);
		return;
	}
	if (!g_bApi)
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("duelId", g_Duel[client].duelId);
	payload.SetString("reason", reason);
	char eventId[80];
	// No deadline, and not fail-if-offline: the refund must reach the server even after an outage (#4595).
	if (TitanAPI_EmitEx(client, TITAN_EV_CASINO_DUEL_CANCEL, payload, TitanEmit_Immediate | TitanEmit_NoDeadline, eventId, sizeof(eventId)))
	{
		g_Duel[client].pending = true;
		TitanAPI_RequestFlush(); // the player waits for the refund: not with the next 5 s batch
	}
	delete payload;
}
