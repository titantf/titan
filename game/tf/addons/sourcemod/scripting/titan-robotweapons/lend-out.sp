// titan-robotweapons: which weapons of players' inventories are out on this server
// now, on the ground or in another player's hands (#7016, lend.sp), and how their owner
// takes one back with !dropweapon or the Weapons menu. The site hears which ones are
// out (`items.weapon.lend`), so they can't be sold or traded meanwhile; what it hears
// counts for 10 minutes and is said again while it is true.

#define LEND_TIMER 30.0

/** A copy that is out. */
enum struct LentWeapon
{
	/** Its record (copies.sp) and its owner. */
	int serial;
	int account;
	/** When the site heard it last, 0.0 = not yet. */
	float told;
	bool seen;
	TitanWeaponRarity rarity;
	char title[96];
}

static ArrayList s_hLent;
static bool s_bLendFrame;

void LendOut_Start()
{
	s_hLent = new ArrayList(sizeof(LentWeapon));
	CreateTimer(LEND_TIMER, Timer_Lend, _, TIMER_REPEAT);
}

/* -------------------------- the owner takes it back ------------------------- */

/** The first weapon out of the player's inventory that is out now: its record, 0 for none. `title` is its name. */
int Lend_FirstOut(int client, char[] title, int maxlen)
{
	RobotWeaponItem item;
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		if (Drop_Get(i, item) && Copies_IsSaved(client, item.copy))
		{
			strcopy(title, maxlen, item.title);
			return item.copy;
		}
	}
	for (int other = 1; other <= MaxClients; other++)
	{
		for (int slot = 0; other != client && slot < TITAN_FOUND_SLOTS; slot++)
		{
			int at = TitanFound_At(other, slot);
			if (Hold_Has(other, slot) && Copies_IsSaved(client, g_Held[at].copy))
			{
				strcopy(title, maxlen, g_Held[at].title);
				return g_Held[at].copy;
			}
		}
	}
	return 0;
}

/**
 * The owner wants their weapon back now (!dropweapon, the Weapons menu; in a frame
 * of its own). It comes as it is, with the rounds left in it, into their hands when
 * they play its class and the slot is free, else it is in their inventory. False when
 * it is not out any more.
 */
bool Lend_Recall(int client, int serial)
{
	RobotWeaponItem item;
	int drop = Drop_OfCopy(serial);
	if (drop != -1)
	{
		float origin[3];
		Drop_TakeUp(drop, origin, item);
	}
	else if (!Lend_TakeFrom(client, serial, item))
	{
		return false;
	}
	char painted[TITAN_PAINTED_BYTES];
	TitanRarity_Paint(item.rarity, item.title, painted, sizeof(painted));
	bool can = IsPlayerAlive(client) && Hold_IsOn() && view_as<int>(TF2_GetPlayerClass(client)) == item.classType
		&& !Hold_Has(client, item.slot) && !Pickup_LegendHasSlot(client, item.slot) && !Own_Has(client, item.slot);
	RobotWeaponItem pick;
	bool picked = Loadout_Find(client, item.slot, pick) && pick.copy == serial;
	if (can && Hold_Take(client, item))
	{
		return true;
	}
	Titan_PrintPlain(client, picked ? "%s is yours again: your next resupply brings it." : "%s is back in your Titan inventory.", painted);
	return true;
}

/** Another player's hands give up the weapon with this record: it moves into `item`. */
static bool Lend_TakeFrom(int owner, int serial, RobotWeaponItem item)
{
	for (int other = 1; other <= MaxClients; other++)
	{
		for (int slot = 0; other != owner && slot < TITAN_FOUND_SLOTS; slot++)
		{
			int at = TitanFound_At(other, slot);
			if (serial == 0 || !Hold_Has(other, slot) || g_Held[at].copy != serial)
			{
				continue;
			}
			item = g_Held[at];
			item.clip = TitanAmmo_Clip(Hold_Weapon(other, slot));
			item.used = true;
			Lend_GiveBack(other, slot, "they took it back");
			return true;
		}
	}
	return false;
}

/* ------------------------------ what is out now ----------------------------- */

