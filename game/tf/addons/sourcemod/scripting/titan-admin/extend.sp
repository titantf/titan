// titan-admin: `sm_extendvote [minutes]` (#176). Staff start a vote among the
// players in game to extend the current map. A vote that passes adds the
// minutes to the map's time limit. The vote is TF2's own vote panel
// (NativeVotes), or a SourceMod vote menu without that plugin. The start goes
// to `admin.log` through LogAction, the result to the server log.

#define EXTEND_VOTE_TIME 20
#define EXTEND_MINUTES_MAX 120

// The few parts of nativevotes.inc used here (game/server/plugins/include).
#define NATIVEVOTES_LIBRARY "nativevotes"
#define NATIVEVOTES_CUSTOM_YESNO 1
#define NATIVEVOTES_ACTIONS (MenuAction_VoteStart|MenuAction_VoteCancel|MenuAction_VoteEnd|MenuAction_End)
#define NATIVEVOTES_FAIL_GENERIC 0
#define NATIVEVOTES_FAIL_LOSES 3
#define NATIVEVOTES_FAIL_VOTES 4

typedef NativeVoteHandler = function int (Handle vote, MenuAction action, int param1, int param2);
native Handle NativeVotes_Create(NativeVoteHandler handler, int voteType, MenuAction actions);
native void NativeVotes_SetInitiator(Handle vote, int client);
native void NativeVotes_SetDetails(Handle vote, const char[] fmt, any ...);
native bool NativeVotes_Display(Handle vote, int[] clients, int numClients, int time, int flags = 0);
native void NativeVotes_DisplayPass(Handle vote, const char[] fmt = "", any ...);
native void NativeVotes_DisplayFail(Handle vote, int reason);
native bool NativeVotes_IsVoteInProgress();

static ConVar g_cvExtendMinutes;
static ConVar g_cvExtendPercent;

/** Minutes the running vote would add. */
static int g_iExtendMinutes;

void Extend_AskPluginLoad()
{
	MarkNativeAsOptional("NativeVotes_Create");
	MarkNativeAsOptional("NativeVotes_SetInitiator");
	MarkNativeAsOptional("NativeVotes_SetDetails");
	MarkNativeAsOptional("NativeVotes_Display");
	MarkNativeAsOptional("NativeVotes_DisplayPass");
	MarkNativeAsOptional("NativeVotes_DisplayFail");
	MarkNativeAsOptional("NativeVotes_IsVoteInProgress");
}

void Extend_Init()
{
	g_cvExtendMinutes = CreateConVar("titan_extend_vote_minutes", "15",
		"Minutes that a passed sm_extendvote adds to the map's time limit, when staff name no other number", _, true, 1.0, true, 120.0); // EXTEND_MINUTES_MAX
	g_cvExtendPercent = CreateConVar("titan_extend_vote_percent", "0.6",
		"Share of yes votes, of those who voted, that sm_extendvote needs to pass", _, true, 0.0, true, 1.0);
	RegAdminCmd("sm_extendvote", Admin_ExtendVote, ADMFLAG_GENERIC, "sm_extendvote [minutes] - start a vote to extend the current map");
}

