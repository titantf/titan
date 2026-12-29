// titan-seasonal: fireworks when RED wins an MvM mission (titantf/titan#1328),
// the old MvM fireworks and the New Year's (#1540) around the RED team: a full
// show with a finale, then a light rhythm until the mission or the map changes
// (#1524; fireworks.sp, fireworks_victory.sp).
//
// When a mission counts as won, once per win:
//   - stock MvM: mvm_mission_complete, which the game fires only when the
//     defenders (RED) beat the final wave; a failed wave (mvm_wave_failed) or
//     the robots' win never fires it;
//   - Machine Attacks (mvm_ma_ maps): the maps change level themselves and their
//     last wave never completes, so the map's own "continue" relay counts, the
//     one the titan-mvm-challenges configs name as each map's end
//     (game/custom/mvm/challenges: rl_continue, relay_continue, rl_finish,
//     mission_finish, relaywin). The last map of an episode that does fire
//     mvm_mission_complete shows them once, not twice.
// A new round (teamplay_round_start: a restarted mission) or a new wave arms it
// again. Both end a show that is still running (what is in the air fades by
// itself within seconds), and so do mvm_wave_failed (the game also fires it when
// it loads another mission on the same map), another mission's name and a new
// wave setup.
// A map change ends everything (timers die with the map).
//
// `sm_fireworks_test` (admin flag n, cheats) plays the full show now, from the
// server console too; `sm_fireworks_test 10` goes on for 10 minutes and
// `sm_fireworks_test stop` ends any of these shows, a Fireworks Show item's too
// (#1979). Every show logs "fireworks:" lines (fireworks.sp).

#define VICTORY_TEST_MAX 60    // minutes of sm_fireworks_test at most

static const char g_sVictoryRelays[][] =
{
	"rl_continue",
	"relay_continue",
	"rl_finish",
	"mission_finish",
	"relaywin"
};

static bool s_bVictoryShown;   // fireworks for this mission win already (or skipped for safety)
static bool s_bVictoryMA;      // a Machine Attacks map: its relays end the mission
static bool s_bVictorySetup;   // the round was in wave setup at the show's last look
static char s_sVictoryMission[PLATFORM_MAX_PATH]; // the mission the show is for

void Victory_Init()
{
	HookEvent("mvm_mission_complete", Event_VictoryMissionComplete, EventHookMode_PostNoCopy);
	HookEvent("mvm_begin_wave", Event_VictoryWaveBegin, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", Event_VictoryWaveFailed, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", Event_VictoryRoundStart, EventHookMode_PostNoCopy);
	HookEntityOutput("logic_relay", "OnTrigger", Output_VictoryRelay);
	RegAdminCmd("sm_fireworks_test", Command_FireworksTest, ADMFLAG_CHEATS, "Play the MvM victory fireworks around the RED team now: the opening, or for the given minutes; stop ends them");
	Victory_OnMapStart(); // late load
}

void Victory_OnMapStart()
{
	s_bVictoryShown = false;
	s_bVictoryMA = Seasonal_IsMachineAttacks();
}

public void Event_VictoryMissionComplete(Event event, const char[] name, bool dontBroadcast)
{
	Victory_Celebrate("mvm_mission_complete");
}

public void Event_VictoryWaveFailed(Event event, const char[] name, bool dontBroadcast)
{
	Fireworks_StopNearRed("stopped: mission reset (another mission or a failed wave)");
}

public void Event_VictoryWaveBegin(Event event, const char[] name, bool dontBroadcast)
{
	s_bVictoryShown = false;
	Fireworks_StopNearRed("stopped: a new wave began");
}

public void Event_VictoryRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	s_bVictoryShown = false;
	Fireworks_StopNearRed("stopped: round restart");
}

