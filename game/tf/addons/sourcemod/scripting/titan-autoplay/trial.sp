// titan-autoplay: the measuring run of #1417. On an empty server
// `sm_autoplay_trial <bots> <seconds>` adds TFBots and compares two stretches:
// the bots as they are, then the same bots driven by autoplay the way an AFK player would be. The log gets the time per
// tick of both, what autoplay itself costs, and whether the driven bots got anywhere.
//
// TF2 gives no money to its own bots (CCurrencyPack::MyTouch leaves at IsBot), so a driven bot would stand on the first
// pack forever, which an AFK player does not. Here the pack goes away when a driven bot touches it.

#define TRIAL_MAX_DEFENDERS 10
/** Seconds of a started wave before the stretches begin: the robots walk in. */
#define TRIAL_WAVE_WALK 15.0
#define TRIAL_MAX_SECONDS 600.0
/** A bot this near a money pack for this long does not get it. */
#define TRIAL_MONEY_RANGE 40.0
#define TRIAL_MONEY_SECONDS 3.0
/** Places given to the trial: how often a bot comes this near, seen from above, and how many die there. */
#define TRIAL_PLACES 8
#define TRIAL_PLACE_RANGE 400.0
#define TRIAL_PLACE_LEFT 600.0

enum TrialPhase
{
	Trial_Off = 0,
	Trial_Join,
	Trial_Wave,
	Trial_Stock,
	Trial_Driven
};

static TrialPhase s_Phase;
static int s_iBots;
static float s_flSeconds;
static float s_flUntil;       // engine time
static int s_iTicks;
static float s_flStart;
static float s_flLastFrame;
static float s_flWorstGap;
static int s_iLateFrames;
static float s_flOwnMs;       // autoplay's own time this phase
static float s_flOwnWorst;    // most in one tick
static float s_flOwnTick;
static int s_iKills;
static int s_iDeaths;
static int s_iFalls;
static int s_iCaps;
static int s_iMoney;          // packs a driven bot touched
static int s_iMoneyStands;    // times one stood at a pack without touching it
static float s_flMoneySince[MAXPLAYERS + 1]; // engine time it came to the pack, 0 = at none, -1 = counted
static int s_iPlaces;
static float s_flPlace[TRIAL_PLACES][2];
static float s_flPlaceZ[TRIAL_PLACES][2]; // lowest and highest a bot was there
static int s_iPlacePasses[TRIAL_PLACES];
static int s_iPlaceDeaths[TRIAL_PLACES];  // by falling or by the world, not by an enemy
static bool s_bAtPlace[MAXPLAYERS + 1][TRIAL_PLACES];
static float s_flWalked;
static float s_vLast[MAXPLAYERS + 1][3];
static float s_flGroundZ[MAXPLAYERS + 1];   // height of its last step on the ground
static int s_iHealthWas[MAXPLAYERS + 1];     // health of the tick before
static int s_iMinPlayers = -1; // tf_mvm_min_players_to_start before the trial

void Trial_Init()
{
	RegServerCmd("sm_autoplay_trial", Command_Trial, "Server console only: measure autoplay with bots on an empty server (#1417).");
	HookEvent("player_death", Event_TrialDeath);
	HookEventEx("teamplay_point_captured", Event_TrialCapture);
	HookEventEx("teamplay_flag_event", Event_TrialCapture);
}

void Trial_OnMapStart()
{
	Trial_Restore();
}

/** No trial runs; TF2's own rule for starting a wave is back. */
void Trial_Restore()
{
	s_Phase = Trial_Off;
	ConVar least = FindConVar("tf_mvm_min_players_to_start");
	if (s_iMinPlayers >= 0 && least != null)
	{
		least.IntValue = s_iMinPlayers;
	}
	s_iMinPlayers = -1;
}

/** Is this bot driven for the measuring run? */
bool Trial_Drives(int client)
{
	return s_Phase == Trial_Driven && Trial_IsBot(client);
}

bool Trial_IsBot(int client)
{
	return IsClientInGame(client) && IsFakeClient(client) && !IsClientSourceTV(client) && !IsClientReplay(client)
		&& GetClientTeam(client) > view_as<int>(TFTeam_Spectator)
		&& !(Goal_IsMvM() && GetClientTeam(client) == view_as<int>(TFTeam_Blue));
}

