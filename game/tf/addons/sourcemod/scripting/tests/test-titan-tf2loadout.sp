// titan-tf2loadout/pure.sp and titan/loadout-off (titantf/titan#1726). The random
// loadout event is in tf2loadout-random.sp, random slots in tf2loadout-slots.sp,
// a site that is away and weapons that are off in tf2loadout-late.sp.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/ask-again>
#include "harness.sp"
#include "../titan-tf2loadout/effects_data.sp"
#include "../titan-tf2loadout/pure.sp"
#include "../titan-tf2loadout/counters_pure.sp"
#include "../titan-tf2loadout/random_data.sp"
#include "../titan-tf2loadout/random_pure.sp"
#include "../titan-tf2loadout/slots_pure.sp"

public Plugin myinfo =
{
	name = "test-titan-tf2loadout",
	author = "Titan",
	description = "Tests for titan-tf2loadout's rules",
	version = "1.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-tf2loadout");
	Tests_Run("slots", Test_Slots);
	Tests_Run("use my own TF2 weapon", Test_OwnSlots);
	Tests_Run("looks", Test_Looks);
	Tests_Run("qualities", Test_Qualities);
	Tests_Run("strange counts", Test_Counts);
	Tests_Run("strange ranks", Test_Ranks);
	Tests_Run("strange counters", Test_Counters);
	Tests_Run("robots", Test_Robots);
	Tests_Run("strange parts on robots", Test_RobotParts);
	Tests_Run("strange parts on players", Test_KillParts);
	Tests_Run("strange parts by class", Test_ClassParts);
	Tests_Run("damage dealt", Test_Damage);
	Tests_Run("hats", Test_Hats);
	Tests_Run("drops", Test_Drops);
	Tests_Run("off", Test_Off);
	Tests_Run("whose body", Test_FitsBody);
	Tests_Run("changes", Test_Changes);
	Tests_Run("asked again until the site answers", Test_AskWait);
	Tests_Run("weapons that are off", Test_Refused);
	Tests_Run("why weapons are off", Test_RefusedText);
	Tests_Run("taunt slots", Test_TauntSlots);
	Tests_Run("random weapons", Test_RandomTable);
	Tests_Run("random pick", Test_RandomPick);
	Tests_Run("random health and ammo", Test_RandomShares);
	Tests_Run("random modes", Test_RandomModes);
	Tests_Run("random slots: keys", Test_RandomKeys);
	Tests_Run("random slots: weapon slots", Test_RandomWeaponSlots);
	Tests_Run("random slots: codes", Test_RandomCodes);
	Tests_Run("random slots: no repeat", Test_RandomDraw);
	Tests_Run("random slots: only what fits", Test_RandomFits);
	Tests_Run("random slots: hats", Test_RandomHats);
	Tests_Run("random slots: MvM", Test_RandomMvm);
	Tests_Run("random slots: event and modes", Test_RandomRolls);
	Tests_Run("random slots: wrench", Test_RandomWrench);
	Tests_Run("random slots: names", Test_RandomNames);
	Tests_Run("random slots: plain items", Test_RandomPlain);
	Tests_Run("random slots: signature", Test_RandomSign);
	Tests_Run("the weapon that the player has is the one of the loadout", Test_IsSame);
	Tests_End();
}

