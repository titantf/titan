// titan-mvm: Fast mode (#1150). Every defender has 30,000 cash at the start of
// the mission (players who join later are topped up to it too) and the wave
// readies up on its own a short while after the setup starts (ready.sp). On
// with titan_mvm_fast, or by a players' vote (!fastmode) for the rest of the map or until everyone left.
// titan-economy pays half the wave and mission XP while it is on, and until the next mission
// when it was voted off after somebody got the cash (TitanMvm_FastMission, #2729).
//
// TF2 puts a defender's cash back to the mission's starting cash plus what the
// team collected minus what they spent whenever it restores a checkpoint (a
// failed wave, a reconnect), so the bonus each player got is remembered for
// the mission and added again after every restore. That also goes for a mission in
// which Fast mode was voted off again (#2713): the cash was given, so it stays until the
// next mission, and Fast mode on again in the same mission gives nobody a second one.
//
// A new mission or a restart also sends mvm_wave_failed before its round start, so only
// mvm_reset_stats, which comes last, tells it from a lost wave (#2708). A jump to another
// wave sends that too, and keeps everyone's cash (cash-carry.sp).

#define FAST_CASH 30000
#define FAST_VOTE_TIME 20
#define FAST_VOTE_SHARE 0.5                  // more than this share of the defenders: not voting is a no (#3773)

ConVar g_cvFast;
static ConVar g_cvFastVote;
static bool g_bFastVoted;                    // the vote changed titan_mvm_fast for this map
static StringMap g_FastBonus;                // account id: cash added this mission
static bool g_bFastPaid[MAXPLAYERS + 1];     // the bonus is in the player's cash now
static bool g_bFastGiven;                    // somebody got extra cash this mission
static bool g_bFastVoteOn;                   // the running vote turns Fast mode on
static bool g_bFastFailed;                   // a wave failed: the next round start restores cash
static bool g_bFastQuiet;                    // the map ends or everyone left: no chat line for the reset

/** From RatingTimes_CreateNative (AskPluginLoad2). */
void Fast_CreateNative()
{
	CreateNative("TitanMvm_FastMission", Native_FastMission);
}

/** True for a mission with Fast mode on, or with its extra cash still in play after it was voted off. */
public any Native_FastMission(Handle plugin, int numParams)
{
	return Fast_Counts();
}

void Fast_Init()
{
	g_cvFast = CreateConVar("titan_mvm_fast", "0",
		"MvM Fast mode: 30,000 starting cash and waves ready up on their own", _, true, 0.0, true, 1.0);
	g_cvFastVote = CreateConVar("titan_mvm_fast_vote", "1",
		"Players may vote Fast mode on or off for the map (sm_fastmode)", _, true, 0.0, true, 1.0);
	if (g_bLate && g_cvFast.BoolValue)
	{
		// The convar outlives a reload, the vote does not (#3335): off at the map end, and the cash was
		// given. A server config that wants it on sets it again on every map.
		g_bFastVoted = true;
		g_bFastGiven = true;
	}
	g_cvFast.AddChangeHook(Fast_OnChanged);
	g_FastBonus = new StringMap();
	RegConsoleCmd("sm_fastmode", Command_FastMode, "Vote MvM Fast mode on or off for this map: 30,000 cash, waves ready up on their own");
	HookEvent("player_spawn", Event_FastSpawn);
	HookEvent("mvm_wave_failed", Event_FastFailed, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", Event_FastRestore, EventHookMode_PostNoCopy);
	HookEventEx("mvm_reset_stats", Event_FastReset, EventHookMode_PostNoCopy);
	HookEvent("player_team", Event_FastTeam);
	AddCommandListener(Command_FastJoinTeam, "jointeam");
	AddCommandListener(Command_FastJoinTeam, "autoteam");
}

bool Fast_On()
{
	return g_cvFast != null && g_cvFast.BoolValue && Mvm_Playing();
}

/** Fast mode counts for this mission: it is on, or it was voted off and its extra cash is still in play (#2729, #3255). */
bool Fast_Counts()
{
	return Fast_On() || (g_bFastGiven && Mvm_Playing());
}

/** The Fast mode bonus that is in the player's cash now (0 none): TF2's own cash count does not have it. */
int Fast_BonusIn(int client)
{
	if (!Mvm_Playing() || !g_bFastPaid[client])
	{
		return 0;
	}
	char key[16];
	IntToString(GetSteamAccountID(client), key, sizeof(key));
	int bonus;
	return g_FastBonus.GetValue(key, bonus) ? bonus : 0;
}

/** The player has a bonus this mission that is not in their cash now: TF2 just set the cash, Fast_Pay comes next. */
bool Fast_BonusDue(int client)
{
	if (g_bFastPaid[client] || !Mvm_Playing() || !Mvm_IsHuman(client))
	{
		return false;
	}
	char key[16];
	IntToString(GetSteamAccountID(client), key, sizeof(key));
	int bonus;
	return g_FastBonus.GetValue(key, bonus) && bonus > 0;
}

void Fast_OnMapEnd()
{
	Fast_EndVoted();
	g_bFastFailed = false;
	Fast_Forget();
}

void Fast_OnDisconnect(int client)
{
	g_bFastPaid[client] = false;
	if (g_bFastVoted && Mvm_LastLeaves(client))
	{
		LogMessage("The Fast mode vote is over: everyone left.");
		Fast_EndVoted();
		// The extra cash left with them. Who comes back gets theirs again, and then it counts again (Fast_Pay).
		g_bFastGiven = false;
	}
}

/** What the players voted for this map is over. */
static void Fast_EndVoted()
{
	if (g_bFastVoted)
	{
		g_bFastVoted = false;
		g_bFastQuiet = true;
		g_cvFast.SetBool(false);
		g_bFastQuiet = false;
	}
}

/** A new mission: nobody has a bonus yet. */
static void Fast_Forget()
{
	g_FastBonus.Clear();
	g_bFastGiven = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bFastPaid[client] = false;
	}
}

