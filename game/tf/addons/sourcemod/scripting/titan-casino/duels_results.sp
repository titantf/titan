// titan-casino duels: settling. The server's cancel result (withdraw,
// expired, cancelled) and accept result (coin flip or rps compare, payout)
// are announced to everyone and close the duel on both sides.

/** Both participants of a duel by its id (0 when not in game). */
static void Duels_Participants(JSONObject result, int &challenger, int &opponent)
{
	char steamId[32];
	result.GetString("challengerSteamId", steamId, sizeof(steamId));
	challenger = Casino_ClientOf(steamId);
	result.GetString("opponentSteamId", steamId, sizeof(steamId));
	opponent = Casino_ClientOf(steamId);
}

static void Duels_Finish(int challenger, int opponent, const char[] duelId)
{
	if (Duels_Holds(challenger, duelId))
	{
		Duels_ClearState(challenger);
	}
	if (Duels_Holds(opponent, duelId))
	{
		Duels_ClearState(opponent);
	}
}

void Duels_OnCancelResult(int actor, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (actor > 0)
		{
			g_Duel[actor].pending = false;
			if (StrEqual(code, "DUEL_CLOSED") || StrEqual(code, "DUEL_NOT_FOUND"))
			{
				if (g_Duel[actor].role == Role_Challenger && GetClientOfUserId(g_Duel[actor].peerUserId) == 0)
				{
					Casino_Reply(actor, "The opponent is no longer valid."); // left with the answer on its way (#6500)
				}
				Duels_ClearState(actor);
			}
		}
		return;
	}
	if (result == null)
	{
		return;
	}
	char duelId[32], reason[16], game[16];
	result.GetString("duelId", duelId, sizeof(duelId));
	result.GetString("reason", reason, sizeof(reason));
	result.GetString("game", game, sizeof(game));
	int challenger, opponent;
	Duels_Participants(result, challenger, opponent);
	if (!Duels_Holds(challenger, duelId) && !Duels_Holds(opponent, duelId))
	{
		return;
	}
	char cName[TITAN_CHAT_NAME_BYTES], oName[TITAN_CHAT_NAME_BYTES], gameName[48];
	Casino_Name(challenger, cName, sizeof(cName));
	Casino_Name(opponent, oName, sizeof(oName));
	bool coin = Duels_GameOf(game) == Duel_Coinflip;
	Duels_GameName(Duels_GameOf(game), gameName, sizeof(gameName));
	if (StrEqual(reason, "withdraw"))
	{
		Casino_ChatAll("%s was not up for the %s and has run away from %s in fear!", oName, gameName, cName);
	}
	else if (StrEqual(reason, "expired"))
	{
		Casino_ChatAll("%s did not respond to %s's %s challenge invitation", oName, cName, gameName);
		Casino_Reply(challenger, "They did not respond to your %s battle invitation.", coin ? "coinflip" : "rps");
		if (challenger > 0)
		{
			Casino_Reply(opponent, "You did not respond to %s's %s battle invitation.", cName, coin ? "coinflip" : "rps");
		}
	}
	else if (StrEqual(reason, "cancelled")) // one of them started another battle (#6501)
	{
		if (actor == challenger)
		{
			Casino_Reply(opponent, "%s cancelled the %s battle.", cName, coin ? "coinflip" : "rps");
		}
		else
		{
			Casino_Reply(challenger, "%s cancelled the %s battle.%s", oName, coin ? "coinflip" : "rps",
				g_Duel[challenger].stakeCoins > 0 ? " You have your Lucky Coins back." : "");
		}
	}
	Casino_SoundTo(challenger, SND_DUEL_REJECTED);
	Casino_SoundTo(opponent, SND_DUEL_REJECTED);
	Duels_Finish(challenger, opponent, duelId);
}

