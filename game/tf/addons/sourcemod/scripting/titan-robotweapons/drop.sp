// titan-robotweapons: the weapon a killed robot drops (#894). On a robot's
// death (MvM, a bot of the robots' side, not a legend or Sentry Buster) a roll by source
// and kind (kinds.sp, #1830) decides, and a second one its tier (#1656). The weapon
// it held (the active one, else its first holdable one: drop-item.sp) lies where it
// fell: its stock model turning (a giant's at the giant's size, #1422), its name
// with its wear over it for everyone near (#1661). A glow in the colour of its
// rarity, a marker and a chat line are for the players who can take it
// (titan/ground-weapon, #1454). The first human defender of
// the robot's class who presses the pickup key at it takes it (pickup.sp,
// hold.sp); walking over it does nothing (#1348). A weapon a player let go of
// (letgo.sp, #1468) lies here the same way. A drop nobody takes vanishes
// after titan_robotweapons_lifetime seconds, also when the robot that dropped it
// was the last one of the mission; at most ROBOTWEAPON_DROPS_MAX lie
// around at once (a new one replaces the weakest, but none that is rarer).
// Root-only `sm_robotweapon` drops a copy of a player's active weapon in front
// of them as if a robot or giant had it, for a test.

#include <titan/ground-weapon>

#define ROBOTWEAPON_DROPS_MAX      6
#define ROBOTWEAPON_TICK           0.1
#define ROBOTWEAPON_ANNOTATION_ID  89400
#define ROBOTWEAPON_LABEL_SECONDS  8.0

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

void Drop_Start()
{
	// Pre: the robot still holds its weapons.
	HookEvent("player_death", Drop_OnPlayerDeath, EventHookMode_Pre);
	RegAdminCmd("sm_robotweapon", Drop_Command, ADMFLAG_CHEATS,
		"sm_robotweapon <player> [giant]: drop a robot copy of the player's active weapon in front of them (a test)");
}

/** Map end: the map change frees the entities and the timer. */
void Drop_Reset()
{
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		s_Drops[i].active = false;
		s_Drops[i].item.here = false;
	}
	s_hTick = null;
}

