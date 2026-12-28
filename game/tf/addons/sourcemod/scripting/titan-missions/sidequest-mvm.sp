// titan-missions: what the MvM side quests read from the wave (#1086, #1087,
// #1088): the wave state on tf_objective_resource, the bomb hatch
// (func_capturezone), the giants (m_bIsMiniBoss) and the Sentry Busters
// (their stock model). The credit packs are counted in
// sidequest-mvm-credits.sp; their limits and state are declared here. The no
// upgrades round is sidequest-noupgrades.sp. Stock TF2 entities, props and events only.
// Every hook returns at once unless its kind runs. An event that decides a
// quest settles it (SideQuestMvM_Settle); the next tick (or the round end) ends it.

#define SQ_GIANT_HATCH 600.0      // giant hunt fails when the giant gets this close to the hatch
#define SQ_GIANT_WAIT 30.0        // giant hunt waits this long for the next giant to spawn
#define SQ_MONEY_LEAST 3          // money magnet: credit packs that must drop for a win
#define SQ_MONEY_MAX 64           // credit packs tracked at once
#define SQ_MONEY_REACH 300.0      // a pickup takes the nearest tracked pack this close to the player
#define SQ_BUSTER_MODEL "bot_sentry_buster"
#define SQ_BUSTER_BLAST 250.0     // a detonation this close to the marked Buster is its own

int g_iSqTarget;                  // giant, buster: the marked robot (client), 0 none
int g_iSqTargetMost;              // its most health seen
float g_flSqTargetFrom;           // its distance to the hatch (giant) or the nearest sentry (buster) at the mark
bool g_bSqTargetLethal;           // buster: a defender dealt the killing hit
bool g_bSqTargetDead;             // buster: it died
bool g_bSqTargetDetonated;        // buster: it blew up
int g_iSqPick;                    // the robot the director reacts to (a new giant or Sentry Buster), 0 any
int g_iSqSettled;                 // an event decided the quest: 1 won, -1 failed, 0 not yet
char g_sSqSettledWhy[96];
float g_flSqGiantWaitUntil;       // giant hunt waits for a giant until this engine time (0 not waiting)
int g_iSqGiantWaitTeam;
bool g_bSqGiantWaitForced;        // staff forced that giant hunt (#1639)
bool g_bSqWaveOver;               // money: the wave ended, the game collects the rest
int g_iSqPacks[SQ_MONEY_MAX];     // money: tracked credit packs (entity references)
bool g_bSqPackPicked[SQ_MONEY_MAX];
int g_iSqPackCount;
int g_iSqPacksDropped;
int g_iSqPacksPicked;
int g_iSqPacksLost;
int g_iSqPacksMarked;             // pack markers shown at the last refresh
int g_iSqPickupTick;              // pickups with no tracked pack near the player: the tick and how many
int g_iSqPickupBank;

void SideQuestMvM_Init()
{
	HookEvent("player_spawn", SideQuestMvM_OnSpawn);
	HookEventEx("mvm_wave_complete", SideQuestMvM_OnWaveComplete, EventHookMode_PostNoCopy);
	HookEventEx("mvm_pickup_currency", SideQuestMvM_OnPickup);
	HookEventEx("mvm_sentrybuster_detonate", SideQuestMvM_OnDetonate);
	HookEventEx("mvm_sentrybuster_killed", SideQuestMvM_OnBusterKilled);
}

void SideQuestMvM_OnMapStart()
{
	g_flSqGiantWaitUntil = 0.0;
	g_iSqPick = 0;
	SideQuestMvM_Reset();
}

/** Forgets the marked robot, the packs and a settled result (a quest starts or ends). */
void SideQuestMvM_Reset()
{
	if (g_iSqTarget > 0 && g_iSqTarget <= MaxClients && IsClientInGame(g_iSqTarget))
	{
		SDKUnhook(g_iSqTarget, SDKHook_OnTakeDamageAlive, SideQuestMvM_OnTargetHurt);
	}
	g_iSqTarget = 0;
	g_iSqTargetMost = 0;
	g_flSqTargetFrom = 0.0;
	g_bSqTargetLethal = false;
	g_bSqTargetDead = false;
	g_bSqTargetDetonated = false;
	g_iSqSettled = 0;
	g_sSqSettledWhy[0] = '\0';
	g_bSqWaveOver = false;
	g_iSqPackCount = 0;
	g_iSqPacksDropped = 0;
	g_iSqPacksPicked = 0;
	g_iSqPacksLost = 0;
	g_iSqPacksMarked = 0;
	g_iSqPickupBank = 0;
}

