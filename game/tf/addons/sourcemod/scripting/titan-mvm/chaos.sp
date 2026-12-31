// titan-mvm: Chaos mode (#693), in every MvM game: any map, whatever its name, and any mission
// (#1645). titan_mvm_chaos 0 is the only thing that turns it off.
//
// !chaos (sm_chaos) starts a 30 s Yes/No vote to turn it on, or off while it is on. Every
// defender who could vote counts: one who does not vote is a no, and it takes more than
// titan_mvm_chaos_vote_percent (60%) yes. A failed vote holds the next one for a while.
//
// While it is on, every titan_mvm_chaos_cycle (60) seconds of wave time the defenders vote on 3
// random effects from their pool (chaos-pure.sp), and the robots roll 1 from theirs. An effect
// applies at once and lasts the mission; each is picked once. A team whose pool is empty gets a
// repeatable boost instead: Power Surge (defenders) or Overclock (robots), +10% damage a stack.
// The effects are in chaos-effects.sp. A new mission, or the same one from the start (#3256, chaos-mission.sp),
// starts the pools over; the convar at 0, the end of the MvM game, the last player who leaves (#3630) or the map's
// end turns Chaos off. Players learn about !chaos the first time they spawn on a map where it can run.

#define CHAOS_VOTE_TIME 30
#define CHAOS_SOUND "misc/halloween/spell_lightning_ball_cast.wav"

ConVar g_cvChaos;                        // chaos-mission.sp reads it too
static ConVar g_cvChaosPercent;
static ConVar g_cvChaosCooldown;
static ConVar g_cvChaosCycle;
static ConVar g_cvChaosPickTime;

bool g_bChaosOn;
int g_iChaosRed;                         // bits of the defenders' effects picked
int g_iChaosBots;                        // bits of the robots' effects rolled
int g_iChaosSurge;                       // Power Surge stacks
int g_iChaosOverclock;                   // Overclock stacks
int g_iChaosSeconds;                     // wave seconds since Chaos came on
int g_iChaosRedSince[CHAOS_RED_COUNT];   // g_iChaosSeconds an effect came at, for its pulses
int g_iChaosBotSince[CHAOS_BOT_COUNT];
static char g_sChaosPopfile[PLATFORM_MAX_PATH];
static bool g_bChaosVoteTurnsOn;
static int g_iChaosVoters;
static float g_fChaosVoteAt;             // engine time: no vote before it, after a failed one
static int g_iChaosOffer[CHAOS_PICKS];
static int g_iChaosOffered;
static bool g_bChaosTold[MAXPLAYERS + 1];

void Chaos_Init()
{
	g_cvChaos = CreateConVar("titan_mvm_chaos", "1", "Players may vote Chaos mode on (sm_chaos) in every MvM game, on any map and mission (0 off)", _, true, 0.0, true, 1.0);
	g_cvChaosPercent = CreateConVar("titan_mvm_chaos_vote_percent", "0.6", "Chaos mode turns on or off with more than this share of yes votes, of every defender who could vote", _, true, 0.0, true, 1.0);
	g_cvChaosCooldown = CreateConVar("titan_mvm_chaos_vote_cooldown", "60", "Seconds without a new Chaos vote after one that failed", _, true, 0.0, true, 600.0);
	g_cvChaosCycle = CreateConVar("titan_mvm_chaos_cycle", "60", "Seconds of wave time between two rounds of Chaos effects", _, true, 30.0, true, 600.0);
	g_cvChaosPickTime = CreateConVar("titan_mvm_chaos_pick_seconds", "15", "Seconds the defenders have to vote on the 3 Chaos effects (shorter than a round)", _, true, 5.0, true, 25.0);
	RegConsoleCmd("sm_chaos", Command_Chaos, "Vote to turn Chaos mode on or off (every MvM map and mission)");
	HookEvent("player_spawn", Event_ChaosSpawn);
	CreateTimer(1.0, Timer_Chaos, _, TIMER_REPEAT);
	ChaosMission_Init();
}

