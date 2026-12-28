// titan-mvm: the players' mission vote and the switch itself (#683). A vote
// runs only between waves, since a new mission starts again at wave 1; one that
// passes after a wave began meanwhile switches when that wave is over. The vote
// is TF2's own vote panel (NativeVotes), or a SourceMod vote menu without that
// plugin.

#define MISSION_VOTE_TIME 20

static ConVar g_cvVote;
static ConVar g_cvVotePercent;
static ConVar g_cvVoteCooldown;

MissionEntry g_Vote;        // the mission voted on; no name: none
bool g_bVotePending;        // passed, waits for the running wave
static Handle g_hVotePending;
static bool g_bVoteWon;             // the mission was won since the vote began
float g_fVoteAllowedAt;     // engine time: no vote before it, after one that failed or that nobody answered

static int g_iVoteBy;              // user id of who started the vote, 0 none

static MissionEntry g_Switch;      // the mission being loaded
static char g_sSwitchBy[TITAN_CHAT_NAME_BYTES];
static int g_iSwitchFor;           // user id whose menu opens again after the switch, 0 none
Handle g_hSwitch;
static float g_fSwitchUntil;       // game time
static bool g_bSwitchAgain;        // this switch is on its second try

void Vote_Init()
{
	g_cvVote = CreateConVar("titan_mvm_mission_vote", "1",
		"Players may vote to switch the mission between waves (sm_mission); admins always switch at once", _, true, 0.0, true, 1.0);
	g_cvVotePercent = CreateConVar("titan_mvm_mission_vote_percent", "0.6",
		"Share of yes votes, of those who voted, a mission vote needs to pass", _, true, 0.0, true, 1.0);
	g_cvVoteCooldown = CreateConVar("titan_mvm_mission_vote_cooldown", "60",
		"Seconds without a new mission vote after one that failed or that nobody answered", _, true, 0.0);
	AddCommandListener(Vote_OnCallVote, "callvote");
	HookEvent("mvm_mission_complete", Vote_OnMissionWon, EventHookMode_PostNoCopy);
}

/**
 * TF2's own Change Mission vote sends a mission's short name, its popfile
 * without the map name ("exp_nuclear_winter" for
 * mvm_doppler_b12_exp_nuclear_winter), and TF2 loads scripts/population/<short>.pop
 * before the map's own file. Attack on Teufort installs its normal-map missions
 * there under such names, so the vote loaded AOT's mission on the MvM map and
 * its plain `Where spawnbot` flooded the console (#959). A short name of this
 * map's mission that another popfile also uses becomes this plugin's vote for
 * the map's mission; a name that is not this map's at all is refused. So is a
 * mission staff switched off (#1488), whose file TF2 would still load.
 */
