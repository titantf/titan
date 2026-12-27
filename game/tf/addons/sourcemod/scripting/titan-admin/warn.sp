// titan-admin: `sm_warn <target> <reason>` (#1164). The player is told in
// chat and in the centre of the screen; the LogAction line
// `"<admin>" warned "<target>" (reason "...")` becomes
// `admin.log {kind: action, action: warn}` with the target's SteamID (log.sp),
// so a warning counts like the other staff actions.

void Warn_Init()
{
	RegAdminCmd("sm_warn", Admin_Warn, ADMFLAG_GENERIC, "sm_warn <target> <reason> - warn a player");
}

public Action Admin_Warn(int client, int args)
{
	if (args < 2)
	{
		ReplyToCommand(client, "%sUsage: !warn <userid|name> <reason>", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char pattern[MAX_NAME_LENGTH], reason[128], arg[128];
	GetCmdArg(1, pattern, sizeof(pattern));
	for (int i = 2; i <= args; i++)
	{
		GetCmdArg(i, arg, sizeof(arg));
		if (i > 2)
		{
			StrCat(reason, sizeof(reason), " ");
		}
		StrCat(reason, sizeof(reason), arg);
	}
	char name[MAX_TARGET_LENGTH];
	bool ml;
	int targets[MAXPLAYERS];
	int count = ProcessTargetString(pattern, client, targets, sizeof(targets), COMMAND_FILTER_NO_BOTS, name, sizeof(name), ml);
	if (count <= 0)
	{
		ReplyToTargetError(client, count);
		return Plugin_Handled;
	}
	for (int i = 0; i < count; i++)
	{
		int target = targets[i];
		PrintToChat(target, "%sYou have been warned by an admin: %s", TITAN_CHAT_TAG, reason);
		PrintCenterText(target, "Warning: %s", reason);
		LogAction(client, target, "\"%L\" warned \"%L\" (reason \"%s\")", client, target, reason);
	}
	ReplyToCommand(client, "%sWarned %d player(s): %s", TITAN_TAG_PLAIN, count, reason);
	return Plugin_Handled;
}
