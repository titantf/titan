// mvm_speedmode: the /ready command, its menu and the vote (#1439). The state is in mvm_speedmode.sp.

#define VOTE_TIME 20

public Action Command_Ready(int client, int args)
{
	if (client == 0)
	{
		char state[64];
		Mode_Text(g_Mode, g_iTarget, state, sizeof(state));
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "Auto ready: %s.", g_Mode == ReadyMode_Off ? "off" : state);
		return Plugin_Handled;
	}
	if (!Game_IsMvM() || !Player_IsDefender(client))
	{
		PrintToChat(client, TITAN_TAG ... "%s", Game_IsMvM() ? "Only defenders can call the ready vote." : "The ready vote is for MvM only.");
		return Plugin_Handled;
	}
	TitanAfk_Touch(client);
	if (args < 1)
	{
		Menu_Show(client);
		return Plugin_Handled;
	}
	char text[16];
	ReadyMode want;
	GetCmdArg(1, text, sizeof(text));
	if (!ReadyVote_Parse(text, want))
	{
		PrintToChat(client, TITAN_TAG ... "Type /ready wave, /ready map or /ready off.");
		return Plugin_Handled;
	}
	Vote_Start(client, want);
	return Plugin_Handled;
}

static void Mode_Text(ReadyMode mode, int wave, char[] out, int maxlen)
{
	if (mode == ReadyMode_Wave)
	{
		FormatEx(out, maxlen, "wave %d until it is won", wave);
		return;
	}
	strcopy(out, maxlen, "every wave of this map");
}

static ReadyRefusal Vote_Refusal(ReadyMode want)
{
	return ReadyVote_Refusal(g_Mode, want, Game_InSetup(), Defenders_AllReady());
}

static void Vote_SayRefusal(int client, ReadyRefusal refusal)
{
	switch (refusal)
	{
		case ReadyRefusal_AlreadyOn:
		{
			char state[64];
			Mode_Text(g_Mode, g_iTarget, state, sizeof(state));
			PrintToChat(client, TITAN_TAG ... "Auto ready is on already: %s.", state);
		}
		case ReadyRefusal_AlreadyOff:
		{
			PrintToChat(client, TITAN_TAG ... "Auto ready is off already.");
		}
		case ReadyRefusal_NotSetup:
		{
			PrintToChat(client, TITAN_TAG ... "The ready vote works only in the setup before a wave.");
		}
		case ReadyRefusal_AllReady:
		{
			PrintToChat(client, TITAN_TAG ... "Everyone is ready already, the wave is starting.");
		}
	}
}

static void Menu_Show(int client)
{
	ReadyRefusal wave = Vote_Refusal(ReadyMode_Wave);
	ReadyRefusal map = Vote_Refusal(ReadyMode_Map);
	if (g_Mode == ReadyMode_Off && map != ReadyRefusal_None)
	{
		Vote_SayRefusal(client, map);
		return;
	}
	Menu menu = new Menu(Menu_OnPick);
	if (g_Mode == ReadyMode_Off)
	{
		Titan_MenuTitle(menu, "Vote to ready everyone up");
	}
	else
	{
		char state[64];
		Mode_Text(g_Mode, g_iTarget, state, sizeof(state));
		Titan_MenuTitle(menu, "Auto ready is on\n%s", state);
	}
	if (wave == ReadyRefusal_None)
	{
		menu.AddItem("wave", "This wave, until it is won");
	}
	else if (wave == ReadyRefusal_AllReady)
	{
		menu.AddItem("wave", "This wave (everyone is ready)", ITEMDRAW_DISABLED);
	}
	if (map == ReadyRefusal_None)
	{
		menu.AddItem("map", "Every wave of this map");
	}
	if (g_Mode != ReadyMode_Off)
	{
		menu.AddItem("off", "Turn auto ready off");
	}
	menu.Display(client, 20);
}

public int Menu_OnPick(Menu menu, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char text[16];
		ReadyMode want;
		menu.GetItem(param2, text, sizeof(text));
		if (ReadyVote_Parse(text, want) && Player_IsDefender(param1))
		{
			Vote_Start(param1, want);
		}
	}
	return 0;
}