public void Test_Slots()
{
	AssertEq("primary", view_as<int>(Tf2L_SlotOf("primary")), view_as<int>(Tf2Slot_Primary));
	AssertEq("watch", view_as<int>(Tf2L_SlotOf("pda2")), view_as<int>(Tf2Slot_Pda2));
	AssertEq("hat", view_as<int>(Tf2L_SlotOf("cosmetic")), view_as<int>(Tf2Slot_Cosmetic));
	AssertEq("taunt", view_as<int>(Tf2L_SlotOf("taunt")), view_as<int>(Tf2Slot_Taunt));
	AssertEq("unknown", view_as<int>(Tf2L_SlotOf("action")), view_as<int>(Tf2Slot_None));
	AssertEq("empty", view_as<int>(Tf2L_SlotOf("")), view_as<int>(Tf2Slot_None));

	AssertEq("soldier secondary", Tf2L_WeaponSlot(3, 1), 1);
	AssertEq("engineer PDA stays", Tf2L_WeaponSlot(9, 5), -1);
	AssertEq("engineer toolbox stays", Tf2L_WeaponSlot(9, 4), -1);
	AssertEq("spy revolver", Tf2L_WeaponSlot(8, 1), 0);
	AssertEq("spy knife", Tf2L_WeaponSlot(8, 2), 2);
	AssertEq("spy sapper stays", Tf2L_WeaponSlot(8, 4), -1);
	AssertEq("spy disguise kit stays", Tf2L_WeaponSlot(8, 5), -1);
	AssertEq("spy watch", Tf2L_WeaponSlot(8, 6), 4);
	AssertEq("not for this class", Tf2L_WeaponSlot(1, -1), -1);

	AssertTrue("head", Tf2L_IsHatSlot(7));
	AssertTrue("misc", Tf2L_IsHatSlot(8));
	AssertTrue("misc2", Tf2L_IsHatSlot(10));
	AssertTrue("action is no hat", !Tf2L_IsHatSlot(9));
	AssertTrue("taunt is no hat", !Tf2L_IsHatSlot(11));
}

/** #1851: a slot in which the player wants their own weapon gets none of the loadout. */
public void Test_OwnSlots()
{
	AssertTrue("nothing chosen: filled", Tf2L_FillsSlot(0, 0) && Tf2L_FillsSlot(1, 0) && Tf2L_FillsSlot(2, 0));
	AssertTrue("own primary: not filled", !Tf2L_FillsSlot(0, 1));
	AssertTrue("own primary: the others are", Tf2L_FillsSlot(1, 1) && Tf2L_FillsSlot(2, 1));
	AssertTrue("own secondary and melee", Tf2L_FillsSlot(0, 6) && !Tf2L_FillsSlot(1, 6) && !Tf2L_FillsSlot(2, 6));
	AssertTrue("a Spy's watch is not one of the three", Tf2L_FillsSlot(4, 7));
	AssertTrue("no weapon slot", !Tf2L_FillsSlot(-1, 0));
	AssertEq("melee bit", Tf2L_SlotBit(2), 4);
	AssertEq("no bit for the watch", Tf2L_SlotBit(4), 0);
	AssertTrue("a watch is a weapon here", Tf2L_IsWeapon(Tf2Slot_Pda2));
	AssertTrue("a hat and a taunt are not", !Tf2L_IsWeapon(Tf2Slot_Cosmetic) && !Tf2L_IsWeapon(Tf2Slot_Taunt));
}

public void Test_Looks()
{
	AssertTrue("factory new", FloatAbs(Tf2L_Wear(1) - 0.2) < 0.001);
	AssertTrue("field-tested", FloatAbs(Tf2L_Wear(3) - 0.6) < 0.001);
	AssertTrue("battle scarred", FloatAbs(Tf2L_Wear(5) - 1.0) < 0.001);
	AssertTrue("no wear", FloatAbs(Tf2L_Wear(0) - 0.2) < 0.001);
	AssertTrue("too high", FloatAbs(Tf2L_Wear(9) - 1.0) < 0.001);
	AssertEq("no style", Tf2L_Style(-1, false), -1);
	AssertEq("australium is style 1", Tf2L_Style(-1, true), 1);
	AssertEq("own style", Tf2L_Style(2, false), 2);
	AssertEq("first style", Tf2L_Style(0, false), 0);

	char effect[64];
	strcopy(effect, sizeof(effect), "utaunt_test_teamcolor_red");
	Tf2L_TeamEffect(effect, sizeof(effect), 3);
	AssertStrEq("BLU effect", effect, "utaunt_test_teamcolor_blue");
	Tf2L_TeamEffect(effect, sizeof(effect), 2);
	AssertStrEq("RED effect", effect, "utaunt_test_teamcolor_red");
	strcopy(effect, sizeof(effect), "utaunt_test");
	Tf2L_TeamEffect(effect, sizeof(effect), 3);
	AssertStrEq("one effect for both", effect, "utaunt_test");
	AssertTrue("known effect", Tf2L_TauntEffect(3249, effect, sizeof(effect)));
	AssertStrEq("its particles", effect, "utaunt_ornamental_orb_parent");
	AssertTrue("not a taunt effect", !Tf2L_TauntEffect(13, effect, sizeof(effect)));
	AssertStrEq("no particles", effect, "");
}

