// titan-server: AFK players have no weight in any vote (#1408). Plugins that
// count players (rockthevote, umc-rockthevote, gamevoting, titan-mvm) leave them
// out themselves with <titan/afk>. This file does the rest, for every vote on
// the server: SourceMod and NativeVotes votes, which decide on the votes cast,
// and the game's own votes, which need a share of the players.
//
// - A vote cast before going AFK is withdrawn; the player gets the menu again.
// - A vote command or a pick in a vote makes the player active again.
// - NativeVotes takes a player who voted and then leaves off the open answers twice, so the vote
//   closed before the last player voted (#3150). Their vote is taken back first: then it counts once.
// - The game's own votes: m_nPotentialVotes is kept at the active players.
//
// NativeVotes shows its votes on the game's own vote controller, and NativeVotes_IsVoteInProgress() is true for
// both. AfkVotes_GameOwn() tells them apart (titantf/titan#3151).

#define AFKVOTES_NATIVE "nativevotes"
#define AFKVOTES_OPTIONS 5

native bool NativeVotes_IsVoteInProgress();
native bool NativeVotes_RedrawClientVote(int client, bool revotes = true);

static const char AFKVOTES_COMMANDS[][] = {
	"vote", "callvote", "sm_rtv", "sm_revote", "sm_nominate", "sm_wave", "sm_voterestart",
	"sm_votespeed", "sm_voteskip", "sm_ready", "sm_voteready", "sm_votemute"
};

static bool g_bAfkVoteRunning;                  // a vote of any kind was running at the last look
static bool g_bAfkCalled;                       // the vote on the controller came from the callvote command
static int g_iAfkGameVote = -1;                 // entity reference of the controller with a vote on, -1 none
static int g_iAfkCast[MAXPLAYERS + 1] = { -1, ... };   // option picked in the game's own vote
static bool g_bAfkTaken[MAXPLAYERS + 1];        // that pick is out of the tally: the player is AFK
static bool g_bAfkPluginCast[MAXPLAYERS + 1];   // has a vote standing in the NativeVotes vote

void AfkVotes_MarkOptional()
{
	MarkNativeAsOptional("NativeVotes_IsVoteInProgress");
	MarkNativeAsOptional("NativeVotes_RedrawClientVote");
}

void AfkVotes_Init()
{
	for (int i = 0; i < sizeof(AFKVOTES_COMMANDS); i++)
	{
		AddCommandListener(AfkVotes_OnCommand, AFKVOTES_COMMANDS[i]);
	}
	AddCommandListener(AfkVotes_OnMenuSelect, "menuselect");
	HookEvent("vote_cast", AfkVotes_OnCast);
	AfkVotes_HookPanel("VoteStart");
	AfkVotes_HookPanel("VotePass");
	AfkVotes_HookPanel("VoteFailed");
	HookEvent("vote_options", AfkVotes_OnStart);
	CreateTimer(1.0, AfkVotes_Tick, _, TIMER_REPEAT);
	int afk;
	int active = TitanAfk_Count(afk);
	LogMessage("AFK players do not count in votes: on (%d active, %d AFK now).", active, afk);
}

/** The stock map vote picks a random map when nobody votes: zero votes decide nothing. */
void AfkVotes_OnConfigsExecuted()
{
	ConVar cv = FindConVar("sm_mapvote_novote");
	if (cv != null)
	{
		cv.SetInt(0);
	}
}

/** Before the game takes the leaving player's vote out itself. */
void AfkVotes_OnClientDisconnect(int client)
{
	AfkVotes_GameTally(client, false);
	g_iAfkCast[client] = -1;
	g_bAfkTaken[client] = false;
	AfkVotes_TakeBack(client);
}

/** The player's vote in a NativeVotes vote is open again. */
static void AfkVotes_TakeBack(int client)
{
	bool cast = g_bAfkPluginCast[client];
	g_bAfkPluginCast[client] = false;
	if (cast && AfkVotes_NativeRunning())
	{
		NativeVotes_RedrawClientVote(client, true);
	}
}

