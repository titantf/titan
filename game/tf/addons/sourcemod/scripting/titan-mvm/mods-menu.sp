// titan-mvm: turning the run modifiers (#883, mods.sp) on and off with !mvmmod. Between waves a
// defender opens a menu of the five modifiers with their state and picks one. An admin
// (sm_mvmmod_admin override, generic flag) turns it on or off at once; anyone else starts a
// yes/no vote, TF2's own vote panel (NativeVotes) or a SourceMod vote menu, that passes with more
// than titan_mvm_mods_vote_percent of the defenders who could vote (not voting is a no).
//   !mvmmod                    the menu
//   !mvmmod <name> [on|off]    the same for one modifier (glass, gravity, bloodlust, hardcore,
//                              norespawns); the server console may use it too.

#define MODS_VOTE_TIME 20

static ConVar g_cvModsVote;
static ConVar g_cvModsVotePercent;
static int g_iModsVoteMod = -1;   // the modifier voted on, -1 none
static bool g_bModsVoteOn;        // the running vote turns it on

void Mods_MenuInit()
{
	g_cvModsVote = CreateConVar("titan_mvm_mods_vote", "1", "Defenders may vote a run modifier on or off (sm_mvmmod); admins set them without a vote", _, true, 0.0, true, 1.0);
	g_cvModsVotePercent = CreateConVar("titan_mvm_mods_vote_percent", "0.5", "A run modifier vote passes with more than this share of yes votes, of every defender who could vote", _, true, 0.0, true, 1.0);
	RegConsoleCmd("sm_mvmmod", Command_MvmMod, "MvM run modifiers between waves: Glass Cannon, Low Gravity, Bloodlust, Hardcore, No Respawns (a vote, or at once for admins)");
}

static bool Mods_IsAdmin(int client)
{
	return client == 0 || CheckCommandAccess(client, "sm_mvmmod_admin", ADMFLAG_GENERIC, true);
}

/** Why `client` cannot change a modifier now ("" when they can). */
static void Mods_Refusal(int client, char[] out, int maxlen)
{
	out[0] = '\0';
	if (!g_cvMods.BoolValue)
	{
		strcopy(out, maxlen, "Run modifiers are off on this server.");
	}
	else if (!Mods_Allowed())
	{
		strcopy(out, maxlen, "Run modifiers are for the normal mvm_ maps only.");
	}
	else if (!Mission_BetweenWaves())
	{
		strcopy(out, maxlen, "Run modifiers change only between waves.");
	}
	else if (client != 0 && !Mods_IsAdmin(client) && !g_cvModsVote.BoolValue)
	{
		strcopy(out, maxlen, "Run modifier votes are off on this server.");
	}
}

public Action Command_MvmMod(int client, int args)
{
	if (client != 0 && !Mvm_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char why[96];
	Mods_Refusal(client, why, sizeof(why));
	if (why[0] != '\0')
	{
		Mods_Reply(client, why);
		return Plugin_Handled;
	}
	if (args < 1)
	{
		if (client == 0)
		{
			ReplyToCommand(client, "Usage: sm_mvmmod <glass|gravity|bloodlust|hardcore|norespawns> [on|off]");
			return Plugin_Handled;
		}
		Mods_ShowMenu(client);
		return Plugin_Handled;
	}
	char word[32];
	GetCmdArg(1, word, sizeof(word));
	int mod = Mods_IdOf(word);
	if (mod == -1)
	{
		Mods_Reply(client, "Run modifiers: glass, gravity, bloodlust, hardcore, norespawns.");
		return Plugin_Handled;
	}
	bool on = !Mods_Has(mod);
	if (args >= 2)
	{
		GetCmdArg(2, word, sizeof(word));
		on = StrEqual(word, "on", false) || StrEqual(word, "1");
	}
	Mods_Ask(client, mod, on);
	return Plugin_Handled;
}

static void Mods_Reply(int client, const char[] text)
{
	if (client == 0)
	{
		ReplyToCommand(client, "%s%s", TITAN_CHAT_TAG, text);
		return;
	}
	Titan_PrintToChat(client, "%s", text);
}

static void Mods_ShowMenu(int client)
{
	Menu menu = new Menu(Mods_OnPick);
	Titan_MenuTitle(menu, Mods_IsAdmin(client) ? "Run modifiers (rest of the mission)" : "Run modifiers: vote one on or off");
	for (int mod = 0; mod < MODS_COUNT; mod++)
	{
		char name[32], line[64], info[4];
		Mods_Name(mod, name, sizeof(name));
		FormatEx(line, sizeof(line), "%s: %s", name, Mods_Has(mod) ? "on" : "off");
		IntToString(mod, info, sizeof(info));
		menu.AddItem(info, line);
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Mods_OnPick(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[4];
		menu.GetItem(item, info, sizeof(info));
		int mod = StringToInt(info);
		char why[96];
		Mods_Refusal(client, why, sizeof(why));
		if (why[0] != '\0')
		{
			Titan_PrintToChat(client, "%s", why);
			return 0;
		}
		Mods_Ask(client, mod, !Mods_Has(mod));
	}
	return 0;
}

/** An admin sets it now; a defender starts a vote. */
static void Mods_Ask(int client, int mod, bool on)
{
	char name[32];
	Mods_Name(mod, name, sizeof(name));
	if (Mods_Has(mod) == on)
	{
		char line[64];
		FormatEx(line, sizeof(line), "%s is %s already.", name, on ? "on" : "off");
		Mods_Reply(client, line);
		return;
	}
	if (Mods_IsAdmin(client))
	{
		char by[TITAN_CHAT_NAME_BYTES];
		if (client == 0)
		{
			strcopy(by, sizeof(by), "The server");
		}
		else
		{
			TitanChat_StyledName(client, by, sizeof(by));
		}
		Mods_Set(mod, on);
		Mods_Announce(mod, on, by);
		return;
	}
	Mods_StartVote(client, mod, on);
}

static void Mods_StartVote(int client, int mod, bool on)
{
	bool nativeVote = LibraryExists(NATIVEVOTES_LIBRARY);
	if (IsVoteInProgress() || (nativeVote && NativeVotes_IsVoteInProgress()))
	{
		Titan_PrintToChat(client, "A vote is already running.");
		return;
	}
	int delay = nativeVote ? NativeVotes_CheckVoteDelay() : CheckVoteDelay();
	if (delay > 0)
	{
		Titan_PrintToChat(client, "Wait %d %s before the next vote.", delay, delay == 1 ? "second" : "seconds");
		return;
	}
	int voters[MAXPLAYERS + 1];
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Vote_IsVoter(i))
		{
			voters[count++] = i;
		}
	}
	if (count == 0)
	{
		return;
	}
	g_iModsVoteMod = mod;
	g_bModsVoteOn = on;
	char name[32], line[128], question[192];
	Mods_Name(mod, name, sizeof(name));
	Mods_Describe(mod, line, sizeof(line));
	if (on)
	{
		FormatEx(question, sizeof(question), "Turn %s on for the rest of the mission?\n(%s)", name, line);
	}
	else
	{
		FormatEx(question, sizeof(question), "Turn %s off?", name);
	}
	if (!(nativeVote ? Mods_ShowNative(client, question, voters, count) : Mods_ShowVoteMenu(question, voters, count)))
	{
		g_iModsVoteMod = -1;
		Titan_PrintToChat(client, "The vote could not start. Try again in a moment.");
		return;
	}
	char who[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, who, sizeof(who));
	Titan_PrintToChatAll("%s asks to turn %s%s%s %s: vote now.", who, TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT, on ? "on" : "off");
}

