// titan-mvm: staff bring charged robots in on MvM maps, or turn living ones, to test them (#1639).
// sm_specialrobot (charge-guest.sp) lands here while MvM runs. The charge itself is Charge_Apply:
// same look, traits, name and effect limit as a robot of the wave.
//
// A robot brought in is one of the population's own bots that waits dead in spectator. Its class
// icon is on no wave, so its death takes nothing off the wave's count and the wave can end. A
// living robot that is turned stays the wave's own and still counts.
//
// Both pay nothing: Special_IsForced stays true through the robot's death, until it spawns again,
// and every module and plugin that pays for a robot asks it (include/titan/stafftest.inc).

#define SPECIAL_MOST 6           // robots brought in, alive at once
#define SPECIAL_SECONDS 300.0    // one nobody destroys leaves then
#define SPECIAL_DELAY 0.3        // as CHARGE_APPLY_DELAY: scaling and legends are done with a new robot
#define SPECIAL_AGAIN_DELAY 0.5  // a robot that lost its charge: the game's max health follows

static bool g_bSpecial[MAXPLAYERS + 1];      // staff brought it in or gave it its tier
static bool g_bSpecialIn[MAXPLAYERS + 1];    // brought in: not one of the wave's
static float g_fSpecialEnds[MAXPLAYERS + 1];
static int g_iSpecialGive[MAXPLAYERS + 1];   // the last Special_Give of this bot: an older one is dropped (#3375)
static bool g_bSpecialRaising;               // Special_Raise spawns a bot in this frame

void Special_CreateNatives()
{
	CreateNative("TitanMvm_IsForcedRobot", Native_IsForcedRobot);
	CreateNative("TitanMvm_MarkTestRun", Native_MarkTestRun);
	CreateNative("TitanMvm_SpecialRobotsHere", Native_SpecialRobotsHere);
	CreateNative("TitanMvm_RobotKind", Native_RobotKind);
}

public any Native_IsForcedRobot(Handle plugin, int numParams)
{
	return Special_IsForced(GetNativeCell(1));
}

/** include/titan/robot-kind.inc: how the robot is charged now. */
public any Native_RobotKind(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return client >= 1 && client <= MaxClients ? g_iChargeTier[client] : CHARGE_NONE;
}

public any Native_MarkTestRun(Handle plugin, int numParams)
{
	char what[128];
	GetNativeString(1, what, sizeof(what));
	Times_StaffTest(what);
	return 0;
}

public any Native_SpecialRobotsHere(Handle plugin, int numParams)
{
	return Special_Here();
}

/** sm_specialrobot works on this map: charged robots in MvM, guests on a normal server. */
bool Special_Here()
{
	return Mvm_Playing() ? g_cvCharge.BoolValue : Visitor_Allowed();
}

void Special_Init()
{
	HookEventEx("mvm_wave_complete", Event_SpecialWaveWon, EventHookMode_PostNoCopy);
}

void Special_OnMapStart()
{
	g_bSpecialRaising = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		Special_Forget(client);
	}
}

/** titan-mvm unloads: nothing would keep these robots from paying any more. */
void Special_OnPluginEnd()
{
	Special_LeaveAll("titan-mvm unloaded");
}

void Special_Forget(int client)
{
	g_bSpecial[client] = false;
	g_bSpecialIn[client] = false;
	g_fSpecialEnds[client] = 0.0;
}

/** Staff made this robot special: no XP, drops or progress for it. Still true in its player_death. */
bool Special_IsForced(int client)
{
	return client > 0 && client <= MaxClients && g_bSpecial[client];
}

/** From Event_ChargeSpawn: the bot is a robot of the wave again, unless Special_Raise spawns it now. */
void Special_OnSpawn(int client)
{
	if (!g_bSpecialRaising)
	{
		Special_Forget(client);
	}
}

/** Special_Raise spawns this bot in this frame: it is staff's from now on. */
void Special_Enter(int robot)
{
	g_bSpecial[robot] = true;
	g_bSpecialIn[robot] = true;
	g_fSpecialEnds[robot] = GetGameTime() + SPECIAL_SECONDS;
	g_bSpecialRaising = true;
}

void Special_Entered()
{
	g_bSpecialRaising = false;
}

/** Brought in by staff, not one of the wave's. */
bool Special_IsIn(int client)
{
	return g_bSpecialIn[client];
}

// ---- leaving ----

/** Every second from charge.sp. */
void Special_Tick(float now)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Special_IsHere(client) && now >= g_fSpecialEnds[client])
		{
			Special_Leave(client, "its time was up");
		}
	}
}

public void Event_SpecialWaveWon(Event event, const char[] name, bool dontBroadcast)
{
	Special_LeaveAll("the wave is won");
}

static bool Special_IsHere(int client)
{
	return g_bSpecialIn[client] && Mods_IsRobot(client) && IsPlayerAlive(client);
}