void Chaos_OnMapStart()
{
	Chaos_Reset();
	ChaosMission_OnMapStart();
	PrecacheSound(CHAOS_SOUND, true);
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bChaosTold[client] = false;
	}
}

void Chaos_OnMapEnd()
{
	Chaos_Reset();
}

void Chaos_OnDisconnect(int client)
{
	g_bChaosTold[client] = false;
	ChaosFx_OnDisconnect(client);
	if (g_bChaosOn && Mvm_LastLeaves(client))
	{
		Chaos_TurnOff("everyone left");
	}
}

bool Chaos_RedHas(int effect)
{
	return g_bChaosOn && (g_iChaosRed & (1 << effect)) != 0;
}

bool Chaos_BotHas(int effect)
{
	return g_bChaosOn && (g_iChaosBots & (1 << effect)) != 0;
}

/** Off, with every effect gone. */
static void Chaos_Reset()
{
	g_bChaosOn = false;
	Chaos_ClearEffects();
}

static void Chaos_ClearEffects()
{
	g_iChaosRed = 0;
	g_iChaosBots = 0;
	g_iChaosSurge = 0;
	g_iChaosOverclock = 0;
	g_iChaosSeconds = 0;
	g_iChaosOffered = 0;
	ChaosFx_Clear();
}

public Action Command_Chaos(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "[titan-mvm] sm_chaos is for players in game.");
		return Plugin_Handled;
	}
	if (!g_cvChaos.BoolValue)
	{
		Titan_PrintToChat(client, "Chaos mode is off on this server.");
		return Plugin_Handled;
	}
	if (!g_bChaosOn && !Chaos_Here())
	{
		char when[96];
		Format(when, sizeof(when), "!chaos by %N", client);
		Chaos_LogCheck(when);
		Titan_PrintToChat(client, "Chaos mode needs a Mann vs. Machine game.");
		return Plugin_Handled;
	}
	if (!Vote_IsDefender(client))
	{
		Titan_PrintToChat(client, "Only defenders can vote on Chaos mode.");
		return Plugin_Handled;
	}
	if (Mods_VoteWord(client, args, "chaos", "Chaos mode", g_bChaosOn))
	{
		Chaos_StartVote(client);
	}
	return Plugin_Handled;
}

static void Chaos_StartVote(int client)
{
	TitanAfk_Touch(client);
	bool nativeVote = LibraryExists(NATIVEVOTES_LIBRARY);
	int delay = nativeVote ? NativeVotes_CheckVoteDelay() : CheckVoteDelay();
	int cooldown = RoundToCeil(g_fChaosVoteAt - GetEngineTime());
	delay = cooldown > delay ? cooldown : delay;
	if (IsVoteInProgress() || (nativeVote && NativeVotes_IsVoteInProgress()))
	{
		Titan_PrintToChat(client, "A vote is already running.");
		return;
	}
	if (delay > 0)
	{
		Titan_PrintToChat(client, "Wait %d %s before the next Chaos vote.", delay, delay == 1 ? "second" : "seconds");
		return;
	}
	int voters[MAXPLAYERS + 1];
	int count = Chaos_Voters(voters);
	g_bChaosVoteTurnsOn = !g_bChaosOn;
	g_iChaosVoters = count;
	char question[96];
	Format(question, sizeof(question), g_bChaosVoteTurnsOn ? "Turn Chaos mode on?\n(an effect vote every %d s of wave time)" : "Turn Chaos mode off?\n(every Chaos effect ends)", g_cvChaosCycle.IntValue);
	if (!(nativeVote ? Chaos_ShowNative(client, question, voters, count) : Chaos_ShowMenu(question, voters, count)))
	{
		Titan_PrintToChat(client, "The vote could not start. Try again in a moment.");
		return;
	}
	int afk;
	int active = Vote_Active(afk, true);
	LogMessage("%N started a vote to turn Chaos mode %s (%d active players, %d AFK do not count).", client, g_bChaosVoteTurnsOn ? "on" : "off", active, afk);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintToChatAll("%s asks to turn Chaos mode %s: vote now. Not voting counts as no, unless you are AFK.", name, g_bChaosVoteTurnsOn ? "on" : "off");
}

