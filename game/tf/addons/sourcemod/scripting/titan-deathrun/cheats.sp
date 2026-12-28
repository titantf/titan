// titan-deathrun: staff commands and server settings that end the runs of a round (#4164): sv_cheats, another
// game speed, and the commands of titan/cheat-commands.inc, typed or from the admin menu. A command for some
// players ends the runs of those players and of who typed it, any other one the runs of everybody. What a player
// without staff rights can type (an item of the store) ends only their own run.

static ConVar s_cvCheats;
static ConVar s_cvSpeed;

void Cheats_Init()
{
	s_cvCheats = FindConVar("sv_cheats");
	if (s_cvCheats != null)
	{
		s_cvCheats.AddChangeHook(Cheats_OnSetting);
	}
	s_cvSpeed = FindConVar("host_timescale");
	if (s_cvSpeed != null)
	{
		s_cvSpeed.AddChangeHook(Cheats_OnSetting);
	}
	char command[32];
	for (int i = 0; i < Cheat_Count(); i++)
	{
		Cheat_Command(i, command, sizeof(command));
		AddCommandListener(Cheats_OnCommand, command);
	}
}

/** At the start of a round, and when one of the two settings changes. */
void Cheats_Check()
{
	if ((s_cvCheats != null && s_cvCheats.BoolValue) || (s_cvSpeed != null && s_cvSpeed.FloatValue != 1.0))
	{
		Cheats_EndAll("sv_cheats or host_timescale");
	}
}

public void Cheats_OnSetting(ConVar convar, const char[] oldValue, const char[] newValue)
{
	Cheats_Check();
}

static void Cheats_EndAll(const char[] what)
{
	if (g_bDrRound && Runs_Any())
	{
		LogMessage("round: no more times, %s", what);
		Runs_EndAll(DR_END_CHEAT);
	}
}

public Action Cheats_OnCommand(int client, const char[] command, int args)
{
	if (!g_bDrRound || !Runs_Any() || Cheat_Check(client, command, args) == CHEAT_NONE)
	{
		return Plugin_Continue;
	}
	char first[64], name[MAX_TARGET_LENGTH];
	int targets[MAXPLAYERS];
	bool multi;
	int count;
	if (args >= 1)
	{
		GetCmdArg(1, first, sizeof(first));
		count = ProcessTargetString(first, client, targets, sizeof(targets), 0, name, sizeof(name), multi);
	}
	if (count <= 0 && client > 0 && (GetUserAdmin(client) == INVALID_ADMIN_ID || StrEqual(command, "sm_store_use", false)))
	{
		Runs_End(client, DR_END_CHEAT);
		return Plugin_Continue;
	}
	if (count <= 0)
	{
		Cheats_EndAll(command);
		return Plugin_Continue;
	}
	for (int i = 0; i < count; i++)
	{
		Runs_End(targets[i], DR_END_CHEAT);
	}
	if (client > 0)
	{
		Runs_End(client, DR_END_CHEAT);
	}
	return Plugin_Continue;
}

/** SourceMod's own admin menu runs no command: its log line tells what it did. */
public Action OnLogAction(Handle source, Identity ident, int client, int target, const char[] message)
{
	if (!g_bDrRound || client < 1 || ident != Identity_Plugin || Cheat_FromLog(message) == CHEAT_NONE)
	{
		return Plugin_Continue;
	}
	if (target > 0 && target <= MaxClients)
	{
		Runs_End(target, DR_END_CHEAT);
	}
	else
	{
		Cheats_EndAll("admin menu");
	}
	return Plugin_Continue;
}
