// titan-casino duels: the challenge reaching the opponent. The create result
// announces the duel and opens the opponent's 30 s panel. It opens by itself, so
// it uses the keys 7, 8 and 0: 1 to 6 are weapon keys (#3918). Answer opens the
// menu whose pick sends `casino.duel.accept`; the challenger's timer cancels an
// unanswered challenge as "expired".

#define DUEL_KEY_ANSWER 7
#define DUEL_KEY_RUN    8

/** What the challenger told this opponent: the side of the coin, or the claimed rps choice (0: nothing). */
static int s_Told[MAXPLAYERS + 1];
/** GetEngineTime() when the challenge to this opponent expires. */
static float s_AnswerUntil[MAXPLAYERS + 1];

void Duels_OnCreateResult(int challenger, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (challenger == 0)
	{
		return;
	}
	bool wasPending = g_DuelSetup[challenger].pending;
	if (wasPending)
	{
		TitanPerf_Log("duel-create", "api", g_DuelCreateAt[challenger]);
	}
	g_DuelSetup[challenger].pending = false;
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (StrEqual(code, "ALREADY_IN_DUEL"))
		{
			Casino_Reply(challenger, "You are already in an ongoing battle!");
		}
		else if (StrEqual(code, "OPPONENT_BUSY"))
		{
			Casino_Reply(challenger, "The target is in another battle session.");
		}
		else
		{
			Casino_ReplyFailure(challenger, status, code);
		}
		return;
	}
	if (result == null || (!wasPending && status == TitanEvent_Duplicate))
	{
		return;
	}
	char duelId[32], opponentSteamId[32], game[16], claimed[16];
	result.GetString("duelId", duelId, sizeof(duelId));
	result.GetString("opponentSteamId", opponentSteamId, sizeof(opponentSteamId));
	result.GetString("game", game, sizeof(game));
	bool coin = Duels_GameOf(game) == Duel_Coinflip;
	if (!coin && !result.IsNull("claimedChoice"))
	{
		result.GetString("claimedChoice", claimed, sizeof(claimed));
	}
	int stake = result.GetInt("stakeCoins");
	int opponent = Casino_ClientOf(opponentSteamId);

	strcopy(g_Duel[challenger].duelId, sizeof(DuelState::duelId), duelId);
	g_Duel[challenger].game = coin ? Duel_Coinflip : Duel_Rps;
	g_Duel[challenger].role = Role_Challenger;
	g_Duel[challenger].stakeCoins = stake;
	if (opponent == 0)
	{
		Casino_Reply(challenger, "The target has left the server and is no longer valid.");
		Duels_EmitCancel(challenger, "cancelled");
		return;
	}
	g_Duel[challenger].peerUserId = GetClientUserId(opponent);
	strcopy(g_Duel[opponent].duelId, sizeof(DuelState::duelId), duelId);
	g_Duel[opponent].game = g_Duel[challenger].game;
	g_Duel[opponent].role = Role_Opponent;
	g_Duel[opponent].peerUserId = GetClientUserId(challenger);
	g_Duel[opponent].stakeCoins = stake;

	char amount[40], cName[TITAN_CHAT_NAME_BYTES], oName[TITAN_CHAT_NAME_BYTES], gameName[48];
	Duels_StakeText(stake, amount, sizeof(amount));
	Casino_Name(challenger, cName, sizeof(cName));
	Casino_Name(opponent, oName, sizeof(oName));
	Duels_GameName(g_Duel[challenger].game, gameName, sizeof(gameName));
	Casino_ChatAll("%s has challenged %s to a %s for %s%s%s!", cName, oName, gameName, CASINO_GREEN2, amount, CASINO_WHITE);

	int choice = g_DuelSetup[challenger].choice;
	int bluff = Duels_RpsIndex(claimed);
	if (coin)
	{
		Casino_ChatAll("%s has chosen %s%s%s!", cName, CASINO_GREEN2, g_sCoinSideNames[choice], CASINO_WHITE);
	}
	else if (bluff > 0)
	{
		Casino_ChatAll("%s has claimed that he chose %s%s%s! Will he keep to his words?", cName, CASINO_GREEN2, g_sRpsUpper[bluff], CASINO_WHITE);
	}
	if (stake > 0)
	{
		Casino_Chat(opponent, "%sThis battle costs you %s. The winner gets what you both put in. Good luck!", CASINO_LIGHTYELLOW, amount);
	}
	Casino_Chat(challenger, "%sThe challenge will expire in 30 seconds..", CASINO_GREY);
	Casino_Chat(opponent, "%sThe challenge will expire in 30 seconds..", CASINO_GREY);

	s_Told[opponent] = coin ? choice : bluff;
	s_AnswerUntil[opponent] = GetEngineTime() + DUEL_EXPIRE_SECONDS;
	Duels_ShowChallenge(opponent);
	Casino_SoundTo(challenger, SND_DUEL);
	Casino_SoundTo(opponent, SND_DUEL);
	Casino_ClearTimer(g_Duel[challenger].expireTimer);
	g_Duel[challenger].expireTimer = CreateTimer(DUEL_EXPIRE_SECONDS, Timer_DuelExpire, GetClientUserId(challenger), TIMER_FLAG_NO_MAPCHANGE);
	Duels_ClearSetup(challenger);
}