static void AfkVotes_HookPanel(const char[] message)
{
	UserMsg id = GetUserMessageId(message);
	if (id != INVALID_MESSAGE_ID)
	{
		HookUserMessage(id, AfkVotes_OnPanel);
	}
}

/** The panel shows a new vote or the end of one: whoever sees that has no vote standing. */
public Action AfkVotes_OnPanel(UserMsg id, BfRead msg, const int[] players, int count, bool reliable, bool init)
{
	for (int i = 0; i < count; i++)
	{
		g_bAfkPluginCast[players[i]] = false;
	}
	return Plugin_Continue;
}

public Action AfkVotes_OnCommand(int client, const char[] command, int argc)
{
	TitanAfk_Touch(client);
	if (argc > 0 && StrEqual(command, "callvote", false) && AfkVotes_Controller() == -1)
	{
		RequestFrame(AfkVotes_AfterCall);
	}
	return Plugin_Continue;
}

/** The game starts a called vote at once. No plugin here answers callvote with a NativeVotes vote. */
public void AfkVotes_AfterCall(any data)
{
	g_bAfkCalled = AfkVotes_Controller() != -1;
	if (g_bAfkCalled)
	{
		AfkVotes_GameSync();
	}
}

/** Any new vote, the game's or NativeVotes': AfkVotes_AfterCall comes after it. */
public void AfkVotes_OnStart(Event event, const char[] name, bool dontBroadcast)
{
	g_bAfkCalled = false;
}

public Action AfkVotes_OnMenuSelect(int client, const char[] command, int argc)
{
	if (client > 0 && IsClientInGame(client) && IsVoteInProgress() && IsClientInVotePool(client))
	{
		TitanAfk_Touch(client);
	}
	return Plugin_Continue;
}

void TitanAfk_OnChanged(int client, bool afk)
{
	Status_OnAfkChanged(client);
	if (afk && IsVoteInProgress() && IsClientInVotePool(client))
	{
		RedrawClientVoteMenu(client, true);
	}
	if (afk)
	{
		AfkVotes_TakeBack(client);
	}
	if (!AfkVotes_NativeRunning())
	{
		AfkVotes_GameSync();
	}
}

/** True during a NativeVotes vote and for five seconds after it. */
static bool AfkVotes_NativeRunning()
{
	return LibraryExists(AFKVOTES_NATIVE) && NativeVotes_IsVoteInProgress() && !AfkVotes_GameOwn();
}

/** Any vote is on: SourceMod's, NativeVotes' or the game's own. */
bool AfkVotes_IsVoteOn()
{
	return IsVoteInProgress() || AfkVotes_NativeRunning() || AfkVotes_Controller() != -1;
}

/**
 * True while the vote on the controller is the game's own. NativeVotes always uses issue 0 there, so any other
 * issue is the game's. Issue 0 is one of the game's too: that one is known by the command that called it.
 */
static bool AfkVotes_GameOwn()
{
	int controller = AfkVotes_Controller();
	return controller != -1 && (g_bAfkCalled || GetEntProp(controller, Prop_Send, "m_iActiveIssueIndex") > 0);
}

public Action AfkVotes_Tick(Handle timer)
{
	bool plugin = IsVoteInProgress() || AfkVotes_NativeRunning();
	bool game = AfkVotes_GameSync();
	if (g_bAfkCalled && AfkVotes_Controller() == -1)
	{
		g_bAfkCalled = false;
	}
	bool running = plugin || game;
	if (running && !g_bAfkVoteRunning)
	{
		int afk;
		int active = TitanAfk_Count(afk);
		LogMessage("Vote running (%s): %d active players count, %d AFK do not.", game ? "game" : "plugin", active, afk);
	}
	g_bAfkVoteRunning = running;
	return Plugin_Continue;
}

