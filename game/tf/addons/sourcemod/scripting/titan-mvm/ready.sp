// titan-mvm: readying up for players between waves. A defender who is AFK, by
// `!afk` or the idle system (include/titan/afk.inc, #1418), is readied up
// so the wave waits only on the active players, and gets their own ready state
// back when they return (#1154). TF2 takes a ready from anyone on the team, so a
// player who has not picked a class or sits in a menu counts too; one who is on no
// team yet holds no wave up. The defenders are the humans on RED, or those on BLU
// when Attack on Teufort plays all of them there. In Fast mode (fast.sp, #1150) everyone is
// readied up a short while after the setup starts. While every defender is AFK
// nobody is readied up, those readied here are taken back, TF2's clock is stopped
// (#2097), and chat says that the wave waits: that clock starts the wave once one
// player is ready, and no empty wave may start. An AFK player who readied up by hand is there.
// TF2 keeps the ready of a player who leaves or goes to the spectators: it is cleared here, and
// the clock is stopped when no ready player is left.
// The /ready vote is game/server/plugins/mvm_speedmode.sp (#1439).

/** Seconds of setup before Fast mode readies everyone: the first wave, then the others. */
#define READY_FAST_FIRST 30.0
#define READY_FAST_NEXT 10.0
/** Seconds before an AFK defender TF2 did not ready up is tried again. */
#define READY_AFK_RETRY 5.0

static ConVar g_cvReadyAfk;
static bool g_bReadyAuto[MAXPLAYERS + 1];   // readied up here while AFK
static bool g_bReadyRefused[MAXPLAYERS + 1]; // logged this setup: TF2 did not take the ready
static float g_fReadyRetryAt[MAXPLAYERS + 1];
static float g_fReadySetupAt;                // game time the setup was first seen; 0: a wave runs
static bool g_bReadyFastDone;                // Fast mode readied this setup
static bool g_bReadyAllAfkSaid;              // chat said this setup that everyone is AFK
static bool g_bReadySetting;                 // the ready command running now is ours
static bool g_bReadyHandLogged;              // logged this setup: a player readied up themselves

void Ready_Init()
{
	g_cvReadyAfk = CreateConVar("titan_mvm_afk_ready", "1",
		"Ready up AFK defenders between waves so the wave waits only on active players", _, true, 0.0, true, 1.0);
	HookEvent("mvm_begin_wave", Event_ReadyWaveStart, EventHookMode_PostNoCopy);
	AddCommandListener(Command_ReadyState, "tournament_player_readystate");
	CreateTimer(1.0, Timer_Ready, _, TIMER_REPEAT);
}

void Ready_OnDisconnect(int client)
{
	Ready_ResetClient(client);
}

static void Ready_ResetClient(int client)
{
	g_bReadyAuto[client] = false;
	g_bReadyRefused[client] = false;
	g_fReadyRetryAt[client] = 0.0;
}

void Ready_OnMapStart()
{
	g_fReadySetupAt = 0.0;
	g_bReadyFastDone = false;
	g_bReadyAllAfkSaid = false;
	g_bReadyHandLogged = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		Ready_ResetClient(client);
	}
}

public void Event_ReadyWaveStart(Event event, const char[] name, bool dontBroadcast)
{
	Ready_OnMapStart();
}

/** The team whose humans start the wave: RED, or BLU when no human is on RED (Attack on Teufort's team mode). */
static int Ready_Team()
{
	int team = view_as<int>(TFTeam_Red);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Mvm_IsHuman(client))
		{
			continue;
		}
		if (GetClientTeam(client) == view_as<int>(TFTeam_Red))
		{
			return view_as<int>(TFTeam_Red);
		}
		if (GetClientTeam(client) == view_as<int>(TFTeam_Blue))
		{
			team = view_as<int>(TFTeam_Blue);
		}
	}
	return team;
}

static bool Ready_IsDefender(int client)
{
	return Mvm_IsHuman(client) && GetClientTeam(client) == Ready_Team();
}

static bool Ready_IsReady(int client)
{
	return GameRules_GetProp("m_bPlayerReady", 1, client) != 0;
}

/**
 * The ready-up phase: the only round state in which TF2 takes a ready. Do not ask
 * m_bInWaitingForPlayers here: it kept AFK players waiting in setups where TF2 took a ready (#1154).
 */
static bool Ready_Phase()
{
	return Mvm_Playing() && GameRules_GetRoundState() == RoundState_BetweenRounds;
}