static int Trial_Humans()
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientConnected(i) && !IsFakeClient(i))
		{
			count++;
		}
	}
	return count;
}

public Action Command_Trial(int args)
{
	if (Trial_Humans() > 0)
	{
		PrintToServer("[titan-autoplay] trial refused: players are on this server.");
		return Plugin_Handled;
	}
	if (s_Phase != Trial_Off)
	{
		PrintToServer("[titan-autoplay] a trial is running.");
		return Plugin_Handled;
	}
	if (Nav_Areas() <= 0)
	{
		PrintToServer("[titan-autoplay] trial refused: no nav mesh on this map.");
		return Plugin_Handled;
	}
	s_iBots = args >= 1 ? GetCmdArgInt(1) : 6;
	s_flSeconds = args >= 2 ? GetCmdArgFloat(2) : 25.0;
	if (s_iBots < 1 || s_iBots > 24 || s_flSeconds < 5.0 || s_flSeconds > TRIAL_MAX_SECONDS)
	{
		PrintToServer("[titan-autoplay] usage: sm_autoplay_trial <bots 1-24> <seconds 5-%.0f> [<x> <y> of a place]...", TRIAL_MAX_SECONDS);
		return Plugin_Handled;
	}
	s_iPlaces = 0;
	for (int arg = 3; arg + 1 <= args && s_iPlaces < TRIAL_PLACES; arg += 2)
	{
		s_flPlace[s_iPlaces][0] = GetCmdArgFloat(arg);
		s_flPlace[s_iPlaces][1] = GetCmdArgFloat(arg + 1);
		s_iPlaces++;
	}
	bool mvm = Goal_IsMvM();
	if (mvm)
	{
		// 22 of the 32 slots belong to the robots
		s_iBots = s_iBots > TRIAL_MAX_DEFENDERS ? TRIAL_MAX_DEFENDERS : s_iBots;
		ServerCommand("tf_bot_add %d red noquota", s_iBots);
	}
	else
	{
		ServerCommand("tf_bot_add %d red noquota; tf_bot_add %d blue noquota", (s_iBots + 1) / 2, s_iBots / 2);
	}
	s_Phase = Trial_Join;
	s_flUntil = GetEngineTime() + 12.0;
	char map[64];
	GetCurrentMap(map, sizeof(map));
	char check[256];
	Nav_Check(check, sizeof(check));
	LogMessage("trial mesh: %s", check);
	LogMessage("trial start map=%s bots=%d seconds=%.0f nav areas=%d mvm=%d", map, s_iBots, s_flSeconds, Nav_Areas(), mvm);
	return Plugin_Handled;
}

/** Autoplay's own time for one player in one tick. */
void Trial_Cost(float ms)
{
	s_flOwnMs += ms;
	s_flOwnTick += ms;
}