/** What the opponent reads above the keys: who, for how much and what the challenger told them. */
static void Duels_ChallengeText(int opponent, int challenger, char[] out, int maxlen)
{
	int told = s_Told[opponent];
	char amount[40];
	Duels_StakeText(g_Duel[opponent].stakeCoins, amount, sizeof(amount));
	if (g_Duel[opponent].game == Duel_Coinflip)
	{
		FormatEx(out, maxlen, "%N challenged you to a coinflip battle\nfor %s\n%N has chosen %s!", challenger, amount, challenger, g_sCoinSideNames[told]);
	}
	else if (told > 0)
	{
		FormatEx(out, maxlen, "%N challenged you to a RPS battle\nfor %s\n%N has claimed that he chose %s!\nBut did he?", challenger, amount, challenger, g_sRpsUpper[told]);
	}
	else
	{
		FormatEx(out, maxlen, "%N challenged you to a RPS battle\nfor %s\n%N did not tell you what he chose.", challenger, amount, challenger);
	}
}

/** The challenger of the open challenge to `client`, 0 when there is none left to answer. */
static int Duels_ChallengerOf(int client)
{
	return g_Duel[client].role == Role_Opponent && !g_Duel[client].pending ? GetClientOfUserId(g_Duel[client].peerUserId) : 0;
}

/** The panel that opens by itself: Answer or Run Away, on keys that are not weapon keys. */
static void Duels_ShowChallenge(int client)
{
	int challenger = Duels_ChallengerOf(client);
	int left = RoundToFloor(s_AnswerUntil[client] - GetEngineTime());
	if (challenger == 0 || left < 1)
	{
		return;
	}
	char text[256];
	Duels_ChallengeText(client, challenger, text, sizeof(text));
	Panel panel = new Panel();
	Titan_PanelTitle(panel, text);
	panel.DrawText(" ");
	panel.CurrentKey = DUEL_KEY_ANSWER;
	panel.DrawItem("Answer");
	panel.CurrentKey = DUEL_KEY_RUN;
	panel.DrawItem("Run Away (withdraw)");
	panel.DrawText(" ");
	panel.CurrentKey = TITAN_MENU_KEY_EXIT;
	panel.DrawItem("Close", ITEMDRAW_CONTROL);
	panel.Send(client, Duels_ChallengeHandler, left);
	delete panel;
}

