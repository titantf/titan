// titan-tf2loadout: pure rules (#1726). What an item of the site's answer is,
// which weapon slot it takes, which hats go together. No game state here (tests/test-titan-tf2loadout.sp).

#include <titan/loadout-off>

/** Weapon slots of a player this plugin fills: primary, secondary, melee, (3 unused), a Spy's watch. */
#define TF2L_SLOTS 5
/** Most hats on a player, as in TF2. */
#define TF2L_HATS 3
/** Halloween spells: item attributes 1004 to 1009. */
#define TF2L_SPELLS 6
#define TF2L_SPELL_FIRST 1004
#define TF2L_SPELL_LAST  1009
/** TF2's numbers of three of its qualities. */
#define TF2L_UNUSUAL 5
#define TF2L_UNIQUE  6
#define TF2L_STRANGE 11
/** Most Strange Parts on a weapon, as in TF2 (#1911). */
#define TF2L_PARTS 3
/** Most things a Strange item counts by itself. */
#define TF2L_COUNTERS 3
/** What a Strange item counts, by TF2's numbers (its kill eater score types): kills on players, "Robots Destroyed". */
#define TF2L_KILLS  0
#define TF2L_ROBOTS 39
/** The Strange Parts that are no kills. The others are in Tf2L_KillCounts and Tf2L_RobotCounts. */
#define TF2L_BUILDINGS    19
#define TF2L_REFLECTS     20
#define TF2L_EXTINGUISHED 32
#define TF2L_SAPPERS      36
#define TF2L_TANKS        61
#define TF2L_DAMAGE       82
#define TF2L_HEALING      84
#define TF2L_HITS         94
/** "Unusual-Wearing Player Kills": looked up only for a weapon with this part. */
#define TF2L_UNUSUAL_WORN 78
/** From this many kills on a killstreak counts as one that was ended. */
#define TF2L_STREAK 5
/** Above every one of those numbers. */
#define TF2L_TYPES  1024
/** No count goes above this: it is a whole number of 32 bits in TF2. */
#define TF2L_COUNT_MAX 2000000000
/** Level of an item in any other quality than Unique and Unusual: how a dropped one is known as ours (#1886). */
#define TF2L_LEVEL 99

/** `slot` of an item in the site's answer. */
enum Tf2Slot
{
	Tf2Slot_None = 0,
	Tf2Slot_Primary,
	Tf2Slot_Secondary,
	Tf2Slot_Melee,
	Tf2Slot_Pda,
	Tf2Slot_Pda2,
	Tf2Slot_Building,
	Tf2Slot_Cosmetic,
	Tf2Slot_Taunt
};

/** One item of a player's loadout. 0 or false is "none", for `quality` and `style` it is -1. */
enum struct Tf2Item
{
	int classType;
	Tf2Slot slot;
	int defindex;
	int skin;
	/** 1 Factory New to 5 Battle Scarred. */
	int wear;
	int unusual;
	bool australium;
	bool festive;
	int killstreak;
	int sheen;
	int killstreaker;
	int paint;
	/** The BLU colour of a paint with two. */
	int paint2;
	int style;
	/** TF2's number of the quality chosen on titan.tf (#1886). */
	int quality;
	/** Kills with it so far, of a Strange weapon. */
	int kills;
	/** What a Strange item counts by itself (#1911), the main one first, and how many so far. */
	int counterCount;
	int counterTypes[TF2L_COUNTERS];
	int counterCounts[TF2L_COUNTERS];
	/** Its Strange Parts: what each counts and how many so far. */
	int partCount;
	int partTypes[TF2L_PARTS];
	int partCounts[TF2L_PARTS];
	int spellCount;
	int spellAttrs[TF2L_SPELLS];
	float spellValues[TF2L_SPELLS];
	/** Slot of a taunt, 1 to 8 (#2014); 0 for anything else. */
	int place;
	/** Slug of a taunt of our own, "" for one of TF2. */
	char titanTaunt[24];
	/** Its number on the site, of an item a random slot picks from (#2285). */
	int pick;
	int custom; // 1 and up: its number in the list of custom weapons (#886), 0 for none
}

/** What the Strange Parts ask about a kill on a player (#1911). */
enum struct Tf2Kill
{
	/** TF2's number of the victim's class. */
	int victimClass;
	bool headshot;
	bool tauntKill;
	bool gibbed;
	/** As in player_death: 0 none, 1 mini-crit, 2 crit. */
	int crit;
	bool domination;
	bool revenge;
	/** The killstreak the victim had. */
	int streakEnded;
	bool airborne;
	bool submerged;
	bool cloaked;
	bool fullCharge;
	bool burning;
	bool taunting;
	bool unusual;
	/** They carried the Intelligence, or stood on a point or by a cart they could take. */
	bool defended;
	bool killerAlive;
	int killerHealth;
	int killerMaxHealth;
	bool killerUbered;
	bool killerBlastJumping;
	float distance;
	bool halloween;
	bool fullMoon;
	/** The round is won, and not by the victim's team. */
	bool victory;
}