Action Vote_OnCallVote(int client, const char[] command, int argc)
{
	char issue[32], details[PLATFORM_MAX_PATH];
	if (client == 0 || argc < 2)
	{
		return Plugin_Continue;
	}
	GetCmdArg(1, issue, sizeof(issue));
	if (!StrEqual(issue, "ChangeMission", false))
	{
		return Plugin_Continue;
	}
	GetCmdArg(2, details, sizeof(details));
	ArrayList list = Mission_CurrentPopfiles();
	if (list == null || details[0] == '\0' || Mission_FindName(list, details) != -1)
	{
		return Plugin_Continue;
	}
	char map[PLATFORM_MAX_PATH], full[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	Format(full, sizeof(full), "%s_%s", map, details);
	if (StrEqual(details, "normal", false) && Mission_FindName(list, full) == -1 && !Pool_IsOff(full))
	{
		// TF2's short name of the mission that has just the map's name.
		strcopy(full, sizeof(full), map);
	}
	if (Pool_IsOff(full) || Pool_IsOff(details))
	{
		LogMessage("Refused a vote for '%s' on %s: that mission is off (#1488).", details, map);
		Titan_PrintToChat(client, "That mission is switched off on this server. Type !mission to pick one.");
		return Plugin_Handled;
	}
	char path[PLATFORM_MAX_PATH];
	Format(path, sizeof(path), "%s%s.pop", POPULATION_PATH, details);
	if (!FileExists(path, true))
	{
		// TF2 finds the map's own popfile, or refuses a name it does not know.
		return Plugin_Continue;
	}
	MissionEntry entry;
	if (Catalog_Find(full, entry))
	{
		LogMessage("A vote for '%s' would load %s; voting for '%s' instead (#959).", details, path, entry.name);
		Vote_Start(client, entry);
		return Plugin_Handled;
	}
	LogMessage("Refused a vote for '%s' on %s: not a mission of this map (#959).", details, map);
	Titan_PrintToChat(client, "That mission is not for this map. Type !mission to pick one.");
	return Plugin_Handled;
}

/** A passed vote waits for the end of the last wave, and mostly the map changes then (#3588). */
public void Vote_OnMissionWon(Event event, const char[] name, bool dontBroadcast)
{
	g_bVoteWon = true;
	if (g_bVotePending)
	{
		Vote_SayWon();
	}
}

static void Vote_SayWon()
{
	LogMessage("The mission was won before the switch to '%s'.", g_Vote.name);
	Titan_PrintToChatAll("The mission is won: %s starts only if the server stays on this map.", g_Vote.label);
}

void Vote_OnMapEnd()
{
	Vote_Forget();
	delete g_hSwitch;
}

/** The vote's mission was loaded, refused or replaced by an admin's. */
static void Vote_Forget()
{
	g_Vote.name[0] = '\0';
	g_iVoteBy = 0;
	g_bVotePending = false;
	delete g_hVotePending;
}

static bool Vote_Native()
{
	return LibraryExists(NATIVEVOTES_LIBRARY);
}

bool Vote_IsVoter(int client)
{
#if defined TITAN_LIVETEST
	return IsClientInGame(client) && !IsClientSourceTV(client) && GetClientTeam(client) == 2;
#else
	return Mvm_IsHuman(client);
#endif
}

/** A voter on the team that fights the wave. Only they vote on Chaos, Fast mode and the run modifiers; a mission vote takes everyone (#3259). */
bool Vote_IsDefender(int client)
{
	return Vote_IsVoter(client) && GetClientTeam(client) == Mvm_HumanTeam();
}

/** Voters whose votes count: the AFK ones do not (#1408). `afk` gets how many those are. `defenders`: only those of Vote_IsDefender. */
int Vote_Active(int &afk, bool defenders = false)
{
	int active;
	afk = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || !Vote_IsVoter(i) || (defenders && !Vote_IsDefender(i)))
		{
			continue;
		}
		if (TitanAfk_Is(i))
		{
			afk++;
		}
		else
		{
			active++;
		}
	}
	return active;
}

/** Asks the defenders; false, and the player is told why, when no vote can start now. */
bool Vote_Start(int client, MissionEntry entry)
{
	TitanAfk_Touch(client);
	g_bVoteWon = false;
	bool nativeVote = Vote_Native();
	int cooldown = RoundToCeil(g_fVoteAllowedAt - GetEngineTime());
	int delay = nativeVote ? NativeVotes_CheckVoteDelay() : CheckVoteDelay();
	delay = cooldown > delay ? cooldown : delay;
	if (!g_cvVote.BoolValue)
	{
		Titan_PrintToChat(client, "Mission votes are off on this server.");
		return false;
	}
	if (!Mission_BetweenWaves())
	{
		Titan_PrintToChat(client, "The mission can change only between waves.");
		return false;
	}
	if (g_hSwitch != null)
	{
		Titan_PrintToChat(client, "The mission is changing right now.");
		return false;
	}
	if (IsVoteInProgress() || (nativeVote && NativeVotes_IsVoteInProgress()))
	{
		Titan_PrintToChat(client, "A vote is already running.");
		return false;
	}
	if (delay > 0)
	{
		Titan_PrintToChat(client, "Wait %d %s before the next vote.", delay, delay == 1 ? "second" : "seconds");
		return false;
	}

	int voters[MAXPLAYERS + 1];
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && Vote_IsVoter(i))
		{
			voters[count++] = i;
		}
	}
	Vote_Forget();
	g_Vote = entry;
	g_iVoteBy = GetClientUserId(client);
	if (!(nativeVote ? Vote_ShowNative(client, voters, count) : Vote_ShowMenu(voters, count)))
	{
		Vote_Forget();
		Titan_PrintToChat(client, "The vote could not start. Try again in a moment.");
		return false;
	}
	int afk;
	int active = Vote_Active(afk);
	LogMessage("%N started a vote for mission '%s' (%d active players, %d AFK do not count).", client, entry.name, active, afk);
	char name[TITAN_CHAT_NAME_BYTES], title[MISSION_LABEL_LEN];
	TitanChat_StyledName(client, name, sizeof(name));
	Catalog_Title(entry, title, sizeof(title));
	Titan_PrintToChatAll("%s asks to switch the mission to %s: vote now.", name, title);
	return true;
}