void Trial_Frame()
{
	if (s_Phase == Trial_Off)
	{
		return;
	}
	float now = GetEngineTime();
	if (Trial_Humans() > 0)
	{
		Trial_End("a player joined");
		return;
	}
	float gap = now - s_flLastFrame;
	s_flLastFrame = now;
	s_iTicks++;
	if (s_iTicks > 1)
	{
		s_flWorstGap = gap > s_flWorstGap ? gap : s_flWorstGap;
		s_iLateFrames += gap > GetTickInterval() * 1.5 ? 1 : 0;
	}
	s_flOwnWorst = s_flOwnTick > s_flOwnWorst ? s_flOwnTick : s_flOwnWorst;
	s_flOwnTick = 0.0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Trial_IsBot(i) && IsPlayerAlive(i))
		{
			float at[3];
			GetClientAbsOrigin(i, at);
			float step = GetVectorDistance(at, s_vLast[i]);
			s_flWalked += step < 60.0 ? step : 0.0;
			s_vLast[i] = at;
			s_iHealthWas[i] = GetClientHealth(i);
			s_flGroundZ[i] = (GetEntityFlags(i) & FL_ONGROUND) != 0 ? at[2] : s_flGroundZ[i];
			Trial_AtMoney(i, at, now);
			Trial_AtPlaces(i, at);
		}
	}
	if (now < s_flUntil)
	{
		return;
	}
	switch (s_Phase)
	{
		case Trial_Join:
		{
			Trial_Classes();
			if (!Goal_IsMvM())
			{
				Trial_Begin(Trial_Stock);
				return;
			}
			// TF2 counts humans only before it lets a wave start.
			ConVar least = FindConVar("tf_mvm_min_players_to_start");
			if (least != null && s_iMinPlayers < 0)
			{
				s_iMinPlayers = least.IntValue;
				least.IntValue = 0;
			}
			GameRules_SetPropFloat("m_flRestartRoundTime", GetGameTime() + 1.0);
			s_Phase = Trial_Wave;
			s_flUntil = now + TRIAL_WAVE_WALK;
		}
		case Trial_Wave:
		{
			int res = FindEntityByClassname(-1, "tf_objective_resource");
			LogMessage("trial wave %s, %d robots", res != -1 && GetEntProp(res, Prop_Send, "m_bMannVsMachineBetweenWaves") == 0 ? "runs" : "did not start", Trial_Robots());
			Trial_Begin(Trial_Stock);
		}
		case Trial_Stock:
		{
			Trial_Report("stock");
			for (int i = 1; i <= MaxClients; i++)
			{
				if (IsClientInGame(i))
				{
					Drive_Reset(i);
					Taunt_Begin(i);
				}
			}
			Trial_Begin(Trial_Driven);
		}
		case Trial_Driven:
		{
			Trial_Report("driven");
			Trial_End("done");
		}
	}
}

/** Bots TF2 left without a class get one, so everybody of the trial plays. */
static void Trial_Classes()
{
	int given;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Trial_IsBot(i) && TF2_GetPlayerClass(i) == TFClass_Unknown)
		{
			TFClassType class = view_as<TFClassType>(1 + given % 9);
			SetEntProp(i, Prop_Send, "m_iDesiredPlayerClass", view_as<int>(class));
			TF2_SetPlayerClass(i, class);
			TF2_RespawnPlayer(i);
			given++;
		}
	}
	LogMessage("trial gave %d bots a class", given);
}

static int Trial_Robots()
{
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		count += IsClientInGame(i) && Goal_IsMvM() && GetClientTeam(i) == view_as<int>(TFTeam_Blue) && IsPlayerAlive(i) ? 1 : 0;
	}
	return count;
}

static float Trial_FromPlace(int place, const float at[3])
{
	float dx = at[0] - s_flPlace[place][0], dy = at[1] - s_flPlace[place][1];
	return SquareRoot(dx * dx + dy * dy);
}

static void Trial_AtPlaces(int client, const float at[3])
{
	for (int p = 0; p < s_iPlaces; p++)
	{
		float dist = Trial_FromPlace(p, at);
		if (dist > TRIAL_PLACE_LEFT)
		{
			s_bAtPlace[client][p] = false;
		}
		else if (dist <= TRIAL_PLACE_RANGE)
		{
			s_flPlaceZ[p][0] = s_iPlacePasses[p] == 0 || at[2] < s_flPlaceZ[p][0] ? at[2] : s_flPlaceZ[p][0];
			s_flPlaceZ[p][1] = s_iPlacePasses[p] == 0 || at[2] > s_flPlaceZ[p][1] ? at[2] : s_flPlaceZ[p][1];
			s_iPlacePasses[p] += s_bAtPlace[client][p] ? 0 : 1;
			s_bAtPlace[client][p] = true;
		}
	}
}

/** Counts a driven bot that is at its money pack and does not get it. */
static void Trial_AtMoney(int client, const float at[3], float now)
{
	if (!Trial_Drives(client) || g_Goal[client].kind != Goal_Cash || GetVectorDistance(at, g_Goal[client].pos) > TRIAL_MONEY_RANGE)
	{
		s_flMoneySince[client] = 0.0;
	}
	else if (s_flMoneySince[client] == 0.0)
	{
		s_flMoneySince[client] = now;
	}
	else if (s_flMoneySince[client] > 0.0 && now - s_flMoneySince[client] > TRIAL_MONEY_SECONDS)
	{
		s_flMoneySince[client] = -1.0;
		s_iMoneyStands++;
	}
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if (s_Phase == Trial_Driven && StrContains(classname, "item_currencypack") == 0)
	{
		SDKHook(entity, SDKHook_Touch, Trial_OnMoneyTouch);
	}
}

