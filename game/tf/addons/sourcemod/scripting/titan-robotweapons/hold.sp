// titan-robotweapons: the robot weapon in a player's hands (#894; the drop
// is drop.sp, the key pickup.sp). Picking one up puts it in place of the
// player's own weapon of that slot (boots, shield or backpack included, no other
// slot, #1348), made active, with the robot's stats. It wears with use (wear.sp).
// At zero it breaks: chat and a hint say so and the player gets their own weapon
// back (health kept). Until then it is theirs for the map: a death or a
// resupply gives it back (same class), a class change keeps it for when they
// return. One robot weapon per player at a time.
// TF2's own dropped copy of it (a death, a swap for a weapon on the ground)
// is removed, so there is only ever one. A swap puts the robot weapon itself on
// the ground, and so does letting go of it (letgo.sp, #1468).
// A giant's weapon keeps its giant size while it is out: the hands grow with
// it and go back to the player's own size after (titan/giant-hands, #1422). It
// keeps its giant sounds too, if TF2 has any (titan/giant-sounds, #1520).

#include <titan/giant-hands>
#include <titan/giant-sounds>

#define ROBOTHOLD_COPY_RANGE      250.0
#define ROBOTHOLD_COPY_SECONDS    1.5
#define ROBOTHOLD_SOUND_TAKE      "mvm/mvm_bought_upgrade.wav"
#define ROBOTHOLD_SOUND_BREAK     "weapons/sentry_damage1.wav"

/* The robot weapon each player has (maxDurability 0 = none; Hold_Has). */
RobotWeaponItem g_Held[MAXPLAYERS + 1];
static int s_iHeldUserId[MAXPLAYERS + 1];
/* The weapon entity (reference) the holder has now. */
int g_iHeldWeapon[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
/* Where a holder died, so TF2's dropped copy of the weapon goes. */
static float s_fDeathPos[MAXPLAYERS + 1][3];
static float s_fDeathAt[MAXPLAYERS + 1];

void Hold_Start()
{
	HookEvent("post_inventory_application", Hold_OnInventory);
	HookEvent("player_hurt", Hold_OnPlayerHurt);
	HookEvent("player_death", Hold_OnPlayerDeath);
	HookEvent("teamplay_round_start", Hold_OnRoundStart, EventHookMode_PostNoCopy);
	Hold_WearStart();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Hold_OnPutInServer(client);
		}
	}
}

void Hold_OnPutInServer(int client)
{
	if (!IsFakeClient(client))
	{
		SDKHook(client, SDKHook_WeaponSwitchPost, Hold_OnWeaponSwitch);
	}
}

/** Another weapon in the hands: the panel line goes or comes back. */
public void Hold_OnWeaponSwitch(int client, int weapon)
{
	if (Hold_Has(client))
	{
		Hold_Panel(client);
	}
}

void Hold_Precache()
{
	PrecacheSound(ROBOTHOLD_SOUND_TAKE);
	PrecacheSound(ROBOTHOLD_SOUND_BREAK);
	TitanGiantSounds_Precache();
}

/** Map end: robot weapons last one map. */
void Hold_Reset()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		Hold_Forget(client);
	}
}

void Hold_Forget(int client)
{
	TitanHands_Forget(client);
	TitanGiantSounds_Forget(client);
	Hold_ClearPanel(client);
	g_Held[client].maxDurability = 0;
	s_iHeldUserId[client] = 0;
	g_iHeldWeapon[client] = INVALID_ENT_REFERENCE;
	s_fDeathAt[client] = 0.0;
}

/** The player holds a robot weapon (checked by user id, so a reused slot is not a holder). */
bool Hold_Has(int client)
{
	return client > 0 && client <= MaxClients && g_Held[client].maxDurability > 0 && IsClientInGame(client)
		&& s_iHeldUserId[client] == GetClientUserId(client);
}