static void Special_Leave(int client, const char[] why)
{
	LogMessage("Special robot: %N, brought in by staff, leaves: %s", client, why);
	ForcePlayerSuicide(client);
}

int Special_LeaveAll(const char[] why)
{
	int left = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Special_IsHere(client))
		{
			Special_Leave(client, why);
			left++;
		}
	}
	return left;
}

int Special_Count()
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		count += Special_IsHere(client) ? 1 : 0;
	}
	return count;
}

// ---- turning ----

/** Gives a living robot the tier a moment later, when its own health is known. */
void Special_Give(int robot, int tier)
{
	g_bSpecial[robot] = true;
	bool charged = Special_Plain(robot);
	DataPack pack;
	CreateDataTimer(charged ? SPECIAL_AGAIN_DELAY : SPECIAL_DELAY, Timer_SpecialGive, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteCell(GetClientUserId(robot));
	pack.WriteCell(tier);
	pack.WriteCell(++g_iSpecialGive[robot]);
}

public Action Timer_SpecialGive(Handle timer, DataPack pack)
{
	pack.Reset();
	int robot = GetClientOfUserId(pack.ReadCell());
	int tier = pack.ReadCell();
	if (robot > 0 && pack.ReadCell() != g_iSpecialGive[robot])
	{
		return Plugin_Stop; // staff gave it a tier again: the health would count twice
	}
	if (!Special_IsForced(robot) || !Mods_IsRobot(robot) || !IsPlayerAlive(robot) || !g_cvCharge.BoolValue || Charge_IsExempt(robot))
	{
		LogMessage("Special robot: the %s one of staff is gone or became a boss before it got its tier", g_sChargeNames[tier]);
		return Plugin_Stop;
	}
	Charge_Apply(robot, tier);
	char label[32], title[48];
	Charge_ClassName(robot, label, sizeof(label));
	Charge_NameText(tier, label, title, sizeof(title));
	float at[3];
	GetClientAbsOrigin(robot, at);
	LogMessage("Special robot: %s %s by staff, %d health, at %.0f %.0f %.0f; no XP, drops or progress for it", title,
		g_bSpecialIn[robot] ? "brought in" : "turned", g_iChargeMaxHealth[robot], at[0], at[1], at[2]);
	return Plugin_Stop;
}

/** Takes a charge off with the health it gave. True when the robot had one. */
bool Special_Plain(int robot)
{
	int tier = g_iChargeTier[robot];
	if (tier == CHARGE_NONE)
	{
		return false;
	}
	int health = RoundToCeil(float(GetClientHealth(robot)) / Charge_HealthFactor(tier, g_bChargeGiant[robot]));
	Charge_Clear(robot, true);
	SetEntityHealth(robot, health > 0 ? health : 1);
	return true;
}

/** The living robots `target` names: @aim, @blue, SourceMod's own targets, or a name (whole, else a part). */
int Special_Find(int client, const char[] target, int robots[MAXPLAYERS])
{
	bool picked[MAXPLAYERS + 1];
	if (StrEqual(target, "@aim", false))
	{
		int aimed = client > 0 ? GetClientAimTarget(client, true) : -1;
		if (aimed > 0)
		{
			picked[aimed] = true;
		}
	}
	else if (StrEqual(target, "@blue", false) || StrEqual(target, "@blu", false))
	{
		for (int robot = 1; robot <= MaxClients; robot++)
		{
			picked[robot] = true;
		}
	}
	else if (target[0] == '@' || target[0] == '#')
	{
		char title[MAX_TARGET_LENGTH];
		bool phrase;
		int found = ProcessTargetString(target, client, robots, sizeof(robots), COMMAND_FILTER_ALIVE | COMMAND_FILTER_NO_IMMUNITY, title, sizeof(title), phrase);
		for (int index = 0; index < found; index++)
		{
			picked[robots[index]] = true;
		}
	}
	else if (!Special_PickNamed(target, true, picked))
	{
		Special_PickNamed(target, false, picked);
	}
	int count = 0;
	for (int robot = 1; robot <= MaxClients && count < sizeof(robots); robot++)
	{
		if (picked[robot] && Mods_IsRobot(robot) && IsPlayerAlive(robot) && !Charge_IsExempt(robot))
		{
			robots[count++] = robot;
		}
	}
	return count;
}

static bool Special_PickNamed(const char[] target, bool whole, bool picked[MAXPLAYERS + 1])
{
	bool any = false;
	char title[MAX_NAME_LENGTH];
	for (int robot = 1; robot <= MaxClients; robot++)
	{
		if (!Mods_IsRobot(robot) || !IsPlayerAlive(robot))
		{
			continue;
		}
		GetClientName(robot, title, sizeof(title));
		if (whole ? StrEqual(title, target, false) : StrContains(title, target, false) != -1)
		{
			picked[robot] = true;
			any = true;
		}
	}
	return any;
}