/** A weapon went somewhere else: in the next frame, when it is there, the list is made again. */
void Lend_Changed()
{
	if (!s_bLendFrame)
	{
		s_bLendFrame = true;
		RequestFrame(Lend_SyncFrame);
	}
}

public void Lend_SyncFrame(any data)
{
	s_bLendFrame = false;
	Lend_Sync();
}

public Action Timer_Lend(Handle timer)
{
	Lend_Sync();
	return Plugin_Continue;
}

/** Which copies are out now: the site hears the new ones, and owners that theirs is home. */
void Lend_Sync()
{
	LentWeapon lent;
	for (int i = 0; i < s_hLent.Length; i++)
	{
		s_hLent.Set(i, false, LentWeapon::seen);
	}
	RobotWeaponItem item;
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		if (Drop_Get(i, item))
		{
			Lend_See(item);
		}
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
		{
			if (Hold_Has(client, slot) && Lend_IsBorrowed(client, g_Held[TitanFound_At(client, slot)]))
			{
				Lend_See(g_Held[TitanFound_At(client, slot)]);
			}
		}
	}
	float now = GetEngineTime();
	for (int i = s_hLent.Length - 1; i >= 0; i--)
	{
		s_hLent.GetArray(i, lent, sizeof(lent));
		if (!lent.seen)
		{
			s_hLent.Erase(i);
			Lend_OnHome(lent);
		}
		else if (RobotCopy_IsLeaseDue(lent.told, now) && Lend_Tell(lent, true))
		{
			s_hLent.Set(i, now, LentWeapon::told);
		}
	}
}

static void Lend_See(const RobotWeaponItem item)
{
	int account = Lend_OwnerOf(item);
	if (item.copy == 0 || account == 0)
	{
		return;
	}
	int i = s_hLent.FindValue(item.copy, LentWeapon::serial);
	if (i != -1)
	{
		s_hLent.Set(i, true, LentWeapon::seen);
		return;
	}
	LentWeapon lent;
	lent.serial = item.copy;
	lent.account = account;
	lent.seen = true;
	lent.rarity = item.rarity;
	strcopy(lent.title, sizeof(LentWeapon::title), item.title);
	s_hLent.PushArray(lent, sizeof(lent));
}

/** The copy is not out any more: its owner has it. */
static void Lend_OnHome(const LentWeapon lent)
{
	if (lent.told > 0.0)
	{
		Lend_Tell(lent, false);
	}
	int owner = Copies_ClientOf(lent.account);
	bool inHands = owner != 0 && Lend_HasInHands(owner, lent.serial);
	LogMessage("robot weapon given back: %s, owner [U:1:%d], %s", lent.title, lent.account, inHands ? "on them" : "in the inventory");
	if (owner == 0)
	{
		return;
	}
	Copies_Report(owner);
	if (!inHands && !Copies_IsBroken(lent.serial))
	{
		char painted[TITAN_PAINTED_BYTES];
		TitanRarity_Paint(lent.rarity, lent.title, painted, sizeof(painted));
		Titan_PrintPlain(owner, Loadout_IsPicked(owner, lent.serial) ? "%s is yours again: your next resupply brings it."
			: "%s is back in your Titan inventory.", painted);
	}
}

/** The player has this copy on them, picked up again or from their loadout. */
static bool Lend_HasInHands(int client, int serial)
{
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		if ((Hold_Has(client, slot) && g_Held[TitanFound_At(client, slot)].copy == serial)
			|| (Loadout_Weapon(client, slot) != -1 && g_Given[client * ROBOTLOADOUT_SLOTS + slot].copy == serial))
		{
			return true;
		}
	}
	return false;
}

/** The site hears that the copy is out on this server, or home. False when it could not be told (now). */
static bool Lend_Tell(const LentWeapon lent, bool out)
{
	char id[32];
	int owner = Copies_ClientOf(lent.account);
	if (!g_bApi || owner == 0 || !Copies_Id(lent.serial, id, sizeof(id)))
	{
		return false;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("inventoryId", id);
	payload.SetBool("lent", out);
	bool sent = TitanAPI_Emit(owner, TITAN_EV_ITEMS_WEAPON_LEND, payload, TITAN_EV_ITEMS_WEAPON_LEND_FLAGS);
	delete payload;
	return sent;
}
