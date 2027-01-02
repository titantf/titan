// Tests of the loadout search (titan-items/loadout-find-pure.sp, #1914): what
// `!loadout <name>` finds, the groups of the first screen and the closest names.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-items/loadout-find-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-items loadout",
	author = "Titan",
	description = "SourceMod tests of titan-items/loadout-find-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-items-loadout");
	Tests_Run("slot names", Test_Fit);
	Tests_Run("everyday words", Test_Words);
	Tests_Run("LoadoutFind_Family", Test_Family);
	Tests_Run("LoadoutFind_Group", Test_Group);
	Tests_Run("LoadoutFind_Row", Test_Row);
	Tests_Run("LoadoutFind_CanBeRandom", Test_Random);
	Tests_Run("closest slots", Test_Closeness);
	Tests_End();
}

/** How a slot fits a search, as the menu asks it. */
static int Fit(const char[] key, const char[] label, const char[] typed)
{
	char text[LOADOUT_TEXT_LEN];
	LoadoutFind_Text(key, label, text, sizeof(text));
	return TitanSearch_Fit(text, typed);
}

static int Closeness(const char[] key, const char[] label, const char[] typed)
{
	char text[LOADOUT_TEXT_LEN];
	LoadoutFind_Text(key, label, text, sizeof(text));
	return TitanSearch_Closeness(text, typed);
}

void Test_Fit()
{
	AssertEq("exact", Fit("trail", "Trail", "trail"), TitanFit_Word);
	AssertEq("case", Fit("trail", "Trail", "TRAIL"), TitanFit_Word);
	AssertEq("no space", Fit("nametag", "Name Tag", "nametag"), TitanFit_Word);
	AssertEq("extra space", Fit("trail", "Trail", "tr ail"), TitanFit_Word);
	AssertEq("start of a name", Fit("chatbubble3", "Chat Bubble 3", "bub"), TitanFit_Word);
	AssertEq("second word", Fit("namedye", "Name Paint", "paint"), TitanFit_Word);
	AssertEq("middle of a word", Fit("trail", "Trail", "rail"), TitanFit_Inside);
	AssertEq("the hat in chat is no hat", Fit("chatdye", "Chat Paint", "hat"), TitanFit_Inside);
	AssertEq("words in any order", Fit("spawnmusic", "Spawn Music", "music spawn"), TitanFit_Word);
	AssertEq("one word missing", Fit("spawnmusic", "Spawn Music", "music taunt"), TitanFit_None);
	AssertEq("number", Fit("emote3", "Emote 3", "emote 3"), TitanFit_Word);
	AssertEq("number without a space", Fit("emote3", "Emote 3", "emote3"), TitanFit_Word);
	AssertEq("another number", Fit("emote4", "Emote 4", "emote 3"), TitanFit_None);
	AssertEq("not over two names", Fit("trail", "Trail", "trailtrail"), TitanFit_None);
	AssertEq("nothing typed", Fit("trail", "Trail", " "), TitanFit_None);
	AssertEq("no match", Fit("trail", "Trail", "xyz"), TitanFit_None);
}

void Test_Words()
{
	AssertEq("body", Fit("ragdoll", "Death Ragdoll (you)", "body"), TitanFit_Word);
	AssertEq("body of a kill", Fit("killragdoll", "Death Ragdoll (kills)", "body"), TitanFit_Word);
	AssertEq("tag", Fit("passivenametag5", "Passive Name Tag 5", "tag"), TitanFit_Word);
	AssertEq("color", Fit("chatdye", "Chat Paint", "color"), TitanFit_Word);
	AssertEq("old name", Fit("battlecall2", "Battle Cry 2", "battle call"), TitanFit_Word);
	AssertEq("song", Fit("taunt", "Taunt Music", "song"), TitanFit_Word);
	AssertEq("sentry hat", Fit("buildinghat1", "Building Hat 1", "sentry"), TitanFit_Word);
	AssertEq("a trail is no song", Fit("trail", "Trail", "song"), TitanFit_None);
	char typed[TITAN_SEARCH_LEN] = "badges";
	AssertEq("more than one", Fit("badge", "Badge", typed), TitanFit_None);
	AssertTrue("has an s", TitanSearch_Singular(typed));
	AssertEq("one", Fit("badge", "Badge", typed), TitanFit_Word);
	AssertFalse("no s", TitanSearch_Singular(typed));
}

