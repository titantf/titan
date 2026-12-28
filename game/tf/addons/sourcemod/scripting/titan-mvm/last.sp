// titan-mvm: last-robot callouts (#883, ported from Renown's last_robots.inc, AGPL-3.0). On
// mvm_ maps (not Machine Attacks or the other special maps), when a wave is down to
// titan_mvm_last_robots robots, the living ones (at most titan_mvm_last_max, no support or mission
// robots) get TF2's outline, which shows through walls. A defender can also type !spot to mark
// the nearest robots for titan_mvm_last_spot_seconds with markers only they see, once every
// titan_mvm_last_spot_cooldown seconds.
//
// Only outlines this module turned on are turned off again: on death, a new life, wave end,
// wave fail, mission end, map end and when the wave has more robots again. titan-missions'
// side quest HUD has its own "Last robot" marker (titan_sidequests_last_robots); the two work
// side by side.
//
// The rules are in last-pure.sp. titan-mvm.sp calls Last_Init, Last_OnMapStart, Last_OnMapEnd,
// Last_OnPluginEnd and Last_OnDisconnect.

#define LAST_TICK 1.0
#define LAST_SPOT_LIFETIME 1.6 // a !spot marker lasts this long; the tick renews it
#define LAST_SPOT_HEIGHT 72.0

ConVar g_cvLast;
ConVar g_cvLastRobots;
ConVar g_cvLastMax;
ConVar g_cvLastSpotSeconds;
ConVar g_cvLastSpotCooldown;

static bool g_bLastGlow[MAXPLAYERS + 1];      // this module turned the robot's outline on
static float g_fLastSpotUntil[MAXPLAYERS + 1]; // the player's !spot markers run until then
static float g_fLastSpotReady[MAXPLAYERS + 1]; // the player can !spot again then
static int g_iLastSpotShown[MAXPLAYERS + 1];   // !spot markers the player has up

void Last_Init()
{
	g_cvLast = CreateConVar("titan_mvm_last", "1", "Last-robot callouts (#883): outlines on the last robots of a wave of mvm_ maps, and !spot (0 off)", _, true, 0.0, true, 1.0);
	g_cvLastRobots = CreateConVar("titan_mvm_last_robots", "3", "Robots left in the wave when the outlines go on", _, true, 1.0, true, 10.0);
	g_cvLastMax = CreateConVar("titan_mvm_last_max", "6", "Most robots outlined or spotted at once", _, true, 1.0, true, 12.0);
	g_cvLastSpotSeconds = CreateConVar("titan_mvm_last_spot_seconds", "8", "Seconds !spot marks the nearest robots", _, true, 1.0, true, 30.0);
	g_cvLastSpotCooldown = CreateConVar("titan_mvm_last_spot_cooldown", "15", "Seconds one defender waits between two !spot", _, true, 0.0, true, 300.0);
	HookEvent("player_death", Event_LastLifeChange);
	HookEvent("player_spawn", Event_LastLifeChange);
	HookEvent("mvm_wave_complete", Event_LastWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", Event_LastWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Event_LastWaveEnd, EventHookMode_PostNoCopy);
	RegConsoleCmd("sm_spot", Command_LastSpot, "Mark the nearest robots of the wave for a few seconds (MvM)");
	CreateTimer(LAST_TICK, Timer_LastTick, _, TIMER_REPEAT);
}

void Last_OnMapStart()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Last_Forget(client);
	}
}

void Last_OnMapEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Last_Forget(client);
	}
}

void Last_OnPluginEnd()
{
	Last_ClearAll();
}

void Last_OnDisconnect(int client)
{
	if (client >= 1 && client <= MaxClients)
	{
		Last_Forget(client);
	}
}

/** Callouts run on this map: titan_mvm_last, an MvM mvm_ map, not a special map. */
bool Last_Active()
{
	return g_cvLast.BoolValue && Mvm_MapContains("mvm_") && !Mvm_IsSpecial() && Mvm_Playing();
}

/** A wave is being played (not between waves, not on the win or fail screen). */
static bool Last_WaveRunning()
{
	if (GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		return false;
	}
	int resource = Mvm_ObjectiveResource();
	return resource != -1 && GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves") == 0;
}

/** Robots left in the running wave, from TF2's wave icons (normal robots only). */
static int Last_RobotsLeft()
{
	int resource = Mvm_ObjectiveResource();
	if (resource == -1)
	{
		return 0;
	}
	return Last_WaveCount(resource, "m_nMannVsMachineWaveClassCounts", "m_nMannVsMachineWaveClassFlags")
		+ Last_WaveCount(resource, "m_nMannVsMachineWaveClassCounts2", "m_nMannVsMachineWaveClassFlags2");
}