/** #1911: what a Strange weapon counts, one number per weapon and kind. */
public void Test_Counts()
{
	int key = Tf2L_CountKey(30474, TF2L_ROBOTS);
	AssertEq("the weapon", Tf2L_KeyDefindex(key), 30474);
	AssertEq("robots", Tf2L_KeyType(key), TF2L_ROBOTS);
	AssertEq("kills", Tf2L_KeyType(Tf2L_CountKey(205, TF2L_KILLS)), TF2L_KILLS);
	AssertTrue("each weapon has its own", Tf2L_CountKey(205, TF2L_ROBOTS) != Tf2L_CountKey(206, TF2L_ROBOTS));
	AssertEq("more", Tf2L_Sum(12, 30), 42);
	AssertEq("never past the end", Tf2L_Sum(TF2L_COUNT_MAX - 1, 5), TF2L_COUNT_MAX);
}

/** #1911: TF2's ranks (KillEaterRank0 to KillEaterRank20). */
public void Test_Ranks()
{
	AssertEq("new", Tf2L_Rank(0), 0);
	AssertEq("9 kills", Tf2L_Rank(9), 0);
	AssertEq("Unremarkable", Tf2L_Rank(10), 1);
	AssertEq("11 kills", Tf2L_Rank(11), 1);
	AssertEq("Wicked Nasty", Tf2L_Rank(500), 11);
	AssertEq("Totally Ordinary", Tf2L_Rank(999), 13);
	AssertEq("Face-Melting", Tf2L_Rank(1000), 14);
	AssertEq("Australian", Tf2L_Rank(8499), 19);
	AssertEq("Hale's Own", Tf2L_Rank(8500), 20);
	AssertEq("the last one", Tf2L_Rank(TF2L_COUNT_MAX), 20);
}

/** #1911: what an item counts by itself: under which number, on which place of the item, with which ranks. */
public void Test_Counters()
{
	AssertEq("a Spy's Sapper gets the look", Tf2L_DressSlot(8, 4), 1);
	AssertEq("an Engineer's Construction PDA", Tf2L_DressSlot(9, 5), 3);
	AssertTrue("no other", Tf2L_DressSlot(8, 5) == -1 && Tf2L_DressSlot(9, 4) == -1 && Tf2L_DressSlot(3, 5) == -1);
	AssertTrue("heads are kills", Tf2L_CountType(TF2L_HEADS) == TF2L_KILLS && Tf2L_CountType(TF2L_UBERS) == TF2L_UBERS);
	AssertTrue("own counters", Tf2L_IsOwnCounter(TF2L_SAPPED) && !Tf2L_IsOwnCounter(TF2L_ROBOTS));
	AssertTrue("places", Tf2L_CounterPlace(1, TF2L_ASSISTS) == 1 && Tf2L_CounterPlace(1, TF2L_TELEPORTED) == 2);
	AssertTrue("sapped", Tf2L_Rank(2, TF2L_SAPPED) == 0 && Tf2L_Rank(3, TF2L_SAPPED) == 1);
	AssertEq("cloaked", Tf2L_Rank(1337, TF2L_CLOAKED), 4);
	AssertEq("the last for points", Tf2L_Rank(15000, TF2L_POINTS), 20);
	char token[40];
	Tf2L_RankToken(TF2L_KILLS, 3, token, sizeof(token));
	AssertStrEq("name for kills", token, "#KillEaterRank3");
	Tf2L_RankToken(TF2L_CLOAKED, 20, token, sizeof(token));
	AssertStrEq("name for a watch", token, "#KillEater_TimeCloakedRank20");
}

/** #1911: which death is a robot destroyed. 2 is RED, 3 is BLU. */
public void Test_Robots()
{
	AssertTrue("a robot", Tf2L_IsRobotKill(true, true, 3, 2, false));
	AssertTrue("a bot outside MvM is none", !Tf2L_IsRobotKill(false, true, 3, 2, false));
	AssertTrue("a player is none", !Tf2L_IsRobotKill(true, false, 3, 2, false));
	AssertTrue("a defender bot is none", !Tf2L_IsRobotKill(true, true, 2, 2, false));
	AssertTrue("a robot's own side is none", !Tf2L_IsRobotKill(true, true, 3, 3, false));
	AssertTrue("a feigned death is none", !Tf2L_IsRobotKill(true, true, 3, 2, true));
}

