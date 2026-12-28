// titan-legends: the legend's signature weapon (#863). When the legend robot
// dies, its signature weapon drops where it fell: the first weapon of its
// loadout that a player holds (not a shield, builder, sapper or PDA;
// weapon-pure.sp), or for The Larper (#973) the rocket launcher it fought with
// (it rolls one at each spawn). The drop is the weapon's own model at the size
// it had on the legend (#1422), turning. A glow in the colour of
// its rarity (#1656), a marker and a chat line (weapon-names.sp) are for the
// players who can take it (titan/ground-weapon, #1454); its name over it is for
// everyone near (#1661). The first human
// of the legend's class, on either team, who presses the pickup key at it takes
// it with the exact stats it had on the legend (weapon-pickup.sp, weapon-hold.sp); walking
// over it does nothing (#1348). A weapon a player let go of (weapon-letgo.sp,
// #1468) lies here the same way; at most WEAPONDROP_MAX at once (a new one replaces the oldest). A drop nobody takes vanishes after
// LEGEND_WEAPON_LIFETIME, also when the wave or mission is won meanwhile (#3725); a
// lost wave and any other round end clear it.
// Server side only: a stock weapon entity with item attributes (tf2attributes,
// like the legend's own loadout), a prop with the stock model, a tf_glow and
// an annotation event. No client file or setting is involved.
// Root-only `sm_legendweapon` makes the same drop in front of a player for a
// test (no fight, kill or reward).

#include <titan/ground-weapon>

native bool TF2Econ_GetItemDefinitionString(int defindex, const char[] key, char[] buffer, int maxlen, const char[] defaultValue = "");

#define WEAPONDROP_TICK          0.1
#define WEAPONDROP_ANNOTATION_ID 86300
#define WEAPONDROP_LABEL_SECONDS 10.0
#define WEAPONDROP_MAX           4

enum struct LegendDrop
{
	/** Entity reference, 0 = a free place. */
	int prop;
	float expires;
	int angle;
	/** How much higher than a normal weapon it floats (#1422). */
	float lift;
	LegendWeaponItem item;
}

static LegendDrop s_Drops[WEAPONDROP_MAX];
static Handle s_hDropTick;

void WeaponDrop_MarkOptional()
{
	MarkNativeAsOptional("TF2Econ_GetItemDefinitionString");
}

void WeaponDrop_Start()
{
	// Pre: runs before Fight_OnPlayerDeath clears the legend's slot (g_iBoss[], g_Boss[]).
	HookEvent("player_death", WeaponDrop_OnPlayerDeath, EventHookMode_Pre);
	HookEvent("teamplay_round_win", WeaponDrop_OnRoundWin);
	HookEvent("teamplay_round_start", WeaponDrop_OnRoundEnd, EventHookMode_PostNoCopy);
	HookEventEx("mvm_wave_complete", WeaponDrop_OnWaveWon, EventHookMode_PostNoCopy);
	HookEventEx("mvm_wave_failed", WeaponDrop_OnRoundEnd, EventHookMode_PostNoCopy);
	RegAdminCmd("sm_legendweapon", WeaponDrop_Command, ADMFLAG_CHEATS,
		"sm_legendweapon <legend number 1-7> <player>: drop that awake legend's signature weapon in front of the player (a test; no fight, kill or reward)");
	WeaponHold_Start();
	WeaponLetGo_Start();
	WeaponNames_Start();
}

void WeaponDrop_Precache()
{
	WeaponHold_Precache();
}

/** Map end: the map change frees the entities and timers. */
void WeaponDrop_Reset()
{
	for (int i = 0; i < WEAPONDROP_MAX; i++)
	{
		s_Drops[i].prop = 0;
		s_Drops[i].item.defindex = 0;
	}
	s_hDropTick = null;
	WeaponHold_Reset();
}

/** Plugin end: the drops go, holders get their own weapons back. */
void WeaponDrop_Unload()
{
	WeaponDrop_ClearAll();
	WeaponHold_LoseAll();
}

/**
 * Root admins and the server console: drop an awake legend's signature weapon
 * 150 units in front of a player, the same drop as a legend death, without
 * the death (nothing reaches the fight, its health pool or rewards).
 */