static bool Mods_ShowNative(int client, const char[] question, const int[] voters, int count)
{
	Handle vote = NativeVotes_Create(Mods_OnNative, NATIVEVOTES_CUSTOM_YESNO, NATIVEVOTES_ACTIONS);
	if (vote == null)
	{
		return false;
	}
	NativeVotes_SetInitiator(vote, client);
	NativeVotes_SetDetails(vote, "%s", question);
	int clients[MAXPLAYERS + 1];
	for (int i = 0; i < count; i++)
	{
		clients[i] = voters[i];
	}
	if (!NativeVotes_Display(vote, clients, count, MODS_VOTE_TIME))
	{
		delete vote;
		return false;
	}
	return true;
}

static bool Mods_ShowVoteMenu(const char[] question, const int[] voters, int count)
{
	Menu vote = new Menu(Mods_OnVoteMenu, MenuAction_VoteCancel | MenuAction_VoteEnd | MenuAction_End);
	Titan_MenuTitle(vote, question);
	vote.AddItem("yes", "Yes");
	vote.AddItem("no", "No");
	vote.ExitButton = false;
	int clients[MAXPLAYERS + 1];
	for (int i = 0; i < count; i++)
	{
		clients[i] = voters[i];
	}
	if (!vote.DisplayVote(clients, count, MODS_VOTE_TIME))
	{
		delete vote;
		return false;
	}
	return true;
}

public int Mods_OnNative(Handle vote, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete vote;
	}
	else if (action == MenuAction_VoteCancel)
	{
		NativeVotes_DisplayFail(vote, param1 == VoteCancel_NoVotes ? NATIVEVOTES_FAIL_VOTES : NATIVEVOTES_FAIL_GENERIC);
		Mods_VoteResult(false);
	}
	else if (action == MenuAction_VoteEnd)
	{
		bool passed = Mods_VotePassed(param1, param2);
		if (passed)
		{
			NativeVotes_DisplayPass(vote, "Run modifier changed");
		}
		else
		{
			NativeVotes_DisplayFail(vote, NATIVEVOTES_FAIL_LOSES);
		}
		Mods_VoteResult(passed);
	}
	return 0;
}

public int Mods_OnVoteMenu(Menu menu, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_VoteCancel)
	{
		Mods_VoteResult(false);
	}
	else if (action == MenuAction_VoteEnd)
	{
		Mods_VoteResult(Mods_VotePassed(param1, param2));
	}
	return 0;
}

/** Yes votes over every defender who could vote, so a no-show counts as no. */
static bool Mods_VotePassed(int winner, int packed)
{
	int votes, total;
	GetMenuVoteInfo(packed, votes, total);
	int voters;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Vote_IsVoter(i))
		{
			voters++;
		}
	}
	if (voters < total)
	{
		voters = total;
	}
	return Mods_VotePasses(Mods_YesVotes(winner, votes, total), voters, g_cvModsVotePercent.FloatValue);
}

static void Mods_VoteResult(bool passed)
{
	int mod = g_iModsVoteMod;
	g_iModsVoteMod = -1;
	if (mod == -1)
	{
		return;
	}
	char name[32];
	Mods_Name(mod, name, sizeof(name));
	LogMessage("titan-mvm: the %s %s vote %s", name, g_bModsVoteOn ? "on" : "off", passed ? "passed" : "failed");
	if (!passed)
	{
		Titan_PrintToChatAll("The %s vote failed.", name);
		return;
	}
	// The vote ran 20 seconds: a wave or a run may have started meanwhile.
	if (!Mods_Allowed() || !Mission_BetweenWaves())
	{
		Titan_PrintToChatAll("The %s vote passed, but a wave started: vote again between waves.", name);
		return;
	}
	Mods_Set(mod, g_bModsVoteOn);
	Mods_Announce(mod, g_bModsVoteOn, "The defenders");
}