static int Last_WaveCount(int resource, const char[] counts, const char[] flags)
{
	if (!HasEntProp(resource, Prop_Send, counts) || !HasEntProp(resource, Prop_Send, flags))
	{
		return 0;
	}
	int size = GetEntPropArraySize(resource, Prop_Send, counts);
	int flagSize = GetEntPropArraySize(resource, Prop_Send, flags);
	int left = 0;
	for (int index = 0; index < size && index < flagSize; index++)
	{
		if ((GetEntProp(resource, Prop_Send, flags, _, index) & LAST_CLASS_NORMAL) != 0)
		{
			left += GetEntProp(resource, Prop_Send, counts, _, index);
		}
	}
	return left;
}

/** A living robot of the wave. */
static bool Last_IsRobot(int client)
{
	return IsClientInGame(client) && IsFakeClient(client) && IsPlayerAlive(client)
		&& GetClientTeam(client) == view_as<int>(TFTeam_Blue) && !IsClientSourceTV(client) && !IsClientReplay(client);
}

public Action Timer_LastTick(Handle timer)
{
	bool on = Last_Active() && Last_WaveRunning();
	Last_UpdateGlows(on && Last_ShouldMark(g_cvLastRobots.IntValue, true, Last_RobotsLeft()));
	float now = GetGameTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_fLastSpotUntil[client] <= 0.0)
		{
			continue;
		}
		if (!on || now >= g_fLastSpotUntil[client] || !IsClientInGame(client))
		{
			g_fLastSpotUntil[client] = 0.0;
			Last_HideSpots(client, 0);
			continue;
		}
		Last_ShowSpots(client);
	}
	return Plugin_Continue;
}

/** Outlines on up to titan_mvm_last_max of the wave's living robots when `mark`, off on the rest. */
static void Last_UpdateGlows(bool mark)
{
	int ranks[MAXPLAYERS + 1];
	bool picked[MAXPLAYERS + 1];
	if (mark)
	{
		Last_ReadRanks(ranks);
		Last_Pick(ranks, picked, MaxClients + 1, Last_MarkCount(MaxClients, g_cvLastMax.IntValue));
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!picked[client])
		{
			Last_GlowOff(client);
		}
		else if (!g_bLastGlow[client])
		{
			SetEntProp(client, Prop_Send, "m_bGlowEnabled", 1);
			g_bLastGlow[client] = true;
		}
	}
}

/**
 * The LAST_RANK_* of every player slot, by the robot's icon on the wave bar. Support and mission robots come back
 * for ever, so the wave does not wait for them and they take no outline from the robots it does wait for (#3450).
 */
static void Last_ReadRanks(int[] ranks)
{
	int resource = Mvm_ObjectiveResource();
	char icons[SCALE_SLOTS][SCALE_ICON_LEN];
	bool waits[SCALE_SLOTS];
	bool back[SCALE_SLOTS];
	for (int slot = 0; resource != -1 && slot < SCALE_SLOTS; slot++)
	{
		int flags = Scale_SlotGet(resource, "m_nMannVsMachineWaveClassFlags", slot);
		waits[slot] = (flags & LAST_CLASS_NORMAL) != 0 && Scale_SlotGet(resource, "m_nMannVsMachineWaveClassCounts", slot) > 0;
		back[slot] = Scale_ComesBack(flags);
		Scale_SlotIcon(resource, slot, icons[slot], SCALE_ICON_LEN);
	}
	char icon[SCALE_ICON_LEN];
	for (int client = 1; client <= MaxClients; client++)
	{
		ranks[client] = LAST_RANK_NONE;
		if (!Last_IsRobot(client) || Extras_IsBuster(client) || !HasEntProp(client, Prop_Send, "m_bGlowEnabled")
			|| (!g_bLastGlow[client] && GetEntProp(client, Prop_Send, "m_bGlowEnabled") != 0))
		{
			continue;
		}
		GetEntPropString(client, Prop_Send, "m_iszClassIcon", icon, sizeof(icon));
		bool inWave = false;
		bool comesBack = false;
		for (int slot = 0; slot < SCALE_SLOTS; slot++)
		{
			if (icon[0] != '\0' && StrEqual(icons[slot], icon))
			{
				inWave = inWave || waits[slot];
				comesBack = comesBack || back[slot];
			}
		}
		ranks[client] = Last_Rank(inWave, comesBack);
	}
}

static void Last_GlowOff(int client)
{
	if (!g_bLastGlow[client])
	{
		return;
	}
	g_bLastGlow[client] = false;
	if (IsClientInGame(client) && HasEntProp(client, Prop_Send, "m_bGlowEnabled"))
	{
		SetEntProp(client, Prop_Send, "m_bGlowEnabled", 0);
	}
}

/** Every outline and !spot marker of this module off. */
static void Last_ClearAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Last_GlowOff(client);
		if (g_fLastSpotUntil[client] > 0.0)
		{
			g_fLastSpotUntil[client] = 0.0;
			Last_HideSpots(client, 0);
		}
	}
}

/** Forgets a player slot without touching the game (it is gone or the map changes). */
static void Last_Forget(int client)
{
	g_bLastGlow[client] = false;
	g_fLastSpotUntil[client] = 0.0;
	g_fLastSpotReady[client] = 0.0;
	g_iLastSpotShown[client] = 0;
}

