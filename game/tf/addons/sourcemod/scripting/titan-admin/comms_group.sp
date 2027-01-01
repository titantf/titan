// titan-admin: a mute, gag or silence for a whole group of players, such as
// `sm_mute @all`. comms.sp keeps it on this server; here is what makes a
// command one for a group, and what its staff member is told.

static bool s_bTold;   // the staff member of the command that runs now was told
static int s_iMinutes; // the length it gave, 0 = it lifts
static bool s_bKept;   // it lifts, but somebody has a mute of their own

/** A command begins. True when its first argument names a group: @all, @red, but not @me or @aim. */
bool CommsGroup_Begin(int client, int argc)
{
	s_bTold = false;
	s_iMinutes = 0;
	s_bKept = false;
	char target[MAX_TARGET_LENGTH], name[MAX_TARGET_LENGTH];
	if (argc > 0)
	{
		GetCmdArg(1, target, sizeof(target));
	}
	if (target[0] != '@')
	{
		return false;
	}
	int targets[MAXPLAYERS];
	bool translated;
	int count = ProcessTargetString(target, client, targets, sizeof(targets), 0, name, sizeof(name), translated);
	return count > 1 || (count == 1 && translated);
}

void CommsGroup_Muted(int minutes)
{
	s_iMinutes = minutes;
}

void CommsGroup_Kept()
{
	s_bKept = true;
}

/** Once per command: how long it lasts, or that somebody's own mute stays. */
void CommsGroup_Tell(int staff)
{
	if (s_bTold || (s_iMinutes == 0 && !s_bKept))
	{
		return;
	}
	s_bTold = true;
	if (s_iMinutes > 0)
	{
		PrintToChat(staff, "%sThis lasts %d min on this server. For another length, type the minutes after the name.", TITAN_CHAT_TAG, s_iMinutes);
		return;
	}
	PrintToChat(staff, "%sA player who was muted or gagged on their own stays so. Use their name to lift it.", TITAN_CHAT_TAG);
}