public void Fast_OnChanged(ConVar cv, const char[] oldValue, const char[] newValue)
{
	if (g_bFastQuiet)
	{
		return;
	}
	if (!cv.BoolValue)
	{
		Titan_PrintToChatAll(g_bFastGiven
			? "Fast mode is off from the next mission on. In this one you keep the extra cash, and wave and mission XP stays halved."
			: "Fast mode is off: the next mission starts with its own cash.");
		return;
	}
	Titan_PrintToChatAll("Fast mode is on: 30,000 cash for every defender, waves ready up on their own, half wave and mission XP.");
	Fast_PayAll();
}

public void Event_FastSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && !g_bFastPaid[client])
	{
		// After TF2 set the joiner's cash.
		CreateTimer(0.5, Timer_FastPay, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_FastPay(Handle timer, any userid)
{
	Fast_Pay(GetClientOfUserId(userid));
	return Plugin_Stop;
}

public void Event_FastFailed(Event event, const char[] name, bool dontBroadcast)
{
	g_bFastFailed = true;
}

/**
 * The round start after a failed wave restores the checkpoint's cash: the
 * bonus goes in again. Any other one starts a mission at the mission's own
 * cash: everyone is topped up afresh. A mission switch or restart looks like
 * a failed wave here, Event_FastReset corrects it before the cash is given.
 */
public void Event_FastRestore(Event event, const char[] name, bool dontBroadcast)
{
	if (g_bFastFailed)
	{
		g_bFastFailed = false;
		for (int client = 1; client <= MaxClients; client++)
		{
			g_bFastPaid[client] = false;
		}
	}
	else
	{
		Fast_Forget();
	}
	CreateTimer(1.0, Timer_FastPayAll, _, TIMER_FLAG_NO_MAPCHANGE);
}

/** The mission restarted or changed: the bonus of the one before is not of this one. */
public void Event_FastReset(Event event, const char[] name, bool dontBroadcast)
{
	if (!CashCarry_Jumping())
	{
		g_bFastFailed = false;
		Fast_Forget();
	}
}

public Action Timer_FastPayAll(Handle timer)
{
	Fast_PayAll();
	return Plugin_Stop;
}

static void Fast_PayAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Fast_Pay(client);
	}
}

/** The player's first time this mission sets their cash to 30,000; later ones add that bonus again, also with Fast mode off by now. */
static void Fast_Pay(int client)
{
	if (!Mvm_Playing() || !Mvm_IsHuman(client) || g_bFastPaid[client]
		|| GetClientTeam(client) != Mvm_HumanTeam())
	{
		return;
	}
	char key[16];
	IntToString(GetSteamAccountID(client), key, sizeof(key));
	int cash = GetEntProp(client, Prop_Send, "m_nCurrency");
	int bonus;
	if (!g_FastBonus.GetValue(key, bonus))
	{
		if (!g_cvFast.BoolValue)
		{
			return;
		}
		bonus = cash < FAST_CASH ? FAST_CASH - cash : 0;
		g_FastBonus.SetValue(key, bonus);
	}
	g_bFastPaid[client] = true;
	if (bonus > 0)
	{
		g_bFastGiven = true;
		SetEntProp(client, Prop_Send, "m_nCurrency", cash + bonus);
	}
}

