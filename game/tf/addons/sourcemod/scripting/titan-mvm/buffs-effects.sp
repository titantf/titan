// titan-mvm: what the buffs of !buffs do (#2006, buffs.sp).
//
//   damage, resistance   a damage hook on players and tanks, only there while somebody has one
//   reload, move speed   TF2 attributes on the player (tf2attributes). TF2 takes them off at a refund and a class
//                        change, so they are looked at once a second and at every new set of weapons
//   health               once a second, up to the max health
//   for the team         the conditions of TF2's own canteens, so a canteen and a buff never add up (buffs-keep.sp)
//   buildings            health, a sentry's shells and rockets (as many as its upgrades hold), a dispenser's metal
//
// A power-up of the same kind (Strength, Resistance, Regeneration, Haste, Agility) counts instead of the buff.

#define BUFFS_RELOAD_ATTRIBUTE "faster reload rate"             // the station sells it for weapons, never on the player
#define BUFFS_SPEED_ATTRIBUTE "SET BONUS: move speed set bonus"
#define BUFFS_DISPENSER_METAL 400

static bool s_bBuffsDamage;                       // players and tanks have the damage hook
static bool s_bBuffAttribute[MAXPLAYERS + 1];     // this file set attributes on the player

void BuffsEffects_Init()
{
	HookEvent("post_inventory_application", Buffs_OnInventory);
	HookEvent("player_spawn", Buffs_OnSpawn);
}

/** False when this server lacks what the item needs. */
bool BuffsEffects_Can(int item)
{
	return (item != BUFFS_RELOAD && item != BUFFS_SPEED)
		|| GetFeatureStatus(FeatureType_Native, "TF2Attrib_SetByName") == FeatureStatus_Available;
}

/** Buying it now would do something, else `why` says what is missing. */
bool BuffsEffects_Useful(int client, int item, char[] why, int maxlen)
{
	if (item == BUFFS_TEAM_RESPAWN)
	{
		if (Mods_Has(MODS_HARDCORE) || Mods_Has(MODS_NO_RESPAWNS))
		{
			strcopy(why, maxlen, "This run is played without respawns.");
		}
		else if (BuffsEffects_Respawn(false) == 0)
		{
			strcopy(why, maxlen, "Nobody is waiting to respawn.");
		}
	}
	else if (item == BUFFS_REPAIR)
	{
		if (TF2_GetPlayerClass(client) != TFClass_Engineer)
		{
			strcopy(why, maxlen, "Only an Engineer has buildings to repair.");
		}
		else if (BuffsEffects_Buildings(client, false) == 0)
		{
			strcopy(why, maxlen, "None of your standing buildings needs a repair or a refill.");
		}
	}
	else if (Buffs_IsTeam(item))
	{
		if (!BuffsEffects_AnyoneUp())
		{
			strcopy(why, maxlen, "Nobody on the team is alive, so it would help no one.");
		}
	}
	else if (!IsPlayerAlive(client) && GetEntProp(client, Prop_Send, "m_iDesiredPlayerClass") != view_as<int>(TF2_GetPlayerClass(client)))
	{
		// They come back as another class, and that ends the buffs of this one.
		strcopy(why, maxlen, "You are changing class. Buy this when you are back.");
	}
	return why[0] == '\0';
}

/** The player's levels changed, or they got new weapons. */
void BuffsEffects_Apply(int client)
{
	BuffsEffects_CheckHooks();
	BuffsEffects_SetAttributes(client, true);
}

/** Once a second for a living player with a buff. */
void BuffsEffects_Tick(int client)
{
	BuffsEffects_SetAttributes(client, false);
	int regen = Buffs_Level(client, BUFFS_REGEN);
	if (regen > 0 && !TF2_IsPlayerInCondition(client, TFCond_RuneRegen))
	{
		Extras_HealPercent(client, Buffs_Regen(regen));
	}
}

// ---- attributes ----