/** The loadout in use for one class. */
enum struct Tf2Loadout
{
	int classType;
	char slug[24];
	char name[64];
}

Tf2Slot Tf2L_SlotOf(const char[] name)
{
	static const char names[][] = {
		"", "primary", "secondary", "melee", "pda", "pda2", "building", "cosmetic", "taunt"
	};
	for (int i = 1; i < sizeof(names); i++)
	{
		if (StrEqual(name, names[i]))
		{
			return view_as<Tf2Slot>(i);
		}
	}
	return Tf2Slot_None;
}

/**
 * The weapon slot (GetPlayerWeaponSlot) of an item in TF2's loadout slot
 * `loadoutSlot` for this class; -1 for one the player keeps their own of: a
 * Spy's Sapper and Disguise Kit, an Engineer's PDAs and toolbox (Tf2L_DressSlot).
 */
int Tf2L_WeaponSlot(int classType, int loadoutSlot)
{
	if (classType == 8)
	{
		switch (loadoutSlot)
		{
			case 0, 1: return 0; // the revolver is "secondary" in the loadout and the first weapon in the game
			case 2: return 2;
			case 6: return 4;    // the watch
		}
		return -1;
	}
	return loadoutSlot >= 0 && loadoutSlot <= 2 ? loadoutSlot : -1;
}

/** Neither a hat nor a taunt. */
bool Tf2L_IsWeapon(Tf2Slot slot)
{
	return slot != Tf2Slot_Cosmetic && slot != Tf2Slot_Taunt;
}

/** The bit of primary, secondary or melee (titan/own-weapon); 0 for any other slot, a Spy's watch too. */
int Tf2L_SlotBit(int slot)
{
	return slot >= 0 && slot <= 2 ? 1 << slot : 0;
}

/** The loadout fills this weapon slot: the player does not want their own weapon there (`ownSlots`, #1851). */
bool Tf2L_FillsSlot(int slot, int ownSlots)
{
	return slot != -1 && (Tf2L_SlotBit(slot) & ownSlots) == 0;
}

/** A hat or other cosmetic (TF2's loadout slots head, misc and misc2). */
bool Tf2L_IsHatSlot(int loadoutSlot)
{
	return loadoutSlot == 7 || loadoutSlot == 8 || loadoutSlot == 10;
}

/** The value of the wear attribute (TF2 has five: 0.2 is Factory New, 1.0 Battle Scarred). */
float Tf2L_Wear(int wear)
{
	if (wear < 1)
	{
		return 0.2;
	}
	return wear >= 5 ? 1.0 : 0.2 * float(wear);
}

/** The style to set, -1 for none: an Australium weapon is gold in its style 1. */
int Tf2L_Style(int style, bool australium)
{
	return style == -1 && australium ? 1 : style;
}

/** Quality of the made item: the one chosen (#1886), else Unusual with an effect and Unique without. */
int Tf2L_Quality(int quality, int unusual)
{
	if (quality >= 0)
	{
		return quality;
	}
	return unusual > 0 ? TF2L_UNUSUAL : TF2L_UNIQUE;
}

/** Level of the made item. */
int Tf2L_Level(int quality)
{
	return quality == TF2L_UNUSUAL || quality == TF2L_UNIQUE ? 1 : TF2L_LEVEL;
}

/** A Strange weapon counts the kills made with it; a watch, a hat and a taunt make none. */
bool Tf2L_CountsKills(int quality, Tf2Slot slot)
{
	return quality == TF2L_STRANGE && (slot == Tf2Slot_Primary || slot == Tf2Slot_Secondary || slot == Tf2Slot_Melee);
}

/** An item number and what it counts as one number. */
int Tf2L_CountKey(int defindex, int type)
{
	return defindex * TF2L_TYPES + type;
}

int Tf2L_KeyDefindex(int key)
{
	return key / TF2L_TYPES;
}

int Tf2L_KeyType(int key)
{
	return key % TF2L_TYPES;
}

/** Two counts together, TF2L_COUNT_MAX at most. */
int Tf2L_Sum(int count, int add)
{
	return add > TF2L_COUNT_MAX - count ? TF2L_COUNT_MAX : count + add;
}

/** A robot of MvM was destroyed by a defender: the robots are the bots on BLU. A Dead Ringer's fake death is none. */
bool Tf2L_IsRobotKill(bool mvm, bool bot, int team, int attackerTeam, bool feigned)
{
	return mvm && bot && team == 3 && attackerTeam == 2 && !feigned;
}