/** An event decided the running quest (the first one counts). */
void SideQuestMvM_Settle(int result, const char[] why)
{
	if (SideQuest_IsActive() && g_iSqSettled == 0)
	{
		g_iSqSettled = result;
		strcopy(g_sSqSettledWhy, sizeof(g_sSqSettledWhy), why);
	}
}

/** TF2's tf_objective_resource on MvM, -1 elsewhere. */
int SideQuestMvM_Resource()
{
	if (!Titan_IsMvM())
	{
		return -1;
	}
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return resource != -1 && HasEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves") ? resource : -1;
}

/** An MvM wave runs now. */
bool SideQuestMvM_WaveRunning()
{
	int resource = SideQuestMvM_Resource();
	return resource != -1 && GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves") == 0
		&& GameRules_GetRoundState() == RoundState_RoundRunning;
}

/** The map has a bomb hatch. */
bool SideQuestMvM_HasHatch()
{
	return FindEntityByClassname(-1, "func_capturezone") != -1;
}

/** Distance from `pos` to the nearest bomb hatch's centre, -1 without one. */
float SideQuestMvM_HatchDistance(const float pos[3])
{
	float best = -1.0;
	float at[3];
	int zone = -1;
	while ((zone = FindEntityByClassname(zone, "func_capturezone")) != -1)
	{
		TitanSpots_EntCenter(zone, at);
		float distance = GetVectorDistance(pos, at);
		if (best < 0.0 || distance < best)
		{
			best = distance;
		}
	}
	return best;
}

/** Distance from `pos` to the nearest built sentry of `team`, -1 when none is up. */
float SideQuestMvM_NearestSentry(const float pos[3], int team)
{
	float best = -1.0;
	float at[3];
	int sentry = -1;
	while ((sentry = FindEntityByClassname(sentry, "obj_sentrygun")) != -1)
	{
		if (GetEntProp(sentry, Prop_Send, "m_iTeamNum") != team || GetEntProp(sentry, Prop_Send, "m_bCarried") != 0
			|| GetEntProp(sentry, Prop_Send, "m_bPlacing") != 0)
		{
			continue;
		}
		GetEntPropVector(sentry, Prop_Send, "m_vecOrigin", at);
		float distance = GetVectorDistance(pos, at);
		if (best < 0.0 || distance < best)
		{
			best = distance;
		}
	}
	return best;
}

/** A sentry of `team` is up. */
bool SideQuestMvM_SentryUp(int team)
{
	float none[3];
	return SideQuestMvM_NearestSentry(none, team) >= 0.0;
}

/** A living robot against `team` (an MvM bot, not one of our NPCs). */
static bool SideQuestMvM_IsRobot(int client, int team)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && IsFakeClient(client) && !g_bSqBot[client]
		&& IsPlayerAlive(client) && GetClientTeam(client) == SideQuest_Enemy(team);
}

/** A Sentry Buster: TF2's robots wear its stock model. */
static bool SideQuestMvM_IsBusterModel(int client)
{
	char model[PLATFORM_MAX_PATH];
	if (HasEntProp(client, Prop_Send, "m_iszCustomModel"))
	{
		GetEntPropString(client, Prop_Send, "m_iszCustomModel", model, sizeof(model));
		if (StrContains(model, SQ_BUSTER_MODEL, false) != -1)
		{
			return true;
		}
	}
	GetClientModel(client, model, sizeof(model));
	return StrContains(model, SQ_BUSTER_MODEL, false) != -1;
}

/** A living Sentry Buster against `team`. */
bool SideQuestMvM_IsBuster(int client, int team)
{
	return SideQuestMvM_IsRobot(client, team) && SideQuestMvM_IsBusterModel(client);
}

/** A living giant robot against `team` (a Sentry Buster is not one, nor a robot staff brought in or changed, #1639). */
bool SideQuestMvM_IsGiant(int client, int team)
{
	return SideQuestMvM_IsRobot(client, team) && !Titan_IsForcedRobot(client) && HasEntProp(client, Prop_Send, "m_bIsMiniBoss")
		&& GetEntProp(client, Prop_Send, "m_bIsMiniBoss") != 0 && !SideQuestMvM_IsBusterModel(client);
}