static void BuffsEffects_SetAttributes(int client, bool changed)
{
	int reload = Buffs_Level(client, BUFFS_RELOAD);
	int speed = Buffs_Level(client, BUFFS_SPEED);
	bool wanted = reload + speed > 0;
	if ((!wanted && !s_bBuffAttribute[client]) || !BuffsEffects_Can(BUFFS_SPEED))
	{
		return;
	}
	s_bBuffAttribute[client] = wanted;
	bool haste = TF2_IsPlayerInCondition(client, TFCond_RuneHaste);
	if (haste)
	{
		reload = 0;
	}
	if (haste || TF2_IsPlayerInCondition(client, TFCond_RuneAgility))
	{
		speed = 0;
	}
	bool set = BuffsEffects_SetAttribute(client, BUFFS_RELOAD_ATTRIBUTE, reload > 0, Buffs_ReloadTime(reload), changed);
	set = BuffsEffects_SetAttribute(client, BUFFS_SPEED_ATTRIBUTE, speed > 0, Buffs_MoveSpeed(speed), changed) || set;
	if (!set)
	{
		return;
	}
	TF2Attrib_ClearCache(client);
	// a weapon that was fired before remembers its own reload time until it is cleared too
	for (int i = 0; i < GetEntPropArraySize(client, Prop_Send, "m_hMyWeapons"); i++)
	{
		int weapon = GetEntPropEnt(client, Prop_Send, "m_hMyWeapons", i);
		if (weapon != -1)
		{
			TF2Attrib_ClearCache(weapon);
		}
	}
	if (IsPlayerAlive(client))
	{
		TF2_AddCondition(client, TFCond_SpeedBuffAlly, 0.01); // TF2 works out the move speed again
	}
}

/** Sets or takes off one attribute when it is not as wanted, or always with `force`. True: it did. */
static bool BuffsEffects_SetAttribute(int client, char[] name, bool wanted, float value, bool force)
{
	bool there = TF2Attrib_GetByName(client, name) != Address_Null;
	if (wanted && (force || !there))
	{
		TF2Attrib_SetByName(client, name, value);
		return true;
	}
	if (!wanted && there)
	{
		TF2Attrib_RemoveByName(client, name);
		return true;
	}
	return false;
}

public void Buffs_OnInventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Buffs_IsBuyer(client) && Buffs_On())
	{
		// After the other plugins and TF2's upgrades had their turn.
		CreateTimer(0.1, Timer_BuffsInventory, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_BuffsInventory(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (Buffs_IsBuyer(client) && IsPlayerAlive(client))
	{
		Buffs_Refresh(client);
	}
	return Plugin_Stop;
}

// ---- damage ----

/** The hook is there only while a player has more damage or resistance. */
void BuffsEffects_CheckHooks()
{
	bool wanted = false;
	for (int client = 1; client <= MaxClients && !wanted; client++)
	{
		wanted = Buffs_Level(client, BUFFS_DAMAGE) + Buffs_Level(client, BUFFS_RESIST) > 0;
	}
	if (wanted == s_bBuffsDamage)
	{
		return;
	}
	s_bBuffsDamage = wanted;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			BuffsEffects_HookDamage(client, wanted);
		}
	}
	int tank = -1;
	while ((tank = FindEntityByClassname(tank, "tank_boss")) != -1)
	{
		BuffsEffects_HookDamage(tank, wanted);
	}
}

static void BuffsEffects_HookDamage(int entity, bool hook)
{
	SDKUnhook(entity, SDKHook_OnTakeDamage, Buffs_OnTakeDamage);
	if (hook)
	{
		SDKHook(entity, SDKHook_OnTakeDamage, Buffs_OnTakeDamage);
	}
}

void Buffs_OnEntityCreated(int entity, const char[] classname)
{
	if (s_bBuffsDamage && entity > MaxClients && StrEqual(classname, "tank_boss", false))
	{
		BuffsEffects_HookDamage(entity, true);
	}
}

public void Buffs_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client != 0 && s_bBuffsDamage)
	{
		BuffsEffects_HookDamage(client, true);
	}
}

/** Players and tanks (tank_boss). A sentry's damage counts for its Engineer. */
public Action Buffs_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (attacker < 1 || attacker > MaxClients || attacker == victim || !IsClientInGame(attacker))
	{
		return Plugin_Continue;
	}
	float scale = 1.0;
	if (victim > MaxClients || Novus_IsRobot(victim))
	{
		if (Buffs_IsBuyer(attacker) && Buffs_Level(attacker, BUFFS_DAMAGE) > 0 && !TF2_IsPlayerInCondition(attacker, TFCond_RuneStrength))
		{
			scale = Buffs_DamageOut(Buffs_Level(attacker, BUFFS_DAMAGE));
		}
	}
	else if (Buffs_IsBuyer(victim) && Buffs_Level(victim, BUFFS_RESIST) > 0 && !TF2_IsPlayerInCondition(victim, TFCond_RuneResist))
	{
		scale = Buffs_DamageIn(Buffs_Level(victim, BUFFS_RESIST));
	}
	if (scale == 1.0)
	{
		return Plugin_Continue;
	}
	damage *= scale;
	return Plugin_Changed;
}