public Action WeaponDrop_Command(int client, int args)
{
	if (args < 2)
	{
		ReplyToCommand(client, "Usage: sm_legendweapon <legend number 1-7> <player>");
		return Plugin_Handled;
	}
	int slot = GetCmdArgInt(1);
	char pattern[64];
	GetCmdArg(2, pattern, sizeof(pattern));
	int target = FindTarget(client, pattern, true, false);
	if (target == -1)
	{
		return Plugin_Handled;
	}
	if (!IsPlayerAlive(target))
	{
		ReplyToCommand(client, "That player is not alive.");
		return Plugin_Handled;
	}
	for (int i = 0; i < g_iLegendCount; i++)
	{
		if (g_Legends[i].slot != slot)
		{
			continue;
		}
		float eyes[3], ahead[3], origin[3];
		GetClientEyeAngles(target, eyes);
		eyes[0] = 0.0;
		GetAngleVectors(eyes, ahead, NULL_VECTOR, NULL_VECTOR);
		GetClientAbsOrigin(target, origin);
		ScaleVector(ahead, 150.0);
		AddVectors(origin, ahead, origin);
		if (!WeaponDrop_FromLegend(origin, g_Legends[i], 0, LEGENDS_MODEL_SCALE, false))
		{
			ReplyToCommand(client, "That legend has no weapon a player can hold (or tf_econ_data / tf2attributes is missing).");
			return Plugin_Handled;
		}
		LogAction(client, target, "\"%L\" dropped the signature weapon of legend %d in front of \"%L\"", client, slot, target);
		return Plugin_Handled;
	}
	ReplyToCommand(client, "No awake legend has number %d.", slot);
	return Plugin_Handled;
}

/* ------------------------------- the drop ------------------------------- */

public Action WeaponDrop_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int userId = event.GetInt("userid");
	int victim = GetClientOfUserId(userId);
	if (victim == 0)
	{
		return Plugin_Continue;
	}
	bool feign = (event.GetInt("death_flags") & 32) != 0;
	float origin[3];
	GetClientAbsOrigin(victim, origin);
	int slot = Legends_SlotOf(victim);
	if (slot != -1 && userId == g_iBossUserId[slot])
	{
		if (!feign)
		{
			WeaponHold_Remember(origin, 0); // the robot's own dropped weapon
			WeaponDrop_FromLegend(origin, g_Boss[slot], victim, GetEntPropFloat(victim, Prop_Send, "m_flModelScale"),
				Legends_DropsLoot(slot));
		}
		return Plugin_Continue;
	}
	WeaponHold_OnDeath(victim, origin, feign);
	return Plugin_Continue;
}

/**
 * Drop the legend's signature weapon at `origin`, with the stats it had on
 * `robot` (0 = a test, no legend held it); `size` the legend's model scale, `real` a fight with loot:
 * who takes the weapon keeps it in their titan inventory.
 */
static bool WeaponDrop_FromLegend(const float origin[3], const Legend legend, int robot, float size, bool real)
{
	if (!g_bEcon || !g_bAttrib)
	{
		return false;
	}
	int live = 0;
	if (robot != 0 && Legends_PowerFromKey(legend.power) == LegendPower_Larper)
	{
		live = Titan_GetWeaponIndex(GetPlayerWeaponSlot(robot, 0));
	}
	LegendWeaponItem item;
	item.defindex = WeaponDrop_Signature(legend, live);
	if (item.defindex <= 0 || !WeaponDrop_Model(item.defindex, item.model, sizeof(LegendWeaponItem::model)))
	{
		return false;
	}
	item.classType = legend.classType;
	item.power = Legends_PowerFromKey(legend.power);
	item.scale = Titan_GiantWeaponScale(size);
	item.keptBy = real ? 0 : TITAN_FOUND_NEVER_KEPT;
	WeaponHold_FillStats(robot, item);
	WeaponHold_Title(legend, item);
	item.tier = TitanFound_RollTier();
	item.rarity = TitanRarity_OfWeapon(item.tier, true, item.attrs, item.values, item.attrCount);
	if (robot != 0)
	{
		TitanFound_ReadRobot(robot, item.robot);
	}
	int i = WeaponDrop_Spawn(origin, item);
	if (i == -1)
	{
		return false;
	}
	char tier[8], rarity[16];
	TitanFound_TierName(s_Drops[i].item.tier, tier, sizeof(tier));
	TitanRarity_Name(s_Drops[i].item.rarity, rarity, sizeof(rarity));
	LogMessage("legend weapon dropped: item %d, %s, tier %s, rarity %s, robot health %d, size %.2f, %d attribute(s)", s_Drops[i].item.defindex,
		s_Drops[i].item.title, tier, rarity, s_Drops[i].item.robot.health, s_Drops[i].item.robot.scale, s_Drops[i].item.robot.attrCount);
	WeaponNames_Dropped(i, s_Drops[i].item, 0);
	return true;
}

