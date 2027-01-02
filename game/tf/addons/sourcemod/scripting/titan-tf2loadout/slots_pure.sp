// titan-tf2loadout: the rules of random slots (#2285): which item is next, when
// a slot gets a new one and when it keeps what it had. No game state here; tests
// in tests/tf2loadout-slots.sp.

/** Slots a class can set to random: primary, secondary, melee and watch, 3 cosmetics, 8 taunts. */
#define SLOTS_KEYS 15
#define SLOTS_COSMETIC 4
#define SLOTS_TAUNT 7
/** Items tried at random before all are looked at in turn. */
#define SLOTS_TRIES 32
/** The Golden Frying Pan is gold in its first style, and plain without one. */
#define SLOTS_GOLDEN_PAN 1071
/** TF2's number of its first taunt slot. */
#define TF2L_TAUNT_SLOT 11

/** A random slot of a loadout, as the site has it. */
enum struct Tf2Random
{
	int classType;
	Tf2Slot slot;
	/** 1 to 3 of a cosmetic, 1 to 8 of a taunt, 0 for a weapon. */
	int place;
	/** How many different items the site says it picks from. */
	int count;
	/** The plain items of the class count too (Tf2Pool). */
	bool everything;
	/** A weapon kept from MvM is picked for this slot: it wins. */
	bool kept;
	/** The item for when nothing can be picked, by its number in the player's items (Fetch_Get); -1 for none. */
	int normal;
	/** Its items with a look, a range of the player's choices (Fetch_GetChoice). */
	int first;
	int items;
}

/** The plain items of a class for one kind of slot: a range of the player's pool numbers (Fetch_PoolNumber). */
enum struct Tf2Pool
{
	int classType;
	Tf2Slot slot;
	int first;
	int items;
}

/** One number per slot of a class, -1 for a slot that can not be random. */
int Slots_Key(Tf2Slot slot, int place)
{
	switch (slot)
	{
		case Tf2Slot_Primary: return 0;
		case Tf2Slot_Secondary: return 1;
		case Tf2Slot_Melee: return 2;
		case Tf2Slot_Pda2: return 3;
		case Tf2Slot_Cosmetic: return place >= 1 && place <= TF2L_HATS ? SLOTS_COSMETIC + place - 1 : -1;
		case Tf2Slot_Taunt: return place >= 1 && place <= SLOTS_KEYS - SLOTS_TAUNT ? SLOTS_TAUNT + place - 1 : -1;
	}
	return -1;
}

/** A picked item as one number, never 0: its number on the site, and whether it is gold. */
int Slots_Code(int pick, bool australium)
{
	return pick * 2 + (australium ? 2 : 1);
}

int Slots_CodePick(int code)
{
	return (code - 1) / 2;
}

bool Slots_CodeGold(int code)
{
	return code > 0 && code % 2 == 0;
}

/**
 * A weapon slot in MvM keeps its item from the first wave on, and as soon as the player bought an upgrade: those are
 * bought for the weapon they have. Hats and taunts change at every spawn.
 */
bool Slots_Keeps(bool mvm, Tf2Slot slot, bool waveBegan, bool upgraded)
{
	return mvm && Tf2L_IsWeapon(slot) && (waveBegan || upgraded);
}

/**
 * This slot gets a random item now. Not a weapon while the random loadout event (#212) gives them, one the player keeps
 * from MvM or wants their own in (`own`), nor one this mode gives none of.
 */
bool Slots_Rolls(Tf2Slot slot, PvpOff off, bool event, bool kept, bool own)
{
	return Tf2L_GivesIn(slot, off) && (!Tf2L_IsWeapon(slot) || !(event || kept || own));
}

/** The mission started again from its first wave, with nothing bought: `begun` is the last wave that began in it. */
bool Slots_IsNewRun(int begun, int wave)
{
	return begun > 1 && wave == 1;
}

/** The weapon slot (GetPlayerWeaponSlot) a random slot of the site fills; -1 for a hat or taunt. */
int Slots_WeaponSlot(int classType, Tf2Slot slot)
{
	switch (slot)
	{
		case Tf2Slot_Primary: return Tf2L_WeaponSlot(classType, 0);
		case Tf2Slot_Secondary: return Tf2L_WeaponSlot(classType, 1);
		case Tf2Slot_Melee: return Tf2L_WeaponSlot(classType, 2);
		case Tf2Slot_Pda2: return Tf2L_WeaponSlot(classType, 6);
	}
	return -1;
}

/** A hat (its equip regions) shares no place on the body with those that are on. */
bool Slots_HatFits(int mask, int group, const int[] onMask, const int[] onGroup, int on)
{
	for (int i = 0; i < on; i++)
	{
		if (Tf2L_Clash(onMask[i], onGroup[i], mask, group))
		{
			return false;
		}
	}
	return on < TF2L_HATS;
}

