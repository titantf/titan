// titan-mvm: a slot's bought upgrades follow the player's weapon in it (titantf/titan#1647). Used by
// autoupgrade-carry.sp. Pure rules, so tests/test-titan-mvm-upgrade-carry.sp includes this file on its own.
// Needs <sourcemod> and autoupgrade-lost-pure.sp.
//
// TF2's list of bought upgrades names the item each one is on. When a robot weapon, a giant's, a Legend's or
// one from the Titan loadout takes a slot, the entries of the player's own item there get its number, and so
// do those of a custom weapon that was in the slot before. When the own item is back they get its number
// again. What the new item cannot take leaves the list, and its price is cash once. An upgrade that TF2 sold
// for the item itself stays: the station's own list is only asked about the ones that come from another item.

/** Marks the two unused bytes of an entry in TF2's list, with the number of the upgrade's definition. */
#define CARRY_MARK 0xA000
#define CARRY_MARK_MOST 0xFFF

/** A custom weapon a player had on this map: its item number is not one of their own loadout. */
enum struct CarryUsed
{
	int account;
	int class;
	int slot;
	int item;
}

/** What a change of weapon did. */
enum struct CarrySum
{
	/** How many entries got another item's number, and the item of the first. */
	int moved;
	int from;
	/** On the weapon now, and what was paid for them. */
	int kept;
	int worth;
	/** Did not fit: how many, and the cash that comes back. */
	int refused;
	int cash;
}

int AutoCarry_Mark(int id)
{
	return CARRY_MARK | id;
}

/**
 * The cash after the station's refund. TF2 counts it again without Fast mode's bonus (#2602): `whole` is TF2's
 * count (`given`) with the bonus. The same cash as before means that TF2 did not refund, so nothing is added,
 * unless the upgrades are gone (`sold`): then the player had spent exactly the bonus.
 */
int AutoCarry_RespecCash(int before, int given, int whole, bool sold)
{
	return given == before && !sold ? before : whole;
}

/** The definition an entry was marked with, -1 for none (`count` definitions are known). */
int AutoCarry_MarkId(int mark, int count)
{
	int id = mark & CARRY_MARK_MOST;
	return (mark & ~CARRY_MARK_MOST) == CARRY_MARK && id < count ? id : -1;
}

/** Notes a custom weapon once. */
void AutoCarry_Use(ArrayList used, int account, int class, int slot, int item)
{
	CarryUsed one;
	for (int i = 0; i < used.Length; i++)
	{
		used.GetArray(i, one, sizeof(one));
		if (one.account == account && one.class == class && one.slot == slot && one.item == item)
		{
			return;
		}
	}
	one.account = account;
	one.class = class;
	one.slot = slot;
	one.item = item;
	used.PushArray(one, sizeof(one));
}

/** The numbers of the custom weapons this player had in the slot. */
ArrayList AutoCarry_UsedIn(ArrayList used, int account, int class, int slot)
{
	ArrayList items = new ArrayList();
	CarryUsed one;
	for (int i = 0; i < used.Length; i++)
	{
		used.GetArray(i, one, sizeof(one));
		if (one.account == account && one.class == class && one.slot == slot)
		{
			items.Push(one.item);
		}
	}
	return items;
}

/** The class's upgrades on an item of `from` are on `to` now. `which` gets their places in the list. */
void AutoCarry_Retag(ArrayList bought, int class, ArrayList from, int to, ArrayList which, CarrySum sum)
{
	LostEntry entry;
	for (int i = 0; i < bought.Length; i++)
	{
		bought.GetArray(i, entry, sizeof(entry));
		if (entry.class != class || entry.item == to || entry.item == LOST_BODY || AutoLost_IsCanteen(entry.item)
			|| from.FindValue(entry.item) == -1)
		{
			continue;
		}
		if (sum.moved++ == 0)
		{
			sum.from = entry.item;
		}
		bought.Set(i, to, LostEntry::item);
		which.Push(i);
	}
}

/**
 * Whether the station's list is asked about this place: only when it came from another item. TF2 sells an
 * upgrade without asking it, so one bought for this item (by auto-upgrade) would go again at every resupply.
 */
bool AutoCarry_Asks(ArrayList came, int place)
{
	return came.FindValue(place) != -1;
}

/** The places in the list of everything the class has on this item. */
void AutoCarry_On(ArrayList bought, int class, int item, ArrayList which)
{
	LostEntry entry;
	which.Clear();
	for (int i = 0; i < bought.Length; i++)
	{
		bought.GetArray(i, entry, sizeof(entry));
		if (entry.class == class && entry.item == item)
		{
			which.Push(i);
		}
	}
}

/** Of `which`, the ones in `refused` (both in list order) leave the list and are paid back. */
void AutoCarry_PayBack(ArrayList bought, ArrayList which, ArrayList refused, CarrySum sum)
{
	for (int i = 0; i < which.Length; i++)
	{
		int cost = bought.Get(which.Get(i), LostEntry::cost);
		if (refused.FindValue(which.Get(i)) == -1)
		{
			sum.kept++;
			sum.worth += cost;
		}
		else
		{
			sum.refused++;
			sum.cash += cost;
		}
	}
	for (int i = refused.Length - 1; i >= 0; i--)
	{
		bought.Erase(refused.Get(i));
	}
}