static int Chaos_Voters(int[] voters)
{
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Vote_IsDefender(i))
		{
			voters[count++] = i;
		}
	}
	return count;
}

static bool Chaos_ShowNative(int client, const char[] question, int[] voters, int count)
{
	Handle vote = NativeVotes_Create(Chaos_OnNative, NATIVEVOTES_CUSTOM_YESNO, NATIVEVOTES_ACTIONS);
	if (vote == null)
	{
		return false;
	}
	NativeVotes_SetInitiator(vote, client);
	NativeVotes_SetDetails(vote, "%s", question);
	if (!NativeVotes_Display(vote, voters, count, CHAOS_VOTE_TIME))
	{
		delete vote;
		return false;
	}
	return true;
}

static bool Chaos_ShowMenu(const char[] question, int[] voters, int count)
{
	Menu vote = new Menu(Chaos_OnMenu, MenuAction_VoteCancel | MenuAction_VoteEnd | MenuAction_End);
	Titan_MenuTitle(vote, "%s", question);
	vote.AddItem("yes", "Yes");
	vote.AddItem("no", "No");
	vote.ExitButton = false;
	if (!vote.DisplayVote(voters, count, CHAOS_VOTE_TIME))
	{
		delete vote;
		return false;
	}
	return true;
}

public int Chaos_OnNative(Handle vote, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete vote;
	}
	else if (action == MenuAction_VoteCancel)
	{
		NativeVotes_DisplayFail(vote, param1 == VoteCancel_NoVotes ? NATIVEVOTES_FAIL_VOTES : NATIVEVOTES_FAIL_GENERIC);
		Chaos_VoteResult(0);
	}
	else if (action == MenuAction_VoteEnd)
	{
		int yes = Chaos_YesOf(param1, param2);
		if (Chaos_VotePasses(yes, g_iChaosVoters, g_cvChaosPercent.FloatValue))
		{
			NativeVotes_DisplayPass(vote, g_bChaosVoteTurnsOn ? "Chaos mode is on" : "Chaos mode is off");
		}
		else
		{
			NativeVotes_DisplayFail(vote, NATIVEVOTES_FAIL_LOSES);
		}
		Chaos_VoteResult(yes);
	}
	return 0;
}

public int Chaos_OnMenu(Menu menu, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_VoteCancel)
	{
		Chaos_VoteResult(0);
	}
	else if (action == MenuAction_VoteEnd)
	{
		Chaos_VoteResult(Chaos_YesOf(param1, param2));
	}
	return 0;
}

/** The voters are the defenders active at the end, never fewer than voted (#1408). */
static void Chaos_CountVoters(int cast)
{
	int afk;
	int active = Vote_Active(afk, true);
	g_iChaosVoters = active > cast ? active : cast;
}

static int Chaos_YesOf(int winner, int packed)
{
	int votes, total;
	GetMenuVoteInfo(packed, votes, total);
	Chaos_CountVoters(total);
	return Chaos_YesVotes(winner, votes, total);
}

static void Chaos_VoteResult(int yes)
{
	float needed = g_cvChaosPercent.FloatValue;
	int share = g_iChaosVoters > 0 ? RoundToFloor(100.0 * float(yes) / float(g_iChaosVoters)) : 0;
	LogMessage("The vote to turn Chaos mode %s ended: %d of %d yes, more than %.0f%% needed.", g_bChaosVoteTurnsOn ? "on" : "off", yes, g_iChaosVoters, needed * 100.0);
	if (!Chaos_VotePasses(yes, g_iChaosVoters, needed))
	{
		g_fChaosVoteAt = GetEngineTime() + g_cvChaosCooldown.FloatValue;
		Titan_PrintToChatAll("The Chaos vote failed: %d of %d defenders (%d%%) said yes, more than %.0f%% needed.", yes, g_iChaosVoters, share, needed * 100.0);
		return;
	}
	if (g_bChaosVoteTurnsOn == g_bChaosOn)
	{
		return;
	}
	if (g_bChaosVoteTurnsOn)
	{
		Chaos_TurnOn();
	}
	else
	{
		Chaos_TurnOff("the defenders voted it off");
	}
}

