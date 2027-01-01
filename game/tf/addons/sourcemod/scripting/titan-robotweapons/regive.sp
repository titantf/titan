// titan-robotweapons: a spawn or a resupply gives the player their own TF2
// loadout, so their custom weapons come back just after it: the robot weapons
// they hold (hold.sp, same class only), then their Titan loadout (loadout.sp,
// #1349). One timer per player, before titan-legends' own (0.2 s), so a Legend's
// weapon wins its slot. Getting your own weapon back for one you let go of
// (#1468) fills no ammo: the weapons that follow here have the rounds they had
// before (TitanAmmo_Given, #1682).

#define ROBOTWEAPON_REGIVE_DELAY 0.15

static Handle s_hRegive[MAXPLAYERS + 1];
/* The timer that waits must not fill the player's ammo. */
static bool s_bLimit[MAXPLAYERS + 1];
/* The timer that waits follows a loadout that TF2 gave. */
static bool s_bOwn[MAXPLAYERS + 1];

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
	TitanAmmo_ForgetKept(client);
}

public void Regive_OnInventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (RobotWeapons_IsHuman(client))
	{
		Regive_Schedule(client, true, TitanAmmo_IsKept(client));
		Pvp_TellRefused(client);
		Own_OnInventory(client);
	}
}

/** titan-mvm refunded the player's upgrades: their custom weapons again, new ones without them. No free ammo. */
public void TitanMvm_OnUpgradesRefunded(int client)
{
	if (RobotWeapons_IsHuman(client) && (Hold_HasAny(client) || Loadout_HasGiven(client)))
	{
		Regive_Schedule(client, false, true);
	}
}

/** `own`: TF2 gave the player their own loadout just now. `limit`: no free ammo. */
void Regive_Schedule(int client, bool own, bool limit)
{
	// A refund right after a resupply: what stands in the slots is still their own.
	s_bOwn[client] = own || (s_hRegive[client] != null && s_bOwn[client]);
	bool old = Loadout_OnInventory(client, s_bOwn[client]);
	Carry_Forget(client);
	Hold_ForgetEntities(client);
	delete s_hRegive[client];
	if (!old && !Hold_FitsAny(client) && !Loadout_HasPicks(client))
	{
		TitanAmmo_ForgetKept(client);
		return;
	}
	s_bLimit[client] = limit;
	s_hRegive[client] = CreateTimer(ROBOTWEAPON_REGIVE_DELAY, Timer_Regive, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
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
		TitanAmmo_ForgetKept(client);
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
		TitanAmmo_ForgetKept(client);
		return Plugin_Stop;
	}
	if (limit)
	{
		TitanAmmo_Given(client, ammo);
	}
	if (out != -1 && GetPlayerWeaponSlot(client, out) != active)
	{
		Titan_SwitchToSlot(client, out);
	}
	Carry_Update(client, false);
	return Plugin_Stop;
}
