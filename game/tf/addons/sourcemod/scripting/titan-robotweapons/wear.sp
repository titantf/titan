// titan-robotweapons: how the custom weapons in a player's hands wear down
// (hold.sp has the robot weapon they took, loadout.sp the ones of their Titan
// loadout, copies.sp the wear the inventory saves, #1599), and their name on the
// screen. Shots and its own hits count (at most one per ROBOTHOLD_USE_GAP seconds, so a
// minigun or flamethrower does not burn through it), and so do the seconds it is
// out: every ROBOTWEAPON_LASTS uses and every ROBOTWEAPON_WEAR_SECONDS cost 1
// durability (pure.sp, #1843). A switch to one writes its name with
// the durability left (#1661, titan/weapon-name); chat warns at 25% and 10%. At
// zero it breaks. A repair on titan.tf counts in their hands too (#1658). A
// Legend's weapon from the loadout (maxDurability 0) never wears, and nothing
// wears while a bot plays for the AFK player (#1417).

#define ROBOTHOLD_USE_GAP         0.25
/** The server log gets a player's switch to a custom weapon at most this often. */
#define ROBOTHOLD_NAME_LOG        120.0

static float s_fLastUse[MAXPLAYERS + 1];
/* When the log may have the next switch of this player. */
static float s_fNameLog[MAXPLAYERS + 1];

void Hold_WearStart()
{
	CreateTimer(1.0, Timer_RobotHoldSecond, _, TIMER_REPEAT);
}

/** The player's custom weapon `which` (RobotWeapons_Which) was used (a shot or a hit), or was out one more second. */
static void Wear_Count(int client, int which, bool use)
{
	if (which >= ROBOTWEAPON_HELD)
	{
		Wear_Item(client, g_Held[TitanFound_At(client, which - ROBOTWEAPON_HELD)], use);
	}
	else
	{
		Wear_Item(client, g_Given[client * ROBOTLOADOUT_SLOTS + which], use);
	}
}

/** One use or second more for the weapon: when that costs durability it wears, and it breaks at zero. */
static void Wear_Item(int client, RobotWeaponItem item, bool use)
{
	if (item.maxDurability <= 0 || item.durability <= 0 || TitanAutoplay_Is(client))
	{
		return; // it never wears, it breaks in the next frame, or a bot shoots with it
	}
	int cost = use ? RobotWeapon_CountUse(item) : RobotWeapon_CountSecond(item);
	if (cost == 0)
	{
		return;
	}
	int before = RobotWeapon_Percent(item.durability, item.maxDurability);
	item.durability = Copies_Wear(client, item, cost);
	if (item.durability <= 0)
	{
		// Not now: a shot or a hit can be what wore it out, and TF2 is still
		// firing the weapon. Taking it away mid-shot leaves it with no owner,
		// and the server crashes in CTFWeaponBase::GetSpreadAngles.
		item.durability = 0;
		RequestFrame(Hold_BreakFrame, GetClientUserId(client));
		return;
	}
	int after = RobotWeapon_Percent(item.durability, item.maxDurability);
	int warning = RobotWeapon_WarningCrossed(before, after);
	if (warning != 0)
	{
		char painted[TITAN_PAINTED_BYTES];
		TitanRarity_Paint(item.rarity, item.title, painted, sizeof(painted));
		Titan_PrintPlain(client, "%s is at \x07FF6060%d%%\x01 durability%s%s", painted, after,
			warning == ROBOTWEAPON_WARN_CRITICAL ? " and about to break!" : ".",
			Copies_IsSaved(client, item.copy) ? " When it breaks, it stays in your Titan inventory as Broken and can't be used." : "");
	}
	if (after != before && Wear_IsOut(client, item))
	{
		char label[ROBOTWEAPON_LABEL_BYTES];
		RobotWeapon_Label(item.title, item.durability, item.maxDurability, label, sizeof(label));
		TitanWeaponName_Update(client, item.rarity, label);
	}
}

/** This copy was repaired on titan.tf (copies.sp): whoever has it in game has the new durability now. */
void Wear_OnRepaired(int copy)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!RobotWeapons_IsHuman(client))
		{
			continue;
		}
		for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
		{
			int given = client * ROBOTLOADOUT_SLOTS + slot;
			if (Loadout_Weapon(client, slot) != -1 && g_Given[given].copy == copy)
			{
				Wear_Mend(client, g_Given[given]);
			}
		}
		for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
		{
			if (Hold_Has(client, slot) && g_Held[TitanFound_At(client, slot)].copy == copy)
			{
				Wear_Mend(client, g_Held[TitanFound_At(client, slot)]);
			}
		}
	}
}