public Action Drop_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (victim == 0 || !RobotWeapons_Active() || (event.GetInt("death_flags") & 32)
		|| !RobotWeapon_IsRobotSide(GetClientTeam(victim), Titan_HumanTeam())
		|| Titan_IsForcedRobot(victim)) // staff brought it in or changed it (#1639)
	{
		return Plugin_Continue;
	}
	int kind = Titan_RobotKind(victim); // titan-mvm takes the charge off after this hook
	char robot[MAX_NAME_LENGTH], owner[MAX_NAME_LENGTH + 16];
	GetClientName(victim, robot, sizeof(robot));
	RobotWeaponSource source = RobotWeapon_SourceOf(IsFakeClient(victim), Kinds_IsGiant(victim, kind), Titan_IsBusterModel(victim), robot);
	float chance = Kinds_Chance(source, kind);
	if (chance <= 0.0 || GetURandomFloat() >= chance)
	{
		return Plugin_Continue;
	}
	RobotKind_Owner(kind, robot, owner, sizeof(owner));
	RobotWeaponItem item;
	if (!Drop_ItemOf(victim, source, owner, item))
	{
		return Plugin_Continue;
	}
	item.scale = RobotWeapon_ScaleOf(source, GetEntPropFloat(victim, Prop_Send, "m_flModelScale"));
	item.tier = Kinds_RollTier(kind);
	RobotWeapon_SetRarity(item);
	RobotKind_Gild(kind, item);
	TitanFound_ReadRobot(victim, item.robot);
	strcopy(item.robot.name, sizeof(TitanWeaponRobot::name), owner);
	TitanFound_CleanName(item.robot.name);
	if (Drop_Place(item, false) == -1)
	{
		LogMessage("robot weapon not dropped: %s, every weapon on the ground is rarer", item.title);
		return Plugin_Continue;
	}
	float origin[3];
	GetClientAbsOrigin(victim, origin);
	int drop = Drop_Spawn(origin, item);
	if (drop != -1)
	{
		Kinds_LogDrop(s_Drops[drop].item, kind, TitanGround_HasName(drop));
		Drop_Announce(drop, 0, kind);
	}
	return Plugin_Continue;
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
	RobotWeapon_SetRarity(item);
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
	item.team = GetClientTeam(client);
	int i = Drop_Spawn(origin, item);
	if (i == -1)
	{
		return false;
	}
	Lend_OnDropped(client, s_Drops[i].item);
	char label[ROBOTWEAPON_LABEL_BYTES];
	Drop_Label(i, label, sizeof(label));
	LogMessage("robot weapon dropped by \"%L\": %s, durability %d/%d, owner [U:1:%d], name over it %s", client, label,
		s_Drops[i].item.durability, s_Drops[i].item.maxDurability, Lend_OwnerOf(s_Drops[i].item), TitanGround_HasName(i) ? "yes" : "NO (no entity room)");
	Drop_Announce(i, client, TITAN_KIND_NONE);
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
	int i = Drop_Place(item, true);
	Drop_Clear(i);
	PrecacheModel(item.model);
	char target[48];
	Format(target, sizeof(target), "titan_robot_weapon_%d", prop);
	DispatchKeyValue(prop, "targetname", target);
	DispatchKeyValue(prop, "model", item.model);
	DispatchKeyValue(prop, "solid", "0");
	DispatchKeyValue(prop, "disableshadows", "1");
	if (TitanFound_IsGold(item.attrs, item.values, item.attrCount))
	{
		char skin[8];
		IntToString(Titan_GoldSkin(item.model), skin, sizeof(skin));
		DispatchKeyValue(prop, "skin", skin);
	}
	DispatchSpawn(prop);
	float height = Titan_SetWeaponSize(prop, item.scale);
	float pos[3];
	pos[0] = origin[0];
	pos[1] = origin[1];
	pos[2] = origin[2] + height;
	TeleportEntity(prop, pos, NULL_VECTOR, NULL_VECTOR);

	RobotWeapon_Move(item, s_Drops[i].item);
	Lend_Changed();
	s_Drops[i].active = true;
	s_Drops[i].prop = EntIndexToEntRef(prop);
	s_Drops[i].expires = GetGameTime() + g_cvLifetime.FloatValue;
	s_Drops[i].angle = 0;
	s_Drops[i].lift = height - TITAN_WEAPON_DROP_HEIGHT;
	if (s_hTick == null)
	{
		s_hTick = CreateTimer(ROBOTWEAPON_TICK, Timer_RobotWeaponTick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}

	char className[16], rarity[16], text[96], label[ROBOTWEAPON_LABEL_BYTES];
	TitanRarity_Name(s_Drops[i].item.rarity, rarity, sizeof(rarity));
	RobotWeapons_ClassName(s_Drops[i].item.classType, className, sizeof(className));
	if (!Lend_GroundText(s_Drops[i].item, rarity, className, text, sizeof(text)))
	{
		Format(text, sizeof(text), "%s %s weapon (%s)", rarity,
			s_Drops[i].item.source == RobotWeaponSource_Giant ? "giant" : "robot", className);
	}
	Drop_Label(i, label, sizeof(label));
	TitanGround_Open(i, prop, target, ROBOTWEAPON_ANNOTATION_ID + i, text, ROBOTWEAPON_LABEL_SECONDS, g_cvLifetime.FloatValue,
		label, s_Drops[i].item.rarity, s_Drops[i].item.scale);
	return i;
}

/** The name of drop `i` with its wear. */
static void Drop_Label(int i, char[] label, int maxlen)
{
	RobotWeapon_Label(s_Drops[i].item.title, s_Drops[i].item.durability, s_Drops[i].item.maxDurability, label, maxlen);
}

