// titan-robotweapons: Titan loadout weapons (#1349). On titan.tf (Loadout,
// Weapons) a player picks, per class and weapon slot, their own TF2 weapon or a
// weapon they kept from MvM (#1348), with the exact stats it dropped with. The
// picks of their active preset come from GET /players/:steamId64/weapons when
// their account loads, and again when the loadout or the inventory changes on
// the site. A spawn and a resupply give them (regive.sp) in place of the
// player's own weapon of that slot. They wear like any robot weapon and leave
// the inventory when they break (copies.sp, #1599); a Legend's never wears.
// There is only ever one of a copy: while it lies on the ground or somebody
// holds it as a robot weapon (hold.sp), the loadout does not give it. The drop
// key does nothing with them. One with the stats of an x1000 server is given on
// those only. TF2's own dropped copy of one is removed (hold.sp).
// titan_robotweapons_loadout: 0 off, 1 MvM maps, 2 every map.

/** Weapon slots a class picks for: primary, secondary, melee. */
#define ROBOTLOADOUT_SLOTS 3

/* The loadout weapon a player has in each slot now (client * ROBOTLOADOUT_SLOTS + slot). */
RobotWeaponItem g_Given[(MAXPLAYERS + 1) * ROBOTLOADOUT_SLOTS];
static bool s_bGiven[(MAXPLAYERS + 1) * ROBOTLOADOUT_SLOTS];
static int s_iGivenRef[(MAXPLAYERS + 1) * ROBOTLOADOUT_SLOTS];
/* The one from before the resupply: TF2 keeps it when it looks like the player's own. */
static int s_iOldRef[(MAXPLAYERS + 1) * ROBOTLOADOUT_SLOTS];
/* What stood in the slot when the player's loadout came: anything else there since (a Legend's weapon) stays. */
static int s_iOwnRef[(MAXPLAYERS + 1) * ROBOTLOADOUT_SLOTS];
/* The copy the log said was given in the slot last, so a resupply does not say it again. */
static int s_iLogged[(MAXPLAYERS + 1) * ROBOTLOADOUT_SLOTS];

/* The picks of each player, every class (RobotWeaponItem). */
static ArrayList s_hPicks[MAXPLAYERS + 1];
static bool s_bLoaded[MAXPLAYERS + 1];
static bool s_bFetching[MAXPLAYERS + 1];
static bool s_bAgain[MAXPLAYERS + 1];
/* The picks as one number, to tell a real change from any other loadout edit. */
static int s_iSignature[MAXPLAYERS + 1];

void Loadout_Start()
{
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		s_hPicks[client] = new ArrayList(sizeof(RobotWeaponItem));
		Loadout_Forget(client);
	}
	g_cvLoadout.AddChangeHook(Loadout_OnModeChanged);
}

/** The player left or the map ends. */
void Loadout_Forget(int client)
{
	s_hPicks[client].Clear();
	s_bLoaded[client] = false;
	s_bFetching[client] = false;
	s_bAgain[client] = false;
	s_iSignature[client] = 0;
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		int i = client * ROBOTLOADOUT_SLOTS + slot;
		s_bGiven[i] = false;
		s_iGivenRef[i] = INVALID_ENT_REFERENCE;
		s_iOldRef[i] = INVALID_ENT_REFERENCE;
		s_iOwnRef[i] = INVALID_ENT_REFERENCE;
		s_iLogged[i] = 0;
	}
}

void Loadout_Reset()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		Loadout_Forget(client);
	}
}

/** Loadout weapons are given on this map. */
bool Loadout_Active()
{
	int mode = g_cvLoadout.IntValue;
	return g_bAttrib && (mode == 2 || (mode == 1 && Titan_IsMvM()));
}

/* -------------------------------- the picks ------------------------------- */

public void Loadout_OnModeChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	Loadout_LoadAll();
}

/** Ask for the picks of everyone in game (the plugin starts, titan-api is back, the setting changes). */
void Loadout_LoadAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bApi && RobotWeapons_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Loadout_Fetch(client);
		}
	}
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	if (!fromCache)
	{
		Loadout_Fetch(client);
	}
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "loadout") || StrEqual(section, "inventory"))
	{
		Loadout_Fetch(client);
	}
}