// ---- the team ----

/** `client` bought it: everybody on the players' side gets it. */
void BuffsEffects_Team(int client, int item)
{
	if (item == BUFFS_TEAM_RESPAWN)
	{
		BuffsEffects_Respawn(true);
		return;
	}
	for (int player = 1; player <= MaxClients; player++)
	{
		if (!IsClientInGame(player) || !IsPlayerAlive(player) || GetClientTeam(player) != Mvm_HumanTeam())
		{
			continue;
		}
		switch (item)
		{
			case BUFFS_TEAM_SPEED:
				TF2_AddCondition(player, TFCond_SpeedBuffAlly, Buffs_Seconds(item), client);
			case BUFFS_TEAM_CRITS:
				BuffsKeep_Give(player, TFCond_CritCanteen, Buffs_Seconds(item), client);
			case BUFFS_TEAM_UBER:
				BuffsKeep_Give(player, TFCond_UberchargedCanteen, Buffs_Seconds(item), client);
			case BUFFS_TEAM_HEAL:
				BuffsEffects_Refill(player);
		}
	}
}

static void BuffsEffects_Refill(int client)
{
	int most = Extras_MaxHealth(client);
	if (GetClientHealth(client) < most)
	{
		SetEntityHealth(client, most);
	}
	for (int type = 1; type <= 3; type++) // primary, secondary, metal: TF2 stops at what they can carry
	{
		GivePlayerAmmo(client, 9999, type, true);
	}
}

static bool BuffsEffects_AnyoneUp()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && GetClientTeam(client) == Mvm_HumanTeam())
		{
			return true;
		}
	}
	return false;
}

/** Who waits to respawn on the players' side, not those lying at a grave a teammate can revive. */
static int BuffsEffects_Respawn(bool now)
{
	bool revives = GetFeatureStatus(FeatureType_Native, "TitanRevives_IsHeld") == FeatureStatus_Available;
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || IsPlayerAlive(client) || GetClientTeam(client) != Mvm_HumanTeam()
			|| TF2_GetPlayerClass(client) == TFClass_Unknown || (revives && TitanRevives_IsHeld(client)))
		{
			continue;
		}
		count++;
		if (now)
		{
			TF2_RespawnPlayer(client);
		}
	}
	return count;
}

// ---- buildings ----

void BuffsEffects_Repair(int client)
{
	BuffsEffects_Buildings(client, true);
}

/** The player's standing buildings that need something: not carried, being built or sapped. */
static int BuffsEffects_Buildings(int client, bool fix)
{
	static const char classes[][] = { "obj_sentrygun", "obj_dispenser", "obj_teleporter" };
	int count = 0;
	for (int i = 0; i < sizeof(classes); i++)
	{
		int building = -1;
		while ((building = FindEntityByClassname(building, classes[i])) != -1)
		{
			if (GetEntPropEnt(building, Prop_Send, "m_hBuilder") == client && SentryRefill_Works(building)
				&& BuffsEffects_Building(building, i, fix))
			{
				count++;
			}
		}
	}
	return count;
}

static bool BuffsEffects_Building(int building, int kind, bool fix)
{
	bool needs = false;
	int missing = GetEntProp(building, Prop_Send, "m_iMaxHealth") - GetEntProp(building, Prop_Send, "m_iHealth");
	if (missing > 0)
	{
		needs = true;
		if (fix)
		{
			SetVariantInt(missing);
			AcceptEntityInput(building, "AddHealth");
		}
	}
	if (kind == 0)
	{
		int level = GetEntProp(building, Prop_Send, "m_iUpgradeLevel");
		int maxShells, maxRockets;
		SentryRefill_Room(building, level, maxShells, maxRockets);
		needs = BuffsEffects_Fill(building, "m_iAmmoShells", maxShells, fix) || needs;
		if (Refill_Rockets(level) > 0)
		{
			needs = BuffsEffects_Fill(building, "m_iAmmoRockets", maxRockets, fix) || needs;
		}
	}
	else if (kind == 1)
	{
		needs = BuffsEffects_Fill(building, "m_iAmmoMetal", BUFFS_DISPENSER_METAL, fix) || needs;
	}
	return needs;
}

static bool BuffsEffects_Fill(int building, const char[] prop, int most, bool fix)
{
	if (GetEntProp(building, Prop_Send, prop) >= most)
	{
		return false;
	}
	if (fix)
	{
		SetEntProp(building, Prop_Send, prop, most);
	}
	return true;
}