/** A robot's max health: the most of TF2's player resource and its health now. */
static int SideQuestMvM_MaxHealth(int client)
{
	int most = GetClientHealth(client);
	int resource = GetPlayerResourceEntity();
	if (resource != -1 && HasEntProp(resource, Prop_Send, "m_iMaxHealth"))
	{
		int max = GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client);
		most = max > most ? max : most;
	}
	return most;
}

/** A living giant against `team` with enough health left to be marked (#1990). */
bool SideQuestMvM_IsFreshGiant(int client, int team)
{
	return SideQuestMvM_IsGiant(client, team) && SideQuest_GiantFresh(GetClientHealth(client), SideQuestMvM_MaxHealth(client));
}

/** The first living Sentry Buster against `team`, 0 when none. */
int SideQuestMvM_FindBuster(int team)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (SideQuestMvM_IsBuster(client, team))
		{
			return client;
		}
	}
	return 0;
}

/** The living giant against `team` with the most health that is not nearly dead (#1990) nor at the hatch yet, 0 when none. */
int SideQuestMvM_FindGiant(int team)
{
	int best = 0;
	float at[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!SideQuestMvM_IsFreshGiant(client, team))
		{
			continue;
		}
		GetClientAbsOrigin(client, at);
		float hatch = SideQuestMvM_HatchDistance(at);
		if (hatch >= 0.0 && hatch <= SQ_GIANT_HATCH * 1.5)
		{
			continue;
		}
		if (best == 0 || GetClientHealth(client) > GetClientHealth(best))
		{
			best = client;
		}
	}
	return best;
}

/** Giant hunt found no giant: the next one that spawns in the next SQ_GIANT_WAIT seconds starts it. */
void SideQuestMvM_WaitForGiant(int team)
{
	g_flSqGiantWaitUntil = GetGameTime() + SQ_GIANT_WAIT;
	g_iSqGiantWaitTeam = team;
	g_bSqGiantWaitForced = g_bContractForced;
}

/** Marks `client` as the quest's robot, `from` units from its goal (the hatch or the sentry). */
void SideQuestMvM_Mark(int client, float from)
{
	g_iSqTarget = client;
	g_flSqTargetFrom = from;
	g_iSqTargetMost = 0;
	SideQuestMvM_TargetMost();
	if (g_iSqKind == SQ_KIND_BUSTER)
	{
		SDKHook(client, SDKHook_OnTakeDamageAlive, SideQuestMvM_OnTargetHurt);
	}
}

/** The marked robot's health, 0 when it is gone or dead. */
int SideQuestMvM_TargetHealth()
{
	int target = g_iSqTarget;
	return target > 0 && IsClientInGame(target) && IsPlayerAlive(target) ? GetClientHealth(target) : 0;
}

/** The marked robot's max health: the most of TF2's player resource and its health seen so far. */
int SideQuestMvM_TargetMost()
{
	int target = g_iSqTarget;
	if (target <= 0 || !IsClientInGame(target))
	{
		return g_iSqTargetMost > 0 ? g_iSqTargetMost : 1;
	}
	int most = SideQuestMvM_MaxHealth(target);
	g_iSqTargetMost = most > g_iSqTargetMost ? most : g_iSqTargetMost;
	return g_iSqTargetMost > 0 ? g_iSqTargetMost : 1;
}

/** Where the marked robot stands; false when it is gone or dead. */
bool SideQuestMvM_TargetSpot(float spot[3])
{
	if (SideQuestMvM_TargetHealth() <= 0)
	{
		return false;
	}
	GetClientAbsOrigin(g_iSqTarget, spot);
	return true;
}

/** Buster: a defender's hit that kills it (TF2 still blows a killed Buster up, so the hit decides). */
public Action SideQuestMvM_OnTargetHurt(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (g_iSqKind != SQ_KIND_BUSTER || victim != g_iSqTarget || g_bSqTargetDetonated || damage < float(GetClientHealth(victim)))
	{
		return Plugin_Continue;
	}
	if (attacker > 0 && attacker <= MaxClients && attacker != victim && IsClientInGame(attacker) && GetClientTeam(attacker) == g_iSqTeam)
	{
		g_bSqTargetLethal = true;
		if (!g_bSqBot[attacker] && QL_IsHuman(attacker))
		{
			g_bSqContributor[attacker] = true;
		}
	}
	return Plugin_Continue;
}