static void Chaos_TurnOn()
{
	Chaos_LogCheck("the vote to turn it on passed");
	if (!Chaos_Here())
	{
		Titan_PrintToChatAll("The Chaos vote passed, but Chaos mode can't run now: it stays off.");
		return;
	}
	Chaos_ClearEffects();
	g_bChaosOn = true;
	Mvm_Popfile(g_sChaosPopfile, sizeof(g_sChaosPopfile));
	if (g_bWaveActive)
	{
		Times_CheckSettings(); // it can be off again when the wave ends
	}
	ChaosFx_HookAll();
	EmitSoundToAll(CHAOS_SOUND);
	LogMessage("titan-mvm: Chaos mode on for %s", g_sChaosPopfile);
	Titan_PrintToChatAll("Chaos mode is on! Every %d s of wave time you vote on 3 effects and the robots roll one of their own. Type !chaos to vote it off.", g_cvChaosCycle.IntValue);
}

static void Chaos_TurnOff(const char[] why)
{
	if (!g_bChaosOn)
	{
		return;
	}
	Chaos_Reset();
	LogMessage("titan-mvm: Chaos mode off: %s", why);
	Titan_PrintToChatAll("Chaos mode is off: %s.", why);
}

public void Event_ChaosSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client == 0)
	{
		return;
	}
	ChaosFx_Hook(client);
	if (g_bChaosTold[client] || IsFakeClient(client) || GetClientTeam(client) != Mvm_HumanTeam() || !Chaos_Here())
	{
		return;
	}
	g_bChaosTold[client] = true;
	if (g_bChaosOn)
	{
		Titan_PrintToChat(client, "Chaos mode is on: effects every %d s of wave time. Type !chaos to vote it off.", g_cvChaosCycle.IntValue);
	}
	else
	{
		Titan_PrintToChat(client, "This mission can run in Chaos mode: type !chaos to start a vote (more than %.0f%% of the defenders must say yes).", g_cvChaosPercent.FloatValue * 100.0);
	}
}

public Action Timer_Chaos(Handle timer)
{
	// Every new mission (map start, menu, vote or Warden switch) logs whether Chaos may run on it.
	if (Chaos_NewMission())
	{
		Chaos_LogCheck("new mission");
	}
	if (!g_bChaosOn)
	{
		return Plugin_Continue;
	}
	if (!Chaos_Here())
	{
		Chaos_TurnOff("it can't run now");
		return Plugin_Continue;
	}
	if (ChaosMission_NewRun(g_sChaosPopfile, sizeof(g_sChaosPopfile)))
	{
		Chaos_ClearEffects();
		Titan_PrintToChatAll("A new run: the Chaos effects start over.");
	}
	if (Mission_BetweenWaves())
	{
		return Plugin_Continue;
	}
	g_iChaosSeconds++;
	ChaosFx_Tick();
	if (Chaos_CycleDue(g_iChaosSeconds, g_cvChaosCycle.IntValue))
	{
		Chaos_Round();
	}
	return Plugin_Continue;
}

