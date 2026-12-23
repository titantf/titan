// titan-robotweapons: the weapon a killed robot drops (#894). On a robot's
// death (MvM, BLU bot, not a legend or Sentry Buster) a roll by source
// decides; the weapon it held (the active one, else its first holdable one)
// lies where it fell: its stock model turning (a giant's at the giant's size,
// #1422). A glow in the source's colour, a marker and a chat line are for the
// players who can take it (titan/ground-weapon, #1454). The first RED human of
// the robot's class who presses the pickup key at it takes it (pickup.sp,
// hold.sp); walking over it does nothing (#1348). A weapon a player let go of
// (letgo.sp, #1468) lies here the same way. A drop nobody takes vanishes
// after titan_robotweapons_lifetime seconds; at most ROBOTWEAPON_DROPS_MAX lie
// around at once (a new one replaces the oldest).
// Root-only `sm_robotweapon` drops a copy of a player's active weapon in front
// of them as if a robot or giant had it, for a test.

#include <titan/ground-weapon>

#define ROBOTWEAPON_DROPS_MAX      6
#define ROBOTWEAPON_TICK           0.1
#define ROBOTWEAPON_ANNOTATION_ID  89400
#define ROBOTWEAPON_LABEL_SECONDS  8.0
#define ROBOTWEAPON_GLOW_ROBOT     "120 200 255 255"
#define ROBOTWEAPON_GLOW_GIANT     "255 140 40 255"

enum struct RobotDrop
{
	bool active;
	int prop;
	float expires;
	int angle;
	/** How much higher than a normal weapon it floats (a giant's, #1422). */
	float lift;
	RobotWeaponItem item;
}

static RobotDrop s_Drops[ROBOTWEAPON_DROPS_MAX];
static Handle s_hTick;
/** The log says once that the stats of a weapon can not be read. */
static bool s_bNoStats;

void Drop_Start()
{
	// Pre: the robot still holds its weapons.
	HookEvent("player_death", Drop_OnPlayerDeath, EventHookMode_Pre);
	HookEventEx("mvm_mission_complete", Drop_OnMissionEnd, EventHookMode_PostNoCopy);
	RegAdminCmd("sm_robotweapon", Drop_Command, ADMFLAG_CHEATS,
		"sm_robotweapon <player> [giant]: drop a robot copy of the player's active weapon in front of them (a test)");
}

/** Map end: the map change frees the entities and the timer. */
void Drop_Reset()
{
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		s_Drops[i].active = false;
		s_Drops[i].item.maxDurability = 0;
	}
	s_hTick = null;
}

public void Drop_OnMissionEnd(Event event, const char[] name, bool dontBroadcast)
{
	Drop_ClearAll();
}

public Action Drop_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (victim == 0 || !RobotWeapons_Active() || (event.GetInt("death_flags") & 32) || GetClientTeam(victim) != 3)
	{
		return Plugin_Continue;
	}
	char robot[MAX_NAME_LENGTH];
	GetClientName(victim, robot, sizeof(robot));
	RobotWeaponSource source = RobotWeapon_SourceOf(IsFakeClient(victim), Titan_IsGiant(victim), Titan_IsBusterModel(victim), robot);
	float chance = RobotWeapon_Chance(source, g_cvChance.FloatValue, g_cvGiantChance.FloatValue);
	if (chance <= 0.0 || GetURandomFloat() >= chance)
	{
		return Plugin_Continue;
	}
	RobotWeaponItem item;
	if (!Drop_ItemOf(victim, source, robot, item))
	{
		return Plugin_Continue;
	}
	item.scale = RobotWeapon_ScaleOf(source, GetEntPropFloat(victim, Prop_Send, "m_flModelScale"));
	float origin[3];
	GetClientAbsOrigin(victim, origin);
	int drop = Drop_Spawn(origin, item);
	if (drop != -1)
	{
		Drop_Announce(drop, 0);
	}
	return Plugin_Continue;
}

/**
 * The robot's weapon to drop (the active one, else the first of slots 0-2 a
 * player can hold, with a model) as an item with its stats and its model on
 * the ground; false for none.
 */