/** The player can take drop `i` when it is in reach: the side of who dropped it can (a robot's: the players'), and its owner. */
static bool Drop_CanTake(int i, int client)
{
	int team = GetClientTeam(client);
	int humans = s_Drops[i].item.team == 0 ? Titan_HumanTeam() : s_Drops[i].item.team;
	if (team >= 2 && team != humans && Lend_OwnerOf(s_Drops[i].item) == GetSteamAccountID(client))
	{
		humans = team; // they changed sides meanwhile
	}
	return RobotWeapon_CanPick(view_as<int>(TF2_GetPlayerClass(client)), s_Drops[i].item.classType, team,
		humans, IsPlayerAlive(client), IsFakeClient(client)) && Hold_IsOn();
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
	return Drop_OfCopy(serial) != -1;
}

/** The drop with this record, -1 for none. */
int Drop_OfCopy(int serial)
{
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		if (serial != 0 && s_Drops[i].active && s_Drops[i].item.copy == serial)
		{
			return i;
		}
	}
	return -1;
}

/** What lies on the ground as drop `i`. False for nothing. */
bool Drop_Get(int i, RobotWeaponItem item)
{
	if (!s_Drops[i].active)
	{
		return false;
	}
	item = s_Drops[i].item;
	return true;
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

/** Chat tells the players who can take drop `i`, a robot's of this kind or the one `dropper` let go of (0 = a robot's). */
static void Drop_Announce(int i, int dropper, int kind)
{
	char className[16], name[TITAN_CHAT_NAME_BYTES], painted[TITAN_PAINTED_BYTES];
	RobotWeapons_ClassName(s_Drops[i].item.classType, className, sizeof(className));
	TitanRarity_Paint(s_Drops[i].item.rarity, s_Drops[i].item.title, painted, sizeof(painted));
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
		if (RobotKind_IsSpecial(kind))
		{
			Titan_PrintPlain(client, "%s%s drop!\x01 %s is on the ground. The first \x05%s\x01 to pick it up (H key) keeps it.",
				TITAN_KIND_CHAT[kind], TITAN_KIND_NAMES[kind], painted, className);
			continue;
		}
		if (dropper == 0)
		{
			Titan_PrintPlain(client, "%s dropped! The first \x05%s\x01 to pick it up (H key) keeps it.", painted, className);
			continue;
		}
		if (Lend_Announce(client, s_Drops[i].item, name, painted, className))
		{
			continue;
		}
		Titan_PrintNamed(client, "\x01%s\x01 dropped %s (%d%% durability). The first \x05%s\x01 to pick it up (H key) has it.",
			name, painted, RobotWeapon_Percent(s_Drops[i].item.durability, s_Drops[i].item.maxDurability), className);
	}
}

/**
 * The place for `item`: a free one, else that of the weakest weapon on the ground
 * (RobotDrop_GoesFirst). -1 when that one is rarer, but not with `always` (a
 * player's weapon must go somewhere).
 */
static int Drop_Place(const RobotWeaponItem item, bool always)
{
	int weakest = -1;
	float least;
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		if (!s_Drops[i].active)
		{
			return i;
		}
		float score = TitanRarity_Score(s_Drops[i].item.attrs, s_Drops[i].item.values, s_Drops[i].item.attrCount);
		if (weakest == -1 || RobotDrop_GoesFirst(s_Drops[i].item.rarity, score, s_Drops[i].expires,
			s_Drops[weakest].item.rarity, least, s_Drops[weakest].expires))
		{
			weakest = i;
			least = score;
		}
	}
	return always || RobotDrop_MayReplace(item.rarity, s_Drops[weakest].item.rarity) ? weakest : -1;
}

/** Drop `i` goes (taken, vanished, replaced). One of a player's inventory is home then (lend.sp). */
void Drop_Clear(int i)
{
	if (!s_Drops[i].active)
	{
		return;
	}
	s_Drops[i].active = false;
	s_Drops[i].item.here = false;
	Lend_Changed();
	TitanGround_Close(i);
	int prop = EntRefToEntIndex(s_Drops[i].prop);
	if (prop != INVALID_ENT_REFERENCE)
	{
		RemoveEntity(prop);
	}
}

/** Every drop goes (plugin end). */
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