/** TF2 would pay an AFK player now and remove the pack. */
public Action Trial_OnMoneyTouch(int pack, int other)
{
	if (other < 1 || other > MaxClients || !Trial_Drives(other) || !IsPlayerAlive(other))
	{
		return Plugin_Continue;
	}
	SDKUnhook(pack, SDKHook_Touch, Trial_OnMoneyTouch);
	s_iMoney++;
	RemoveEntity(pack);
	return Plugin_Handled;
}

static void Trial_Begin(TrialPhase phase)
{
	s_Phase = phase;
	s_flStart = GetEngineTime();
	s_flLastFrame = s_flStart;
	s_flUntil = s_flStart + s_flSeconds;
	s_iTicks = 0;
	s_flWorstGap = 0.0;
	s_iLateFrames = 0;
	s_flOwnMs = 0.0;
	s_flOwnWorst = 0.0;
	s_flOwnTick = 0.0;
	s_iKills = 0;
	s_iDeaths = 0;
	s_iCaps = 0;
	s_flWalked = 0.0;
	Nav_ClearCounts();
	g_iStuckCount = 0;
	g_iLostCount = 0;
	for (int p = 0; p < TRIAL_PLACES; p++)
	{
		s_iPlacePasses[p] = 0;
		s_iPlaceDeaths[p] = 0;
		s_flPlaceZ[p][0] = 0.0;
		s_flPlaceZ[p][1] = 0.0;
		for (int i = 1; i <= MaxClients; i++)
		{
			s_bAtPlace[i][p] = false;
		}
	}
	s_iFalls = 0;
	for (int kind = 0; kind <= view_as<int>(Goal_Walk); kind++)
	{
		g_iNoWay[kind] = 0;
	}
	g_iStayCount = 0;
	g_iLidCount = 0;
	s_iMoney = 0;
	s_iMoneyStands = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		s_flMoneySince[i] = 0.0;
	}
	int pack = -1;
	while (phase == Trial_Driven && (pack = FindEntityByClassname(pack, "item_currencypack*")) != -1)
	{
		SDKHook(pack, SDKHook_Touch, Trial_OnMoneyTouch);
	}
	LogMessage("trial phase %d begins", view_as<int>(phase));
}