void Test_Family()
{
	char name[TITAN_SEARCH_LEN];
	LoadoutFind_Family("emote3", name, sizeof(name));
	AssertStrEq("key", name, "emote");
	LoadoutFind_Family("Battle Cry 8", name, sizeof(name));
	AssertStrEq("label", name, "Battle Cry");
	LoadoutFind_Family("trail", name, sizeof(name));
	AssertStrEq("no number", name, "trail");
}

void Test_Group()
{
	AssertEq("trail", LoadoutFind_Group("trail"), LoadoutGroup_Looks);
	AssertEq("name tag", LoadoutFind_Group("nametag"), LoadoutGroup_Names);
	AssertEq("numbered", LoadoutFind_Group("rem7"), LoadoutGroup_Sounds);
	AssertEq("spray", LoadoutFind_Group("spray1"), LoadoutGroup_Use);
	AssertEq("a hat of the pet", LoadoutFind_Group("pethat2"), LoadoutGroup_Looks);
	AssertEq("a hat of the buildings", LoadoutFind_Group("buildinghat3"), LoadoutGroup_Looks);
	AssertEq("a pet", LoadoutFind_Group("pet"), LoadoutGroup_Looks);
	AssertEq("on the back", LoadoutFind_Group("backbling"), LoadoutGroup_Looks);
	AssertEq("music of the round start", LoadoutFind_Group("roundstartmusic"), LoadoutGroup_Sounds);
	AssertEq("music of the round", LoadoutFind_Group("roundmusic"), LoadoutGroup_Sounds);
	AssertEq("entrance theme", LoadoutFind_Group("entrancetheme"), LoadoutGroup_Sounds);
	AssertEq("sound of a spray", LoadoutFind_Group("spraysound"), LoadoutGroup_Sounds);
	AssertEq("a slot of a newer type", LoadoutFind_Group("joinlocation"), LoadoutGroup_Messages);
	char name[64];
	LoadoutFind_GroupName(LoadoutGroup_Sounds, name, sizeof(name));
	AssertStrEq("name of a group", name, "Music and sounds");
	for (int i = 0; i < sizeof(g_LoadoutWords); i++)
	{
		int group = StringToInt(g_LoadoutWords[i][1]);
		AssertTrue(g_LoadoutWords[i][0], group >= 0 && group < LoadoutGroup_Count);
	}
}

void Test_Row()
{
	AssertEq("the cosmetics stay first", LoadoutFind_Row(0, 9), 0);
	AssertEq("the Backbling comes next", LoadoutFind_Row(1, 9), 9);
	AssertEq("the rows before it move down", LoadoutFind_Row(2, 9), 1);
	AssertEq("up to its old place", LoadoutFind_Row(9, 9), 8);
	AssertEq("the rows after it stay", LoadoutFind_Row(10, 9), 10);
	AssertEq("no Backbling slot yet", LoadoutFind_Row(3, -1), 3);
}

void Test_Random()
{
	AssertTrue("trail", LoadoutFind_CanBeRandom("trail"));
	AssertTrue("numbered", LoadoutFind_CanBeRandom("emote3"));
	AssertTrue("another title", LoadoutFind_CanBeRandom("hudtitle"));
	AssertFalse("title", LoadoutFind_CanBeRandom("title"));
	AssertFalse("medal", LoadoutFind_CanBeRandom("medal"));
	AssertFalse("pet", LoadoutFind_CanBeRandom("pet"));
	AssertFalse("a hat of the pet", LoadoutFind_CanBeRandom("pethat1"));
	AssertFalse("a hat of the buildings", LoadoutFind_CanBeRandom("buildinghat3"));
}

void Test_Closeness()
{
	AssertEq("name", Closeness("trail", "Trail", "trial"), 2);
	AssertEq("word of a name", Closeness("chatbubble", "Chat Bubble", "buble"), 1);
	AssertEq("everyday word", Closeness("badge", "Badge", "icno"), 2);
	AssertTrue("the meant one is nearest", Closeness("consumable", "Consumable", "consumeable") < Closeness("emote", "Emote", "consumeable"));
}