/** One request at a time per player; a change meanwhile asks again after the answer. */
static void Loadout_Fetch(int client)
{
	if (!g_bApi || !Loadout_Active() || !RobotWeapons_IsHuman(client))
	{
		return;
	}
	if (s_bFetching[client])
	{
		s_bAgain[client] = true;
		return;
	}
	char steamId[32], path[96];
	if (!TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return;
	}
	Format(path, sizeof(path), "/players/%s/weapons", steamId);
	s_bFetching[client] = true;
	TitanAPI_Get(path, null, Loadout_OnWeapons, GetClientUserId(client));
}

public void Loadout_OnWeapons(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (!RobotWeapons_IsHuman(client))
	{
		return;
	}
	s_bFetching[client] = false;
	if (s_bAgain[client])
	{
		s_bAgain[client] = false;
		Loadout_Fetch(client);
		return;
	}
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("weapons"))
	{
		LogMessage("Loadout weapons: could not load %L (HTTP %d %s), keeping the last picks", client, httpStatus, error);
		return;
	}
	s_hPicks[client].Clear();
	JSONArray weapons = view_as<JSONArray>(root.Get("weapons"));
	for (int i = 0; i < weapons.Length; i++)
	{
		JSONObject weapon = view_as<JSONObject>(weapons.Get(i));
		RobotWeaponItem item;
		if (Loadout_Parse(client, weapon, item))
		{
			s_hPicks[client].PushArray(item, sizeof(item));
		}
		delete weapon;
	}
	delete weapons;
	LogMessage("Loadout weapons: %L has %d custom weapon(s) in preset %d", client, s_hPicks[client].Length,
		root.HasKey("preset") ? root.GetInt("preset") : 0);
	int before = s_iSignature[client];
	Loadout_Sign(client);
	if (s_bLoaded[client] && before != s_iSignature[client] && IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x05Your Titan loadout weapons changed:\x01 you get them at your next resupply.");
	}
	if (before != s_iSignature[client])
	{
		Loadout_TellTooStrong(client);
	}
	s_bLoaded[client] = true;
}

static void Loadout_TellTooStrong(int client)
{
	RobotWeaponItem item;
	for (int i = 0; i < s_hPicks[client].Length; i++)
	{
		s_hPicks[client].GetArray(i, item, sizeof(item));
		if (Loadout_IsTooStrong(item))
		{
			Titan_PrintPlain(client, "\x05%s\x01 has x1000 stats, so your Titan loadout gives it on x1000 servers only.", item.title);
		}
	}
}

static void Loadout_Sign(int client)
{
	RobotWeaponItem item;
	int sum = 0;
	for (int i = 0; i < s_hPicks[client].Length; i++)
	{
		s_hPicks[client].GetArray(i, item, sizeof(item));
		sum += item.copy * 31 + item.classType * ROBOTLOADOUT_SLOTS + item.slot;
	}
	s_iSignature[client] = sum;
}

/** One weapon of the answer; false for one that can not be given. */
static bool Loadout_Parse(int client, JSONObject weapon, RobotWeaponItem item)
{
	char id[32], source[8];
	item.classType = weapon.GetInt("classType");
	item.slot = weapon.GetInt("slot");
	if (item.classType < 1 || item.classType > 9 || item.slot < 0 || item.slot >= ROBOTLOADOUT_SLOTS
		|| !weapon.GetString("entityClass", item.classname, sizeof(RobotWeaponItem::classname))
		|| !RobotWeapon_IsHoldable(item.classname)
		|| !weapon.GetString("title", item.title, sizeof(RobotWeaponItem::title))
		|| !weapon.GetString("inventoryId", id, sizeof(id)) || id[0] == '\0')
	{
		return false;
	}
	weapon.GetString("source", source, sizeof(source));
	item.source = RobotWeapon_SourceOfName(source);
	item.defindex = weapon.GetInt("defindex");
	item.scale = Loadout_Number(weapon, "scale");
	JSONArray attrs = view_as<JSONArray>(weapon.Get("attrs"));
	for (int i = 0; i < attrs.Length && item.attrCount < TITAN_FOUND_ATTRS_MAX; i++)
	{
		JSONObject attr = view_as<JSONObject>(attrs.Get(i));
		item.attrs[item.attrCount] = attr.GetInt("id");
		item.values[item.attrCount++] = Loadout_Number(attr, "value");
		delete attr;
	}
	delete attrs;
	item.keptBy = GetSteamAccountID(client);
	item.maxDurability = weapon.GetInt("maxDurability");
	item.copy = Copies_Open(item.keptBy, id, weapon.GetInt("durability"), item.maxDurability);
	item.durability = Copies_Left(client, item);
	return true;
}