static void Trial_Report(const char[] name)
{
	int playing, alive;
	for (int i = 1; i <= MaxClients; i++)
	{
		playing += Trial_IsBot(i) ? 1 : 0;
		alive += Trial_IsBot(i) && IsPlayerAlive(i) ? 1 : 0;
	}
	float ticks = float(s_iTicks > 0 ? s_iTicks : 1);
	LogMessage("trial %s: bots=%d alive=%d robots=%d ticks=%d tickrate=%.1f late=%d worst gap=%.1fms | autoplay %.3fms/tick, worst tick %.2fms | routes %d (failed %d) avg %.2fms max %.2fms | walked %.0f per bot, kills %d deaths %d caps %d stuck %d | lost the way %d, falls %d, routes around a deep drop %d, down one %d, out of a closed-off place %d | money packs %d, stood at one %d, stayed in one place %d, trapdoor buttons pressed %d",
		name, playing, alive, Trial_Robots(), s_iTicks, ticks / (GetEngineTime() - s_flStart), s_iLateFrames, s_flWorstGap * 1000.0,
		s_flOwnMs / ticks, s_flOwnWorst, g_iNavAsks, g_iNavFails, g_iNavAsks > 0 ? g_flNavMs / float(g_iNavAsks) : 0.0, g_flNavMaxMs,
		s_flWalked / float(playing > 0 ? playing : 1), s_iKills, s_iDeaths, s_iCaps, g_iStuckCount,
		g_iLostCount, s_iFalls, g_iNavAround, g_iNavDrops, g_iNavOff, s_iMoney, s_iMoneyStands, g_iStayCount, g_iLidCount);
	for (int p = 0; p < s_iPlaces; p++)
	{
		LogMessage("trial place %s %.0f %.0f: bots came by %d times, at a height of %.0f to %.0f, died there without an enemy %d",
			name, s_flPlace[p][0], s_flPlace[p][1], s_iPlacePasses[p], s_flPlaceZ[p][0], s_flPlaceZ[p][1], s_iPlaceDeaths[p]);
	}
	if (StrEqual(name, "driven"))
	{
		Taunt_Report();
		Hunt_Report();
		Look_Report();
		char list[256], word[16];
		for (int kind = 0; kind <= view_as<int>(Goal_Walk); kind++)
		{
			if (g_iNoWay[kind] > 0)
			{
				Goal_Name(view_as<GoalKind>(kind), word, sizeof(word));
				Format(list, sizeof(list), "%s %s %d,", list, word, g_iNoWay[kind]);
			}
		}
		LogMessage("trial no way: by goal%s links left out after a bot hung there %d, %d of them while it moved; supplies left alone after that %d, looks that passed one over %d; ticks without a sidestep at an edge %d; charges given up %d; last no way from %.0f %.0f %.0f to %.0f %.0f %.0f", list, g_iNavBad, g_iLostOff, g_iHangLeft, g_iSenseOver, g_iNavEdge,
			g_iChargeOff, g_vNoWay[0][0], g_vNoWay[0][1], g_vNoWay[0][2], g_vNoWay[1][0], g_vNoWay[1][1], g_vNoWay[1][2]);
		for (int i = 1; i <= MaxClients; i++)
		{
			if (Trial_IsBot(i))
			{
				char goal[16];
				Goal_Name(g_Goal[i].kind, goal, sizeof(goal));
				LogMessage("trial bot %d class=%d alive=%d goal=%s far=%.0f route=%d/%d health=%d safe drop=%.0f", i, view_as<int>(TF2_GetPlayerClass(i)),
					IsPlayerAlive(i), goal, GetVectorDistance(s_vLast[i], g_Goal[i].pos), g_Route[i].at, g_Route[i].len, GetClientHealth(i), Nav_SafeDrop(i));
			}
		}
	}
}

static void Trial_End(const char[] why)
{
	Trial_Restore();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Trial_IsBot(i))
		{
			KickClient(i, "trial over");
		}
	}
	LogMessage("trial end: %s", why);
}

public void Event_TrialDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (s_Phase == Trial_Off)
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid")), attacker = GetClientOfUserId(event.GetInt("attacker"));
	s_iDeaths += victim > 0 && Trial_IsBot(victim) ? 1 : 0;
	if (victim > 0 && Trial_IsBot(victim) && (event.GetInt("damagebits") & DMG_FALL) != 0)
	{
		s_iFalls++;
		float at[3];
		GetClientAbsOrigin(victim, at);
		char goal[16];
		Goal_Name(g_Goal[victim].kind, goal, sizeof(goal));
		LogMessage("trial fall %s bot %d class=%d at %.0f %.0f %.0f goal=%s route=%d/%d, %.0f units deep with %d health, %.0f was safe at the ask, answer %d", s_Phase == Trial_Driven ? "driven" : "stock", victim,
			view_as<int>(TF2_GetPlayerClass(victim)), at[0], at[1], at[2], goal, g_Route[victim].at, g_Route[victim].len,
			s_flGroundZ[victim] - at[2], s_iHealthWas[victim], g_Route[victim].drop, g_Route[victim].around);
	}
	if (victim > 0 && Trial_IsBot(victim) && (attacker <= 0 || attacker == victim))
	{
		float at[3];
		GetClientAbsOrigin(victim, at);
		for (int p = 0; p < s_iPlaces; p++)
		{
			s_iPlaceDeaths[p] += Trial_FromPlace(p, at) <= TRIAL_PLACE_RANGE ? 1 : 0;
		}
	}
	s_iKills += attacker > 0 && attacker != victim && Trial_IsBot(attacker) ? 1 : 0;
}

public void Event_TrialCapture(Event event, const char[] name, bool dontBroadcast)
{
	s_iCaps++;
}