static bool Drop_ItemOf(int robot, RobotWeaponSource source, const char[] robotName, RobotWeaponItem item)
{
	int active = GetEntPropEnt(robot, Prop_Send, "m_hActiveWeapon");
	for (int i = -1; i <= 2; i++)
	{
		int weapon = i == -1 ? active : GetPlayerWeaponSlot(robot, i);
		if (weapon <= MaxClients || !IsValidEntity(weapon) || !Drop_WorldModel(weapon, item.model, sizeof(RobotWeaponItem::model)))
		{
			continue;
		}
		for (int s = 0; s <= 2; s++)
		{
			if (GetPlayerWeaponSlot(robot, s) == weapon && Drop_Fill(weapon, s, robot, source, robotName, item))
			{
				return true;
			}
		}
	}
	return false;
}

/** Fill `item` from a weapon entity: what it is, its exact stats, full durability. */
static bool Drop_Fill(int weapon, int slot, int owner, RobotWeaponSource source, const char[] robotName, RobotWeaponItem item)
{
	if (!GetEntityClassname(weapon, item.classname, sizeof(item.classname)) || !RobotWeapon_IsHoldable(item.classname)
		|| !HasEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex"))
	{
		return false;
	}
	item.defindex = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	item.slot = slot;
	item.classType = view_as<int>(TF2_GetPlayerClass(owner));
	item.source = source;
	item.maxDurability = RobotWeapon_MaxDurability(source);
	item.durability = item.maxDurability;
	char kind[32];
	TitanFound_KindName(item.classname, kind, sizeof(kind));
	TitanFound_Title(robotName, kind, item.title, sizeof(item.title));

	int stats = TitanFound_ReadStats(weapon, item.attrs, item.values, TITAN_FOUND_ATTRS_MAX - 2);
	if (stats < 0)
	{
		if (!s_bNoStats)
		{
			s_bNoStats = true;
			LogError("titan-robotweapons: tf_econ_data is missing, so no robot drops its weapon");
		}
		return false;
	}
	item.attrCount = TitanFound_AddLook(item.attrs, item.values, stats, TITAN_FOUND_ATTRS_MAX, RobotWeapon_Sheen(source));
	return true;
}

/** The weapon's model on the ground: its world model, else its own model. */
static bool Drop_WorldModel(int weapon, char[] model, int maxlen)
{
	model[0] = '\0';
	if (HasEntProp(weapon, Prop_Send, "m_iWorldModelIndex"))
	{
		int index = GetEntProp(weapon, Prop_Send, "m_iWorldModelIndex");
		int table = FindStringTable("modelprecache");
		if (index > 0 && table != INVALID_STRING_TABLE)
		{
			ReadStringTable(table, index, model, maxlen);
		}
	}
	if (StrContains(model, ".mdl") == -1)
	{
		GetEntPropString(weapon, Prop_Data, "m_ModelName", model, maxlen);
	}
	return StrContains(model, ".mdl") != -1;
}

/**
 * Root admins and the server console: a robot copy of the player's active
 * weapon 150 units in front of them, as if a robot of their class dropped it.
 */
public Action Drop_Command(int client, int args)
{
	if (args < 1)
	{
		ReplyToCommand(client, "Usage: sm_robotweapon <player> [giant]");
		return Plugin_Handled;
	}
	char pattern[64], kind[16];
	GetCmdArg(1, pattern, sizeof(pattern));
	GetCmdArg(2, kind, sizeof(kind));
	int target = FindTarget(client, pattern, true, false);
	if (target == -1)
	{
		return Plugin_Handled;
	}
	if (!IsPlayerAlive(target) || !g_bAttrib)
	{
		ReplyToCommand(client, "That player is not alive, or tf2attributes is missing.");
		return Plugin_Handled;
	}
	RobotWeaponSource source = StrEqual(kind, "giant", false) ? RobotWeaponSource_Giant : RobotWeaponSource_Robot;
	char robot[32], className[16];
	RobotWeapons_ClassName(view_as<int>(TF2_GetPlayerClass(target)), className, sizeof(className));
	Format(robot, sizeof(robot), "%s%s", source == RobotWeaponSource_Giant ? "Giant " : "", className);
	RobotWeaponItem item;
	if (!Drop_ItemOf(target, source, robot, item))
	{
		ReplyToCommand(client, "That player holds no weapon a robot could drop.");
		return Plugin_Handled;
	}
	item.scale = RobotWeapon_ScaleOf(source, TITAN_GIANT_DEFAULT_SCALE);
	item.keptBy = TITAN_FOUND_NEVER_KEPT; // a test copy
	float eyes[3], ahead[3], origin[3];
	GetClientEyeAngles(target, eyes);
	eyes[0] = 0.0;
	GetAngleVectors(eyes, ahead, NULL_VECTOR, NULL_VECTOR);
	GetClientAbsOrigin(target, origin);
	ScaleVector(ahead, 150.0);
	AddVectors(origin, ahead, origin);
	if (Drop_Spawn(origin, item) == -1)
	{
		ReplyToCommand(client, "The weapon could not be dropped (no entity room).");
		return Plugin_Handled;
	}
	LogAction(client, target, "\"%L\" dropped a robot weapon in front of \"%L\"", client, target);
	return Plugin_Handled;
}

/**
 * A player lets go of `item` (it moves out of their hands): it lies at `origin`
 * for anyone who can take it, for them too. False when there is no entity room:
 * they still have it.
 */
bool Drop_LetGo(int client, const float origin[3], RobotWeaponItem item)
{
	int i = Drop_Spawn(origin, item);
	if (i == -1)
	{
		return false;
	}
	LogMessage("robot weapon dropped by \"%L\": %s, durability %d/%d", client, s_Drops[i].item.title,
		s_Drops[i].item.durability, s_Drops[i].item.maxDurability);
	Drop_Announce(i, client);
	return true;
}

/** Put the weapon at `origin`: it moves out of `item`. The drop's index, -1 for no entity room. */
static int Drop_Spawn(const float origin[3], RobotWeaponItem item)
{
	if (!Titan_CanSpawnEntity())
	{
		return -1;
	}
	int prop = CreateEntityByName("prop_dynamic_override");
	if (prop <= MaxClients || !IsValidEntity(prop))
	{
		return -1;
	}
	int i = Drop_FreeSlot();
	Drop_Clear(i);
	PrecacheModel(item.model);
	char target[48];
	Format(target, sizeof(target), "titan_robot_weapon_%d", prop);
	DispatchKeyValue(prop, "targetname", target);
	DispatchKeyValue(prop, "model", item.model);
	DispatchKeyValue(prop, "solid", "0");
	DispatchKeyValue(prop, "disableshadows", "1");
	DispatchSpawn(prop);
	float height = Titan_SetWeaponSize(prop, item.scale);
	float pos[3];
	pos[0] = origin[0];
	pos[1] = origin[1];
	pos[2] = origin[2] + height;
	TeleportEntity(prop, pos, NULL_VECTOR, NULL_VECTOR);

	RobotWeapon_Move(item, s_Drops[i].item);
	s_Drops[i].active = true;
	s_Drops[i].prop = EntIndexToEntRef(prop);
	s_Drops[i].expires = GetGameTime() + g_cvLifetime.FloatValue;
	s_Drops[i].angle = 0;
	s_Drops[i].lift = height - TITAN_WEAPON_DROP_HEIGHT;
	if (s_hTick == null)
	{
		s_hTick = CreateTimer(ROBOTWEAPON_TICK, Timer_RobotWeaponTick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}

	bool giant = s_Drops[i].item.source == RobotWeaponSource_Giant;
	char className[16], text[64];
	RobotWeapons_ClassName(s_Drops[i].item.classType, className, sizeof(className));
	Format(text, sizeof(text), "%s (%s)", giant ? "Giant weapon" : "Robot weapon", className);
	TitanGround_Open(i, prop, target, giant ? ROBOTWEAPON_GLOW_GIANT : ROBOTWEAPON_GLOW_ROBOT,
		ROBOTWEAPON_ANNOTATION_ID + i, text, ROBOTWEAPON_LABEL_SECONDS, g_cvLifetime.FloatValue);
	return i;
}

/** The player can take drop `i` when it is in reach. */
static bool Drop_CanTake(int i, int client)
{
	return RobotWeapon_CanPick(view_as<int>(TF2_GetPlayerClass(client)), s_Drops[i].item.classType, GetClientTeam(client),
		IsPlayerAlive(client), IsFakeClient(client));
}

/** The drop the player's pickup key takes now, -1 for none in reach. */
int Drop_Best(int client)
{
	int best = -1;
	float most = 0.0;
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		int prop = s_Drops[i].active && Drop_CanTake(i, client) ? EntRefToEntIndex(s_Drops[i].prop) : INVALID_ENT_REFERENCE;
		if (prop == INVALID_ENT_REFERENCE)
		{
			continue;
		}
		float score = TitanFound_ScoreOf(client, prop, s_Drops[i].lift);
		if (score >= 0.0 && (best == -1 || score > most))
		{
			best = i;
			most = score;
		}
	}
	return best;
}

/** The weapon with this record (copies.sp) lies on the ground. */
bool Drop_HasCopy(int serial)
{
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		if (serial != 0 && s_Drops[i].active && s_Drops[i].item.copy == serial)
		{
			return true;
		}
	}
	return false;
}