/** A JSON number as a float: ripext reads a whole one only with GetInt. */
static float Loadout_Number(JSONObject object, const char[] key)
{
	int whole = object.GetInt(key);
	return whole != 0 ? float(whole) : object.GetFloat(key);
}

/* -------------------------------- giving them ------------------------------- */

/** The player has a weapon picked for the class they play. */
bool Loadout_HasPicks(int client)
{
	RobotWeaponItem item;
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		if (Loadout_Pick(client, slot, item))
		{
			return true;
		}
	}
	return false;
}

/** The weapon has x1000 stats and this server does not. */
static bool Loadout_IsTooStrong(const RobotWeaponItem item)
{
	ConVar x1000 = FindConVar("tf2x1000_enabled");
	return (x1000 == null || !x1000.BoolValue) && RobotWeapon_IsX1000(item);
}

/**
 * The weapon to give the player in `slot` for the class they play now. False
 * for their own: nothing picked, it broke, that copy is somewhere on this map
 * already, the robot weapon they hold takes the slot, or it has x1000 stats and
 * this is a normal server.
 */
static bool Loadout_Pick(int client, int slot, RobotWeaponItem item)
{
	if (!Loadout_Active() || (Hold_FitsClass(client) && g_Held[client].slot == slot))
	{
		return false;
	}
	int classType = view_as<int>(TF2_GetPlayerClass(client));
	for (int i = 0; i < s_hPicks[client].Length; i++)
	{
		s_hPicks[client].GetArray(i, item, sizeof(item));
		if (item.classType == classType && item.slot == slot)
		{
			return !Loadout_IsTooStrong(item) && !Copies_IsBroken(item.copy) && !Hold_AnyHas(item.copy) && !Drop_HasCopy(item.copy);
		}
	}
	return false;
}

/**
 * TF2 gave the player their own loadout (`own`), or their custom weapons are to
 * be made again. True when one of ours may still be among what they have.
 */
bool Loadout_OnInventory(int client, bool own)
{
	bool old = false;
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		int i = client * ROBOTLOADOUT_SLOTS + slot;
		int stands = own ? GetPlayerWeaponSlot(client, slot) : Loadout_Weapon(client, slot);
		s_iOwnRef[i] = stands == -1 ? INVALID_ENT_REFERENCE : EntIndexToEntRef(stands);
		if (Loadout_Weapon(client, slot) != -1)
		{
			s_iOldRef[i] = s_iGivenRef[i];
		}
		s_bGiven[i] = false;
		s_iGivenRef[i] = INVALID_ENT_REFERENCE;
		old = old || EntRefToEntIndex(s_iOldRef[i]) != INVALID_ENT_REFERENCE;
	}
	return old;
}

/**
 * A weapon of ours that TF2 kept, but that the player does not have picked any
 * more, goes. True when it did: they got their own loadout again, so the
 * inventory event came again.
 */
bool Loadout_DropOld(int client, bool refill)
{
	RobotWeaponItem item;
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		int i = client * ROBOTLOADOUT_SLOTS + slot;
		int weapon = EntRefToEntIndex(s_iOldRef[i]);
		s_iOldRef[i] = INVALID_ENT_REFERENCE;
		if (weapon != INVALID_ENT_REFERENCE && GetPlayerWeaponSlot(client, slot) == weapon && !Loadout_Pick(client, slot, item)
			&& !(Hold_FitsClass(client) && g_Held[client].slot == slot))
		{
			Hold_Restore(client, weapon, refill);
			return true;
		}
	}
	return false;
}