public int Duels_ChallengeHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || (key != DUEL_KEY_ANSWER && key != DUEL_KEY_RUN))
	{
		return 0;
	}
	int challenger = Duels_ChallengerOf(client);
	if (challenger == 0)
	{
		Casino_Reply(client, "The opponent is no longer valid.");
	}
	else if (key == DUEL_KEY_RUN || !TitanArcade_CanPlay(client))
	{
		Duels_EmitCancel(client, "withdraw");
	}
	else
	{
		Duels_ShowAnswerMenu(client, challenger);
	}
	return 0;
}

static void Duels_ShowAnswerMenu(int opponent, int challenger)
{
	int left = RoundToFloor(s_AnswerUntil[opponent] - GetEngineTime());
	if (left < 1)
	{
		return;
	}
	char text[256];
	Duels_ChallengeText(opponent, challenger, text, sizeof(text));
	Menu menu = new Menu(Duels_OpponentHandler);
	Titan_MenuTitle(menu, "%s\n \n" ... TITAN_WINNINGS_NOTE, text);
	menu.AddItem("withdraw", "Run Away (withdraw)");
	if (g_Duel[opponent].game == Duel_Coinflip)
	{
		int other = s_Told[opponent] == 1 ? 2 : 1;
		menu.AddItem(g_sCoinSides[other], g_sCoinSideNames[other]);
	}
	else
	{
		Duels_AddChoiceItems(menu, Duel_Rps, true);
	}
	menu.ExitBackButton = false;
	menu.Display(opponent, left);
}

public int Duels_OpponentHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select)
	{
		return 0;
	}
	char info[16];
	menu.GetItem(param, info, sizeof(info));
	int challenger = Duels_ChallengerOf(client);
	if (challenger == 0)
	{
		Casino_Reply(client, "The opponent is no longer valid.");
		return 0;
	}
	if (StrEqual(info, "withdraw") || !TitanArcade_CanPlay(client))
	{
		Duels_EmitCancel(client, "withdraw");
		return 0;
	}
	char challengerSteamId[32];
	if (!TitanAPI_GetSteamId64(challenger, challengerSteamId, sizeof(challengerSteamId)) || !Casino_RequireOnline(client))
	{
		Duels_ShowChallenge(client);
		return 0;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("duelId", g_Duel[client].duelId);
	payload.SetString("challengerSteamId", challengerSteamId);
	payload.SetString("choice", info);
	char eventId[80];
	if (Casino_Emit(client, TITAN_EV_CASINO_DUEL_ACCEPT, payload, TITAN_EV_CASINO_DUEL_ACCEPT_FLAGS, eventId, sizeof(eventId)))
	{
		g_Duel[client].pending = true;
		g_Duel[client].accepting = true;
		g_DuelAcceptAt[client] = GetEngineTime();
		// Instant feedback; the server settles the duel and the result shows who won.
		Casino_Reply(client, "Accepting the battle…");
	}
	else
	{
		Duels_ShowChallenge(client);
	}
	delete payload;
	return 0;
}

/** The server refused the answer: the player may answer again, or the challenge ends when its time ran out meanwhile. */
void Duels_OnAnswerRefused(int client)
{
	int challenger = Duels_ChallengerOf(client);
	if (challenger == 0 && g_Duel[client].role == Role_Opponent)
	{
		Duels_ClearState(client); // the challenger left meanwhile (#6500)
		return;
	}
	if (challenger > 0 && g_Duel[challenger].expireTimer == null)
	{
		Duels_EmitCancel(challenger, "expired");
		return;
	}
	Duels_ShowChallenge(client);
}

public Action Timer_DuelExpire(Handle timer, int userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || g_Duel[client].expireTimer != timer)
	{
		return Plugin_Stop;
	}
	g_Duel[client].expireTimer = null;
	int peer = GetClientOfUserId(g_Duel[client].peerUserId);
	if (peer > 0 && g_Duel[peer].pending)
	{
		// The opponent answered at the last second: let the server settle it.
		return Plugin_Stop;
	}
	Duels_EmitCancel(client, "expired");
	return Plugin_Stop;
}