/** A round of effects: the robots roll one, the defenders vote on 3. */
static void Chaos_Round()
{
	EmitSoundToAll(CHAOS_SOUND);
	int left = Chaos_PoolLeft(g_iChaosBots, CHAOS_BOT_COUNT);
	if (left > 0)
	{
		int effect = Chaos_PoolNth(g_iChaosBots, CHAOS_BOT_COUNT, GetRandomInt(0, left - 1));
		g_iChaosBots |= 1 << effect;
		g_iChaosBotSince[effect] = g_iChaosSeconds;
		Titan_PrintToChatAll("Chaos: the robots rolled %s: %s.", g_sChaosBotNames[effect], g_sChaosBotInfo[effect]);
	}
	else if (g_iChaosOverclock < CHAOS_BOOST_MAX)
	{
		g_iChaosOverclock++;
		Titan_PrintToChatAll("Chaos: the robots rolled %s: they deal %.0f%% damage.", CHAOS_BOT_BOOST_NAME, Chaos_BoostFactor(g_iChaosOverclock) * 100.0);
	}
	left = Chaos_PoolLeft(g_iChaosRed, CHAOS_RED_COUNT);
	if (left == 0)
	{
		if (g_iChaosSurge < CHAOS_BOOST_MAX)
		{
			g_iChaosSurge++;
			Titan_PrintToChatAll("Chaos: the defenders get %s: you deal %.0f%% damage.", CHAOS_RED_BOOST_NAME, Chaos_BoostFactor(g_iChaosSurge) * 100.0);
		}
		return;
	}
	int taken = g_iChaosRed;
	g_iChaosOffered = 0;
	while (g_iChaosOffered < CHAOS_PICKS && g_iChaosOffered < left)
	{
		int effect = Chaos_PoolNth(taken, CHAOS_RED_COUNT, GetRandomInt(0, left - g_iChaosOffered - 1));
		taken |= 1 << effect;
		g_iChaosOffer[g_iChaosOffered++] = effect;
	}
	if (g_iChaosOffered == 1 || !Chaos_ShowPick())
	{
		Chaos_Take(GetRandomInt(0, g_iChaosOffered - 1), false);
	}
}

static bool Chaos_ShowPick()
{
	int voters[MAXPLAYERS + 1];
	int count = Chaos_Voters(voters);
	if (count == 0 || IsVoteInProgress() || (LibraryExists(NATIVEVOTES_LIBRARY) && NativeVotes_IsVoteInProgress()))
	{
		return false;
	}
	Menu vote = new Menu(Chaos_OnPick, MenuAction_VoteCancel | MenuAction_VoteEnd | MenuAction_End);
	Titan_MenuTitle(vote, "Chaos: pick an effect");
	Titan_MenuOffWeapons(vote); // it opens by itself: nobody votes with a weapon key
	for (int i = 0; i < g_iChaosOffered; i++)
	{
		char text[96];
		// Two lines: name and effect on one are wider than TITAN_MENU_WIDTH (#2853).
		Format(text, sizeof(text), "%s\n%s", g_sChaosRedNames[g_iChaosOffer[i]], g_sChaosRedInfo[g_iChaosOffer[i]]);
		vote.AddItem("effect", text); // Chaos_OnPick goes by its place
	}
	vote.ExitButton = false;
	if (!vote.DisplayVote(voters, count, g_cvChaosPickTime.IntValue))
	{
		delete vote;
		return false;
	}
	Titan_PrintToChatAll("Chaos: vote on an effect for the defenders (%d s).", g_cvChaosPickTime.IntValue);
	return true;
}

public int Chaos_OnPick(Menu menu, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_VoteCancel)
	{
		// Nobody voted: one of the 3 at random.
		Chaos_Take(GetRandomInt(0, g_iChaosOffered - 1), false);
	}
	else if (action == MenuAction_VoteEnd)
	{
		Chaos_Take(param1 - TITAN_MENU_OFF_KEYS, true);
	}
	return 0;
}

/** Applies the `index`th effect offered (chaos may have gone off or started over meanwhile). */
static void Chaos_Take(int index, bool voted)
{
	if (!g_bChaosOn || index < 0 || index >= g_iChaosOffered)
	{
		return;
	}
	int effect = g_iChaosOffer[index];
	g_iChaosOffered = 0;
	if ((g_iChaosRed & (1 << effect)) != 0)
	{
		return;
	}
	g_iChaosRed |= 1 << effect;
	g_iChaosRedSince[effect] = g_iChaosSeconds;
	LogMessage("titan-mvm: Chaos effect %s for the defenders (%s)", g_sChaosRedNames[effect], voted ? "voted" : "random");
	Titan_PrintToChatAll("Chaos: the defenders %s %s: %s.", voted ? "voted for" : "get", g_sChaosRedNames[effect], g_sChaosRedInfo[effect]);
}