/** A robot spawned: a short moment later its giant or Buster attributes are set. */
public void SideQuestMvM_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	if (g_flSqGiantWaitUntil == 0.0 && (SideQuest_IsActive() || !g_cvSqRandom.BoolValue))
	{
		return;
	}
	int userid = event.GetInt("userid");
	int client = GetClientOfUserId(userid);
	if (client > 0 && IsFakeClient(client) && !g_bSqBot[client] && GetClientTeam(client) == SideQuest_RobotTeam() && Titan_IsMvM())
	{
		CreateTimer(0.3, SideQuestMvM_RobotReady, userid, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action SideQuestMvM_RobotReady(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || SideQuest_IsActive())
	{
		return Plugin_Stop;
	}
	int team = Titan_HumanTeam();
	if (SideQuestMvM_IsBuster(client, team))
	{
		SideQuest_ReactBuster(client);
	}
	else if (SideQuestMvM_IsFreshGiant(client, team))
	{
		SideQuest_ReactGiant(client);
	}
	return Plugin_Stop;
}

/**
 * A won wave (TF2 sends no teamplay_round_win for it): money magnet is judged (the game collects the
 * packs left), the last stand is won, and kills still missing are called off: no robot is left (#3910).
 */
public void SideQuestMvM_OnWaveComplete(Event event, const char[] name, bool dontBroadcast)
{
	if (g_iSqKind == SQ_KIND_MONEY)
	{
		g_bSqWaveOver = true;
		return;
	}
	if (!SideQuest_IsActive() || g_iSqSettled != 0)
	{
		return;
	}
	if (g_iSqKind == SQ_KIND_LASTSTAND && SideQuestLastStand_Standing())
	{
		SideQuest_Finish(1, "the marked teammate lived through the wave", false);
	}
	else if ((g_iSqKind == SQ_KIND_DESTROY || g_iSqKind == SQ_KIND_CRITS) && g_flSqProgress < g_flSqGoal)
	{
		SideQuest_Finish(SQ_RESULT_OFF, "the wave was won first", false);
	}
}

/** Buster: it blew up (the event's player, or a blast where it stands). */
public void SideQuestMvM_OnDetonate(Event event, const char[] name, bool dontBroadcast)
{
	int buster = g_iSqTarget;
	if (g_iSqKind != SQ_KIND_BUSTER || buster <= 0 || g_bSqTargetLethal || !IsClientInGame(buster))
	{
		return;
	}
	if (event.GetInt("player") == buster)
	{
		g_bSqTargetDetonated = true;
		return;
	}
	float blast[3];
	float at[3];
	blast[0] = event.GetFloat("det_x");
	blast[1] = event.GetFloat("det_y");
	blast[2] = event.GetFloat("det_z");
	GetClientAbsOrigin(buster, at);
	if (IsPlayerAlive(buster) && GetVectorDistance(blast, at) <= SQ_BUSTER_BLAST)
	{
		g_bSqTargetDetonated = true;
	}
}

public void SideQuestMvM_OnBusterKilled(Event event, const char[] name, bool dontBroadcast)
{
	if (g_iSqKind == SQ_KIND_BUSTER && g_iSqTarget > 0 && event.GetInt("sentry_buster") == g_iSqTarget && !g_bSqTargetDetonated)
	{
		g_bSqTargetLethal = true;
	}
}

/** One tick of the giant hunt (sidequest-kinds-tick.sp). `status` gets the HUD's second line. */
int SideQuestMvM_GiantTick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	int giant = g_iSqTarget;
	if (giant <= 0 || !IsClientInGame(giant))
	{
		strcopy(why, whyLen, "the giant left the game");
		return -1;
	}
	if (Titan_IsForcedRobot(giant))
	{
		strcopy(why, whyLen, "staff changed the giant"); // sm_specialrobot (#1639)
		return -1;
	}
	if (!IsPlayerAlive(giant))
	{
		return 1;
	}
	float at[3];
	GetClientAbsOrigin(giant, at);
	float hatch = SideQuestMvM_HatchDistance(at);
	FormatEx(status, maxlen, "Giant %s %d/%d HP, %d%% of the way to the hatch", g_sSqClassNames[TF2_GetPlayerClass(giant)],
		SideQuestMvM_TargetHealth(), SideQuestMvM_TargetMost(), SideQuest_WayPercent(g_flSqTargetFrom, hatch, SQ_GIANT_HATCH));
	if (hatch >= 0.0 && hatch <= SQ_GIANT_HATCH)
	{
		strcopy(why, whyLen, "the giant reached the hatch");
		return -1;
	}
	if (timeUp)
	{
		strcopy(why, whyLen, "the clock ran out");
		return -1;
	}
	return 0;
}