/**
 * A player lets go of `item` (it moves out of their hands): it lies at `origin`
 * for anyone who can take it, for them too. False when there is no entity room:
 * they still have it.
 */
bool WeaponDrop_LetGo(int client, const float origin[3], LegendWeaponItem item)
{
	int i = WeaponDrop_Spawn(origin, item);
	if (i == -1)
	{
		return false;
	}
	LogMessage("legend weapon dropped by \"%L\": item %d, %s", client, s_Drops[i].item.defindex, s_Drops[i].item.title);
	WeaponNames_Dropped(i, s_Drops[i].item, client);
	return true;
}

/** Put the weapon at `origin`: it moves out of `item`. The drop's index, -1 for no entity room. */
static int WeaponDrop_Spawn(const float origin[3], LegendWeaponItem item)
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
	int i = WeaponDrop_FreePlace();
	WeaponDrop_Clear(i);
	PrecacheModel(item.model);
	char target[48];
	Format(target, sizeof(target), "titan_legend_weapon_%d", prop);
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

	LegendWeapon_Move(item, s_Drops[i].item);
	s_Drops[i].prop = EntIndexToEntRef(prop);
	s_Drops[i].expires = GetGameTime() + LEGEND_WEAPON_LIFETIME;
	s_Drops[i].angle = 0;
	s_Drops[i].lift = height - TITAN_WEAPON_DROP_HEIGHT;
	if (s_hDropTick == null)
	{
		s_hDropTick = CreateTimer(WEAPONDROP_TICK, Timer_WeaponDropTick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}

	char className[16], rarity[16], text[64];
	TitanRarity_Name(s_Drops[i].item.rarity, rarity, sizeof(rarity));
	LegendWeapon_ClassName(s_Drops[i].item.classType, className, sizeof(className));
	Format(text, sizeof(text), "%s Legend weapon (%s)", rarity, className);
	TitanGround_Open(i, prop, target, WEAPONDROP_ANNOTATION_ID + i, text, WEAPONDROP_LABEL_SECONDS, LEGEND_WEAPON_LIFETIME,
		s_Drops[i].item.title, s_Drops[i].item.rarity, s_Drops[i].item.scale);
	return i;
}