/** #1911: which Strange Parts count a robot. 1 is Scout, 8 is Spy. */
public void Test_RobotParts()
{
	AssertTrue("any robot", Tf2L_RobotCounts(TF2L_ROBOTS, 6, false, false));
	AssertTrue("a giant", Tf2L_RobotCounts(40, 6, true, false));
	AssertTrue("a small one is no giant", !Tf2L_RobotCounts(40, 6, false, false));
	AssertTrue("a Scout", Tf2L_RobotCounts(68, 1, false, false));
	AssertTrue("a Heavy is no Scout", !Tf2L_RobotCounts(68, 6, false, false));
	AssertTrue("a Spy", Tf2L_RobotCounts(74, 8, false, false));
	AssertTrue("at Halloween", Tf2L_RobotCounts(46, 6, false, true));
	AssertTrue("not on other days", !Tf2L_RobotCounts(46, 6, false, false));
	AssertTrue("no player kill", !Tf2L_RobotCounts(TF2L_KILLS, 6, true, true));
	AssertTrue("no Heavy killed", !Tf2L_RobotCounts(14, 6, true, true));
}

/** A kill nothing is special about, at half the killer's health. */
static void PlainKill(Tf2Kill kill)
{
	kill.victimClass = 3;
	kill.killerAlive = true;
	kill.killerHealth = 100;
	kill.killerMaxHealth = 200;
	kill.distance = 500.0;
}

/** How many of the parts for kills count this one, its class left out. */
static int PartsFor(const Tf2Kill kill)
{
	int parts = 0;
	for (int type = 0; type < 128; type++)
	{
		if (Tf2L_KillCounts(type, kill) && type != Tf2L_ClassPart(kill.victimClass))
		{
			parts++;
		}
	}
	return parts;
}

/** #1911: TF2's rules for the parts that count kills on players. */
public void Test_KillParts()
{
	Tf2Kill plain;
	PlainKill(plain);
	AssertTrue("no crit", Tf2L_KillCounts(93, plain));
	AssertEq("and nothing else", PartsFor(plain), 1);

	Tf2Kill crit;
	PlainKill(crit);
	crit.crit = 2;
	crit.headshot = true;
	AssertTrue("critical", Tf2L_KillCounts(33, crit));
	AssertTrue("headshot", Tf2L_KillCounts(21, crit));
	AssertEq("both and no more", PartsFor(crit), 2);
	crit.crit = 1;
	AssertTrue("a mini-crit is neither", !Tf2L_KillCounts(33, crit) && !Tf2L_KillCounts(93, crit));

	Tf2Kill far;
	PlainKill(far);
	far.distance = 2000.0;
	AssertTrue("long distance", Tf2L_KillCounts(62, far) && !Tf2L_KillCounts(85, far));
	far.killerAlive = false;
	far.killerHealth = 0;
	AssertTrue("a dead killer is not far away", !Tf2L_KillCounts(62, far));
	AssertTrue("posthumous", Tf2L_KillCounts(31, far));
	AssertTrue("dead is not low health", !Tf2L_KillCounts(44, far));
	far.killerAlive = true;
	far.distance = 72.0;
	AssertTrue("point blank", Tf2L_KillCounts(85, far) && !Tf2L_KillCounts(62, far));

	Tf2Kill health;
	PlainKill(health);
	health.killerHealth = 20;
	AssertTrue("a tenth is low", Tf2L_KillCounts(44, health));
	health.killerHealth = 21;
	AssertTrue("more is not", !Tf2L_KillCounts(44, health));
	health.killerHealth = 200;
	AssertTrue("full health", Tf2L_KillCounts(88, health));
	health.killerHealth = 199;
	AssertTrue("nearly full is not", !Tf2L_KillCounts(88, health));

	Tf2Kill streak;
	PlainKill(streak);
	streak.streakEnded = 4;
	AssertTrue("a streak of four is none", !Tf2L_KillCounts(80, streak));
	streak.streakEnded = 5;
	AssertTrue("a streak of five is one", Tf2L_KillCounts(80, streak));
	streak.domination = true;
	AssertTrue("domination", Tf2L_KillCounts(28, streak) && !Tf2L_KillCounts(30, streak));
}