static void Vote_Start(int client, ReadyMode want)
{
	ReadyRefusal refusal = Vote_Refusal(want);
	if (refusal != ReadyRefusal_None)
	{
		Vote_SayRefusal(client, refusal);
		return;
	}
	if (IsVoteInProgress() || NativeVotes_IsVoteInProgress())
	{
		PrintToChat(client, TITAN_TAG ... "A vote is already running.");
		return;
	}
	TitanAfk_Touch(client);
	int voters[MAXPLAYERS + 1];
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i == client || (Player_IsDefender(i) && !TitanAfk_Is(i)))
		{
			voters[count++] = i;
		}
	}
	char ask[64];
	Mode_Text(want, Game_Wave(), ask, sizeof(ask));
	if (count == 1)
	{
		LogMessage("%N is the only active defender: no vote needed.", client);
		g_Want = want;
		Vote_Apply();
		return;
	}
	int delay = NativeVotes_CheckVoteDelay();
	if (delay > 0)
	{
		PrintToChat(client, TITAN_TAG ... "Wait %d %s before the next vote.", delay, delay == 1 ? "second" : "seconds");
		return;
	}
	Handle vote = NativeVotes_Create(Vote_OnResult, NativeVotesType_Custom_YesNo);
	if (vote == null)
	{
		PrintToChat(client, TITAN_TAG ... "The vote could not start. Try again in a moment.");
		return;
	}
	g_Want = want;
	NativeVotes_SetInitiator(vote, client);
	if (want == ReadyMode_Off)
	{
		NativeVotes_SetDetails(vote, "Turn auto ready off?");
	}
	else
	{
		NativeVotes_SetDetails(vote, "Ready everyone up?\n(%s)", ask);
	}
	if (!NativeVotes_Display(vote, voters, count, VOTE_TIME))
	{
		delete vote;
		PrintToChat(client, TITAN_TAG ... "The vote could not start. Try again in a moment.");
		return;
	}
	LogMessage("%N started a ready vote (%s) with %d voters.", client, want == ReadyMode_Off ? "off" : ask, count);
	if (want == ReadyMode_Off)
	{
		PrintToChatAll(TITAN_TAG_NAMES ... "%N asks to turn auto ready off: vote now.", client);
		return;
	}
	PrintToChatAll(TITAN_TAG_NAMES ... "%N asks to ready everyone up (%s): vote now.", client, ask);
}

public int Vote_OnResult(Handle vote, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete vote;
	}
	else if (action == MenuAction_VoteCancel)
	{
		NativeVotes_DisplayFail(vote, param1 == VoteCancel_NoVotes ? NativeVotesFail_NotEnoughVotes : NativeVotesFail_Generic);
	}
	else if (action == MenuAction_VoteEnd)
	{
		int votes, total;
		GetMenuVoteInfo(param2, votes, total);
		int yes = param1 == NATIVEVOTES_VOTE_YES ? votes : total - votes;
		if (!ReadyVote_Passed(yes, total))
		{
			NativeVotes_DisplayFail(vote, NativeVotesFail_Loses);
			LogMessage("The ready vote failed: %d of %d said yes.", yes, total);
			return 0;
		}
		NativeVotes_DisplayPass(vote, g_Want == ReadyMode_Off ? "Auto ready is off" : "Everyone is ready");
		Vote_Apply();
	}
	return 0;
}

static void Vote_Apply()
{
	if (g_Want == ReadyMode_Off)
	{
		g_Mode = ReadyMode_Off;
		LogMessage("Ready vote passed: auto ready is off.");
		PrintToChatAll(TITAN_PLAIN ... "The vote passed: auto ready is off.");
		return;
	}
	g_Mode = g_Want;
	g_iTarget = g_iWave > 0 ? g_iWave : Game_Wave();
	Game_Mission(g_sMission, sizeof(g_sMission));
	char state[64];
	Mode_Text(g_Mode, g_iTarget, state, sizeof(state));
	if (!Game_InSetup())
	{
		LogMessage("Ready vote passed (%s) after the wave began.", state);
		PrintToChatAll(TITAN_PLAIN ... "The vote passed. Auto ready is on: %s.", state);
		return;
	}
	int refused;
	int count = Defenders_Active() > 0 ? Defenders_Ready(refused) : 0;
	g_bAnnounced = true;
	LogMessage("Ready vote passed (%s): readied %d %s, %d not taken by TF2.", state, count, count == 1 ? "defender" : "defenders", refused);
	PrintToChatAll(TITAN_PLAIN ... "The vote passed: %s", Defenders_AllReady() ? "everyone is ready, the wave is starting." : "everyone is being readied up.");
	PrintToChatAll(TITAN_PLAIN ... "Auto ready is on for %s, also after a lost wave.", state);
}