/** Drop `i` leaves the ground: the weapon moves into `item`, `origin` is where it lay (Drop_PutBack). */
void Drop_TakeUp(int i, float origin[3], RobotWeaponItem item)
{
	GetEntPropVector(EntRefToEntIndex(s_Drops[i].prop), Prop_Send, "m_vecOrigin", origin);
	origin[2] -= s_Drops[i].lift + TITAN_WEAPON_DROP_HEIGHT;
	RobotWeapon_Move(s_Drops[i].item, item);
	Drop_Clear(i);
}

/** The weapon could not go to the player: it lies where it was again. */
void Drop_PutBack(const float origin[3], RobotWeaponItem item)
{
	Drop_Spawn(origin, item);
}

/** Chat tells the players who can take drop `i`, a robot's or the one `dropper` let go of (0 = a robot's). */
static void Drop_Announce(int i, int dropper)
{
	char className[16], name[TITAN_CHAT_NAME_BYTES];
	RobotWeapons_ClassName(s_Drops[i].item.classType, className, sizeof(className));
	if (dropper != 0)
	{
		TitanChat_StyledName(dropper, name, sizeof(name), "\x05");
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (client == dropper || !IsClientInGame(client) || !Drop_CanTake(i, client))
		{
			continue;
		}
		if (dropper == 0)
		{
			Titan_PrintPlain(client, "\x05%s\x01 dropped! The first \x05%s\x01 to pick it up (H key) keeps it.",
				s_Drops[i].item.title, className);
			continue;
		}
		Titan_PrintNamed(client, "\x01%s\x01 dropped \x05%s\x01 (%d%% durability). The first \x05%s\x01 to pick it up (H key) has it.",
			name, s_Drops[i].item.title, RobotWeapon_Percent(s_Drops[i].item.durability, s_Drops[i].item.maxDurability), className);
	}
}

