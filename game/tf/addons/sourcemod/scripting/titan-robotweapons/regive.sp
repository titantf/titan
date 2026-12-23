// titan-robotweapons: a spawn or a resupply gives the player their own TF2
// loadout, so their custom weapons come back just after it: the robot weapon
// they hold (hold.sp, same class only), then their Titan loadout (loadout.sp,
// #1349). One timer per player, before titan-legends' own (0.2 s), so a Legend's
// weapon in the hands wins its slot. Getting your own weapon back for one you
// let go of (#1468) fills no ammo, and neither does what follows here.

#define ROBOTWEAPON_REGIVE_DELAY 0.15

static Handle s_hRegive[MAXPLAYERS + 1];
/* The loadout TF2 gives the player right now must not fill their ammo. */
static bool s_bNoRefill[MAXPLAYERS + 1];
/* The same for the timer that waits. */
static bool s_bLimit[MAXPLAYERS + 1];

void Regive_Start()
{
	HookEvent("post_inventory_application", Regive_OnInventory);
}

/** Map end: SourceMod ends the timers itself. */
void Regive_Reset()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		s_hRegive[client] = null;
	}
}

void Regive_Forget(int client)
{
	delete s_hRegive[client];
	s_bNoRefill[client] = false;
}

/** Around TitanLetGo_Restore: does it fill the player's ammo? */
void Regive_SetNoRefill(int client, bool on)
{
	s_bNoRefill[client] = on;
}

/** The player's custom weapons are about to be replaced. */
bool Regive_IsPending(int client)
{
	return s_hRegive[client] != null;
}

public void Regive_OnInventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (RobotWeapons_IsHuman(client))
	{
		Regive_Schedule(client, true, s_bNoRefill[client]);
	}
}

/** Give the player their custom weapons again, new ones (their upgrades were refunded). No free ammo. */
void Regive_Again(int client)
{
	if (Hold_Has(client) || Loadout_HasGiven(client))
	{
		Regive_Schedule(client, false, true);
	}
}

/** `own`: TF2 gave the player their own loadout just now. `limit`: no free ammo. */
static void Regive_Schedule(int client, bool own, bool limit)
{
	bool old = Loadout_OnInventory(client, own);
	Carry_Forget(client);
	g_iHeldWeapon[client] = INVALID_ENT_REFERENCE;
	Hold_Panel(client);
	delete s_hRegive[client];
	if (old || Hold_FitsClass(client) || Loadout_HasPicks(client))
	{
		s_bLimit[client] = limit;
		s_hRegive[client] = CreateTimer(ROBOTWEAPON_REGIVE_DELAY, Timer_Regive, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_Regive(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0)
	{
		return Plugin_Stop; // Regive_Forget ended this one
	}
	s_hRegive[client] = null;
	if (!RobotWeapons_IsHuman(client) || !IsPlayerAlive(client))
	{
		return Plugin_Stop;
	}
	bool limit = s_bLimit[client];
	if (Loadout_DropOld(client, !limit))
	{
		return Plugin_Stop; // TF2 gave the loadout again, so this timer runs again too
	}
	TitanAmmo ammo;
	TitanAmmo_Save(client, ammo);
	int out = -1;
	int active = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		if (active != -1 && GetPlayerWeaponSlot(client, slot) == active)
		{
			out = slot;
		}
	}
	bool given = Hold_Regive(client);
	given = Loadout_Give(client) || given;
	if (!given)
	{
		return Plugin_Stop;
	}
	if (limit)
	{
		TitanAmmo_Limit(client, ammo);
	}
	if (out != -1 && GetPlayerWeaponSlot(client, out) != active)
	{
		Titan_SwitchToSlot(client, out);
	}
	Carry_Update(client, false);
	Hold_Panel(client);
	return Plugin_Stop;
}
