// titan-mvm: TF2's own vote panel. The few parts of nativevotes.inc used
// by its votes (game/server/plugins/include); the server may lack that plugin.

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
native int NativeVotes_CheckVoteDelay();

void Vote_MarkOptional()
{
	MarkNativeAsOptional("NativeVotes_Create");
	MarkNativeAsOptional("NativeVotes_SetInitiator");
	MarkNativeAsOptional("NativeVotes_SetDetails");
	MarkNativeAsOptional("NativeVotes_Display");
	MarkNativeAsOptional("NativeVotes_DisplayPass");
	MarkNativeAsOptional("NativeVotes_DisplayFail");
	MarkNativeAsOptional("NativeVotes_IsVoteInProgress");
	MarkNativeAsOptional("NativeVotes_CheckVoteDelay");
}