/** Machine Attacks: the map's end-of-mission relay fired. */
public void Output_VictoryRelay(const char[] output, int caller, int activator, float delay)
{
	if (!s_bVictoryMA || s_bVictoryShown || caller <= MaxClients || !IsValidEntity(caller))
	{
		return;
	}
	char relay[64];
	GetEntPropString(caller, Prop_Data, "m_iName", relay, sizeof(relay));
	for (int i = 0; i < sizeof(g_sVictoryRelays); i++)
	{
		if (StrEqual(relay, g_sVictoryRelays[i], false))
		{
			char source[96];
			Format(source, sizeof(source), "Machine Attacks relay %s", relay);
			Victory_Celebrate(source);
			return;
		}
	}
}

/** Fireworks for this mission win, once; on MvM only (the robots never win a mission). */
static void Victory_Celebrate(const char[] source)
{
	if (s_bVictoryShown || GameRules_GetProp("m_bPlayingMannVsMachine") == 0)
	{
		return;
	}
	s_bVictoryShown = true;
	char why[128];
	Fireworks_StartNearRed("mission won", source, VICTORY_FOREVER, why, sizeof(why));
}

static bool Victory_InSetup()
{
	return GameRules_GetRoundState() == RoundState_BetweenRounds;
}

/** The mission loaded now ("" when the map has none to name). */
static void Victory_Mission(char[] mission, int maxlen)
{
	mission[0] = '\0';
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource != -1 && HasEntProp(resource, Prop_Send, "m_iszMvMPopfileName"))
	{
		GetEntPropString(resource, Prop_Send, "m_iszMvMPopfileName", mission, maxlen);
	}
}

/** A show starts: remember the mission and the round it is for. */
void Victory_Watch()
{
	Victory_Mission(s_sVictoryMission, sizeof(s_sVictoryMission));
	s_bVictorySetup = Victory_InSetup();
}

/** The mission the show is for is over: another one is loaded or a new wave setup began. */
bool Victory_Over(bool settled, char[] why, int whyLen)
{
	char mission[PLATFORM_MAX_PATH];
	Victory_Mission(mission, sizeof(mission));
	if (Fw_MissionChanged(s_sVictoryMission, mission))
	{
		strcopy(why, whyLen, "stopped: another mission loaded");
		return true;
	}
	bool before = s_bVictorySetup;
	s_bVictorySetup = Victory_InSetup();
	if (Fw_SetupBegan(settled, before, s_bVictorySetup))
	{
		strcopy(why, whyLen, "stopped: a new wave setup began");
		return true;
	}
	return false;
}

/** A person (no bot) is on the players' side, alive or not: RED, or BLU on Attack on Teufort (#4899). */
bool Victory_HasHuman()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client) && GetClientTeam(client) == Titan_HumanTeam())
		{
			return true;
		}
	}
	return false;
}

public Action Command_FireworksTest(int client, int args)
{
	char source[96], why[128], minutes[16];
	if (args > 0)
	{
		GetCmdArg(1, minutes, sizeof(minutes));
	}
	if (StrEqual(minutes, "stop", false))
	{
		Fireworks_Stop("stopped by an admin");
		LogAction(client, -1, "\"%L\" stopped the fireworks", client);
		Seasonal_Reply(client, "The fireworks are off.");
		return Plugin_Handled;
	}
	int seconds = VICTORY_SECONDS;
	if (args > 0)
	{
		int asked = StringToInt(minutes);
		if (asked < 1 || asked > VICTORY_TEST_MAX)
		{
			Seasonal_Reply(client, "Give 1 to %d minutes, or stop.", VICTORY_TEST_MAX);
			return Plugin_Handled;
		}
		seconds = asked * 60;
	}
	Format(source, sizeof(source), "sm_fireworks_test by %L", client);
	if (Fireworks_StartNearRed("test", source, seconds, why, sizeof(why)))
	{
		LogAction(client, -1, "\"%L\" started a fireworks test of %d s", client, seconds);
		Seasonal_Reply(client, "Fireworks test: %d s around the players (\"fireworks:\" lines in the server log).", seconds);
	}
	else
	{
		Seasonal_Reply(client, "Fireworks test skipped for safety: %s.", why);
	}
	return Plugin_Handled;
}

