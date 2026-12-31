// titan-missions: the no upgrades round on MvM (#1090, Renown's second
// batch). Starts only between waves, before the next wave, so nobody is
// caught mid-purchase. Won when that wave is won (mvm_wave_complete) with no
// purchase. Failed when a defender buys an upgrade or a canteen charge at the
// upgrade station (the client's MVM_Upgrade key values command, seen as their
// credits going down), or when the wave is lost. Refunds and respecs give
// credits back, so they are not purchases. It runs for one wave, not on a
// clock: titan_sidequests_noupgrades_seconds (30 minutes) is only the
// longest a run may last. PvP has no upgrade station: the kind is skipped.

// titan-mvm's auto-upgrade is on for everyone, so it asks the native
// TitanMissions_NoUpgradesRunning (titantf/titan#1327) and buys nothing
// while the round runs; only a player's own purchase loses it.

static int s_iSqCredits[MAXPLAYERS + 1] = { -1, ... };
static bool s_bSqNoUpgradesRan; // its wave began

void SideQuestNoUpgrades_Init()
{
	HookEvent("mvm_wave_complete", SideQuestNoUpgrades_OnWaveComplete, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", SideQuestNoUpgrades_OnWaveFailed, EventHookMode_PostNoCopy);
}

/** The MvM wave shown on the scoreboard (between waves: the next one), 0 off MvM. */
static int SideQuestNoUpgrades_Wave()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return resource == -1 ? 0 : GetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveCount");
}

/** MvM between waves: the only time the round may start. */
bool SideQuestNoUpgrades_CanStart()
{
	return QL_IsMvM() && GameRules_GetRoundState() == RoundState_BetweenRounds;
}

bool SideQuestNoUpgrades_Setup(char[] why, int maxlen)
{
	if (!QL_IsMvM())
	{
		strcopy(why, maxlen, "MvM only: this server has no upgrade station");
		return false;
	}
	if (!SideQuestNoUpgrades_CanStart())
	{
		strcopy(why, maxlen, "it starts only between waves, before the next wave");
		return false;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iSqCredits[client] = -1;
	}
	s_bSqNoUpgradesRan = false;
	g_iSqWave = SideQuestNoUpgrades_Wave();
	g_flSqGoal = 1.0;
	FormatEx(g_sSqGoal, SQ_GOAL_LEN, "Win wave %d without buying a single upgrade or canteen charge", g_iSqWave);
	return true;
}

int SideQuestNoUpgrades_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	bool running = GameRules_GetRoundState() == RoundState_RoundRunning;
	if (running)
	{
		s_bSqNoUpgradesRan = true;
		for (int client = 1; client <= MaxClients; client++)
		{
			if (QL_IsHuman(client) && GetClientTeam(client) == g_iSqTeam)
			{
				g_bSqContributor[client] = true; // every defender who plays the wave
			}
		}
	}
	FormatEx(status, maxlen, "No upgrades bought, wave %d %s", g_iSqWave, running ? "running" : "starts next");
	if (timeUp)
	{
		strcopy(why, whyLen, "the wave ran past the time limit");
		return -1;
	}
	return 0;
}

/** bool TitanMissions_NoUpgradesRunning(): declared by its caller, titan-mvm/autoupgrade.sp. */
any Native_NoUpgradesRunning(Handle plugin, int params)
{
	return g_iSqKind == SQ_KIND_NOUPGRADES;
}

/** void TitanMissions_BuffBought(int client, int cost): declared by its caller, titan-mvm/buffs-buy.sp. A buff is a purchase too. */
any Native_BuffBought(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	if (g_iSqKind != SQ_KIND_NOUPGRADES || client < 1 || client > MaxClients || !IsClientInGame(client) || GetClientTeam(client) != g_iSqTeam)
	{
		return 0;
	}
	char why[96], player[MAX_NAME_LENGTH];
	Titan_CleanClientName(client, player, sizeof(player));
	FormatEx(why, sizeof(why), "%s bought a buff", player);
	LogMessage("Team contract noupgrades: %N spent %d credits on a buff", client, GetNativeCell(2));
	SideQuest_Finish(-1, why, false);
	return 0;
}

/** Before the game runs a defender's key values command: their credits now. */
public Action OnClientCommandKeyValues(int client, KeyValues kv)
{
	if (g_iSqKind != SQ_KIND_NOUPGRADES || client <= 0 || client > MaxClients || !IsClientInGame(client))
	{
		return Plugin_Continue;
	}
	char section[32];
	kv.GetSectionName(section, sizeof(section));
	s_iSqCredits[client] = StrEqual(section, "MVM_Upgrade", false) ? GetEntProp(client, Prop_Send, "m_nCurrency") : -1;
	return Plugin_Continue;
}

/** After it ran: credits down means a purchase, and the round is lost. */
public void OnClientCommandKeyValues_Post(int client, KeyValues kv)
{
	if (client <= 0 || client > MaxClients || s_iSqCredits[client] == -1)
	{
		return;
	}
	int before = s_iSqCredits[client];
	s_iSqCredits[client] = -1;
	if (g_iSqKind != SQ_KIND_NOUPGRADES || !IsClientInGame(client) || GetClientTeam(client) != g_iSqTeam)
	{
		return;
	}
	int after = GetEntProp(client, Prop_Send, "m_nCurrency");
	if (!SideQuest_IsPurchase(before, after))
	{
		return;
	}
	char why[96], player[MAX_NAME_LENGTH];
	Titan_CleanClientName(client, player, sizeof(player));
	FormatEx(why, sizeof(why), "%s bought an upgrade", player);
	LogMessage("Team contract noupgrades: %N spent %d credits at the upgrade station", client, before - after);
	SideQuest_Finish(-1, why, false);
}

public void SideQuestNoUpgrades_OnWaveComplete(Event event, const char[] name, bool dontBroadcast)
{
	if (g_iSqKind == SQ_KIND_NOUPGRADES)
	{
		SideQuest_Finish(1, "the wave was won", false);
	}
}

/**
 * mvm_wave_failed ends a contract of one wave. The game sends it for a new or restarted mission too:
 * when the contract's wave never began (`ran` false), nobody lost and it is called off (#5175).
 */
void SideQuest_WaveFailed(bool ran)
{
	SideQuest_Finish(ran ? -1 : SQ_RESULT_OFF, ran ? "the wave was lost" : "the mission started over", false);
}

public void SideQuestNoUpgrades_OnWaveFailed(Event event, const char[] name, bool dontBroadcast)
{
	if (g_iSqKind == SQ_KIND_NOUPGRADES)
	{
		SideQuest_WaveFailed(s_bSqNoUpgradesRan);
	}
}
