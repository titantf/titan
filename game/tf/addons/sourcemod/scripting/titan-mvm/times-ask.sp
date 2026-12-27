// titan-mvm: a ranked run does not end by accident (#1982). A staff command that would make the run
// invalid says so first and runs when it is entered again within 10 seconds, in chat, in the console
// and from the website's console. And staff can make a run that is played count again:
//
//   sm_validrun <reason>   the reason goes to the staff log; the website lets the waves before it count too
//
// Not asked: before wave 1 (there is no run to lose), in a run that is invalid already, and for
// SourceMod's own admin menu, which tells only what it did.
//
// Log lines (grep "time:"):
//   time: <command> asks first, the run still counts, wave <n>
//   time: the run counts again, was <reason> of wave <n>, <ranked | not ranked: why>

static char s_sAskLine[MAXPLAYERS + 1][256]; // what each of them entered last, 0 the console
static float s_flAskAt[MAXPLAYERS + 1];

void TimesAsk_Init()
{
	RegAdminCmd("sm_validrun", Command_ValidRun, ADMFLAG_BAN, "Make the invalid MvM run that is played count again: sm_validrun <reason>");
}

void TimesAsk_OnMapStart()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		s_sAskLine[client][0] = '\0'; // the clock starts over with the map
	}
}

/** True when the command has to wait: it would end a ranked run, and was not entered twice. */
bool TimesAsk_First(int client, const char[] command)
{
	if (!Times_CanLose())
	{
		return false;
	}
	char line[256], rest[192];
	GetCmdArgString(rest, sizeof(rest));
	FormatEx(line, sizeof(line), "%d %s %s", client > 0 ? GetClientUserId(client) : 0, command, rest);
	float now = GetEngineTime();
	bool again = Times_IsAgain(s_sAskLine[client], s_flAskAt[client], line, now);
	if (again)
	{
		s_sAskLine[client][0] = '\0';
		return false;
	}
	strcopy(s_sAskLine[client], sizeof(s_sAskLine[]), line);
	s_flAskAt[client] = now;
	int wave = Mvm_CurrentWave();
	char text[192];
	FormatEx(text, sizeof(text), "This makes the run invalid (wave %d of %d): no records, stars or bonus XP. To do it anyway, do it again within %d seconds.",
		wave, Mvm_TotalWaves(), RoundFloat(TIMES_AGAIN));
	if (client > 0)
	{
		Titan_PrintToChat(client, "%s", text); // a menu runs commands too, and its answer would be in the console
	}
	if (client == 0 || GetCmdReplySource() == SM_REPLY_TO_CONSOLE)
	{
		ReplyToCommand(client, "%s", text);
	}
	LogMessage("time: %s asks first, the run still counts, wave %d", command, wave);
	return true;
}

public Action Command_ValidRun(int client, int args)
{
	char reason[128];
	GetCmdArgString(reason, sizeof(reason));
	ReplaceString(reason, sizeof(reason), "\"", ""); // OnLogAction reads what stands outside quotes
	TrimString(reason);
	if (reason[0] == '\0')
	{
		ReplyToCommand(client, "%sUsage: sm_validrun <reason>. The invalid run that is played counts again.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (Times_Finished())
	{
		ReplyToCommand(client, "%sThis run is over. Mark it valid on the website.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (TimesCheats_On())
	{
		ReplyToCommand(client, "%ssv_cheats or another game speed is still on. Turn it off first.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	int wave;
	int was = Times_Restore(wave);
	if (was == CHEAT_NONE)
	{
		ReplyToCommand(client, "%sThis run is not invalid.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char id[16], popfile[PLATFORM_MAX_PATH], why[80];
	Cheat_Id(was, id, sizeof(id));
	Mvm_Popfile(popfile, sizeof(popfile));
	int flaw = Times_Why();
	if (flaw != TIMES_RANKED)
	{
		Times_ReasonText(flaw, why, sizeof(why));
	}
	LogMessage("time: the run counts again, was %s of wave %d, %s%s", id, wave, flaw == TIMES_RANKED ? "ranked" : "not ranked: ", why);
	LogAction(client, -1, "\"%L\" made the run of %s valid again in wave %d (was invalid: %s, wave %d; reason \"%s\")",
		client, popfile, Mvm_CurrentWave(), id, wave, reason);
	Titan_PrintToChatAll("Staff made this run valid again.");
	if (flaw != TIMES_RANKED)
	{
		Titan_PrintToChatAll("It is still not ranked: %s.", why);
	}
	if (client == 0)
	{
		ReplyToCommand(client, "%sThe run is valid again.%s%s", TITAN_TAG_PLAIN, flaw == TIMES_RANKED ? "" : " It is still not ranked: ", why);
	}
	return Plugin_Handled;
}