static bool Vote_ShowNative(int client, const int[] voters, int count)
{
	Handle vote = NativeVotes_Create(Vote_OnNative, NATIVEVOTES_CUSTOM_YESNO, NATIVEVOTES_ACTIONS);
	if (vote == null)
	{
		return false;
	}
	char title[MISSION_LABEL_LEN];
	Catalog_Title(g_Vote, title, sizeof(title));
	NativeVotes_SetInitiator(vote, client);
	NativeVotes_SetDetails(vote, "Switch the mission to %s?\n(it starts at wave 1)", title);
	int clients[MAXPLAYERS + 1];
	for (int i = 0; i < count; i++)
	{
		clients[i] = voters[i];
	}
	if (!NativeVotes_Display(vote, clients, count, MISSION_VOTE_TIME))
	{
		delete vote;
		return false;
	}
	return true;
}

static bool Vote_ShowMenu(const int[] voters, int count)
{
	Menu vote = new Menu(Vote_OnMenu, MenuAction_VoteCancel | MenuAction_VoteEnd | MenuAction_End);
	char title[MISSION_LABEL_LEN];
	Catalog_Title(g_Vote, title, sizeof(title));
	Titan_MenuTitle(vote, "Switch the mission to %s?\n(it starts at wave 1)", title);
	vote.AddItem("yes", "Yes");
	vote.AddItem("no", "No");
	vote.ExitButton = false;
	int clients[MAXPLAYERS + 1];
	for (int i = 0; i < count; i++)
	{
		clients[i] = voters[i];
	}
	if (!vote.DisplayVote(clients, count, MISSION_VOTE_TIME))
	{
		delete vote;
		return false;
	}
	return true;
}

// In both votes item 0 is "yes", and VoteEnd packs the votes the same way.
public int Vote_OnNative(Handle vote, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete vote;
	}
	else if (action == MenuAction_VoteCancel)
	{
		NativeVotes_DisplayFail(vote, param1 == VoteCancel_NoVotes ? NATIVEVOTES_FAIL_VOTES : NATIVEVOTES_FAIL_GENERIC);
		Vote_Cancelled();
	}
	else if (action == MenuAction_VoteEnd)
	{
		float yes = Vote_YesShare(param1, param2);
		if (g_Vote.name[0] == '\0')
		{
			// An admin switched the mission meanwhile: there is no next one to name.
			NativeVotes_DisplayFail(vote, NATIVEVOTES_FAIL_GENERIC);
		}
		else if (yes >= g_cvVotePercent.FloatValue)
		{
			NativeVotes_DisplayPass(vote, "Next mission: %s", g_Vote.label);
		}
		else
		{
			NativeVotes_DisplayFail(vote, NATIVEVOTES_FAIL_LOSES);
		}
		Vote_Result(yes);
	}
	return 0;
}

public int Vote_OnMenu(Menu menu, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_VoteCancel)
	{
		Vote_Cancelled();
	}
	else if (action == MenuAction_VoteEnd)
	{
		Vote_Result(Vote_YesShare(param1, param2));
	}
	return 0;
}

static float Vote_YesShare(int winner, int packed)
{
	int votes, total;
	GetMenuVoteInfo(packed, votes, total);
	float share = total > 0 ? float(votes) / float(total) : 0.0;
	return winner == 0 ? share : 1.0 - share;
}

static void Vote_Cancelled()
{
	if (g_Vote.name[0] != '\0')
	{
		LogMessage("The vote for mission '%s' ended without a result.", g_Vote.name);
		Titan_PrintToChatAll("The mission vote ended without a result; the mission stays.");
		g_fVoteAllowedAt = GetEngineTime() + g_cvVoteCooldown.FloatValue;
		Vote_Forget();
	}
}

