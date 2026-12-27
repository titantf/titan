// titan-admin: what a player reads when a command is not for them (#1762).
// SourceMod's own refusal ("No Access" in translations/core.phrases.txt) says
// the command is for admins. A command that comes with Titan+ (flag t or r and
// no other) is refused here first, with where to get Titan+, and so is a
// command that only owners have (#1765).

static StringMap s_hPlusCommands; // commands that already have a listener

void Refusal_Init()
{
	s_hPlusCommands = new StringMap();
}

/** Every plugin of the map is loaded: find the Titan+ and root commands that are new since the last map. */
void Refusal_OnConfigsExecuted()
{
	char name[64];
	CommandIterator it = new CommandIterator();
	while (it.Next())
	{
		it.GetName(name, sizeof(name));
		int flags = Roles_CommandFlags(name, it.Flags);
		if (flags != 0 && (flags & ~(ADMFLAG_CUSTOM4 | ADMFLAG_CUSTOM6)) == 0 && s_hPlusCommands.SetValue(name, 1, false))
		{
			AddCommandListener(Refusal_OnPlusCommand, name);
		}
		else if ((flags & ADMFLAG_ROOT) != 0 && s_hPlusCommands.SetValue(name, 1, false))
		{
			AddCommandListener(Refusal_OnRootCommand, name);
		}
	}
	delete it;
}

public Action Refusal_OnPlusCommand(int client, const char[] command, int args)
{
	if (client == 0 || !IsClientInGame(client) || CheckCommandAccess(client, command, ADMFLAG_CUSTOM6))
	{
		return Plugin_Continue;
	}
	ReplyToCommand(client, "%sThis command comes with Titan+. Get it at titan.tf/plus", TITAN_TAG_PLAIN);
	return Plugin_Stop;
}

public Action Refusal_OnRootCommand(int client, const char[] command, int args)
{
	if (client == 0 || !IsClientInGame(client) || !Roles_IsOwnerCommand(command)
		|| CheckCommandAccess(client, command, ADMFLAG_ROOT))
	{
		return Plugin_Continue;
	}
	ReplyToCommand(client, "%sThis command is for owners", TITAN_TAG_PLAIN);
	return Plugin_Stop;
}
