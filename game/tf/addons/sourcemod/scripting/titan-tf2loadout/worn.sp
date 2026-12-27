// titan-tf2loadout: what a player gets of their loadout for the class they play:
// the items they chose, and for each random slot (#2285) one that is picked
// here, once per life. A resupply, a change on titan.tf or the end of a mode
// keeps the picks of that life as long as they still fit.
//
// The fixed items go first. A random hat never shares a place on the body with
// another one, a random taunt is not in another slot already, and an Engineer
// with buildings does not swap the Gunslinger for a wrench. A slot nothing fits
// in has its normal item, or the player's own TF2 item without one.
//
// What each player had last is known by their account, so it does not come twice
// in a row, and so a weapon stays in MvM (Slots_Keeps) when they join again.

/* What the player gets (Tf2Item), for this class and these open slots (bits by Slots_Key). */
static ArrayList s_hWorn[MAXPLAYERS + 1];
static int s_iClass[MAXPLAYERS + 1];
static int s_iOpen[MAXPLAYERS + 1];
static bool s_bStale[MAXPLAYERS + 1];
/* The picks of this life (Slots_Code), 0 for none. */
static int s_iPick[MAXPLAYERS + 1][SLOTS_KEYS];
/* Picks the log and the site did not hear of yet (worn_tell.sp). */
static bool s_bNew[MAXPLAYERS + 1];
/* The melee weapon an Engineer last had, -1 when not known. */
static int s_iMelee[MAXPLAYERS + 1];

/* "account:class:key" and the last pick there; and the accounts that bought an upgrade in this mission. */
static StringMap s_hLast;
static StringMap s_hUpgraded;
/* The MvM mission, and the last wave that began in it, 0 for none. */
static char s_sMission[PLATFORM_MAX_PATH];
static int s_iWave;

/* For Worn_Fits: the slot that is filled, and the hats that are on already. */
static Tf2Random s_Slot;
static Tf2Pool s_Pool;
static bool s_bBuildings;
static int s_iHats;
static int s_iMask[TF2L_HATS];
static int s_iGroup[TF2L_HATS];

void Worn_Start()
{
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		s_hWorn[client] = new ArrayList(sizeof(Tf2Item));
		Worn_Forget(client);
	}
	s_hLast = new StringMap();
	s_hUpgraded = new StringMap();
	HookEvent("mvm_begin_wave", Worn_OnWave, EventHookMode_PostNoCopy);
}

void Worn_Forget(int client)
{
	s_hWorn[client].Clear();
	s_iClass[client] = 0;
	s_iMelee[client] = -1;
	Worn_OnSpawn(client);
}

/** Map end. */
void Worn_Reset()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		Worn_Forget(client);
	}
	s_hLast.Clear();
	s_hUpgraded.Clear();
	s_sMission[0] = '\0';
	s_iWave = 0;
}

/** A new life: every random slot gets another item. */
void Worn_OnSpawn(int client)
{
	for (int key = 0; key < SLOTS_KEYS; key++)
	{
		s_iPick[client][key] = 0;
	}
	s_bNew[client] = false;
	s_bStale[client] = true;
}

/** The player's loadouts changed. The picks stay where they can, but the site has none for another loadout. */
void Worn_Stale(int client)
{
	s_bStale[client] = true;
	s_bNew[client] = true;
}

/* ----------------------------------- MvM ---------------------------------- */

public void Worn_OnWave(Event event, const char[] name, bool dontBroadcast)
{
	int wave = Worn_SeeMission();
	s_iWave = wave > 0 ? wave : 1;
}

/** The player bought an upgrade: their weapons stay for this mission. */
void Worn_OnUpgraded(int client)
{
	char account[16];
	IntToString(GetSteamAccountID(client), account, sizeof(account));
	s_hUpgraded.SetValue(account, true);
}

