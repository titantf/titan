// titan-missions: the sniper nest side quest (#1183). MvM, while a wave runs: a
// robot Sniper (not a giant) gets more health, an outline and an annotation, and
// is held on a high nav spot over the hatch (titan/spots.inc: no spawn room, no
// objective). Won: a defender kills it. Failed: the clock, another death or it
// leaves. The end gives back its own health and movement; the wave is untouched.

#define SQ_SNIPER_WAIT 30.0      // seconds to wait for a robot Sniper to spawn
#define SQ_SNIPER_SAMPLES 16     // nest candidates per spot search (TITAN_SPOTS_MAX at most)
#define SQ_SNIPER_SEARCHES 2     // spot searches compared
#define SQ_SNIPER_LEASH 160.0    // moved farther than this from the nest: put back
#define SQ_SNIPER_CLASS_MOST 125 // TF2's Sniper max health, the bonus is on top of it
#define SQ_SNIPER_BONUS_ATTR "max health additive bonus"

static int s_iSqSniperUser;          // userid of the elite Sniper, 0 none
static float s_flSqSniperNest[3];    // its nest (a floor point)
static float s_flSqSniperSince;      // game time it took the nest
static int s_iSqSniperMost;          // its most health seen
static int s_iSqSniperBaseMost;      // its max health before the quest
static bool s_bSqSniperBonus;        // the max health bonus is ours to take back
static bool s_bSqSniperDied;
static bool s_bSqSniperKilled;       // a defender killed it
static int s_iSqSniperPick;          // the robot the wait hands to the setup, 0 any
static float s_flSqSniperWaitUntil;  // waiting for a robot Sniper until this game time, 0 not waiting
static int s_iSqSniperWaitTeam;
static bool s_bSqSniperWaitForced;   // staff forced that contract (#1639)
static int s_iSqSniperWaitSerial;

void SideQuestSniper_Init()
{
	HookEvent("player_spawn", SideQuestSniper_OnSpawn);
}

void SideQuestSniper_OnMapStart()
{
	s_iSqSniperUser = 0;
	s_bSqSniperBonus = false;
	s_iSqSniperPick = 0;
	s_flSqSniperWaitUntil = 0.0;
	s_iSqSniperWaitSerial++;
}

/** MvM while a wave runs (with no robot Sniper alive the setup waits for one). */
bool SideQuestSniper_CanStart()
{
	return QL_IsMvM() && SideQuestMvM_WaveRunning();
}

/**
 * A living robot Sniper against `team`: not a giant (a Sentry Buster is a
 * Demoman) and not carrying the bomb (moving it would move the bomb).
 */
static bool SideQuestSniper_IsCandidate(int client, int team)
{
	if (client <= 0 || client > MaxClients || !IsClientInGame(client))
	{
		return false;
	}
	bool giant = HasEntProp(client, Prop_Send, "m_bIsMiniBoss") && GetEntProp(client, Prop_Send, "m_bIsMiniBoss") != 0;
	bool carrier = HasEntProp(client, Prop_Send, "m_hItem") && GetEntPropEnt(client, Prop_Send, "m_hItem") != -1;
	bool robot = IsFakeClient(client) && !g_bSqBot[client] && GetClientTeam(client) == SideQuest_Enemy(team);
	return SideQuest_SniperPickable(TF2_GetPlayerClass(client) == TFClass_Sniper, IsPlayerAlive(client), robot, giant, carrier);
}

/** A random living robot Sniper against `team`, 0 when none. */
static int SideQuestSniper_Find(int team)
{
	int candidates[MAXPLAYERS + 1];
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (SideQuestSniper_IsCandidate(client, team))
		{
			candidates[count++] = client;
		}
	}
	return count > 0 ? candidates[GetRandomInt(0, count - 1)] : 0;
}

/** The elite Sniper while in game and on the robot team, else 0. */
static int SideQuestSniper_Get()
{
	int client = s_iSqSniperUser != 0 ? GetClientOfUserId(s_iSqSniperUser) : 0;
	return client > 0 && IsClientInGame(client) && GetClientTeam(client) == SideQuest_Enemy(g_iSqTeam) ? client : 0;
}