/** The part that counts kills on players of this class ("Scouts Killed"), 0 for none. */
int Tf2L_ClassPart(int classType)
{
	static const int parts[] = { 0, 10, 11, 12, 13, 18, 14, 15, 16, 17 };
	return classType > 0 && classType < sizeof(parts) ? parts[classType] : 0;
}

/** This kill on a player counts for the Strange Part, by TF2's own rules (CTFGameRules::PlayerKilled). */
bool Tf2L_KillCounts(int type, const Tf2Kill kill)
{
	switch (type)
	{
		case 10, 11, 12, 13, 14, 15, 16, 17, 18: return Tf2L_ClassPart(kill.victimClass) == type;
		case 21: return kill.headshot;
		case 22: return kill.airborne;
		case 23: return kill.gibbed;
		case 27: return kill.fullMoon;
		case 28: return kill.domination;
		case 30: return kill.revenge;
		case 31: return !kill.killerAlive;
		case 33: return kill.crit == 2;
		case 34: return kill.killerBlastJumping;
		case 37: return kill.victimClass == 8 && kill.cloaked;
		case 38: return kill.victimClass == 5 && kill.fullCharge;
		case 44: return kill.killerHealth > 0 && kill.killerHealth * 10 <= kill.killerMaxHealth;
		case 45: return kill.halloween;
		case 47: return kill.defended;
		case 48: return kill.submerged;
		case 49: return kill.killerUbered;
		case 62: return kill.killerAlive && kill.distance >= 2000.0;
		case 67: return kill.victory;
		case 77: return kill.tauntKill;
		case TF2L_UNUSUAL_WORN: return kill.unusual;
		case 79: return kill.burning;
		case 80: return kill.streakEnded >= TF2L_STREAK;
		case 85: return kill.killerAlive && kill.distance <= 72.0;
		case 88: return kill.killerHealth >= kill.killerMaxHealth;
		case 89: return kill.taunting;
		case 93: return kill.crit == 0;
	}
	return false;
}

/** A robot of MvM counts for the Strange Part. The other parts for kills count players only, as in TF2. */
bool Tf2L_RobotCounts(int type, int classType, bool giant, bool halloween)
{
	switch (type)
	{
		case TF2L_ROBOTS: return true;
		case 40: return giant;
		case 46: return halloween;
		case 68: return classType == 1;
		case 74: return classType == 8;
	}
	return false;
}

/** Damage as a count: whole points, `most` at most. */
int Tf2L_Damage(float damage, int most)
{
	if (damage >= float(most))
	{
		return most;
	}
	return damage > 0.0 ? RoundToFloor(damage) : 0;
}

/** The quality's name as TF2 says it, for the log. */
void Tf2L_QualityName(int quality, char[] name, int maxlen)
{
	static const char names[][] = {
		"Normal", "Genuine", "", "Vintage", "", "Unusual", "Unique", "Community", "Valve", "Self-Made", "", "Strange", "",
		"Haunted", "Collector's", "Decorated"
	};
	if (quality < 0 || quality >= sizeof(names) || names[quality][0] == '\0')
	{
		FormatEx(name, maxlen, "quality %d", quality);
		return;
	}
	strcopy(name, maxlen, names[quality]);
}

/** Two hats share a place on the body: one's region is in a group the other rules out. */
bool Tf2L_Clash(int maskA, int groupA, int maskB, int groupB)
{
	return (maskA & groupB) != 0 || (groupA & maskB) != 0;
}

/**
 * Which of the player's own hats stay next to the loadout's: those that clash
 * with none of these, up to three hats in all. Returns one bit per own hat.
 */
int Tf2L_KeepHats(const int[] ours, const int[] oursGroup, int ourCount, const int[] own, const int[] ownGroup, int ownCount)
{
	int keep = 0;
	int total = ourCount;
	for (int i = 0; i < ownCount && total < TF2L_HATS; i++)
	{
		bool clash = false;
		for (int j = 0; j < ourCount && !clash; j++)
		{
			clash = Tf2L_Clash(ours[j], oursGroup[j], own[i], ownGroup[i]);
		}
		if (!clash)
		{
			keep |= 1 << i;
			total++;
		}
	}
	return keep;
}

/** No robot or boss, by the custom model and the model of the body. `skin`: that model is their own skin. `mode`: a mode with its own rules. */
bool Tf2L_FitsBody(const char[] custom, const char[] body, bool skin, bool mode)
{
	return skin || (StrContains(custom, "models/bots/", false) != 0 && (mode ? custom[0] == '\0' && StrContains(body, "models/player/", false) == 0
		: StrContains(body, "models/bots/", false) != 0));
}