public void Event_LastLifeChange(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
	{
		Last_GlowOff(client);
	}
}

public void Event_LastWaveEnd(Event event, const char[] name, bool dontBroadcast)
{
	Last_ClearAll();
}

public Action Command_LastSpot(int client, int args)
{
	if (client < 1 || !IsClientInGame(client))
	{
		ReplyToCommand(client, "%s", "!spot is for players in game.");
		return Plugin_Handled;
	}
	if (!Last_Active() || !Last_WaveRunning())
	{
		Titan_PrintToChat(client, "!spot works during a wave on mvm_ maps.");
		return Plugin_Handled;
	}
	if (GetClientTeam(client) != view_as<int>(TFTeam_Red))
	{
		Titan_PrintToChat(client, "Only defenders can spot robots.");
		return Plugin_Handled;
	}
	float now = GetGameTime();
	int wait = Last_SpotWait(g_fLastSpotReady[client], now);
	if (wait > 0)
	{
		Titan_PrintToChat(client, "You can spot again in %d %s.", wait, wait == 1 ? "second" : "seconds");
		return Plugin_Handled;
	}
	g_fLastSpotUntil[client] = now + g_cvLastSpotSeconds.FloatValue;
	int shown = Last_ShowSpots(client);
	if (shown == 0)
	{
		g_fLastSpotUntil[client] = 0.0;
		Titan_PrintToChat(client, "No robots to spot right now.");
		return Plugin_Handled;
	}
	g_fLastSpotReady[client] = now + g_cvLastSpotCooldown.FloatValue;
	Titan_PrintToChat(client, "Spotted %d %s for %d seconds.", shown, shown == 1 ? "robot" : "robots", g_cvLastSpotSeconds.IntValue);
	return Plugin_Handled;
}

/** Renews the player's !spot markers on the nearest robots out of their spawn. Returns how many. */
static int Last_ShowSpots(int viewer)
{
	int robots[MAXPLAYERS + 1];
	float distances[MAXPLAYERS + 1];
	int count = 0;
	float from[3];
	float pos[3];
	GetClientAbsOrigin(viewer, from);
	for (int client = 1; client <= MaxClients; client++)
	{
		// TF2 hides robots in their spawn room behind this condition.
		if (!Last_IsRobot(client) || TF2_IsPlayerInCondition(client, TFCond_UberchargedHidden))
		{
			continue;
		}
		GetClientAbsOrigin(client, pos);
		robots[count] = client;
		distances[count] = GetVectorDistance(from, pos);
		count++;
	}
	int order[LAST_MARK_MAX];
	int shown = Last_Nearest(distances, count, order, Last_MarkCount(count, g_cvLastMax.IntValue));
	char label[32];
	for (int slot = 0; slot < shown; slot++)
	{
		int robot = robots[order[slot]];
		bool giant = HasEntProp(robot, Prop_Send, "m_bIsMiniBoss") && GetEntProp(robot, Prop_Send, "m_bIsMiniBoss") != 0;
		Last_Label(giant, Extras_IsBuster(robot), label, sizeof(label));
		Last_Annotate(viewer, slot, robot, label);
	}
	Last_HideSpots(viewer, shown);
	g_iLastSpotShown[viewer] = shown;
	return shown;
}

/** One !spot marker over `robot`, for `viewer` only. */
static void Last_Annotate(int viewer, int slot, int robot, const char[] text)
{
	Event event = CreateEvent("show_annotation", true);
	if (event == null)
	{
		return;
	}
	float pos[3];
	GetClientAbsOrigin(robot, pos);
	event.SetFloat("worldPosX", pos[0]);
	event.SetFloat("worldPosY", pos[1]);
	event.SetFloat("worldPosZ", pos[2] + LAST_SPOT_HEIGHT);
	event.SetInt("id", LAST_ANNOTATION_ID + slot);
	event.SetInt("follow_entindex", robot);
	event.SetFloat("lifetime", LAST_SPOT_LIFETIME);
	event.SetString("text", text);
	event.SetInt("visibilityBitfield", -1);
	event.SetBool("show_distance", true);
	event.SetBool("show_effect", false);
	event.SetString("play_sound", "misc/null.wav");
	event.FireToClient(viewer);
	event.Cancel();
}

/** Takes down the player's !spot markers from slot `from` on. */
static void Last_HideSpots(int viewer, int from)
{
	int shown = g_iLastSpotShown[viewer];
	g_iLastSpotShown[viewer] = from < shown ? from : shown;
	if (!IsClientInGame(viewer))
	{
		return;
	}
	for (int slot = from; slot < shown; slot++)
	{
		Event event = CreateEvent("hide_annotation", true);
		if (event == null)
		{
			return;
		}
		event.SetInt("id", LAST_ANNOTATION_ID + slot);
		event.FireToClient(viewer);
		event.Cancel();
	}
}