/**
 * A spot near the players' team (RED, or BLU on Attack on Teufort, #4899) to launch from: the ground
 * within VICTORY_RADIUS of a living one of them (else one of their spawn points), in sight of them. Open
 * sky is preferred; indoors the shell bursts under the ceiling if there is room.
 */
bool Victory_LaunchSpot(float pos[3], float &burstZ)
{
	int team = Titan_HumanTeam();
	float anchors[MAXPLAYERS + 1][3];
	int count = 0;
	for (int client = 1; client <= MaxClients && count < sizeof(anchors); client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && GetClientTeam(client) == team)
		{
			GetClientAbsOrigin(client, anchors[count]);
			count++;
		}
	}
	if (count == 0)
	{
		// Nobody alive there (a test between rounds): the team's own spawn points.
		int spawn = -1;
		while (count < 16 && (spawn = FindEntityByClassname(spawn, "info_player_teamspawn")) != -1)
		{
			if (GetEntProp(spawn, Prop_Data, "m_iTeamNum") == team
				&& !(HasEntProp(spawn, Prop_Data, "m_bDisabled") && GetEntProp(spawn, Prop_Data, "m_bDisabled")))
			{
				GetEntPropVector(spawn, Prop_Data, "m_vecAbsOrigin", anchors[count]);
				count++;
			}
		}
	}
	if (count == 0)
	{
		return false;
	}
	bool indoor = false;
	float indoorPos[3], indoorTop;
	for (int attempt = 0; attempt < 6; attempt++)
	{
		float ground[3], top;
		if (!Victory_GroundNear(anchors[GetRandomInt(0, count - 1)], ground))
		{
			continue;
		}
		float skyZ = ground[2];
		bool open = Sky_IsOpenAbove(ground, MASK_SOLID_BRUSHONLY, skyZ);
		top = skyZ - 64.0;
		if (top > ground[2] + VICTORY_HEIGHT)
		{
			top = ground[2] + VICTORY_HEIGHT;
		}
		if (top - ground[2] < 192.0)
		{
			continue; // a low roof
		}
		if (open)
		{
			pos = ground;
			burstZ = top;
			return true;
		}
		if (!indoor)
		{
			indoor = true;
			indoorPos = ground;
			indoorTop = top;
		}
	}
	if (indoor)
	{
		pos = indoorPos;
		burstZ = indoorTop;
	}
	return indoor;
}

/** The ground at a random spot up to VICTORY_RADIUS from `anchor`, with a clear line to it. */
static bool Victory_GroundNear(const float anchor[3], float ground[3])
{
	float eye[3], start[3], end[3];
	eye = anchor;
	eye[2] += 64.0;
	float angle = GetRandomFloat(0.0, 2.0 * FLOAT_PI);
	float distance = GetRandomFloat(150.0, VICTORY_RADIUS);
	start = eye;
	start[0] += Cosine(angle) * distance;
	start[1] += Sine(angle) * distance;
	TR_TraceRayFilter(eye, start, MASK_SOLID_BRUSHONLY, RayType_EndPoint, Sky_TraceWorldOnly);
	if (TR_StartSolid() || TR_DidHit())
	{
		return false; // a wall between: not where the team can see it
	}
	end = start;
	end[2] -= 512.0;
	TR_TraceRayFilter(start, end, MASK_SOLID_BRUSHONLY, RayType_EndPoint, Sky_TraceWorldOnly);
	if (TR_StartSolid() || !TR_DidHit())
	{
		return false; // over a pit
	}
	TR_GetEndPosition(ground);
	if (TR_GetPointContents(ground) & MASK_WATER)
	{
		return false;
	}
	ground[2] += 8.0;
	return true;
}