/** No robot Sniper alive: the next one that spawns in SQ_SNIPER_WAIT seconds starts the quest for `team`. */
static void SideQuestSniper_Wait(int team)
{
	s_flSqSniperWaitUntil = GetGameTime() + SQ_SNIPER_WAIT;
	s_iSqSniperWaitTeam = team;
	s_bSqSniperWaitForced = g_bContractForced;
	s_iSqSniperWaitSerial++;
	CreateTimer(SQ_SNIPER_WAIT + 0.5, SideQuestSniper_WaitOver, s_iSqSniperWaitSerial, TIMER_FLAG_NO_MAPCHANGE);
}

public Action SideQuestSniper_WaitOver(Handle timer, int serial)
{
	if (serial == s_iSqSniperWaitSerial && s_flSqSniperWaitUntil > 0.0)
	{
		s_flSqSniperWaitUntil = 0.0;
		LogMessage("Team contract sniper skipped: no robot Sniper spawned within %d s", RoundToFloor(SQ_SNIPER_WAIT));
	}
	return Plugin_Stop;
}

/** A robot spawned while the quest waits: a short moment later its class is set. */
public void SideQuestSniper_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	if (s_flSqSniperWaitUntil <= 0.0 || GetGameTime() > s_flSqSniperWaitUntil)
	{
		return;
	}
	int userid = event.GetInt("userid");
	int client = GetClientOfUserId(userid);
	if (client > 0 && IsFakeClient(client) && !g_bSqBot[client] && GetClientTeam(client) == SideQuest_Enemy(s_iSqSniperWaitTeam))
	{
		CreateTimer(0.3, SideQuestSniper_RobotReady, userid, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action SideQuestSniper_RobotReady(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	int team = s_iSqSniperWaitTeam;
	if (client == 0 || s_flSqSniperWaitUntil <= 0.0 || GetGameTime() > s_flSqSniperWaitUntil || !SideQuestSniper_IsCandidate(client, team))
	{
		return Plugin_Stop;
	}
	s_flSqSniperWaitUntil = 0.0;
	if (!g_cvSqEnabled.BoolValue || Contract_IsRunning() || !SideQuestMvM_WaveRunning())
	{
		LogMessage("Team contract sniper skipped: a robot Sniper spawned, but team contracts are off, another one runs or the wave is over");
		return Plugin_Stop;
	}
	char why[96];
	s_iSqSniperPick = client;
	g_bContractForced = s_bSqSniperWaitForced; // #1639: after the wait it pays nothing too
	if (!SideQuest_Begin(SQ_KIND_SNIPER, team, why, sizeof(why)))
	{
		g_bContractForced = false;
		LogMessage("Team contract sniper skipped: %s", why);
	}
	else if (g_bContractForced)
	{
		Titan_MarkTestRun("a forced Team Contract");
	}
	s_iSqSniperPick = 0;
	return Plugin_Stop;
}

/** What the nest overlooks: the bomb hatch's centre (the end of the bomb path). False without a hatch. */
static bool SideQuestSniper_Overlooks(float target[3])
{
	int zone = FindEntityByClassname(-1, "func_capturezone");
	if (zone != -1)
	{
		TitanSpots_EntCenter(zone, target);
	}
	return zone != -1;
}

/** A clear line (world brushes only) from a Sniper's eyes at `spot` to `target`. */
static bool SideQuestSniper_Sees(const float spot[3], const float target[3])
{
	float eyes[3];
	float to[3];
	eyes = spot;
	eyes[2] += 64.0;
	to = target;
	to[2] += 32.0;
	TR_TraceRay(eyes, to, MASK_SOLID_BRUSHONLY, RayType_EndPoint);
	return !TR_DidHit();
}

/** The best nest of a few spot searches (high over `target`, at a sniping distance, a clear view). */
static bool SideQuestSniper_FindNest(const float target[3], float nest[3])
{
	TitanSpotOptions opt;
	opt.Init();
	opt.count = SQ_SNIPER_SAMPLES;
	opt.side = TitanSpotSide_Any;
	opt.minSpacing = 128.0;
	opt.remember = false;
	float spots[SQ_SNIPER_SAMPLES][3];
	TitanSpotSource sources[SQ_SNIPER_SAMPLES];
	float scores[SQ_SNIPER_SAMPLES];
	float bestScore = -1.0;
	for (int search = 0; search < SQ_SNIPER_SEARCHES; search++)
	{
		int found = TitanSpots_Find(spots, sources, opt);
		for (int i = 0; i < found; i++)
		{
			scores[i] = SideQuest_SniperSpotScore(spots[i][2] - target[2], GetVectorDistance(spots[i], target), SideQuestSniper_Sees(spots[i], target));
		}
		int best = SideQuest_SniperBestSpot(scores, found);
		if (best != -1 && scores[best] > bestScore)
		{
			bestScore = scores[best];
			nest[0] = spots[best][0];
			nest[1] = spots[best][1];
			nest[2] = spots[best][2];
		}
	}
	return bestScore >= 0.0;
}

static void SideQuestSniper_Glow(int client, bool on)
{
	if (HasEntProp(client, Prop_Send, "m_bGlowEnabled"))
	{
		SetEntProp(client, Prop_Send, "m_bGlowEnabled", on ? 1 : 0);
	}
}

/** TF2's max health of `client` (the player resource), at least its health now. */
static int SideQuestSniper_MaxOf(int client)
{
	int health = GetClientHealth(client);
	int resource = GetPlayerResourceEntity();
	if (resource != -1 && HasEntProp(resource, Prop_Send, "m_iMaxHealth"))
	{
		int max = GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client);
		return max > health ? max : health;
	}
	return health;
}

/** Its most health seen (the bar's full length). */
static int SideQuestSniper_Most(int client)
{
	int health = GetClientHealth(client);
	s_iSqSniperMost = health > s_iSqSniperMost ? health : s_iSqSniperMost;
	return s_iSqSniperMost > 0 ? s_iSqSniperMost : 1;
}

/** The nest's floor point, 4 units up (where the spot check fit the hull). */
static void SideQuestSniper_NestPoint(float at[3])
{
	at[0] = s_flSqSniperNest[0];
	at[1] = s_flSqSniperNest[1];
	at[2] = s_flSqSniperNest[2] + 4.0;
}

/** Makes `client` the elite Sniper: health, the nest facing `target`, the outline and the damage hook. */
static void SideQuestSniper_Mark(int client, const float nest[3], const float target[3])
{
	s_iSqSniperUser = GetClientUserId(client);
	for (int i = 0; i < 3; i++)
	{
		s_flSqSniperNest[i] = nest[i];
	}
	s_bSqSniperDied = false;
	s_bSqSniperKilled = false;
	s_iSqSniperBaseMost = SideQuestSniper_MaxOf(client);
	int health = SideQuest_SniperHealth(SideQuest_CountTeam(g_iSqTeam));
	s_bSqSniperBonus = SideQuest_SniperBonus(health, s_iSqSniperBaseMost) > 0;
	if (s_bSqSniperBonus)
	{
		// TF2's own max health goes up, so Medics heal it to the full bar (as sidequest-npc.sp does).
		char code[128];
		FormatEx(code, sizeof(code), "self.AddCustomAttribute(\"%s\", %d, -1)", SQ_SNIPER_BONUS_ATTR, health - SQ_SNIPER_CLASS_MOST);
		SetVariantString(code);
		AcceptEntityInput(client, "RunScriptCode");
		SetEntityHealth(client, health);
	}
	s_iSqSniperMost = SideQuestSniper_MaxOf(client);
	float at[3];
	float angles[3];
	float zero[3];
	SideQuestSniper_NestPoint(at);
	angles[1] = RadToDeg(ArcTangent2(target[1] - nest[1], target[0] - nest[0]));
	TeleportEntity(client, at, angles, zero);
	TF2_RemoveCondition(client, TFCond_UberchargedHidden); // the robots' spawn room shield
	SideQuestSniper_Glow(client, true);
	SDKHook(client, SDKHook_OnTakeDamageAlivePost, SideQuestSniper_OnHurt);
	s_flSqSniperSince = GetGameTime();
}

/** Keeps it in the nest: frozen in place (as sm_freeze, it still aims and shoots), put back if moved off. */
static void SideQuestSniper_Hold(int client)
{
	float pos[3];
	GetClientAbsOrigin(client, pos);
	float dx = pos[0] - s_flSqSniperNest[0];
	float dy = pos[1] - s_flSqSniperNest[1];
	if (dx * dx + dy * dy > SQ_SNIPER_LEASH * SQ_SNIPER_LEASH || FloatAbs(pos[2] - s_flSqSniperNest[2]) > SQ_SNIPER_LEASH)
	{
		float at[3];
		float zero[3];
		SideQuestSniper_NestPoint(at);
		TeleportEntity(client, at, NULL_VECTOR, zero);
	}
	if (GetEntityMoveType(client) != MOVETYPE_NONE)
	{
		SetEntityMoveType(client, MOVETYPE_NONE);
	}
}

/** Damage to the elite Sniper: the defender who dealt it contributes. */
public void SideQuestSniper_OnHurt(int victim, int attacker, int inflictor, float damage, int damagetype)
{
	if (g_iSqKind == SQ_KIND_SNIPER && damage > 0.0 && victim == SideQuestSniper_Get())
	{
		SideQuestKinds_Credit(victim, attacker, 0);
	}
}

bool SideQuestSniper_Setup(char[] why, int maxlen)
{
	int pick = s_iSqSniperPick; // End ran after the last quest, so nothing is marked now
	if (!QL_IsMvM())
	{
		strcopy(why, maxlen, "MvM only: the elite Sniper is a robot");
		return false;
	}
	if (!SideQuestMvM_WaveRunning())
	{
		strcopy(why, maxlen, "no wave is running");
		return false;
	}
	int sniper = pick > 0 && SideQuestSniper_IsCandidate(pick, g_iSqTeam) ? pick : SideQuestSniper_Find(g_iSqTeam);
	if (sniper == 0)
	{
		if (pick == 0)
		{
			SideQuestSniper_Wait(g_iSqTeam);
			FormatEx(why, maxlen, "no robot Sniper alive; waiting up to %d s for the next one", RoundToFloor(SQ_SNIPER_WAIT));
		}
		else
		{
			strcopy(why, maxlen, "the robot Sniper is gone");
		}
		return false;
	}
	float target[3];
	float nest[3];
	if (!SideQuestSniper_Overlooks(target))
	{
		strcopy(why, maxlen, "no bomb hatch on this map");
		return false;
	}
	if (!SideQuestSniper_FindNest(target, nest))
	{
		strcopy(why, maxlen, "no high, reachable nav spot overlooking the hatch on this map");
		return false;
	}
	s_flSqSniperWaitUntil = 0.0;
	SideQuestSniper_Mark(sniper, nest, target);
	SideQuestZone_Set(nest);
	g_flSqGoal = 1.0;
	g_flSqProgress = 0.0;
	strcopy(g_sSqGoal, sizeof(g_sSqGoal), "Kill the elite robot Sniper in its nest before the clock runs out");
	LogMessage("Team contract sniper: %N nested at %.0f %.0f %.0f (%.0f over the target, %.0f away), %d HP", sniper, nest[0], nest[1], nest[2],
		nest[2] - target[2], GetVectorDistance(nest, target), GetClientHealth(sniper));
	return true;
}

int SideQuestSniper_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	int client = SideQuestSniper_Get();
	bool alive = client > 0 && IsPlayerAlive(client) && !s_bSqSniperDied;
	int result = SideQuest_SniperResult(client > 0 || s_bSqSniperDied, alive, s_bSqSniperKilled, timeUp);
	if (result > 0)
	{
		g_flSqProgress = 1.0;
		return 1;
	}
	if (result < 0)
	{
		strcopy(why, whyLen, s_bSqSniperDied ? "the elite Sniper died, but not to a defender"
			: (client == 0 ? "the elite Sniper left the game" : "the clock ran out with the elite Sniper in its nest"));
		return -1;
	}
	SideQuestSniper_Hold(client);
	int held = RoundToFloor(GetGameTime() - s_flSqSniperSince);
	FormatEx(status, maxlen, "Elite Sniper %d/%d HP, %d s in the nest", GetClientHealth(client), SideQuestSniper_Most(client), held < 0 ? 0 : held);
	return 0;
}