/** TF2's last seconds before the wave: it takes no ready or unready then. The longer clock from the first ready does not count. */
static bool Ready_CountingDown()
{
	return ReadyVote_CountingDown(GameRules_GetPropFloat("m_flRestartRoundTime") - GetGameTime());
}

static void Ready_Set(int client, bool ready)
{
	g_bReadySetting = true;
	FakeClientCommand(client, "tournament_player_readystate %d", ready ? 1 : 0);
	g_bReadySetting = false;
}

/** An AFK player takes back the ready given here (F4, which the idle system does not see): they are there. */
public Action Command_ReadyState(int client, const char[] command, int argc)
{
	if (!g_bReadySetting && client > 0 && argc > 0 && GetCmdArgInt(1) == 0 && g_bReadyAuto[client])
	{
		TitanAfk_Touch(client);
	}
	// The first ready of a setup that did not come from here: F4, or a passed /ready vote, which logs its own line (#522).
	if (!g_bReadySetting && !g_bReadyHandLogged && client > 0 && argc > 0 && GetCmdArgInt(1) == 1 && Ready_Phase() && Ready_IsDefender(client))
	{
		g_bReadyHandLogged = true;
		LogMessage("%N readied up first for wave %d.", client, Mvm_CurrentWave());
	}
	return Plugin_Continue;
}

public Action Timer_Ready(Handle timer)
{
	if (!Ready_Phase())
	{
		if (g_fReadySetupAt > 0.0)
		{
			Ready_OnMapStart();
		}
		return Plugin_Continue;
	}
	float now = GetGameTime();
	bool fast = Fast_On();
	float wait = Mvm_CurrentWave() <= 1 ? READY_FAST_FIRST : READY_FAST_NEXT;
	if (g_fReadySetupAt <= 0.0)
	{
		g_fReadySetupAt = now;
		if (fast)
		{
			Titan_PrintToChatAll("Fast mode: the wave readies up in %.0f seconds.", wait);
		}
	}
	if (now - g_fReadySetupAt < READYVOTE_SETTLE_LOST)
	{
		return Plugin_Continue; // TF2 clears the ready states when it restarts the round of a lost wave
	}
	if (Ready_ClearLeavers() && ReadyVote_LeaverStopsClock(Ready_Count(), GameRules_GetPropFloat("m_flRestartRoundTime")))
	{
		Ready_StopClock();
		return Plugin_Continue;
	}
	int defenders;
	int active;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Ready_IsDefender(client))
		{
			continue;
		}
		defenders++;
		if (ReadyVote_IsPresent(TitanAfk_Is(client), Ready_IsReady(client), g_bReadyAuto[client]))
		{
			active++;
		}
	}
	if (active == 0)
	{
		Ready_TakeBack(defenders);
		Ready_SayAllAfk(defenders);
		return Plugin_Continue;
	}
	if (fast && !g_bReadyFastDone && now - g_fReadySetupAt >= wait)
	{
		g_bReadyFastDone = true;
		Ready_All();
		return Plugin_Continue;
	}
	if (g_cvReadyAfk.BoolValue)
	{
		Ready_Afk();
	}
	return Plugin_Continue;
}

/**
 * TF2 clears a ready only for the `jointeam` command. Without this the next player in the slot of
 * one who left is ready at once. The state is written, as TF2 takes no unready in its last seconds
 * and none at all from an empty slot. True when a ready was cleared.
 */
static bool Ready_ClearLeavers()
{
	bool cleared;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Ready_IsReady(client) || (IsClientInGame(client) && GetClientTeam(client) > view_as<int>(TFTeam_Spectator)))
		{
			continue;
		}
		GameRules_SetProp("m_bPlayerReady", 0, 1, client, true);
		Ready_ResetClient(client);
		cleared = true;
	}
	return cleared;
}

/** The ready players on a playing team, bots too. */
static int Ready_Count()
{
	int count;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientTeam(client) > view_as<int>(TFTeam_Spectator) && Ready_IsReady(client))
		{
			count++;
		}
	}
	return count;
}

/** The last ready player left: what TF2 does when the last one takes the ready back. The setup starts afresh, for Fast mode's wait. */
static void Ready_StopClock()
{
	GameRules_SetPropFloat("m_flRestartRoundTime", -1.0);
	GameRules_SetProp("m_bTeamReady", 0, 1, view_as<int>(TFTeam_Red), true);
	GameRules_SetProp("m_bTeamReady", 0, 1, view_as<int>(TFTeam_Blue), true);
	g_fReadySetupAt = 0.0;
	g_bReadyFastDone = false;
	LogMessage("The last ready player left: stopped the countdown to wave %d.", Mvm_CurrentWave());
}

