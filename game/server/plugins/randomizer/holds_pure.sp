// Which class has a pose for which weapon of Randomizer (titantf/titan#2904). No game calls, so tests/test-randomizer-holds.sp
// can run it. compile-randomizer.sh puts it next to weapons.sp of the plugin, holds.patch uses it.
//
// A player's own game picks the pose from the weapon (`anim_slot` of items_game, else its script), and each class model has only
// the poses of its own weapons. Without one the class stands with its arms out (a T-pose). The server cannot change the
// pose of a weapon, so the class does not get that weapon. A weapon that is not in this list has a pose for every class.

#define HOLDS_SCOUT    (1 << 1) // the bit is the number of TFClassType
#define HOLDS_SNIPER   (1 << 2)
#define HOLDS_SOLDIER  (1 << 3)
#define HOLDS_MEDIC    (1 << 5)
#define HOLDS_PYRO     (1 << 7)
#define HOLDS_SPY      (1 << 8)
#define HOLDS_ENGINEER (1 << 9)
#define HOLDS_ALL      0x3FE

#define HOLDS_SLOT_PRIMARY 0 // WeaponSlot_Primary

/** The classes with a pose for this weapon in this slot of Randomizer, as bits. */
stock int Holds_Classes(int index, int slot)
{
	switch (index)
	{
		// Two hands (PRIMARY): the Spy has no such weapon.
		case 13, 772, 1103,                           // Scout: Scattergun, Baby Face's Blaster, Back Scatter
			18, 127, 228, 237, 414, 441, 513, 730, 1104, // Soldier: the rocket launchers
			21, 40, 215, 594, 1178,                      // Pyro: the flame throwers, Dragon's Fury
			20, 130, 265, 1150,                          // Demoman: the stickybomb launchers
			15, 41, 312, 424, 811,                       // Heavy: the miniguns
			141, 527, 588, 997,                          // Engineer: Frontier Justice, Widowmaker, Pomson 6000, Rescue Ranger
			17, 36, 305, 412,                            // Medic: the syringe guns, Crusader's Crossbow
			14, 230, 402, 526, 752, 1098:                // Sniper: the rifles
			return HOLDS_ALL & ~HOLDS_SPY;
		// Shotgun and Panic Attack: the Engineer's weapon as a primary, everybody else's as a secondary.
		case 199, 1153:
			return slot == HOLDS_SLOT_PRIMARY ? HOLDS_ALL & ~HOLDS_SPY : HOLDS_ALL;
		// ITEM1: the Soldier and the Medic have none.
		case 46, 163, 222, 812,                       // Scout: the drinks, Mad Milk, Flying Guillotine
			39, 351, 595, 740,                           // Pyro: the flare guns, Manmelter
			132, 172, 327,                               // Demoman: Eyelander, Skullcutter, Claidheamh Mor
			42, 159, 311, 1190,                          // Heavy: the food
			140, 58, 638:                                // Wrangler, Jarate, Sharp Dresser (a player's own look of the Knife)
			return HOLDS_ALL & ~HOLDS_SOLDIER & ~HOLDS_MEDIC;
		// ITEM2: another weapon, and another pose, on each of the three classes that have it.
		case 45, 448: return HOLDS_SCOUT;             // Force-A-Nature, Soda Popper
		case 56: return HOLDS_SNIPER;                 // Huntsman
		case 142: return HOLDS_ENGINEER;              // Gunslinger
		// Poses of one class.
		case 442: return HOLDS_SOLDIER;               // Righteous Bison
		case 1179: return HOLDS_PYRO;                 // Thermal Thruster
		case 735, 810: return HOLDS_SPY;              // Sapper, Red-Tape Recorder (an Engineer holds it like a toolbox)
	}
	return HOLDS_ALL;
}

stock bool Holds_Can(int index, int slot, int class)
{
	return (Holds_Classes(index, slot) & (1 << class)) != 0;
}

/**
 * The weapon a class gets when `index` was picked for everybody: that one, or a random one of `list` (the weapons of the
 * same slot) that the class has a pose for. -1 when the list has none: then the class gets no weapon in this slot.
 */
stock int Holds_Pick(int index, int slot, int class, ArrayList list)
{
	if (index == -1 || Holds_Can(index, slot, class))
		return index;

	int count = list ? list.Length : 0;
	int found = 0, pick = -1;
	for (int i = 0; i < count; i++)
	{
		int other = list.Get(i);
		// Each one that fits has the same chance, in one pass.
		if (Holds_Can(other, slot, class) && GetRandomInt(1, ++found) == 1)
			pick = other;
	}
	return pick;
}