/** All of their upgrades were refunded. */
void Worn_OnRefunded(int client)
{
	char account[16];
	IntToString(GetSteamAccountID(client), account, sizeof(account));
	s_hUpgraded.Remove(account);
}

/** Another mission, or the same one from its start: nobody's weapon is fixed. Returns the wave, 0 when it is no MvM. */
static int Worn_SeeMission()
{
	int resource = Titan_IsMvM() ? FindEntityByClassname(-1, "tf_objective_resource") : -1;
	if (resource == -1)
	{
		return 0;
	}
	char mission[PLATFORM_MAX_PATH];
	GetEntPropString(resource, Prop_Send, "m_iszMvMPopfileName", mission, sizeof(mission));
	int wave = GetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveCount");
	bool other = mission[0] != '\0' && !StrEqual(mission, s_sMission);
	if (other || Slots_IsNewRun(s_iWave, wave))
	{
		strcopy(s_sMission, sizeof(s_sMission), mission);
		s_iWave = other && wave > 1 ? wave : 0;
		s_hUpgraded.Clear();
	}
	return wave;
}

/* ---------------------------------- picks --------------------------------- */

/** What the player gets: how many items, and one of them, with its newest counts. Ask Fetch_Loadout first. */
int Worn_Count(int client)
{
	int classType = view_as<int>(TF2_GetPlayerClass(client));
	int open = Worn_OpenSlots(client, classType);
	if (s_bStale[client] || s_iClass[client] != classType || s_iOpen[client] != open)
	{
		if (s_iClass[client] != classType)
		{
			Worn_OnSpawn(client);
			s_iMelee[client] = -1;
		}
		s_iClass[client] = classType;
		s_iOpen[client] = open;
		s_bStale[client] = false;
		Worn_Build(client, classType);
	}
	return s_hWorn[client].Length;
}

void Worn_Get(int client, int i, Tf2Item item)
{
	s_hWorn[client].GetArray(i, item, sizeof(item));
	Fetch_Refresh(client, item);
}

/** The random slots of the class that get an item now, one bit each. */
static int Worn_OpenSlots(int client, int classType)
{
	int count = g_bEcon ? Fetch_RandomCount(client) : 0;
	if (count == 0)
	{
		return 0;
	}
	int open = 0;
	int ownSlots = TitanOwnWeapon_Slots(client);
	PvpOff off = Tf2L_Off();
	for (int i = 0; i < count; i++)
	{
		Tf2Random slot;
		Fetch_GetRandom(client, i, slot);
		bool own = (Tf2L_SlotBit(Slots_WeaponSlot(classType, slot.slot)) & ownSlots) != 0;
		if (slot.classType == classType && Slots_Rolls(slot.slot, off, Random_Runs(), slot.kept, own))
		{
			open |= 1 << Slots_Key(slot.slot, slot.place);
		}
	}
	return open;
}

static void Worn_Build(int client, int classType)
{
	s_hWorn[client].Clear();
	s_iHats = 0;
	int count = Fetch_Count(client);
	for (int i = 0; i < count; i++)
	{
		Tf2Item item;
		Fetch_Get(client, i, item);
		if (item.classType == classType && !Worn_IsNormal(client, i))
		{
			Worn_Add(client, item);
		}
	}
	int slots = Fetch_RandomCount(client);
	if (slots == 0)
	{
		return;
	}
	Worn_SeeMission();
	s_bBuildings = classType == view_as<int>(TFClass_Engineer) && Worn_HasBuildings(client);
	// Slots with nothing to pick have their normal item, which the picks of the others go around.
	for (int pass = 0; pass < 2; pass++)
	{
		for (int i = 0; i < slots; i++)
		{
			Fetch_GetRandom(client, i, s_Slot);
			if (s_Slot.classType != classType)
			{
				continue;
			}
			Fetch_FindPool(client, s_Slot, s_Pool);
			bool rolls = (s_iOpen[client] & (1 << Slots_Key(s_Slot.slot, s_Slot.place))) != 0 && s_Slot.items + s_Pool.items > 0;
			if (rolls != (pass == 1) || (rolls && Worn_Roll(client)))
			{
				continue;
			}
			if (s_Slot.normal != -1)
			{
				Tf2Item item;
				Fetch_Get(client, s_Slot.normal, item);
				Worn_Add(client, item);
			}
		}
	}
}