/** A free drop slot, else the one that vanishes soonest. */
static int Drop_FreeSlot()
{
	int oldest = 0;
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		if (!s_Drops[i].active)
		{
			return i;
		}
		if (s_Drops[i].expires < s_Drops[oldest].expires)
		{
			oldest = i;
		}
	}
	return oldest;
}

/** Drop `i` goes (taken, vanished, replaced). */
static void Drop_Clear(int i)
{
	if (!s_Drops[i].active)
	{
		return;
	}
	s_Drops[i].active = false;
	s_Drops[i].item.maxDurability = 0;
	TitanGround_Close(i);
	int prop = EntRefToEntIndex(s_Drops[i].prop);
	if (prop != INVALID_ENT_REFERENCE)
	{
		RemoveEntity(prop);
	}
}

/** Every drop goes (mission over, plugin end). */
void Drop_ClearAll()
{
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		Drop_Clear(i);
	}
}

/** The drops turn and vanish when their time is up. Who can take one sees its glow and marker, in reach also the key. */
public Action Timer_RobotWeaponTick(Handle timer)
{
	bool any = false;
	float now = GetGameTime();
	int best[MAXPLAYERS + 1];
	for (int client = 1; client <= MaxClients; client++)
	{
		best[client] = TitanFound_CanPress(client) ? Drop_Best(client) : -1;
	}
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		if (!s_Drops[i].active)
		{
			continue;
		}
		int prop = EntRefToEntIndex(s_Drops[i].prop);
		if (prop == INVALID_ENT_REFERENCE || now >= s_Drops[i].expires)
		{
			Drop_Clear(i);
			continue;
		}
		any = true;
		float angles[3];
		s_Drops[i].angle = (s_Drops[i].angle + 12) % 360;
		angles[1] = float(s_Drops[i].angle);
		TeleportEntity(prop, NULL_VECTOR, angles, NULL_VECTOR);
		TitanGround_Tick(i);
		for (int client = 1; client <= MaxClients; client++)
		{
			TitanGround_See(i, client, IsClientInGame(client) && Drop_CanTake(i, client));
			TitanGround_Near(i, client, best[client] == i);
		}
	}
	if (!any)
	{
		s_hTick = null;
		return Plugin_Stop;
	}
	return Plugin_Continue;
}