void SideQuestSniper_Markers()
{
	int client = SideQuestSniper_Get();
	if (client > 0 && IsPlayerAlive(client) && !s_bSqSniperDied)
	{
		char text[48];
		float none[3];
		FormatEx(text, sizeof(text), "Elite Sniper: %d HP", GetClientHealth(client));
		SideQuestHud_Mark(SQ_ANNOTATION_ID + 10, client, none, text);
		SideQuestSniper_Glow(client, true);
	}
}

void SideQuestSniper_OnDeath(int victim, int attacker, int assister)
{
	if (victim <= 0 || s_iSqSniperUser == 0 || s_bSqSniperDied || GetClientUserId(victim) != s_iSqSniperUser)
	{
		return;
	}
	s_bSqSniperDied = true;
	// Credit first (it makes the contributors), then any killer of the quest team counts.
	bool byTeam = SideQuestKinds_Credit(victim, attacker, assister) || (attacker > 0 && attacker <= MaxClients
		&& attacker != victim && IsClientInGame(attacker) && GetClientTeam(attacker) == g_iSqTeam);
	if (byTeam)
	{
		s_bSqSniperKilled = true;
		g_flSqProgress = 1.0;
		SideQuestMvM_Settle(1, "the elite Sniper went down");
	}
	LogMessage("Team contract sniper: the elite Sniper died (attacker %d, assister %d, %s)", attacker, assister,
		byTeam ? "a defender's kill" : "not a defender's kill");
}