/** #1911: "Scouts Killed" and the like: TF2's order of the parts is not that of the classes. */
public void Test_ClassParts()
{
	AssertEq("Scout", Tf2L_ClassPart(1), 10);
	AssertEq("Sniper", Tf2L_ClassPart(2), 11);
	AssertEq("Medic", Tf2L_ClassPart(5), 18);
	AssertEq("Heavy", Tf2L_ClassPart(6), 14);
	AssertEq("Engineer", Tf2L_ClassPart(9), 17);
	AssertEq("no class", Tf2L_ClassPart(0), 0);
	AssertEq("past the last", Tf2L_ClassPart(10), 0);

	Tf2Kill kill;
	PlainKill(kill);
	kill.victimClass = 5;
	kill.cloaked = true;
	kill.fullCharge = true;
	AssertTrue("a Medic", Tf2L_KillCounts(18, kill) && !Tf2L_KillCounts(10, kill));
	AssertTrue("with a full charge", Tf2L_KillCounts(38, kill));
	AssertTrue("only a Spy is a cloaked Spy", !Tf2L_KillCounts(37, kill));
	kill.victimClass = 8;
	AssertTrue("a cloaked Spy", Tf2L_KillCounts(37, kill) && !Tf2L_KillCounts(38, kill));
}

public void Test_Damage()
{
	AssertEq("whole points", Tf2L_Damage(90.9, 1000), 90);
	AssertEq("less than one", Tf2L_Damage(0.4, 1000), 0);
	AssertEq("healing is none", Tf2L_Damage(-20.0, 1000), 0);
	AssertEq("never past the most", Tf2L_Damage(5000000000.0, 1000), 1000);
}

/** #1886: any quality on any item; a Strange weapon counts kills. */
public void Test_Qualities()
{
	AssertEq("none chosen, with an effect", Tf2L_Quality(-1, 701), 5);
	AssertEq("none chosen", Tf2L_Quality(-1, 0), 6);
	AssertEq("normal", Tf2L_Quality(0, 0), 0);
	AssertEq("strange", Tf2L_Quality(11, 0), 11);
	AssertEq("strange with an effect", Tf2L_Quality(11, 701), 11);
	AssertEq("unusual without an effect", Tf2L_Quality(5, 0), 5);

	AssertTrue("a strange weapon counts", Tf2L_CountsKills(11, Tf2Slot_Primary) && Tf2L_CountsKills(11, Tf2Slot_Secondary)
		&& Tf2L_CountsKills(11, Tf2Slot_Melee));
	AssertTrue("a strange watch, hat or taunt does not", !Tf2L_CountsKills(11, Tf2Slot_Pda2)
		&& !Tf2L_CountsKills(11, Tf2Slot_Cosmetic) && !Tf2L_CountsKills(11, Tf2Slot_Taunt));
	AssertTrue("another weapon does not", !Tf2L_CountsKills(6, Tf2Slot_Primary) && !Tf2L_CountsKills(-1, Tf2Slot_Primary));

	char name[24];
	Tf2L_QualityName(0, name, sizeof(name));
	AssertStrEq("first name", name, "Normal");
	Tf2L_QualityName(11, name, sizeof(name));
	AssertStrEq("strange name", name, "Strange");
	Tf2L_QualityName(14, name, sizeof(name));
	AssertStrEq("collector's name", name, "Collector's");
	Tf2L_QualityName(15, name, sizeof(name));
	AssertStrEq("last name", name, "Decorated");
	Tf2L_QualityName(2, name, sizeof(name));
	AssertStrEq("a number TF2 does not use", name, "quality 2");
	Tf2L_QualityName(16, name, sizeof(name));
	AssertStrEq("past the last", name, "quality 16");
}