static bool g_bFastTeamAsked[MAXPLAYERS + 1]; // a jointeam of this tick is looked at in the next frame

/**
 * TF2 sets the cash of everyone who joins the defenders afresh, also of a player who comes back from the spectators:
 * the bonus is not in it any more. A new player gets it when they spawn.
 */
public void Event_FastTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client == 0 || event.GetBool("disconnect") || event.GetInt("team") != Mvm_HumanTeam())
	{
		return;
	}
	g_bFastPaid[client] = false;
	if (event.GetInt("oldteam") != 0)
	{
		RequestFrame(Frame_FastPay, GetClientUserId(client));
	}
}

public void Frame_FastPay(any userid)
{
	Fast_Pay(GetClientOfUserId(userid));
}

/** "jointeam" to the own team changes nothing, but TF2 sets the cash afresh then too. */
public Action Command_FastJoinTeam(int client, const char[] command, int argc)
{
	if (client < 1 || g_bFastTeamAsked[client] || Fast_BonusIn(client) <= 0 || !Mvm_IsHuman(client)
		|| GetClientTeam(client) != Mvm_HumanTeam())
	{
		return Plugin_Continue;
	}
	g_bFastTeamAsked[client] = true;
	DataPack pack = new DataPack();
	pack.WriteCell(client);
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(GetEntProp(client, Prop_Send, "m_nCurrency"));
	RequestFrame(Frame_FastJoinTeam, pack);
	return Plugin_Continue;
}

public void Frame_FastJoinTeam(DataPack pack)
{
	pack.Reset();
	int client = pack.ReadCell();
	int userid = pack.ReadCell();
	int before = pack.ReadCell();
	delete pack;
	g_bFastTeamAsked[client] = false;
	if (GetClientOfUserId(userid) != client || !Mvm_IsDefender(client))
	{
		return;
	}
	int bonus = Fast_BonusIn(client);
	if (bonus > 0 && before - GetEntProp(client, Prop_Send, "m_nCurrency") >= bonus)
	{
		g_bFastPaid[client] = false;
		Fast_Pay(client);
	}
}

public Action Command_FastMode(int client, int args)
{
	if (client == 0 || !Mvm_IsHuman(client))
	{
		ReplyToCommand(client, "%sFast mode is %s (titan_mvm_fast).", TITAN_TAG_PLAIN, g_cvFast.BoolValue ? "on" : "off");
		return Plugin_Handled;
	}
	if (!Mvm_Playing())
	{
		Titan_PrintToChat(client, "Fast mode is for MvM maps only.");
		return Plugin_Handled;
	}
	if (!Vote_IsDefender(client))
	{
		Titan_PrintToChat(client, "Only defenders can vote on Fast mode.");
		return Plugin_Handled;
	}
	if (!g_cvFastVote.BoolValue)
	{
		Titan_PrintToChat(client, "Fast mode votes are off on this server.");
		return Plugin_Handled;
	}
	if (!Mods_VoteWord(client, args, "fastmode", "Fast mode", g_cvFast.BoolValue))
	{
		return Plugin_Handled;
	}
	if (!Mission_BetweenWaves())
	{
		Titan_PrintToChat(client, "Fast mode can be voted only between waves.");
		return Plugin_Handled;
	}
	TitanAfk_Touch(client);
	bool nativeVote = LibraryExists(NATIVEVOTES_LIBRARY);
	if (IsVoteInProgress() || (nativeVote && NativeVotes_IsVoteInProgress()))
	{
		Titan_PrintToChat(client, "A vote is already running.");
		return Plugin_Handled;
	}
	int delay = nativeVote ? NativeVotes_CheckVoteDelay() : CheckVoteDelay();
	if (delay > 0)
	{
		Titan_PrintToChat(client, "Wait %d %s before the next vote.", delay, delay == 1 ? "second" : "seconds");
		return Plugin_Handled;
	}
	int voters[MAXPLAYERS + 1];
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Vote_IsDefender(i))
		{
			voters[count++] = i;
		}
	}
	g_bFastVoteOn = !g_cvFast.BoolValue;
	if (!(nativeVote ? Fast_ShowNative(client, voters, count) : Fast_ShowMenu(voters, count)))
	{
		Titan_PrintToChat(client, "The vote could not start. Try again in a moment.");
		return Plugin_Handled;
	}
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	int afk;
	int active = Vote_Active(afk, true);
	LogMessage("%N started a vote to turn Fast mode %s (%d active players, %d AFK do not count).", client, g_bFastVoteOn ? "on" : "off", active, afk);
	Titan_PrintToChatAll("%s asks to turn Fast mode %s: vote now.", name, g_bFastVoteOn ? "on" : "off");
	return Plugin_Handled;
}