/** Give the player the picks of their class they do not have yet. True when there was one. */
bool Loadout_Give(int client)
{
	bool given = false;
	RobotWeaponItem item;
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		int i = client * ROBOTLOADOUT_SLOTS + slot;
		if (Loadout_Weapon(client, slot) != -1 || GetPlayerWeaponSlot(client, slot) != EntRefToEntIndex(s_iOwnRef[i])
			|| !Loadout_Pick(client, slot, item))
		{
			continue;
		}
		int weapon = RobotWeapons_Equip(client, item);
		if (weapon == -1)
		{
			LogMessage("Loadout weapon: could not give %L \"%s\" (item %d, no entity room)", client, item.title, item.defindex);
			continue;
		}
		item.durability = Copies_Left(client, item);
		g_Given[i] = item;
		s_bGiven[i] = true;
		s_iGivenRef[i] = EntIndexToEntRef(weapon);
		given = true;
		if (s_iLogged[i] != item.copy)
		{
			s_iLogged[i] = item.copy;
			LogMessage("Loadout weapon: gave %L \"%s\" (item %d, %d attributes, durability %d/%d) in slot %d", client,
				item.title, item.defindex, item.attrCount, item.durability, item.maxDurability, slot);
		}
	}
	return given;
}

/** The loadout weapon the player has in `slot`, -1 for none. */
int Loadout_Weapon(int client, int slot)
{
	int i = client * ROBOTLOADOUT_SLOTS + slot;
	int weapon = s_bGiven[i] ? EntRefToEntIndex(s_iGivenRef[i]) : INVALID_ENT_REFERENCE;
	return weapon == INVALID_ENT_REFERENCE ? -1 : weapon;
}

/** The slot of the player's loadout weapon that is this entity, -1 for none. */
int Loadout_SlotOf(int client, int weapon)
{
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		if (Loadout_Weapon(client, slot) == weapon)
		{
			return slot;
		}
	}
	return -1;
}

/** The slot the player got a loadout weapon with this item number in, -1 for none (the entity may be gone). */
int Loadout_SlotOfItem(int client, int defindex)
{
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		int i = client * ROBOTLOADOUT_SLOTS + slot;
		if (s_bGiven[i] && g_Given[i].defindex == defindex)
		{
			return slot;
		}
	}
	return -1;
}

/** The player got a loadout weapon and has not had their own back since. */
bool Loadout_HasGiven(int client)
{
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		if (s_bGiven[client * ROBOTLOADOUT_SLOTS + slot])
		{
			return true;
		}
	}
	return false;
}

/** Another weapon takes the slot: the loadout weapon there is gone until the next resupply. */
void Loadout_OnSlotTaken(int client, int slot)
{
	int i = client * ROBOTLOADOUT_SLOTS + slot;
	s_bGiven[i] = false;
	s_iGivenRef[i] = INVALID_ENT_REFERENCE;
	s_iOldRef[i] = INVALID_ENT_REFERENCE;
}

/* ------------------------------- it wore out ------------------------------- */

/** The loadout weapons that wore out break: they leave the inventory and the player gets their own back, health kept. */
void Loadout_BreakWorn(int client)
{
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		int i = client * ROBOTLOADOUT_SLOTS + slot;
		if (!s_bGiven[i] || g_Given[i].maxDurability <= 0 || g_Given[i].durability > 0)
		{
			continue;
		}
		int weapon = Loadout_Weapon(client, slot);
		RobotWeaponItem broken;
		broken = g_Given[i];
		Loadout_OnSlotTaken(client, slot);
		Hold_SayBroken(client, broken);
		if (weapon != -1)
		{
			Hold_Restore(client, weapon, true);
		}
	}
}

/** The site takes a broken weapon out of the loadout too: not a change to tell the player about. */
void Loadout_Unpick(int client, int copy)
{
	int index = s_hPicks[client].FindValue(copy, RobotWeaponItem::copy);
	if (index != -1)
	{
		s_hPicks[client].Erase(index);
		Loadout_Sign(client);
	}
}