/** The holder's robot weapon entity while they hold it out, else -1. */
int Hold_ActiveWeapon(int client)
{
	int weapon = EntRefToEntIndex(g_iHeldWeapon[client]);
	if (weapon == INVALID_ENT_REFERENCE || !IsPlayerAlive(client)
		|| GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") != weapon)
	{
		return -1;
	}
	return weapon;
}

/** The player's robot weapon wore out this very moment and breaks in the next frame. */
bool Hold_IsBreaking(int client)
{
	return Hold_Has(client) && g_Held[client].durability <= 0;
}

/**
 * The player, who holds no robot weapon now, takes this one: it moves out of
 * `item`. False when it could not be made (entity limit): it stays in `item`.
 */
bool Hold_Take(int client, RobotWeaponItem item)
{
	g_Held[client].maxDurability = 0; // at most one of who had this slot before
	RobotWeapon_Move(item, g_Held[client]);
	TitanAmmo ammo;
	TitanAmmo_Save(client, ammo);
	int weapon = Hold_Give(client);
	if (weapon == -1)
	{
		RobotWeapon_Move(g_Held[client], item);
		return false;
	}
	s_iHeldUserId[client] = GetClientUserId(client);
	g_iHeldWeapon[client] = EntIndexToEntRef(weapon);
	Hold_StartWear(client);
	if (g_Held[client].used)
	{
		// No free rounds by dropping a weapon and taking it again.
		ammo.clip[g_Held[client].slot] = g_Held[client].clip;
		TitanAmmo_Limit(client, ammo);
		g_Held[client].used = false;
	}
	Titan_SwitchToSlot(client, g_Held[client].slot);
	TitanHands_Carry(client, weapon, g_Held[client].scale, true);
	TitanGiantSounds_Carry(client, weapon, g_Held[client].defindex, g_Held[client].scale, true);

	EmitSoundToAll(ROBOTHOLD_SOUND_TAKE, client);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name), "\x05");
	Titan_PrintNamed(0, "\x01%s\x01 picked up \x05%s\x01!", name, g_Held[client].title);
	PrintHintText(client, "%s: yours for this map until it wears out.\nShots, hits and time held wear it down.", g_Held[client].title);
	TitanLetGo_Hint(client);
	LogMessage("robot weapon taken by \"%L\": %s, durability %d/%d", client, g_Held[client].title,
		g_Held[client].durability, g_Held[client].maxDurability);
	Pickup_Keep(client, g_Held[client], true);
	Hold_Panel(client);
	return true;
}

/** The held weapon with its stats in the player's slot; -1 if it could not be made. */
static int Hold_Give(int client)
{
	if (!g_bAttrib || !Titan_CanSpawnEntity() || !IsPlayerAlive(client))
	{
		return -1;
	}
	int item = CreateEntityByName(g_Held[client].classname);
	if (item <= MaxClients || !IsValidEntity(item))
	{
		return -1;
	}
	char netClass[64];
	GetEntityNetClass(item, netClass, sizeof(netClass));
	SetEntData(item, FindSendPropInfo(netClass, "m_iItemDefinitionIndex"), g_Held[client].defindex);
	SetEntData(item, FindSendPropInfo(netClass, "m_bInitialized"), 1);
	SetEntData(item, FindSendPropInfo(netClass, "m_iEntityLevel"), 100);
	SetEntData(item, FindSendPropInfo(netClass, "m_iEntityQuality"), 6);
	SetEntProp(item, Prop_Send, "m_bValidatedAttachedEntity", 1);
	DispatchSpawn(item);
	for (int i = 0; i < g_Held[client].attrCount; i++)
	{
		TF2Attrib_SetByDefIndex(item, g_Held[client].attrs[i], g_Held[client].values[i]);
	}
	TitanFound_ClearSlot(client, g_Held[client].slot);
	EquipPlayerWeapon(client, item);
	if (HasEntProp(item, Prop_Send, "m_iPrimaryAmmoType"))
	{
		int type = GetEntProp(item, Prop_Send, "m_iPrimaryAmmoType");
		if (type >= 0)
		{
			GivePlayerAmmo(client, 999, type, true);
		}
	}
	return item;
}