/** The player's `item` has what its record says; chat and the name on the screen say it. */
static void Wear_Mend(int client, RobotWeaponItem item)
{
	item.durability = Copies_Left(client, item);
	char painted[TITAN_PAINTED_BYTES];
	TitanRarity_Paint(item.rarity, item.title, painted, sizeof(painted));
	Titan_PrintPlain(client, "%s was %s: it is at \x05%d%%\x01 durability.", painted,
		item.durability > item.maxDurability ? "reinforced" : "repaired", RobotWeapon_Percent(item.durability, item.maxDurability));
	if (Wear_IsOut(client, item))
	{
		char label[ROBOTWEAPON_LABEL_BYTES];
		RobotWeapon_Label(item.title, item.durability, item.maxDurability, label, sizeof(label));
		TitanWeaponName_Update(client, item.rarity, label);
	}
}

/** Use (a shot or a hit) counts for the weapon, at most once per ROBOTHOLD_USE_GAP. */
static void Wear_Use(int client, int which)
{
	float now = GetGameTime();
	if (now < s_fLastUse[client] || now - s_fLastUse[client] >= ROBOTHOLD_USE_GAP) // a new map starts at 0 again
	{
		s_fLastUse[client] = now;
		Wear_Count(client, which, true);
	}
}

/** The frame after the last use: the shot is over, so the weapon can go. */
public void Hold_BreakFrame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (!RobotWeapons_IsHuman(client))
	{
		return;
	}
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (Hold_IsBreaking(client, slot))
		{
			Hold_Break(client, slot);
		}
	}
	Loadout_BreakWorn(client);
}

public Action TF2_CalcIsAttackCritical(int client, int weapon, char[] weaponname, bool &result)
{
	int which = RobotWeapons_Which(client, weapon);
	if (which != -1)
	{
		Wear_Use(client, which);
	}
	return Plugin_Continue;
}

/** A hit wears the weapon that made it: not the one in the hands while a sentry, a fire or another weapon hits (#6494). */
public void Wear_OnHurt(int victim, int attacker, int inflictor, float damage, int damagetype, int weapon,
	const float damageForce[3], const float damagePosition[3], int damagecustom)
{
	if (damage <= 0.0 || attacker == victim || weapon <= MaxClients || !RobotWeapons_IsHuman(attacker)
		|| damagecustom == TF_CUSTOM_BURNING || damagecustom == TF_CUSTOM_BLEEDING
		|| TitanTf2Loadout_IsSentryOf(inflictor, attacker))
	{
		return;
	}
	int which = RobotWeapons_Which(attacker, weapon);
	if (which != -1)
	{
		Wear_Use(attacker, which);
	}
}

/** Holding it out wears it too. */
public Action Timer_RobotHoldSecond(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		RobotWeaponItem item;
		int which = Wear_Out(client, item);
		if (which != -1)
		{
			Wear_Count(client, which, false);
		}
	}
	return Plugin_Continue;
}

/** The custom weapon in the player's hands when it is one that wears (RobotWeapons_Which), else -1. */
static int Wear_Out(int client, RobotWeaponItem item)
{
	int which = RobotWeapons_Out(client);
	return which != -1 && RobotWeapons_Get(client, which, item) != -1 && item.maxDurability > 0 ? which : -1;
}

/** `item` (a record in g_Held or g_Given) is the weapon in the player's hands now. */
static bool Wear_IsOut(int client, const RobotWeaponItem item)
{
	RobotWeaponItem out;
	return Wear_Out(client, out) != -1 && out.slot == item.slot && out.defindex == item.defindex;
}

/**
 * The player switched weapons (equip.sp): the name of a custom one with its wear
 * is on the screen for a moment, and the name of the last one goes.
 */
void Wear_ShowName(int client)
{
	RobotWeaponItem item;
	int which = RobotWeapons_Out(client);
	if (which == -1 || RobotWeapons_Get(client, which, item) == -1)
	{
		TitanWeaponName_Hide(client);
		return;
	}
	char label[ROBOTWEAPON_LABEL_BYTES];
	RobotWeapon_Label(item.title, item.durability, item.maxDurability, label, sizeof(label));
	TitanWeaponName_Show(client, item.rarity, label);
	float now = GetGameTime();
	if (now >= s_fNameLog[client] || s_fNameLog[client] - now > ROBOTHOLD_NAME_LOG) // a new map starts at 0 again
	{
		s_fNameLog[client] = now + ROBOTHOLD_NAME_LOG;
		LogMessage("robot weapon in hands of \"%L\": %s", client, label);
	}
}