/** A free place for a drop, else the one that vanishes soonest. */
static int WeaponDrop_FreePlace()
{
	int oldest = 0;
	for (int i = 0; i < WEAPONDROP_MAX; i++)
	{
		if (s_Drops[i].prop == 0)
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

/** The player can take drop `i` when it is in reach. */
bool WeaponDrop_CanTake(int i, int client)
{
	return GetClientTeam(client) >= 2 && LegendWeapon_CanPick(view_as<int>(TF2_GetPlayerClass(client)),
		s_Drops[i].item.classType, IsPlayerAlive(client), IsFakeClient(client));
}

/** The drop the player's pickup key takes now, -1 for none in reach. */
int WeaponDrop_Best(int client)
{
	int best = -1;
	float most = 0.0;
	for (int i = 0; i < WEAPONDROP_MAX; i++)
	{
		int prop = s_Drops[i].prop != 0 && WeaponDrop_CanTake(i, client) ? EntRefToEntIndex(s_Drops[i].prop) : INVALID_ENT_REFERENCE;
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

/** Drop `i` leaves the ground: the weapon moves into `item`, `origin` is where it lay (WeaponDrop_PutBack). */
void WeaponDrop_TakeUp(int i, float origin[3], LegendWeaponItem item)
{
	GetEntPropVector(EntRefToEntIndex(s_Drops[i].prop), Prop_Send, "m_vecOrigin", origin);
	origin[2] -= s_Drops[i].lift + TITAN_WEAPON_DROP_HEIGHT;
	LegendWeapon_Move(s_Drops[i].item, item);
	WeaponDrop_Clear(i);
}

/** The weapon could not go to the player: it lies where it was again. */
void WeaponDrop_PutBack(const float origin[3], LegendWeaponItem item)
{
	WeaponDrop_Spawn(origin, item);
}

/** A weapon a player of the legend's class holds in a weapon slot. */
static bool WeaponDrop_Fits(int defindex, int classType)
{
	if (defindex <= 0)
	{
		return false;
	}
	TFClassType cls = view_as<TFClassType>(classType);
	char classname[64];
	return TF2Econ_GetItemClassName(defindex, classname, sizeof(classname))
		&& TF2Econ_TranslateWeaponEntForClass(classname, sizeof(classname), cls)
		&& LegendWeapon_IsHoldable(classname)
		&& Legends_WeaponSlot(classType, TF2Econ_GetItemLoadoutSlot(defindex, cls)) != -1;
}

/** `live` when it fits the class, else the first weapon of the legend's loadout a player holds; 0 for none. */
static int WeaponDrop_Signature(const Legend legend, int live)
{
	if (WeaponDrop_Fits(live, legend.classType))
	{
		return live;
	}
	for (int i = 0; i < legend.weaponCount; i++)
	{
		if (WeaponDrop_Fits(legend.weapons[i], legend.classType))
		{
			return legend.weapons[i];
		}
	}
	return 0;
}

/** The weapon's model on the ground (its world model, else the one it is held with). */
static bool WeaponDrop_Model(int defindex, char[] model, int maxlen)
{
	if (GetFeatureStatus(FeatureType_Native, "TF2Econ_GetItemDefinitionString") != FeatureStatus_Available)
	{
		return false;
	}
	if (TF2Econ_GetItemDefinitionString(defindex, "model_world", model, maxlen) && StrContains(model, ".mdl") != -1)
	{
		return true;
	}
	return TF2Econ_GetItemDefinitionString(defindex, "model_player", model, maxlen) && StrContains(model, ".mdl") != -1;
}

/** Drop `i` goes (taken, vanished, replaced). */
static void WeaponDrop_Clear(int i)
{
	if (s_Drops[i].prop == 0)
	{
		return;
	}
	TitanGround_Close(i);
	int prop = EntRefToEntIndex(s_Drops[i].prop);
	if (prop != INVALID_ENT_REFERENCE)
	{
		RemoveEntity(prop);
	}
	s_Drops[i].prop = 0;
	s_Drops[i].item.defindex = 0;
}

/** Every drop goes (round over, plugin end). */
static void WeaponDrop_ClearAll()
{
	for (int i = 0; i < WEAPONDROP_MAX; i++)
	{
		WeaponDrop_Clear(i);
	}
}

/** The drops turn and vanish when their time is up. Who can take one sees its glow and marker, in reach also the key. */
public Action Timer_WeaponDropTick(Handle timer)
{
	bool any = false;
	int best[MAXPLAYERS + 1];
	for (int client = 1; client <= MaxClients; client++)
	{
		best[client] = TitanFound_CanPress(client) ? WeaponDrop_Best(client) : -1;
	}
	for (int i = 0; i < WEAPONDROP_MAX; i++)
	{
		if (s_Drops[i].prop == 0)
		{
			continue;
		}
		int prop = EntRefToEntIndex(s_Drops[i].prop);
		if (prop == INVALID_ENT_REFERENCE || GetGameTime() >= s_Drops[i].expires)
		{
			WeaponNames_Vanished(i, s_Drops[i].item);
			WeaponDrop_Clear(i);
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
			TitanGround_See(i, client, IsClientInGame(client) && WeaponDrop_CanTake(i, client));
			TitanGround_Near(i, client, best[client] == i);
		}
	}
	if (!any)
	{
		s_hDropTick = null;
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

/** Holders lose theirs a frame later: the shot that ends a wave is still being fired (WeaponLetGo_DropFrame). */
public void WeaponDrop_OnRoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	WeaponDrop_ClearAll();
	RequestFrame(WeaponDrop_LoseFrame);
}

/** The robot that ended the wave can be the legend: its weapon stays for its normal time. */
public void WeaponDrop_OnWaveWon(Event event, const char[] name, bool dontBroadcast)
{
	RequestFrame(WeaponDrop_LoseFrame);
}

public void WeaponDrop_OnRoundWin(Event event, const char[] name, bool dontBroadcast)
{
	if (GameRules_GetProp("m_bPlayingMannVsMachine") != 0 && event.GetInt("team") == view_as<int>(TFTeam_Red))
	{
		WeaponDrop_OnWaveWon(event, name, dontBroadcast); // a won mission
		return;
	}
	WeaponDrop_OnRoundEnd(event, name, dontBroadcast);
}

public void WeaponDrop_LoseFrame(any data)
{
	WeaponHold_LoseAll();
}