/** An item from the player's TF2 backpack has a number there: not a stock item, and not one a plugin made. */
bool Tf2L_IsRealItem(int idLow, int idHigh)
{
	return !(idLow == 0 && idHigh == 0) && !(idLow == -1 && idHigh == -1);
}

/**
 * What lies on the ground came from this plugin: a weapon of an account, but of no backpack, that is Unique, Unusual or
 * of our level. A player's stock weapon is Normal and level 1.
 */
bool Tf2L_IsOurDrop(int quality, int level, int account, int idLow, int idHigh)
{
	return account != 0 && (quality == TF2L_UNUSUAL || quality == TF2L_UNIQUE || level == TF2L_LEVEL)
		&& !Tf2L_IsRealItem(idLow, idHigh);
}

/**
 * The item is given while loadout weapons are off for this reason. Hats and the taunt are looks: always. Melee only:
 * the melee weapon and the watch too.
 */
bool Tf2L_GivesIn(Tf2Slot slot, PvpOff off)
{
	if (off == PvpOff_Medieval || off == PvpOff_Melee)
	{
		return slot != Tf2Slot_Primary && slot != Tf2Slot_Secondary;
	}
	return off == PvpOff_None || slot == Tf2Slot_Cosmetic || slot == Tf2Slot_Taunt;
}

/** A weapon of the loadout that stays off for this reason (#2656). */
bool Tf2L_IsRefused(Tf2Slot slot, PvpOff off)
{
	return slot != Tf2Slot_None && Tf2L_IsWeapon(slot) && !Tf2L_GivesIn(slot, off);
}

/** What the chat says about it, "" when nothing is off. */
void Tf2L_RefusedText(PvpOff off, char[] text, int maxlen)
{
	char reason[64];
	Pvp_Reason(off, reason, sizeof(reason));
	if (off == PvpOff_None || off == PvpOff_Mode)
	{
		strcopy(text, maxlen, off == PvpOff_None ? "" : "This mode gives everyone its own weapons. Your loadout's hats and taunts still work.");
	}
	else
	{
		FormatEx(text, maxlen, Tf2L_GivesIn(Tf2Slot_Melee, off) ? "A TF2 loadout gives no primary or secondary weapon here: %s."
			: "You get the hats and taunts of a TF2 loadout here, not its weapons: %s.", reason);
	}
}

/** The particle system of the unusual taunt effect `id`. False: not a taunt effect we know. */
bool Tf2L_TauntEffect(int id, char[] effect, int maxlen)
{
	effect[0] = '\0';
	for (int i = 0; i < sizeof(g_iTauntEffects); i++)
	{
		if (g_iTauntEffects[i] == id)
		{
			strcopy(effect, maxlen, g_sTauntEffects[i]);
			return true;
		}
	}
	return false;
}

/** The unusual effect of a taunt has one particle system per team: the one for `team` (3 is BLU). */
void Tf2L_TeamEffect(char[] effect, int maxlen, int team)
{
	ReplaceString(effect, maxlen, team == 3 ? "teamcolor_red" : "teamcolor_blue", team == 3 ? "teamcolor_blue" : "teamcolor_red");
}

/** This item is the taunt in taunt slot `place` of the class. */
bool Tf2L_IsTauntAt(const Tf2Item item, int classType, int place)
{
	return item.classType == classType && item.slot == Tf2Slot_Taunt && item.place == place;
}

/** The item as one number, to tell a changed loadout from any other loadout edit. What it counted is no change, another part is. */
int Tf2L_Sign(const Tf2Item item)
{
	int sum = item.classType * 9 + view_as<int>(item.slot);
	sum = sum * 31 + item.defindex;
	sum = sum * 31 + item.skin;
	sum = sum * 31 + item.wear;
	sum = sum * 31 + item.unusual;
	sum = sum * 31 + (item.australium ? 2 : 0) + (item.festive ? 1 : 0);
	sum = sum * 31 + item.killstreak;
	sum = sum * 31 + item.sheen;
	sum = sum * 31 + item.killstreaker;
	sum = sum * 31 + item.paint;
	sum = sum * 31 + item.paint2;
	sum = sum * 31 + item.style;
	sum = sum * 31 + item.quality;
	sum = sum * 31 + item.place;
	for (int i = 0; item.titanTaunt[i] != '\0'; i++)
	{
		sum = sum * 31 + item.titanTaunt[i];
	}
	for (int i = 0; i < item.partCount; i++)
	{
		sum = sum * 31 + item.partTypes[i];
	}
	for (int i = 0; i < item.spellCount; i++)
	{
		sum = sum * 31 + item.spellAttrs[i] * 8 + RoundToNearest(item.spellValues[i]);
	}
	return sum;
}