/** Durability gone: the weapon breaks and the player gets their own back, health kept. */
void Hold_Break(int client)
{
	RobotWeaponItem broken;
	Hold_TakeAway(client, broken, true);
	EmitSoundToAll(ROBOTHOLD_SOUND_BREAK, client);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name), "\x05");
	Titan_PrintNamed(0, "\x01%s\x01's \x05%s\x01 wore out and broke.", name, broken.title);
	PrintHintText(client, "%s broke. Pick up another from a robot!", broken.title);
}

/**
 * The holder's weapon goes into `item`, not onto the ground, and they get their
 * own back (their ammo filled up with `refill`).
 */
void Hold_TakeAway(int client, RobotWeaponItem item, bool refill)
{
	int weapon = EntRefToEntIndex(g_iHeldWeapon[client]);
	item.maxDurability = 0;
	RobotWeapon_Move(g_Held[client], item);
	Hold_Forget(client);
	Hold_Restore(client, weapon, refill);
}

/** Give a living player their own loadout back in place of `weapon`, keeping their health (and their ammo, without `refill`). */
static void Hold_Restore(int client, int weapon, bool refill)
{
	if (IsClientInGame(client) && IsPlayerAlive(client) && weapon != INVALID_ENT_REFERENCE
		&& GetEntPropEnt(weapon, Prop_Send, "m_hOwnerEntity") == client)
	{
		TitanLetGo_Restore(client, weapon, refill);
	}
}

/** The player has their robot weapon in their hands and it is not about to break: they can let go of it. */
bool Hold_IsOut(int client)
{
	return Hold_Has(client) && g_Held[client].durability > 0 && Hold_ActiveWeapon(client) != -1;
}

/**
 * The player lets go of the robot weapon in their hands (Hold_IsOut): it lies on
 * the floor under them as it is, and they get their own back. `title` is the
 * weapon's. False when there is no entity room: they keep it.
 */
bool Hold_LetGo(int client, char[] title, int maxlen)
{
	int weapon = Hold_ActiveWeapon(client);
	strcopy(title, maxlen, g_Held[client].title);
	if (!Hold_ToGround(client))
	{
		return false;
	}
	Hold_Restore(client, weapon, false);
	return true;
}

/**
 * The player's robot weapon, in their hands or not (kept for another class
 * too), goes to the floor under them and they have their own again. True when
 * they hold none now, false when there is no entity room: they keep it.
 */
bool Hold_DropHeld(int client)
{
	if (!Hold_Has(client))
	{
		return true;
	}
	int weapon = EntRefToEntIndex(g_iHeldWeapon[client]);
	if (!Hold_ToGround(client))
	{
		return false;
	}
	Hold_Restore(client, weapon, false);
	return true;
}

/** The player's robot weapon is one for the class they play now. */
bool Hold_FitsClass(int client)
{
	return Hold_Has(client) && view_as<int>(TF2_GetPlayerClass(client)) == g_Held[client].classType;
}

/** The robot weapon goes from the player to the floor under them, with the rounds left in it. */
static bool Hold_ToGround(int client)
{
	int weapon = EntRefToEntIndex(g_iHeldWeapon[client]);
	g_Held[client].used = weapon != INVALID_ENT_REFERENCE;
	g_Held[client].clip = TitanAmmo_Clip(weapon);
	float origin[3];
	TitanLetGo_Floor(client, origin);
	if (!Drop_LetGo(client, origin, g_Held[client]))
	{
		return false;
	}
	Hold_Forget(client);
	return true;
}

/** Plugin end: every holder gets their own weapons back. */
void Hold_LoseAll()
{
	RobotWeaponItem gone;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Hold_Has(client))
		{
			Hold_TakeAway(client, gone, true);
		}
	}
}