void Duels_OnAcceptResult(int actor, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (actor > 0 && g_Duel[actor].pending)
	{
		TitanPerf_Log("duel-accept", "api", g_DuelAcceptAt[actor]);
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (actor > 0)
		{
			g_Duel[actor].pending = false;
			g_Duel[actor].accepting = false;
			if (StrEqual(code, "DUEL_CLOSED") || StrEqual(code, "DUEL_EXPIRED") || StrEqual(code, "DUEL_NOT_FOUND"))
			{
				Casino_Reply(actor, "The opponent is no longer valid.");
				Duels_ClearState(actor);
			}
			else
			{
				Casino_ReplyFailure(actor, status, code);
				Duels_OnAnswerRefused(actor);
			}
		}
		return;
	}
	if (result == null)
	{
		return;
	}
	char duelId[32], game[16], outcome[16], cChoice[16], oChoice[16];
	result.GetString("duelId", duelId, sizeof(duelId));
	result.GetString("game", game, sizeof(game));
	result.GetString("outcome", outcome, sizeof(outcome));
	result.GetString("challengerChoice", cChoice, sizeof(cChoice));
	result.GetString("opponentChoice", oChoice, sizeof(oChoice));
	int challenger, opponent;
	Duels_Participants(result, challenger, opponent);
	if (!Duels_Holds(challenger, duelId) && !Duels_Holds(opponent, duelId))
	{
		return;
	}
	int stake = result.GetInt("stakeCoins");
	char amount[40], cName[TITAN_CHAT_NAME_BYTES], oName[TITAN_CHAT_NAME_BYTES];
	Casino_CoinsText(stake * 2, amount, sizeof(amount));
	Casino_Name(challenger, cName, sizeof(cName));
	Casino_Name(opponent, oName, sizeof(oName));
	char cUpper[16], oUpper[16];
	strcopy(cUpper, sizeof(cUpper), cChoice);
	strcopy(oUpper, sizeof(oUpper), oChoice);
	Titan_StringToUpper(cUpper);
	Titan_StringToUpper(oUpper);

	bool coin = StrEqual(game, "coinflip");
	bool draw = StrEqual(outcome, "draw");
	if (coin)
	{
		char flip[16];
		result.GetString("flip", flip, sizeof(flip));
		Casino_ChatAll("The coin has flipped!");
		Duels_CoinSound(opponent);
		Duels_CoinSound(challenger);
		Casino_ChatAll("And it landed on %s%s", CASINO_LIGHTYELLOW, StrEqual(flip, "heads") ? "Heads" : "Tails");
	}
	Casino_ChatAll("%s chose %s%s%s and %s chose %s%s%s!", oName, CASINO_BLUE, oUpper, CASINO_WHITE, cName, CASINO_GREEN, cUpper, CASINO_WHITE);
	if (!coin && draw)
	{
		Casino_ChatAll("%sIt's a draw!", CASINO_GREY);
	}
	if (!draw)
	{
		bool challengerWon = StrEqual(outcome, "challenger");
		int winner = challengerWon ? challenger : opponent;
		int loser = challengerWon ? opponent : challenger;
		if (stake > 0)
		{
			Casino_ItemMessageAll("%s has won: %s%s", challengerWon ? cName : oName, CASINO_MYTHIC, amount);
			// The two players get a line of their own, which they also see with item messages off.
			char lost[40];
			Casino_CoinsText(stake, lost, sizeof(lost));
			Casino_Reply(winner, "You won the %s: %s%s", coin ? "coinflip" : "battle", CASINO_MYTHIC, amount);
			Casino_Reply(loser, "You lost the %s: %s%s", coin ? "coinflip" : "battle", CASINO_MYTHIC, lost);
		}
		else
		{
			Casino_ItemMessageAll("%s has won the battle!", challengerWon ? cName : oName);
			Casino_Reply(winner, "You won the %s!", coin ? "coinflip" : "battle");
			Casino_Reply(loser, "You lost the %s.", coin ? "coinflip" : "battle");
		}
		Casino_SoundFrom(winner, CASINO_SND_CHEER);
		Casino_SoundFrom(loser, CASINO_SND_BOO);
	}
	Duels_Finish(challenger, opponent, duelId);
}