/** The item is there for a random slot only: when nothing can be picked for it. */
static bool Worn_IsNormal(int client, int number)
{
	int slots = Fetch_RandomCount(client);
	for (int i = 0; i < slots; i++)
	{
		Tf2Random slot;
		Fetch_GetRandom(client, i, slot);
		if (slot.normal == number)
		{
			return true;
		}
	}
	return false;
}

static void Worn_Add(int client, const Tf2Item item)
{
	s_hWorn[client].PushArray(item, sizeof(item));
	if (item.slot == Tf2Slot_Cosmetic && g_bEcon && s_iHats < TF2L_HATS)
	{
		s_iMask[s_iHats] = TF2Econ_GetItemEquipRegionMask(item.defindex);
		s_iGroup[s_iHats] = TF2Econ_GetItemEquipRegionGroupBits(item.defindex);
		s_iHats++;
	}
}

/** An item for s_Slot: the one of this life, the one MvM keeps, or another one. False when none fits. */
static bool Worn_Roll(int client)
{
	int key = Slots_Key(s_Slot.slot, s_Slot.place);
	int index = Worn_Find(client, s_iPick[client][key]);
	if (index == -1 || !Worn_Fits(index, client))
	{
		char id[32];
		int last;
		FormatEx(id, sizeof(id), "%d:%d:%d", GetSteamAccountID(client), s_Slot.classType, key);
		s_hLast.GetValue(id, last);
		index = Worn_Find(client, last);
		if (index == -1 || !Slots_Keeps(Titan_IsMvM(), s_Slot.slot, s_iWave > 0, Worn_HasUpgraded(client)) || !Worn_Fits(index, client))
		{
			index = Slots_Draw(s_Slot.items + s_Pool.items, index, Worn_Fits, client);
		}
		s_iPick[client][key] = 0;
		if (index == -1)
		{
			return false;
		}
		Tf2Item picked;
		Worn_At(client, index, picked);
		s_iPick[client][key] = Slots_Code(picked.pick, picked.australium);
		s_hLast.SetValue(id, s_iPick[client][key]);
		s_bNew[client] = true;
	}
	Tf2Item item;
	Worn_At(client, index, item);
	Worn_Add(client, item);
	return true;
}

static bool Worn_HasUpgraded(int client)
{
	char account[16];
	bool upgraded;
	IntToString(GetSteamAccountID(client), account, sizeof(account));
	return s_hUpgraded.GetValue(account, upgraded);
}

/** One of the items of s_Slot. False for a plain one whose own look is among the others: that one counts. */
static bool Worn_At(int client, int index, Tf2Item item)
{
	if (index < s_Slot.items)
	{
		Fetch_GetChoice(client, s_Slot.first + index, item);
		return true;
	}
	int number = Fetch_PoolNumber(client, s_Pool.first + index - s_Slot.items);
	Slots_Plain(item, s_Slot.classType, s_Slot.slot, s_Slot.slot == Tf2Slot_Taunt ? s_Slot.place : 0, number);
	return Worn_FindChoice(client, Slots_Code(number, false)) == -1;
}

/** Where in s_Slot this pick is, -1 when it is not there (any more). */
static int Worn_Find(int client, int code)
{
	if (code == 0)
	{
		return -1;
	}
	int index = Worn_FindChoice(client, code);
	for (int i = 0; index == -1 && !Slots_CodeGold(code) && i < s_Pool.items; i++)
	{
		if (Fetch_PoolNumber(client, s_Pool.first + i) == Slots_CodePick(code))
		{
			index = s_Slot.items + i;
		}
	}
	return index;
}