bool SideQuestSniper_BarHealth(int &health, int &most, char[] name, int maxlen)
{
	int client = SideQuestSniper_Get();
	if (client == 0 || !IsPlayerAlive(client) || s_bSqSniperDied)
	{
		return false;
	}
	health = GetClientHealth(client);
	most = SideQuestSniper_Most(client);
	strcopy(name, maxlen, "Elite Sniper");
	return health > 0;
}

/** Gives the robot its own health, movement and look back (safe when nothing was marked). */
void SideQuestSniper_End()
{
	int client = s_iSqSniperUser != 0 ? GetClientOfUserId(s_iSqSniperUser) : 0;
	if (client > 0 && IsClientInGame(client))
	{
		SDKUnhook(client, SDKHook_OnTakeDamageAlivePost, SideQuestSniper_OnHurt);
		SideQuestSniper_Glow(client, false);
		bool alive = IsPlayerAlive(client);
		// Dead and back already: that is a new robot, its own attributes stay.
		bool sameLife = alive && !s_bSqSniperDied;
		if (s_bSqSniperBonus && (sameLife || !alive))
		{
			char code[96];
			FormatEx(code, sizeof(code), "self.RemoveCustomAttribute(\"%s\")", SQ_SNIPER_BONUS_ATTR);
			SetVariantString(code);
			AcceptEntityInput(client, "RunScriptCode");
		}
		if (sameLife)
		{
			if (GetEntityMoveType(client) == MOVETYPE_NONE)
			{
				SetEntityMoveType(client, MOVETYPE_WALK);
			}
			if (s_bSqSniperBonus && GetClientHealth(client) > s_iSqSniperBaseMost)
			{
				SetEntityHealth(client, s_iSqSniperBaseMost);
			}
		}
	}
	s_iSqSniperUser = 0;
	s_bSqSniperBonus = false;
	s_bSqSniperDied = false;
	s_bSqSniperKilled = false;
}