/** An Engineer with buildings does not go from the Gunslinger to another wrench or back: TF2 would take their sentry. */
bool Slots_WrenchFits(int defindex, bool buildings, int now)
{
	return !buildings || (defindex == RAND_GUNSLINGER) == (now == RAND_GUNSLINGER);
}

/** The item with this number can be picked now. */
typedef SlotsFits = function bool (int index, any data);

static bool Slots_Ask(SlotsFits fits, int index, any data)
{
	bool result = false;
	Call_StartFunction(null, fits);
	Call_PushCell(index);
	Call_PushCell(data);
	Call_Finish(result);
	return result;
}

/**
 * One of `total` items, all with the same chance: by its number, -1 when none fits. `last`: the one they had before (-1
 * for none), which comes again only when it is the only one that fits.
 */
int Slots_Draw(int total, int last, SlotsFits fits, any data)
{
	if (total <= 0)
	{
		return -1;
	}
	for (int i = 0; i < SLOTS_TRIES; i++)
	{
		int index = Slots_Roll(total);
		if (index != last && Slots_Ask(fits, index, data))
		{
			return index;
		}
	}
	// Few fit: all of them in turn, from any one on.
	int start = Slots_Roll(total);
	for (int i = 0; i < total; i++)
	{
		int index = (start + i) % total;
		if (index != last && Slots_Ask(fits, index, data))
		{
			return index;
		}
	}
	return last >= 0 && last < total && Slots_Ask(fits, last, data) ? last : -1;
}

static int Slots_Roll(int total)
{
	return (GetURandomInt() & 0x7FFFFFFF) % total;
}

/** "Primary", "Cosmetic 2" for the menu and the log. */
void Slots_Name(Tf2Slot slot, int place, char[] name, int maxlen)
{
	static const char names[][] = {
		"", "Primary", "Secondary", "Melee", "PDA", "Watch", "Building", "Cosmetic", "Taunt"
	};
	strcopy(name, maxlen, names[view_as<int>(slot)]);
	if (place > 0)
	{
		Format(name, maxlen, "%s %d", name, place);
	}
}

/** The number of a stock weapon in a backpack: its name is known by that one (Rand_Name). Any other item keeps its own. */
int Slots_StockTwin(int defindex)
{
	static const int twins[] = {
		190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 199, 199, 199, 200, 201, 202, 203, 204, 205, 206, 207, 208, 209,
		209, 210, -1, -1, -1, -1, 211, 212
	};
	return defindex >= 0 && defindex < sizeof(twins) && twins[defindex] != -1 ? twins[defindex] : defindex;
}

/** One of the plain items. */
void Slots_Plain(Tf2Item item, int classType, Tf2Slot slot, int place, int number)
{
	Tf2Item plain;
	plain.classType = classType;
	plain.slot = slot;
	plain.place = place;
	plain.defindex = number;
	plain.pick = number;
	plain.style = number == SLOTS_GOLDEN_PAN ? 0 : -1;
	plain.quality = -1;
	item = plain;
}

/** The slot's settings as one number, for the signature: what it picks from, not what it picked. */
int Slots_Sign(const Tf2Random slot)
{
	int sum = slot.classType * 9 + view_as<int>(slot.slot);
	sum = sum * 31 + slot.place;
	sum = sum * 31 + (slot.everything ? 1 : 0);
	return sum * 31 + slot.items + 7;
}

/** The same item with the same look (#7007). What it counted since is no difference. */
bool Slots_IsSame(const Tf2Item a, const Tf2Item b)
{
	if (a.classType != b.classType || a.slot != b.slot || a.defindex != b.defindex || a.custom != b.custom || a.skin != b.skin
		|| a.wear != b.wear || a.unusual != b.unusual || a.australium != b.australium || a.festive != b.festive
		|| a.killstreak != b.killstreak || a.sheen != b.sheen || a.killstreaker != b.killstreaker || a.paint != b.paint
		|| a.paint2 != b.paint2 || a.style != b.style || a.quality != b.quality || a.counterCount != b.counterCount
		|| a.partCount != b.partCount || a.spellCount != b.spellCount)
	{
		return false;
	}
	for (int i = 0; i < a.counterCount; i++)
	{
		if (a.counterTypes[i] != b.counterTypes[i])
		{
			return false;
		}
	}
	for (int i = 0; i < a.partCount; i++)
	{
		if (a.partTypes[i] != b.partTypes[i])
		{
			return false;
		}
	}
	for (int i = 0; i < a.spellCount; i++)
	{
		if (a.spellAttrs[i] != b.spellAttrs[i] || a.spellValues[i] != b.spellValues[i])
		{
			return false;
		}
	}
	return true;
}