public Action Admin_ExtendVote(int client, int args)
{
	int minutes = g_cvExtendMinutes.IntValue;
	if (args > 0)
	{
		char arg[16];
		GetCmdArg(1, arg, sizeof(arg));
		if (StringToIntEx(arg, minutes) != strlen(arg) || minutes < 1 || minutes > EXTEND_MINUTES_MAX)
		{
			ReplyToCommand(client, "%sUsage: !extendvote [minutes, 1 to %d]", TITAN_TAG_PLAIN, EXTEND_MINUTES_MAX);
			return Plugin_Handled;
		}
	}
	int limit;
	if (!GetMapTimeLimit(limit) || limit <= 0)
	{
		ReplyToCommand(client, "%sThis map has no time limit, so there is nothing to extend.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	bool nativeVote = LibraryExists(NATIVEVOTES_LIBRARY);
	if (IsVoteInProgress() || (nativeVote && NativeVotes_IsVoteInProgress()))
	{
		ReplyToCommand(client, "%sA vote is already running.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	int voters[MAXPLAYERS + 1];
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Admin_IsHuman(i) && IsClientInGame(i))
		{
			voters[count++] = i;
		}
	}
	if (count == 0)
	{
		ReplyToCommand(client, "%sNobody is in game to vote.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	g_iExtendMinutes = minutes;
	if (!(nativeVote ? Extend_ShowNative(client, voters, count) : Extend_ShowMenu(voters, count)))
	{
		ReplyToCommand(client, "%sThe vote could not start. Try again in a moment.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	LogAction(client, -1, "\"%L\" started a vote to extend the map by %d minutes", client, minutes);
	Titan_PrintToChatAll("Staff started a vote to extend this map by %d %s: vote now.", minutes, minutes == 1 ? "minute" : "minutes");
	return Plugin_Handled;
}

static bool Extend_ShowNative(int client, int[] voters, int count)
{
	Handle vote = NativeVotes_Create(Extend_OnNative, NATIVEVOTES_CUSTOM_YESNO, NATIVEVOTES_ACTIONS);
	if (vote == null)
	{
		return false;
	}
	if (client > 0)
	{
		NativeVotes_SetInitiator(vote, client);
	}
	NativeVotes_SetDetails(vote, "Extend this map by %d min?", g_iExtendMinutes);
	if (!NativeVotes_Display(vote, voters, count, EXTEND_VOTE_TIME))
	{
		delete vote;
		return false;
	}
	return true;
}

static bool Extend_ShowMenu(int[] voters, int count)
{
	Menu vote = new Menu(Extend_OnMenu, MenuAction_VoteCancel | MenuAction_VoteEnd | MenuAction_End);
	vote.SetTitle("Extend this map by %d min?", g_iExtendMinutes);
	vote.AddItem("yes", "Yes");
	vote.AddItem("no", "No");
	vote.ExitButton = false;
	if (!vote.DisplayVote(voters, count, EXTEND_VOTE_TIME))
	{
		delete vote;
		return false;
	}
	return true;
}

// In both votes item 0 is "yes", and VoteEnd packs the votes the same way.
public int Extend_OnNative(Handle vote, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete vote;
	}
	else if (action == MenuAction_VoteCancel)
	{
		NativeVotes_DisplayFail(vote, param1 == VoteCancel_NoVotes ? NATIVEVOTES_FAIL_VOTES : NATIVEVOTES_FAIL_GENERIC);
		Extend_Cancelled();
	}
	else if (action == MenuAction_VoteEnd)
	{
		float yes = Extend_YesShare(param1, param2);
		if (yes >= g_cvExtendPercent.FloatValue)
		{
			NativeVotes_DisplayPass(vote, "This map is extended by %d min", g_iExtendMinutes);
		}
		else
		{
			NativeVotes_DisplayFail(vote, NATIVEVOTES_FAIL_LOSES);
		}
		Extend_Result(yes);
	}
	return 0;
}

public int Extend_OnMenu(Menu menu, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_VoteCancel)
	{
		Extend_Cancelled();
	}
	else if (action == MenuAction_VoteEnd)
	{
		Extend_Result(Extend_YesShare(param1, param2));
	}
	return 0;
}

static float Extend_YesShare(int winner, int packed)
{
	int votes, total;
	GetMenuVoteInfo(packed, votes, total);
	float share = total > 0 ? float(votes) / float(total) : 0.0;
	return winner == 0 ? share : 1.0 - share;
}

static void Extend_Cancelled()
{
	LogMessage("The vote to extend the map ended without a result.");
	Titan_PrintToChatAll("The vote to extend the map ended without a result.");
}

static void Extend_Result(float yes)
{
	float needed = g_cvExtendPercent.FloatValue;
	bool passed = yes >= needed;
	LogMessage("The vote to extend the map by %d minutes %s: %.0f%% yes, %.0f%% needed.",
		g_iExtendMinutes, passed ? "passed" : "failed", yes * 100.0, needed * 100.0);
	if (!passed)
	{
		Titan_PrintToChatAll("The vote to extend the map failed: %.0f%% yes, %.0f%% needed.", yes * 100.0, needed * 100.0);
		return;
	}
	ExtendMapTimeLimit(g_iExtendMinutes * 60);
	Titan_PrintToChatAll("The vote passed: this map is extended by %d %s.", g_iExtendMinutes, g_iExtendMinutes == 1 ? "minute" : "minutes");
}