static void Vote_Result(float yes)
{
	// An admin switched the mission, or the map ended, during the vote.
	if (g_Vote.name[0] == '\0')
	{
		return;
	}
	float needed = g_cvVotePercent.FloatValue;
	LogMessage("The vote for mission '%s' ended: %.0f%% yes, %.0f%% needed.", g_Vote.name, yes * 100.0, needed * 100.0);
	if (yes < needed)
	{
		g_fVoteAllowedAt = GetEngineTime() + g_cvVoteCooldown.FloatValue;
		Titan_PrintToChatAll("The mission vote failed: %.0f%% yes, %.0f%% needed.", yes * 100.0, needed * 100.0);
		Vote_Forget();
		return;
	}
	Titan_PrintToChatAll("The mission vote passed: %.0f%% yes.", yes * 100.0);
	if (Mission_BetweenWaves())
	{
		Vote_Apply();
		return;
	}
	g_bVotePending = true;
	g_hVotePending = CreateTimer(1.0, Timer_VotePending, _, TIMER_REPEAT);
	if (g_bVoteWon)
	{
		Vote_SayWon();
		return;
	}
	Titan_PrintToChatAll("A wave began during the vote: the mission switches when it ends.");
}

public Action Timer_VotePending(Handle timer)
{
	if (g_bVotePending && !Mission_BetweenWaves())
	{
		return Plugin_Continue;
	}
	g_hVotePending = null;
	Vote_Apply();
	return Plugin_Stop;
}

static void Vote_Apply()
{
	MissionEntry entry;
	entry = g_Vote;
	Vote_Switch(0, entry);
}

/** Loads a mission now; client 0 for a passed vote. Says so once TF2 runs it. */
void Vote_Switch(int client, MissionEntry entry)
{
	// The admin who switched, or who started the passed vote, gets the menu again (#683).
	int reopen = client != 0 ? GetClientUserId(client) : g_iVoteBy;
	Vote_Forget();
	delete g_hSwitch;
	g_iSwitchFor = reopen;
	g_Switch = entry;
	g_bSwitchAgain = false;
	g_sSwitchBy[0] = '\0';
	if (client != 0)
	{
		TitanChat_StyledName(client, g_sSwitchBy, sizeof(g_sSwitchBy));
	}
	Mission_Load(entry.name);
	// mission.sp holds the command back in the first seconds of a map.
	float held = RAFMOD_VOTE_WINDOW - GetGameTime();
	g_fSwitchUntil = GetGameTime() + (held > 0.0 ? held : 0.0) + 3.0;
	g_hSwitch = CreateTimer(0.5, Timer_SwitchDone, _, TIMER_REPEAT);
}

public Action Timer_SwitchDone(Handle timer)
{
	char running[PLATFORM_MAX_PATH];
	Mvm_Popfile(running, sizeof(running));
	if (!StrEqual(running, g_Switch.name, false))
	{
		if (GetGameTime() < g_fSwitchUntil)
		{
			return Plugin_Continue;
		}
		// TF2 sometimes does not find a mission file that is there, and does a moment later (#3597).
		if (!g_bSwitchAgain && Mission_BetweenWaves())
		{
			g_bSwitchAgain = true;
			LogMessage("Mission '%s' did not load, second try.", g_Switch.name);
			Mission_Load(g_Switch.name);
			g_fSwitchUntil = GetGameTime() + 3.0;
			return Plugin_Continue;
		}
		g_hSwitch = null;
		LogError("titan-mvm: mission '%s' did not load, '%s' still runs", g_Switch.name, running);
		Titan_PrintToChatAll("%s could not be loaded; the mission stays.", g_Switch.label);
		Vote_Reopen(g_iSwitchFor);
		return Plugin_Stop;
	}
	g_hSwitch = null;
	LogMessage("Mission '%s' runs now.", running);
	if (g_sSwitchBy[0] != '\0')
	{
		Titan_PrintToChatAll("%s switched the mission to %s.", g_sSwitchBy, g_Switch.label);
	}
	else
	{
		Titan_PrintToChatAll("The mission is now %s.", g_Switch.label);
	}
	Vote_Reopen(g_iSwitchFor);
	return Plugin_Stop;
}

/**
 * Opens the mission menu again, with the new mission marked as running, so the
 * next change is one pick away. Not over a menu or vote the player has open.
 */
static void Vote_Reopen(int userid)
{
	int client = userid != 0 ? GetClientOfUserId(userid) : 0;
	if (client != 0 && IsClientInGame(client) && GetClientMenu(client) == MenuSource_None)
	{
		Menu_ShowTiers(client);
	}
}