/* ----------------------- respawns, deaths, copies ----------------------- */

/** A resupply or respawn gives the player their own loadout: the robot weapon comes back (same class only). */
public void Hold_OnInventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Hold_Has(client))
	{
		return;
	}
	g_iHeldWeapon[client] = INVALID_ENT_REFERENCE;
	TitanHands_Forget(client);
	TitanGiantSounds_Forget(client);
	Hold_Panel(client);
	if (view_as<int>(TF2_GetPlayerClass(client)) == g_Held[client].classType)
	{
		CreateTimer(0.2, Timer_RobotHoldRegive, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_RobotHoldRegive(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (!Hold_Has(client) || !IsPlayerAlive(client) || view_as<int>(TF2_GetPlayerClass(client)) != g_Held[client].classType)
	{
		return Plugin_Stop;
	}
	int own = GetPlayerWeaponSlot(client, g_Held[client].slot);
	bool out = own != -1 && GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") == own;
	int weapon = Hold_Give(client);
	if (weapon != -1)
	{
		g_iHeldWeapon[client] = EntIndexToEntRef(weapon);
		if (out)
		{
			Titan_SwitchToSlot(client, g_Held[client].slot);
		}
		TitanHands_Carry(client, weapon, g_Held[client].scale, false);
		TitanGiantSounds_Carry(client, weapon, g_Held[client].defindex, g_Held[client].scale, false);
		Pickup_Keep(client, g_Held[client], false);
		Hold_Panel(client);
	}
	return Plugin_Stop;
}

public void Hold_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (Hold_Has(victim))
	{
		TitanHands_Rest(victim);
		GetClientAbsOrigin(victim, s_fDeathPos[victim]);
		s_fDeathAt[victim] = GetGameTime();
	}
}

/** A new round: the hands start at the player's own size; they grow again while the weapon is out. */
public void Hold_OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		TitanHands_Rest(client);
	}
}

void Hold_OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "tf_dropped_weapon"))
	{
		SDKHook(entity, SDKHook_SpawnPost, Hold_OnDroppedSpawn);
	}
}

public void Hold_OnDroppedSpawn(int entity)
{
	RequestFrame(Hold_CheckDropped, EntIndexToEntRef(entity));
}

/**
 * TF2's dropped copy of a robot weapon (its holder died or swapped it away near
 * here) goes. After a swap the robot weapon itself lies there instead.
 */
public void Hold_CheckDropped(any ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity == INVALID_ENT_REFERENCE || !HasEntProp(entity, Prop_Send, "m_iItemDefinitionIndex"))
	{
		return;
	}
	int defindex = GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex");
	float pos[3], at[3];
	GetEntPropVector(entity, Prop_Send, "m_vecOrigin", pos);
	float now = GetGameTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Hold_Has(client) || g_Held[client].defindex != defindex)
		{
			continue;
		}
		bool died = s_fDeathAt[client] > 0.0 && now - s_fDeathAt[client] <= ROBOTHOLD_COPY_SECONDS
			&& GetVectorDistance(pos, s_fDeathPos[client]) <= ROBOTHOLD_COPY_RANGE;
		int weapon = EntRefToEntIndex(g_iHeldWeapon[client]);
		bool swapped = IsPlayerAlive(client) && (weapon == INVALID_ENT_REFERENCE || GetEntPropEnt(weapon, Prop_Send, "m_hOwnerEntity") != client);
		GetClientAbsOrigin(client, at);
		if (died || (swapped && GetVectorDistance(pos, at) <= ROBOTHOLD_COPY_RANGE))
		{
			RemoveEntity(entity);
			if (!died && g_iHeldWeapon[client] != INVALID_ENT_REFERENCE && g_Held[client].durability > 0)
			{
				Hold_ToGround(client);
			}
			return;
		}
	}
}