public void Test_Hats()
{
	// 1 is a hat, 2 glasses, 4 a badge; each rules out its own place, the first also the glasses.
	int ours[TF2L_HATS] = { 1, 0, 0 };
	int oursGroup[TF2L_HATS] = { 3, 0, 0 };
	int own[4] = { 1, 2, 4, 8 };
	int ownGroup[4] = { 1, 2, 4, 8 };
	AssertTrue("same place", Tf2L_Clash(1, 1, 1, 1));
	AssertTrue("one way is enough", Tf2L_Clash(1, 3, 2, 2) && Tf2L_Clash(2, 2, 1, 3));
	AssertTrue("other place", !Tf2L_Clash(1, 1, 4, 4));
	AssertEq("no loadout hats: three own", Tf2L_KeepHats(ours, oursGroup, 0, own, ownGroup, 4), 7);
	AssertEq("one of ours: the two that fit", Tf2L_KeepHats(ours, oursGroup, 1, own, ownGroup, 4), 12);
	int three[TF2L_HATS] = { 16, 32, 64 };
	AssertEq("three of ours: none", Tf2L_KeepHats(three, three, 3, own, ownGroup, 4), 0);
}

public void Test_Drops()
{
	AssertTrue("backpack item", Tf2L_IsRealItem(1234, 5));
	AssertTrue("no number", !Tf2L_IsRealItem(0, 0));
	AssertTrue("invalid number", !Tf2L_IsRealItem(-1, -1));
	AssertTrue("ours", Tf2L_IsOurDrop(6, Tf2L_Level(6), 42, 0, 0));
	AssertTrue("ours, unusual", Tf2L_IsOurDrop(5, Tf2L_Level(5), 42, -1, -1));
	AssertTrue("ours, strange", Tf2L_IsOurDrop(11, Tf2L_Level(11), 42, 0, 0));
	AssertTrue("ours, normal", Tf2L_IsOurDrop(0, Tf2L_Level(0), 42, 0, 0));
	AssertTrue("player's own", !Tf2L_IsOurDrop(6, 1, 42, 1234, 0));
	AssertTrue("player's own of that level", !Tf2L_IsOurDrop(11, 99, 42, 1234, 0));
	AssertTrue("stock weapon", !Tf2L_IsOurDrop(0, 1, 42, 0, 0));
	AssertTrue("a robot's", !Tf2L_IsOurDrop(6, 1, 0, 0, 0));
}

public void Test_Off()
{
	AssertTrue("normal", Tf2L_GivesIn(Tf2Slot_Primary, Pvp_OffFor(false, "", false, false, false)));
	AssertTrue("MvM", Tf2L_GivesIn(Tf2Slot_Primary, Pvp_OffFor(true, "", true, false, false)));
	AssertTrue("match: no weapons", !Tf2L_GivesIn(Tf2Slot_Melee, Pvp_OffFor(false, "", true, false, false)));
	AssertTrue("mode with its own weapons: none of ours", !Tf2L_GivesIn(Tf2Slot_Melee, PvpOff_Mode));
	AssertTrue("mode with its own weapons: hats", Tf2L_GivesIn(Tf2Slot_Cosmetic, PvpOff_Mode));
	// #7056: modes where players use their own weapons, and modes that hand them out
	AssertEq("Freak Fortress", Pvp_Tf2OffFor(false, "freakfortress", false, false, false), PvpOff_None);
	AssertEq("Saxton Hale", Pvp_Tf2OffFor(false, "official-vsh", false, false, false), PvpOff_None);
	AssertEq("a match there", Pvp_Tf2OffFor(false, "freakfortress", true, false, false), PvpOff_Match);
	AssertEq("Medieval there", Pvp_Tf2OffFor(false, "freakfortress", false, true, false), PvpOff_Medieval);
	AssertEq("GunGame", Pvp_Tf2OffFor(false, "gungame", false, false, false), PvpOff_Mode);
	AssertEq("Randomizer", Pvp_Tf2OffFor(false, "randomizer", false, false, false), PvpOff_Mode);
	AssertEq("weapons from MvM: not in Freak Fortress", Pvp_OffFor(false, "freakfortress", false, false, false), PvpOff_Mode);
	AssertEq("weapons from MvM: not in Saxton Hale", Pvp_OffFor(false, "official-vsh", false, false, false), PvpOff_Mode);
	AssertTrue("match: taunt", Tf2L_GivesIn(Tf2Slot_Taunt, PvpOff_Match));
	AssertTrue("Medieval: no guns", !Tf2L_GivesIn(Tf2Slot_Secondary, PvpOff_Medieval));
	AssertTrue("Medieval: melee", Tf2L_GivesIn(Tf2Slot_Melee, PvpOff_Medieval));
	AssertTrue("melee only: hats", Tf2L_GivesIn(Tf2Slot_Cosmetic, PvpOff_Melee));
	AssertTrue("random event: none of ours", !Tf2L_GivesIn(Tf2Slot_Primary, PvpOff_Event));
	AssertTrue("random event: hats", Tf2L_GivesIn(Tf2Slot_Cosmetic, PvpOff_Event));
}