/** Fires after the game counted the vote and before it looks whether everybody voted. */
public void AfkVotes_OnCast(Event event, const char[] name, bool dontBroadcast)
{
	int client = event.GetInt("entityid");
	if (client < 1 || client > MaxClients || !IsClientInGame(client))
	{
		return;
	}
	if (AfkVotes_NativeRunning())
	{
		g_bAfkPluginCast[client] = AfkVotes_IsPluginCast(event);
		return;
	}
	TitanAfk_Touch(client);
	AfkVotes_GameSync();
	g_iAfkCast[client] = event.GetInt("vote_option");
	g_bAfkTaken[client] = false;
}

/** NativeVotes runs its vote as issue 0 and gives the controller a number one above the one it casts with; the game uses one number. */
static bool AfkVotes_IsPluginCast(Event event)
{
	int controller = FindEntityByClassname(-1, "vote_controller");
	return controller != -1 && HasEntProp(controller, Prop_Send, "m_nVoteIdx")
		&& GetEntProp(controller, Prop_Send, "m_iActiveIssueIndex") == 0
		&& GetEntProp(controller, Prop_Send, "m_nVoteIdx") != event.GetInt("voteidx");
}

/** Keep the game's own vote on the active players. True while one is running. */
static bool AfkVotes_GameSync()
{
	int controller = AfkVotes_NativeRunning() ? -1 : AfkVotes_Controller();
	int ref = controller == -1 ? -1 : EntIndexToEntRef(controller);
	if (ref != g_iAfkGameVote)
	{
		g_iAfkGameVote = ref;
		for (int i = 1; i <= MaxClients; i++)
		{
			g_iAfkCast[i] = -1;
			g_bAfkTaken[i] = false;
		}
	}
	if (controller == -1)
	{
		return false;
	}
	int team = GetEntProp(controller, Prop_Send, "m_iOnlyTeamToVote");
	int active;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || !AfkVotes_GameVoter(i, team))
		{
			continue;
		}
		bool afk = TitanAfk_Is(i);
		AfkVotes_GameTally(i, afk);
		if (!afk)
		{
			active++;
		}
	}
	// Never 0: a vote with nobody active stays open and fails on time with no votes.
	int potential = active > 1 ? active : 1;
	if (GetEntProp(controller, Prop_Send, "m_nPotentialVotes") != potential)
	{
		SetEntProp(controller, Prop_Send, "m_nPotentialVotes", potential);
	}
	return true;
}

/** The controller with a vote on, or -1. */
static int AfkVotes_Controller()
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "vote_controller")) != -1)
	{
		if (HasEntProp(entity, Prop_Send, "m_iActiveIssueIndex") && HasEntProp(entity, Prop_Send, "m_nPotentialVotes")
			&& GetEntProp(entity, Prop_Send, "m_iActiveIssueIndex") != -1
			&& GetEntProp(entity, Prop_Send, "m_nPotentialVotes") > 0)
		{
			return entity;
		}
	}
	return -1;
}

/** Whom the game itself asks: people on a team (RED only in MvM), spectators if the server lets them. */
static bool AfkVotes_GameVoter(int client, int onlyTeam)
{
	if (IsFakeClient(client))
	{
		return false;
	}
	int team = GetClientTeam(client);
	if (team == 0 || (onlyTeam > 0 && team != onlyTeam))
	{
		return false;
	}
	if (GameRules_GetProp("m_bPlayingMannVsMachine") != 0 && team != 2)
	{
		return false;
	}
	ConVar spectators = FindConVar("sv_vote_allow_spectators");
	return team != 1 || (spectators != null && spectators.BoolValue);
}

/** Take the player's pick out of the running tally, or put it back. */
static void AfkVotes_GameTally(int client, bool away)
{
	int option = g_iAfkCast[client];
	int controller = g_iAfkGameVote == -1 ? -1 : EntRefToEntIndex(g_iAfkGameVote);
	if (controller == -1 || option < 0 || option >= AFKVOTES_OPTIONS || g_bAfkTaken[client] == away)
	{
		return;
	}
	int count = GetEntProp(controller, Prop_Send, "m_nVoteOptionCount", _, option) + (away ? -1 : 1);
	SetEntProp(controller, Prop_Send, "m_nVoteOptionCount", count > 0 ? count : 0, _, option);
	g_bAfkTaken[client] = away;
}