static bool Fast_ShowNative(int client, const int[] voters, int count)
{
	Handle vote = NativeVotes_Create(Fast_OnNative, NATIVEVOTES_CUSTOM_YESNO, NATIVEVOTES_ACTIONS);
	if (vote == null)
	{
		return false;
	}
	NativeVotes_SetInitiator(vote, client);
	NativeVotes_SetDetails(vote, g_bFastVoteOn ? "Turn Fast mode on?\n(30,000 cash, auto ready, half mission XP)" : "Turn Fast mode off?");
	int clients[MAXPLAYERS + 1];
	for (int i = 0; i < count; i++)
	{
		clients[i] = voters[i];
	}
	if (!NativeVotes_Display(vote, clients, count, FAST_VOTE_TIME))
	{
		delete vote;
		return false;
	}
	return true;
}

static bool Fast_ShowMenu(const int[] voters, int count)
{
	Menu vote = new Menu(Fast_OnMenu, MenuAction_VoteCancel | MenuAction_VoteEnd | MenuAction_End);
	Titan_MenuTitle(vote, g_bFastVoteOn ? "Turn Fast mode on?\n(30,000 cash, auto ready, half mission XP)" : "Turn Fast mode off?");
	vote.AddItem("yes", "Yes");
	vote.AddItem("no", "No");
	vote.ExitButton = false;
	int clients[MAXPLAYERS + 1];
	for (int i = 0; i < count; i++)
	{
		clients[i] = voters[i];
	}
	if (!vote.DisplayVote(clients, count, FAST_VOTE_TIME))
	{
		delete vote;
		return false;
	}
	return true;
}

public int Fast_OnNative(Handle vote, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete vote;
	}
	else if (action == MenuAction_VoteCancel)
	{
		NativeVotes_DisplayFail(vote, param1 == VoteCancel_NoVotes ? NATIVEVOTES_FAIL_VOTES : NATIVEVOTES_FAIL_GENERIC);
		Fast_Result(false);
	}
	else if (action == MenuAction_VoteEnd)
	{
		bool passed = Fast_VotePassed(param1, param2);
		if (passed)
		{
			NativeVotes_DisplayPass(vote, g_bFastVoteOn ? "Fast mode on" : "Fast mode off");
		}
		else
		{
			NativeVotes_DisplayFail(vote, NATIVEVOTES_FAIL_LOSES);
		}
		Fast_Result(passed);
	}
	return 0;
}

public int Fast_OnMenu(Menu menu, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_VoteCancel || action == MenuAction_VoteEnd)
	{
		Fast_Result(action == MenuAction_VoteEnd && Fast_VotePassed(param1, param2));
	}
	return 0;
}

static bool Fast_VotePassed(int winner, int packed)
{
	int votes, total, afk;
	GetMenuVoteInfo(packed, votes, total);
	int active = Vote_Active(afk, true);
	return Mods_VotePasses(Mods_YesVotes(winner, votes, total), active > total ? active : total, FAST_VOTE_SHARE);
}

static void Fast_Result(bool passed)
{
	LogMessage("The Fast mode %s vote %s.", g_bFastVoteOn ? "on" : "off", passed ? "passed" : "failed");
	if (!passed)
	{
		Titan_PrintToChatAll("The Fast mode vote failed: more than half of the defenders must say yes.");
		return;
	}
	// The vote ran 20 seconds: a wave may have started meanwhile (#3257).
	if (!Mission_BetweenWaves())
	{
		Titan_PrintToChatAll("The Fast mode vote passed, but a wave started: vote again between waves.");
		return;
	}
	g_bFastVoted = true;
	g_cvFast.SetBool(g_bFastVoteOn);
}