public void Test_FitsBody()
{
	char scout[] = "models/player/scout.mdl";
	char robot[] = "models/bots/scout/bot_scout.mdl";
	char skeleton[] = "models/bots/skeleton_sniper/skeleton_sniper.mdl";
	char yeti[] = "models/player/items/taunts/yeti/yeti.mdl";
	AssertTrue("own body", Tf2L_FitsBody("", scout, false, false) && Tf2L_FitsBody("", scout, false, true));
	AssertTrue("a robot", !Tf2L_FitsBody(robot, robot, false, false) && !Tf2L_FitsBody("", robot, false, false));
	AssertTrue("a seasonal skeleton", !Tf2L_FitsBody(skeleton, skeleton, false, false));
	AssertTrue("the Skeleton skin", Tf2L_FitsBody(skeleton, skeleton, true, false) && Tf2L_FitsBody(skeleton, skeleton, true, true));
	AssertTrue("a mode's own model", !Tf2L_FitsBody(yeti, yeti, false, true));
	AssertTrue("the Yeti skin in a mode", Tf2L_FitsBody(yeti, yeti, true, true));
}

public void Test_Changes()
{
	Tf2Item item;
	item.classType = 3;
	item.slot = Tf2Slot_Primary;
	item.defindex = 205;
	item.style = -1;
	item.quality = -1;
	int before = Tf2L_Sign(item);
	AssertEq("same", Tf2L_Sign(item), before);
	item.killstreak = 3;
	AssertTrue("killstreak", Tf2L_Sign(item) != before);
	item.killstreak = 0;
	item.quality = 11;
	AssertTrue("quality", Tf2L_Sign(item) != before);
	item.quality = -1;
	item.kills = 12;
	AssertEq("a kill is no change", Tf2L_Sign(item), before);
	item.partCount = 1;
	item.partTypes[0] = TF2L_ROBOTS;
	int part = Tf2L_Sign(item);
	AssertTrue("a Strange Part", part != before);
	item.partCounts[0] = 700;
	AssertEq("a robot is no change", Tf2L_Sign(item), part);
	item.partCount = 0;
	item.paint2 = 255;
	AssertTrue("BLU paint", Tf2L_Sign(item) != before);
	item.paint2 = 0;
	item.spellCount = 1;
	item.spellAttrs[0] = 1009;
	item.spellValues[0] = 1.0;
	AssertTrue("spell", Tf2L_Sign(item) != before);
}

/** #2014: eight taunts per class, each in its own slot. */
public void Test_TauntSlots()
{
	Tf2Item item;
	item.classType = 1;
	item.slot = Tf2Slot_Taunt;
	item.defindex = 1157;
	item.place = 3;
	AssertTrue("its slot", Tf2L_IsTauntAt(item, 1, 3));
	AssertTrue("another slot", !Tf2L_IsTauntAt(item, 1, 1));
	AssertTrue("another class", !Tf2L_IsTauntAt(item, 2, 3));
	int before = Tf2L_Sign(item);
	item.titanTaunt = "floss";
	int floss = Tf2L_Sign(item);
	AssertTrue("a Titan taunt in its place", floss != before);
	item.place = 4;
	AssertTrue("another number", Tf2L_Sign(item) != floss);
	item.slot = Tf2Slot_Cosmetic;
	item.place = 0;
	AssertTrue("a hat has no taunt slot", !Tf2L_IsTauntAt(item, 1, 0));
}

#include "tf2loadout-late.sp"
#include "tf2loadout-random.sp"
#include "tf2loadout-slots.sp"