static int Worn_FindChoice(int client, int code)
{
	for (int i = 0; i < s_Slot.items; i++)
	{
		if (Fetch_ChoiceCode(client, s_Slot.first + i) == code)
		{
			return i;
		}
	}
	return -1;
}

/** The player can wear this item of s_Slot next to what they have on already. */
public bool Worn_Fits(int index, any client)
{
	Tf2Item item;
	if (!Worn_At(client, index, item))
	{
		return false;
	}
	TFClassType cls = view_as<TFClassType>(item.classType);
	int place = TF2Econ_GetItemLoadoutSlot(item.defindex, cls);
	if (item.slot == Tf2Slot_Cosmetic)
	{
		return Hats_CanWear(item.defindex, cls) && Slots_HatFits(TF2Econ_GetItemEquipRegionMask(item.defindex),
			TF2Econ_GetItemEquipRegionGroupBits(item.defindex), s_iMask, s_iGroup, s_iHats) && !Worn_Has(client, item);
	}
	if (item.slot == Tf2Slot_Taunt)
	{
		return place >= TF2L_TAUNT_SLOT && !Worn_Has(client, item);
	}
	int slot = Tf2L_WeaponSlot(item.classType, place);
	return slot != -1 && slot == Slots_WeaponSlot(item.classType, item.slot) && Weapons_CanMake(item.defindex)
		&& (slot != 2 || Slots_WrenchFits(item.defindex, s_bBuildings, Worn_Melee(client)));
}

/** The same hat or taunt is in another slot. */
static bool Worn_Has(int client, const Tf2Item item)
{
	for (int i = 0; i < s_hWorn[client].Length; i++)
	{
		Tf2Item other;
		s_hWorn[client].GetArray(i, other, sizeof(other));
		if (other.slot == item.slot && other.defindex == item.defindex && StrEqual(other.titanTaunt, item.titanTaunt))
		{
			return true;
		}
	}
	return false;
}

/* --------------------------------- Engineer ------------------------------- */

bool Worn_HasBuildings(int client)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "obj_*")) != -1)
	{
		if (HasEntProp(entity, Prop_Send, "m_hBuilder") && GetEntPropEnt(entity, Prop_Send, "m_hBuilder") == client)
		{
			return true;
		}
	}
	return false;
}

/** The melee weapon the player's buildings were made with. */
static int Worn_Melee(int client)
{
	int weapon = GetPlayerWeaponSlot(client, 2);
	if (s_iMelee[client] != -1 || weapon == -1)
	{
		return s_iMelee[client];
	}
	return GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
}

/** The player has all of their weapons: remember the wrench. */
void Worn_SeeMelee(int client)
{
	int weapon = TF2_GetPlayerClass(client) == TFClass_Engineer ? GetPlayerWeaponSlot(client, 2) : -1;
	if (weapon != -1)
	{
		s_iMelee[client] = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	}
}

/* ---------------------------------- reads --------------------------------- */

/** The player got picks nobody told the log and the site about. Once per call. */
bool Worn_TakeNew(int client)
{
	bool fresh = s_bNew[client];
	s_bNew[client] = false;
	return fresh;
}

/** What a random slot of the class they play gave in this life (Slots_Code), 0 for nothing or another class. */
int Worn_PickOf(int client, const Tf2Random slot)
{
	int key = Slots_Key(slot.slot, slot.place);
	return s_iClass[client] == slot.classType && (s_iOpen[client] & (1 << key)) != 0 ? s_iPick[client][key] : 0;
}

/** The same as an item; false for nothing. */
bool Worn_Picked(int client, const Tf2Random slot, Tf2Item item)
{
	int code = Worn_PickOf(client, slot);
	s_Slot = slot;
	Fetch_FindPool(client, s_Slot, s_Pool);
	int index = Worn_Find(client, code);
	if (index == -1)
	{
		return false;
	}
	Worn_At(client, index, item);
	return true;
}