/** Fast mode's countdown ran out: every defender not ready yet is readied up. */
static void Ready_All()
{
	int count;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Ready_IsDefender(client) && !Ready_IsReady(client))
		{
			Ready_Set(client, true);
			count++;
		}
	}
	if (count > 0)
	{
		LogMessage("Fast mode readied up %d defender(s).", count);
		Titan_PrintToChatAll("Fast mode: everyone is ready, the wave starts.");
	}
}

static void Ready_Afk()
{
	if (Ready_CountingDown())
	{
		return;
	}
	float now = GetGameTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Ready_IsDefender(client) || !TitanAfk_Is(client) || Ready_IsReady(client) || now < g_fReadyRetryAt[client])
		{
			continue;
		}
		// FakeClientCommand runs at once: TF2 may refuse it outside the ready-up, then it is tried again.
		Ready_Set(client, true);
		if (!Ready_IsReady(client))
		{
			g_fReadyRetryAt[client] = now + READY_AFK_RETRY;
			if (!g_bReadyRefused[client])
			{
				g_bReadyRefused[client] = true;
				LogMessage("TF2 did not take the ready of AFK defender %N (class %d, team %d), wave %d.", client, GetEntProp(client, Prop_Send, "m_iClass"), GetClientTeam(client), Mvm_CurrentWave());
			}
			continue;
		}
		g_bReadyAuto[client] = true;
		LogMessage("Readied up AFK defender %N (class %d, team %d) for wave %d, waiting for players %d.", client, GetEntProp(client, Prop_Send, "m_iClass"),
			GetClientTeam(client), Mvm_CurrentWave(), GameRules_GetProp("m_bInWaitingForPlayers"));
		char name[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(client, name, sizeof(name));
		Titan_PrintToChatAll("%s is AFK and was readied up.", name);
	}
}

/** The last active defender went AFK or left: the ready states given here go, so the wave waits. */
static void Ready_TakeBack(int defenders)
{
	if (g_cvReadyAfk.BoolValue && ReadyVote_StopsClock(defenders, 0, GameRules_GetPropFloat("m_flRestartRoundTime") - GetGameTime()))
	{
		// Before the unready: TF2 takes none in its last seconds. It sets the same when all players unready.
		GameRules_SetPropFloat("m_flRestartRoundTime", -1.0);
		if (!g_bReadyAllAfkSaid)
		{
			LogMessage("Every defender is AFK: stopped the countdown to wave %d.", Mvm_CurrentWave());
		}
	}
	else if (Ready_CountingDown())
	{
		return;
	}
	int count;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!g_bReadyAuto[client])
		{
			continue;
		}
		g_bReadyAuto[client] = false;
		if (Ready_IsDefender(client) && Ready_IsReady(client))
		{
			Ready_Set(client, false);
			count++;
		}
	}
	if (count > 0)
	{
		LogMessage("Every defender is AFK: took back the ready of %d.", count);
	}
}

/** Said once a setup, so nobody wonders why the wave does not start. */
static void Ready_SayAllAfk(int defenders)
{
	if (defenders == 0 || g_bReadyAllAfkSaid || !g_cvReadyAfk.BoolValue)
	{
		return;
	}
	g_bReadyAllAfkSaid = true;
	LogMessage("Every defender is AFK (%d): wave %d waits.", defenders, Mvm_CurrentWave());
	Titan_PrintToChatAll("Everyone is AFK, so the wave waits. It goes on once someone moves or readies up.");
}

/** Back from AFK: the ready state readied up here is undone while the wave still waits. */
void TitanAfk_OnChanged(int client, bool afk)
{
	if (afk || !g_bReadyAuto[client])
	{
		return;
	}
	g_bReadyAuto[client] = false;
	if (Ready_IsDefender(client) && Ready_Phase() && !Ready_CountingDown() && Ready_IsReady(client))
	{
		Ready_Set(client, false);
		if (!Ready_IsReady(client)) // the /ready vote keeps everyone ready
		{
			Titan_PrintToChat(client, "Welcome back: you were readied up while AFK, ready up again when you are set.");
		}
	}
}
