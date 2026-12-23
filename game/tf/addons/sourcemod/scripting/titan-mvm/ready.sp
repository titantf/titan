// titan-mvm: readying up for players between waves. A defender who is AFK, by
// `!afk` or the idle system (include/titan/afk.inc, #1418), is readied up
// so the wave waits only on the active players, and gets their own ready state
// back when they return (#1154). TF2 takes a ready from anyone on the team, so a
// player who has not picked a class or sits in a menu counts too. In Fast mode (fast.sp, #1150) everyone is
// readied up a short while after the setup starts. While every defender is AFK
// nobody is readied up, and those readied here are taken back: TF2's own clock
// starts the wave once one player is ready, and no empty wave may start.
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

void Ready_Init()
{
	g_cvReadyAfk = CreateConVar("titan_mvm_afk_ready", "1",
		"Ready up AFK defenders between waves so the wave waits only on active players", _, true, 0.0, true, 1.0);
	HookEvent("mvm_begin_wave", Event_ReadyWaveStart, EventHookMode_PostNoCopy);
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
	for (int client = 1; client <= MaxClients; client++)
	{
		Ready_ResetClient(client);
	}
}

public void Event_ReadyWaveStart(Event event, const char[] name, bool dontBroadcast)
{
	Ready_OnMapStart();
}

static bool Ready_IsDefender(int client)
{
	return Mvm_IsHuman(client) && GetClientTeam(client) == view_as<int>(TFTeam_Red);
}

static bool Ready_IsReady(int client)
{
	return GameRules_GetProp("m_bPlayerReady", 1, client) != 0;
}

/** The ready-up phase: between waves, players in game. */
static bool Ready_Phase()
{
	return Mvm_Playing() && Mission_BetweenWaves() && GameRules_GetProp("m_bInWaitingForPlayers") == 0;
}

/** TF2's last seconds before the wave: it takes no ready or unready then. The longer clock from the first ready does not count. */
static bool Ready_CountingDown()
{
	return ReadyVote_CountingDown(GameRules_GetPropFloat("m_flRestartRoundTime") - GetGameTime());
}

static void Ready_Set(int client, bool ready)
{
	FakeClientCommand(client, "tournament_player_readystate %d", ready ? 1 : 0);
}

public Action Timer_Ready(Handle timer)
{
	if (!Ready_Phase())
	{
		if (!Mission_BetweenWaves())
		{
			g_fReadySetupAt = 0.0;
			g_bReadyFastDone = false;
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
	int active;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Ready_IsDefender(client) && !TitanAfk_Is(client))
		{
			active++;
		}
	}
	if (active == 0)
	{
		Ready_TakeBack();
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
				LogMessage("TF2 did not take the ready of AFK defender %N (class %d), wave %d.", client, GetEntProp(client, Prop_Send, "m_iClass"), Mvm_CurrentWave());
			}
			continue;
		}
		g_bReadyAuto[client] = true;
		LogMessage("Readied up AFK defender %N (class %d) for wave %d.", client, GetEntProp(client, Prop_Send, "m_iClass"), Mvm_CurrentWave());
		char name[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(client, name, sizeof(name));
		Titan_PrintToChatAll("%s is AFK and was readied up.", name);
	}
}

/** The last active defender went AFK or left: the ready states given here go, so the wave waits. */
static void Ready_TakeBack()
{
	if (Ready_CountingDown())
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
