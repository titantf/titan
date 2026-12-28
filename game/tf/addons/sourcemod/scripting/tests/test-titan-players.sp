// Tests of titan-players' pure files: the look report (look_pure.sp: class names, model
// paths, attribute ranges, order and fingerprint of a look); the mod credit, command pages
// and screens of !help (help_pure.sp, help_text.sp, #1562); the party menus (party_pure.sp, #2202);
// the AFK name tag (name_pure.sp, #1451), who the spawn room protects (players-idle.sp, #171);
// guild invites (invites_pure.sp, #718), pet eggs (eggs_pure.sp, #2001). Run: `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <tf2>

#include "harness.sp"
#include "../titan-players/look_pure.sp"
#include "../titan-players/help_pure.sp"
#include "../titan-players/help_text.sp"
#include "players-pages.sp"
#include "players-invites.sp"
#include "players-eggs.sp"
#include "players-party.sp"
#include "players-lists.sp"
#include "players-playtime.sp"
#include "../titan-players/name_pure.sp"
#include "../titan-players/idle_pure.sp"
#include "players-idle.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-players",
	author = "Titan",
	description = "SourceMod tests of the pure files of titan-players",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-players");
	Tests_Run("Look_ClassName", Test_ClassName);
	Tests_Run("Look_ModelPath", Test_ModelPath);
	Tests_Run("LookEntry.Attribute", Test_Attribute);
	Tests_Run("Look_Fingerprint", Test_Fingerprint);
	Tests_Run("Help_ModCredit", Test_ModCredit);
	Tests_Run("Help_CommandAt", Test_HelpCommands);
	Tests_Run("Help_CommandFits", Test_HelpFits);
	Tests_Run("Help_Mode", Test_HelpMode);
	Tests_Run("Start here, every mode", Test_HelpStart);
	Tests_Run("help pages, every mode", Test_HelpPages);
	Pages_RunTests();
	Invites_RunTests();
	Eggs_RunTests();
	Party_RunTests();
	Lists_RunTests();
	Playtime_RunTests();
	Tests_Run("AFK tag, 31 byte name", Test_AfkLongName);
	Tests_Run("AFK tag, cut inside a character", Test_AfkSymbols);
	Tests_Run("AFK tag, real rename while AFK", Test_AfkRename);
	Tests_Run("AFK tag, short name or none remembered", Test_AfkShortName);
	Tests_Run("chat of a player with a Legend's title (#1715)", Test_LegendTitleChat);
	Idle_RunTests();
	Tests_End();
}

void Test_AfkLongName()
{
	char full[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZ12345";
	char tagged[MAX_NAME_LENGTH], name[MAX_NAME_LENGTH];
	AssertEq("fills the name", strlen(full), NAME_ENGINE_BYTES);
	Name_Tag(full, tagged, sizeof(tagged));
	AssertStrEq("tagged and cut", tagged, "AFK | ABCDEFGHIJKLMNOPQRSTUVWXY");
	AssertEq("fits TF2", strlen(tagged), NAME_ENGINE_BYTES);
	// The website and both sides of the chat line see one name: the full one.
	strcopy(name, sizeof(name), tagged);
	Name_Resolve(name, sizeof(name), full);
	AssertStrEq("resolves to the full name", name, full);
	strcopy(name, sizeof(name), full);
	Name_Resolve(name, sizeof(name), full);
	AssertStrEq("the full name stays", name, full);
	strcopy(name, sizeof(name), tagged);
	AssertTrue("was tagged", Name_Untag(name, sizeof(name), full));
	AssertStrEq("restored on return", name, full);
}

void Test_AfkSymbols()
{
	// Ten stars of 3 bytes: the tag leaves 25 bytes, eight stars and one byte.
	char full[] = "★★★★★★★★★★";
	char tagged[MAX_NAME_LENGTH], name[MAX_NAME_LENGTH];
	Name_Tag(full, tagged, sizeof(tagged));
	AssertStrEq("only whole characters", tagged, "AFK | ★★★★★★★★");
	strcopy(name, sizeof(name), tagged);
	Name_Resolve(name, sizeof(name), full);
	AssertStrEq("resolves to the full name", name, full);
	// TF2's own cut, with the first byte of the ninth star left.
	FormatEx(name, sizeof(name), "%s%s", AFK_PREFIX, full);
	name[NAME_ENGINE_BYTES] = '\0';
	AssertFalse("a different text", StrEqual(name, tagged));
	Name_Resolve(name, sizeof(name), full);
	AssertStrEq("a raw cut resolves too", name, full);
}

void Test_AfkRename()
{
	char full[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZ12345";
	char from[MAX_NAME_LENGTH], to[MAX_NAME_LENGTH];
	Name_Tag(full, from, sizeof(from));
	strcopy(to, sizeof(to), "Someone Else");
	Name_Resolve(from, sizeof(from), full);
	Name_Resolve(to, sizeof(to), full);
	AssertStrEq("from the old name", from, full);
	AssertStrEq("to the new one", to, "Someone Else");
	AssertFalse("so the line shows", StrEqual(from, to));
	AssertFalse("no tag, no restore", Name_Untag(to, sizeof(to), full));
	AssertStrEq("the new name is kept", to, "Someone Else");
	strcopy(to, sizeof(to), "AFK | Someone Else");
	AssertTrue("a new name with the tag", Name_Untag(to, sizeof(to), full));
	AssertStrEq("is not the old name", to, "Someone Else");
	// Another name that only starts the same is not the cut form.
	strcopy(to, sizeof(to), "AFK | ABCDEF");
	Name_Resolve(to, sizeof(to), full);
	AssertStrEq("a shorter name stays short", to, "ABCDEF");
}

/** The rename filter hides a Legend's bot taking its name, never the chat of a player who wears that title. */
void Test_LegendTitleChat()
{
	AssertTrue("the name of a Legend's bot", Name_IsLegendTitle("Legend IV · Example"));
	AssertFalse("a player with the title in front", Name_IsLegendTitle("[Legend IV · Example] Player"));
	AssertFalse("a player's own name", Name_IsLegendTitle("Legend of the server"));
	AssertTrue("a rename line", Name_IsChangeLine("#TF_Name_Change"));
	AssertFalse("chat to all", Name_IsChangeLine("TF_Chat_All"));
	AssertFalse("chat to the team", Name_IsChangeLine("TF_Chat_Team"));
	AssertFalse("a line with the title in it", Name_IsChangeLine("\x01[Legend IV · Example] Player\x01 : hello"));
}

void Test_AfkShortName()
{
	char tagged[MAX_NAME_LENGTH], name[MAX_NAME_LENGTH];
	Name_Tag("Scout", tagged, sizeof(tagged));
	AssertStrEq("tagged whole", tagged, "AFK | Scout");
	AssertTrue("has the tag", Name_HasTag(tagged));
	AssertFalse("a name about AFK has none", Name_HasTag("Not AFK | me"));
	strcopy(name, sizeof(name), tagged);
	Name_Resolve(name, sizeof(name), "Scout");
	AssertStrEq("back", name, "Scout");
	strcopy(name, sizeof(name), tagged);
	Name_Resolve(name, sizeof(name), "");
	AssertStrEq("nothing remembered: only the tag goes", name, "Scout");
}

void Test_ModCredit()
{
	char line[HELP_CREDIT_LEN];
	AssertEq("x1000 has a credit", Help_ModCredit("x1000", line, sizeof(line)), true);
	AssertEq("names the x1000 mod", StrContains(line, "TF2x1000 mod") != -1, true);
	AssertEq("credits Wliu", StrContains(line, "Wliu") != -1, true);
	AssertEq("x10 has a credit", Help_ModCredit("x10", line, sizeof(line)), true);
	AssertEq("names the x10 mod", StrContains(line, "TF2x10 mod") != -1, true);
	AssertEq("no Steam group ad", StrContains(line, "group", false) == -1 && StrContains(line, "steamcommunity", false) == -1, true);
	AssertEq("other modes have none", Help_ModCredit("mvm", line, sizeof(line)), false);
	AssertStrEq("other modes give an empty line", line, "");

	AssertEq("two mods", Help_ModCount(), 2);
	char mode[HELP_MOD_LEN];
	char cvar[32];
	Help_ModAt(0, mode, sizeof(mode), cvar, sizeof(cvar));
	AssertStrEq("x1000 checked first", mode, "x1000");
	AssertStrEq("x1000 cvar", cvar, "tf2x1000_enabled");
	Help_ModAt(1, mode, sizeof(mode), cvar, sizeof(cvar));
	AssertStrEq("x10 cvar", cvar, "tf2x10_enabled");
	for (int i = 0; i < Help_ModCount(); i++)
	{
		Help_ModAt(i, mode, sizeof(mode), cvar, sizeof(cvar));
		AssertEq("every listed mod has a credit", Help_ModCredit(mode, line, sizeof(line)), true);
	}
}

/** Bytes TF2 may show of a menu, less a margin for what SourceMod adds. */
#define HELP_SCREEN_MAX 500

/** Bytes of a drawn text line. */
int HelpText(const char[] what, const char[] line)
{
	AssertEq(what, strlen(line) > 0 && strlen(line) <= HELP_LINE_WIDTH, true);
	return strlen(line) + 1;
}

/** Bytes of a numbered line ("->1. label"). */
int HelpNumber(const char[] what, const char[] label)
{
	AssertEq(what, strlen(label) > 0 && strlen(label) <= 32, true);
	return strlen(label) + 6;
}

/** Bytes of a page's title, its blank line and its 8 and 0 keys. */
int HelpFrame(int page)
{
	char name[HELP_LABEL_LEN], note[HELP_LABEL_LEN];
	Help_PageText(page, name, sizeof(name), note, sizeof(note));
	return strlen("Help -> ") + strlen(name) + 1 + 2 + strlen(page == HelpPage_Start ? "All help" : "Back") + 6 + strlen("Close") + 6;
}

void Test_HelpCommands()
{
	char action[HELP_ACTION_LEN], label[HELP_LABEL_LEN], command[HELP_ACTION_LEN], chat[HELP_ACTION_LEN], name[32], what[96];
	Help_SectionName(HELP_SECTION_KEY, name, sizeof(name));
	AssertStrEq("key commands first", name, "Key");
	Help_SectionName(HELP_SECTION_PLUS, name, sizeof(name));
	AssertStrEq("the name of the membership", name, "Titan+");
	Help_SectionName(HELP_SECTION_ALL, name, sizeof(name));
	AssertStrEq("full list last", name, "Full list");

	int count[HELP_SECTIONS], bytes[HELP_SECTIONS];
	bool wellFormed = true, named = true, onCommandPage = true;
	for (int i = 0; i < Help_CommandCount(); i++)
	{
		int section = Help_CommandAt(i, action, sizeof(action), label, sizeof(label));
		onCommandPage = onCommandPage && section >= HELP_SECTION_KEY && section < HELP_SECTION_ALL;
		wellFormed = wellFormed && (strncmp(action, "cmd:sm_", 7) == 0 || strncmp(action, "run:sm_", 7) == 0);
		Help_ActionCommand(action, command, sizeof(command));
		Format(chat, sizeof(chat), "!%s", command[3]);
		named = named && (StrContains(label, chat) == 0 || (StrContains(label, " / ") != -1 && StrContains(label, chat) != -1));
		Format(what, sizeof(what), "\"%s\" fits", label);
		int size = HelpNumber(what, label);
		// Seven lines to a page: the bytes of the page this line is on.
		bytes[section] = count[section] % 7 == 0 ? size : bytes[section] + size;
		count[section]++;
		Help_SectionName(section, name, sizeof(name));
		int page = strlen("Help -> All commands: ") + strlen(name) + strlen("\nPage 10 of 10\n") + 4
			+ strlen("BackNextClose") + 3 * 6 + HELP_LINE_WIDTH + bytes[section];
		Format(what, sizeof(what), "%s, up to %s, is %d bytes", name, chat, page);
		AssertEq(what, page < HELP_SCREEN_MAX, true);
	}
	AssertEq("every entry is on a command page", onCommandPage, true);
	AssertEq("every action runs an sm_ command", wellFormed, true);
	AssertEq("every line names its command as typed in chat", named, true);
	AssertEq("key commands fit one page", count[HELP_SECTION_KEY], 7);
	Help_CommandAt(0, action, sizeof(action), label, sizeof(label));
	AssertStrEq("server hop first", action, "cmd:sm_hop");
	HelpText("server line fits", HELP_COMMANDS_SERVER);
	HelpText("Titan+ line fits", HELP_COMMANDS_PLUS);
	HelpText("Titan+ thanks fits", HELP_COMMANDS_PLUS_MINE);
	HelpText("full list fits", HELP_COMMANDS_ALL_1);
	HelpText("full list fits", HELP_COMMANDS_ALL_2);
}

void Test_HelpFits()
{
	AssertEq("!upgrades on an MvM map", Help_CommandFits(HELP_SECTION_MVM, "sm_upgrades", true, false, false), true);
	AssertEq("no !upgrades elsewhere", Help_CommandFits(HELP_SECTION_MVM, "sm_upgrades", false, false, false), false);
	AssertEq("!records everywhere", Help_CommandFits(HELP_SECTION_MVM, "sm_records", false, false, false), true);
	AssertEq("!perk on a normal MvM map", Help_CommandFits(HELP_SECTION_MVM, "sm_perk", true, false, false), true);
	AssertEq("no !perk on Machine Attacks", Help_CommandFits(HELP_SECTION_MVM, "sm_perk", true, true, false), false);
	AssertEq("!hint on Machine Attacks", Help_CommandFits(HELP_SECTION_MVM, "sm_hint", true, true, false), true);
	AssertEq("no !zombie in a zombie mode", Help_CommandFits(HELP_SECTION_FUN, "sm_zombie", false, false, true), false);
	AssertEq("!zombie elsewhere", Help_CommandFits(HELP_SECTION_FUN, "sm_zombie", false, false, false), true);
	AssertEq("!drrecords on Deathrun", Help_CommandFits(HELP_SECTION_SERVER, "sm_drrecords", false, false, false, true), true);
	AssertEq("no !drrecords elsewhere", Help_CommandFits(HELP_SECTION_SERVER, "sm_drrecords", false, false, false), false);
	AssertEq("one records line on Deathrun", Help_CommandFits(HELP_SECTION_MVM, "sm_records", false, false, false, true), false);
}

void Test_HelpMode()
{
	AssertEq("MvM x1000", Help_Mode("mvm", true, "x1000"), HelpMode_Mvm);
	AssertEq("MvM without titan-modes", Help_Mode("", true, ""), HelpMode_Mvm);
	AssertEq("the mod's own mode on an MvM map", Help_Mode("x1000", true, "x1000"), HelpMode_Mvm);
	AssertEq("Machine Attacks", Help_Mode("machine-attacks", true, ""), HelpMode_MachineAttacks);
	AssertEq("Attack on Teufort", Help_Mode("attack-on-teufort", true, "x1000"), HelpMode_Teufort);
	AssertEq("x1000", Help_Mode("x1000", false, "x1000"), HelpMode_Mod);
	AssertEq("x10 has no mode file", Help_Mode("", false, "x10"), HelpMode_Mod);
	AssertEq("x1000 without the mod is normal TF2", Help_Mode("x1000", false, ""), HelpMode_Other);
	AssertEq("slender", Help_Mode("slender-fortress", false, ""), HelpMode_Slender);
	AssertEq("jump", Help_Mode("jump", false, ""), HelpMode_Jump);
	AssertEq("surf", Help_Mode("combat-surf", false, ""), HelpMode_Surf);
	AssertEq("another mode", Help_Mode("hangout", false, ""), HelpMode_Other);
	AssertEq("another mode with the mod keeps its name", Help_Mode("hangout", false, "x10"), HelpMode_Other);
	char name[32];
	Help_PlainName("MvM x1000|MvM", name, sizeof(name));
	AssertStrEq("name of the mode", name, "MvM");
	Help_PlainName("Hangout", name, sizeof(name));
	AssertStrEq("one name", name, "Hangout");
	Help_ModeId(HelpMode_Surf, name, sizeof(name));
	AssertStrEq("name in the log", name, "combat-surf");
	char lines[HELP_MODE_LINES][HELP_LINE_LEN];
	AssertEq("mod line", Help_ModeLines(HelpMode_Mvm, "MvM", "x1000", lines, sizeof(lines[])), 3);
	AssertStrEq("says how strong", lines[2], "Weapons here are 1000 times stronger.");
	AssertEq("no mod, no line", Help_ModeLines(HelpMode_Mvm, "MvM", "", lines, sizeof(lines[])), 2);
	Help_ModeLines(HelpMode_Mod, "", "x10", lines, sizeof(lines[]));
	AssertStrEq("x10", lines[1], "is 10 times stronger.");
	Help_ModeLines(HelpMode_Other, "Hangout", "", lines, sizeof(lines[]));
	AssertStrEq("named", lines[0], "You are playing Hangout on Titan,");
	Help_ModeLines(HelpMode_Other, "Idle", "", lines, sizeof(lines[]));
	AssertStrEq("no mode to name", lines[0], "You are on Titan,");
}

void Test_HelpStart()
{
	char id[32], what[96], lines[HELP_MODE_LINES][HELP_LINE_LEN];
	char label[HELP_LABEL_LEN], note[HELP_LINE_LEN], action[HELP_ACTION_LEN], command[HELP_ACTION_LEN];
	for (int mode = 0; mode < HELP_MODES; mode++)
	{
		Help_ModeId(mode, id, sizeof(id));
		int bytes = HelpFrame(HelpPage_Start) + 4; // two blank lines
		int count = Help_ModeLines(mode, "Stop that Tank", "x1000", lines, sizeof(lines[]));
		for (int i = 0; i < count; i++)
		{
			Format(what, sizeof(what), "%s: \"%s\" fits", id, lines[i]);
			bytes += HelpText(what, lines[i]);
		}
		bytes += HelpText("title fits", HELP_START_TITLE);
		for (int i = 0; i < HELP_STEPS; i++)
		{
			for (int autoBuy = 0; autoBuy < 2; autoBuy++)
			{
				Help_StepText(Help_Step(mode, i), autoBuy == 1, label, sizeof(label), note, sizeof(note), action, sizeof(action));
				Format(what, sizeof(what), "%s: \"%s\" fits", id, note);
				int size = HelpNumber(what, label) + HelpText(what, note) + 3;
				bytes += autoBuy == 1 ? size : 0;
			}
			Help_ActionCommand(action, command, sizeof(command));
			AssertEq("each step is a key that runs a command", strncmp(command, "sm_", 3), 0);
		}
		if (Help_HasReadyLine(mode, false))
		{
			bytes += HelpText("F4 fits", HELP_START_READY);
		}
		int keep = HelpText("keep fits", HELP_START_KEEP_1) + HelpText("keep fits", HELP_START_KEEP_2);
		int first = HelpText("first steps fit", HELP_START_FIRST_1) + HelpText("first steps fit", HELP_START_FIRST_2);
		bytes += first > keep ? first : keep;
		Format(what, sizeof(what), "%s: Start here is %d bytes", id, bytes);
		AssertEq(what, bytes < HELP_SCREEN_MAX, true);
	}
	AssertEq("MvM starts with the upgrades", Help_Step(HelpMode_Mvm, 0), HelpStep_Upgrades);
	AssertEq("Slender starts with the rules", Help_Step(HelpMode_Slender, 0), HelpStep_Rules);
	AssertEq("Fast mode readies up by itself", Help_HasReadyLine(HelpMode_Mvm, true), false);
	AssertEq("Attack on Teufort waits for F4 too", Help_HasReadyLine(HelpMode_Teufort, false), true);
	AssertEq("no waves on x1000", Help_HasReadyLine(HelpMode_Mod, false), false);
}

void Test_HelpPages()
{
	char name[HELP_LABEL_LEN], note[HELP_LABEL_LEN], text[HELP_LABEL_LEN], label[HELP_LABEL_LEN], action[HELP_ACTION_LEN];
	char first[HELP_LINE_LEN], second[HELP_LINE_LEN], what[96], lines[HELP_MODE_LINES][HELP_LINE_LEN];
	int hub = strlen("Help") + 1 + strlen("Back") + 6 + strlen("Exit") + 6;
	for (int page = 0; page < HELP_PAGES; page++)
	{
		Help_PageText(page, name, sizeof(name), note, sizeof(note));
		hub += HelpNumber(name, name) + HelpText(note, note) + 3;
	}
	AssertEq("seven entries at most", HELP_PAGES <= 7, true);
	AssertEq("the hub fits", hub < HELP_SCREEN_MAX, true);

	for (int mode = 0; mode < HELP_MODES; mode++)
	{
		bool mvm = Help_IsMvm(mode);
		for (int page = HelpPage_Server; page < HelpPage_Commands; page++)
		{
			Help_PageText(page, name, sizeof(name), note, sizeof(note));
			int items = 0;
			int bytes = HelpFrame(page) + 2;
			for (int i = 0; i < Help_ItemCount(); i++)
			{
				if (!Help_ItemAt(i, page, mvm, true, text, sizeof(text), action, sizeof(action)))
				{
					continue;
				}
				items++;
				bool toggle = StrEqual(action, "convert") || StrEqual(action, "run:sm_autoupgrade");
				strcopy(label, sizeof(label), text);
				ReplaceString(label, sizeof(label), "%s", toggle ? "off" : "x1000");
				Format(what, sizeof(what), "\"%s\" fits", label);
				bytes += HelpNumber(what, label);
			}
			if (page == HelpPage_Server)
			{
				int count = Help_ModeLines(mode, "Stop that Tank", "x1000", lines, sizeof(lines[]));
				for (int i = 0; i < count; i++)
				{
					bytes += strlen(lines[i]) + 1;
				}
				bytes += strlen("Map: . Players: 10 of 10.") + 48 + 1
					+ HelpText("other servers", HELP_SERVER_HOP) + HelpText("website", HELP_SERVER_SITE);
			}
			else if (page == HelpPage_Upgrades)
			{
				Help_UpgradesText(mvm, false, first, second, sizeof(first));
				HelpText(first, first);
				HelpText(second, second);
				Help_UpgradesText(mvm, true, first, second, sizeof(first));
				bytes += HelpText(first, first) + HelpText(second, second);
			}
			else if (page == HelpPage_Friends)
			{
				bytes += 4 + HelpText("Discord", HELP_FRIENDS_DISCORD_1) + HelpText("Discord", HELP_FRIENDS_DISCORD_2)
					+ HelpText("private messages", HELP_FRIENDS_DM_1) + HelpText("private messages", HELP_FRIENDS_DM_2);
			}
			else if (page == HelpPage_Earn)
			{
				Help_EarnText(100, "$1,250,000.50", "12,345", first, second, sizeof(first));
				bytes += strlen(first) + strlen(second) + 2 + HelpText("level", HELP_EARN_LEVEL_2)
					+ HelpText("credits", HELP_EARN_CREDITS_1) + HelpText("credits", HELP_EARN_CREDITS_2);
			}
			Format(what, sizeof(what), "%s: keys 1-7", name);
			AssertEq(what, items >= 1 && items <= 7, true);
			Format(what, sizeof(what), "%s is %d bytes", name, bytes);
			AssertEq(what, bytes < HELP_SCREEN_MAX, true);
		}
	}
	Help_EarnText(4, "$12.50", "30", first, second, sizeof(first));
	AssertStrEq("level", first, "You are level 4. Playing gives XP, and XP");
	AssertStrEq("wallet without the $", second, "You have 12.50 credits and 30 gems.");
	AssertEq("no fix for the mod without a mod", Help_HasItem("run:sm_fix", HelpPage_Trouble, false, false), false);
	AssertEq("no mission vote without MvM", Help_HasItem("cmd:sm_mission", HelpPage_Server, false, false), false);
}

bool Help_HasItem(const char[] wanted, int page, bool mvm, bool mod)
{
	char label[HELP_LABEL_LEN], action[HELP_ACTION_LEN];
	for (int i = 0; i < Help_ItemCount(); i++)
	{
		if (Help_ItemAt(i, page, mvm, mod, label, sizeof(label), action, sizeof(action)) && StrEqual(action, wanted))
		{
			return true;
		}
	}
	return false;
}

void Test_ClassName()
{
	char name[16];
	Look_ClassName(view_as<int>(TFClass_DemoMan), name, sizeof(name));
	AssertStrEq("demoman", name, "demoman");
	Look_ClassName(view_as<int>(TFClass_Heavy), name, sizeof(name));
	AssertStrEq("heavy", name, "heavy");
	Look_ClassName(view_as<int>(TFClass_Engineer), name, sizeof(name));
	AssertStrEq("engineer", name, "engineer");
	Look_ClassName(view_as<int>(TFClass_Unknown), name, sizeof(name));
	AssertStrEq("no class", name, "");
}

void Test_ModelPath()
{
	char path[LOOK_MODEL_LEN];
	Look_ModelPath("models/player/items/soldier/soldier_officer.mdl", path, sizeof(path));
	AssertStrEq("stripped", path, "player/items/soldier/soldier_officer");
	Look_ModelPath("", path, sizeof(path));
	AssertStrEq("no model", path, "");
	Look_ModelPath("models/.mdl", path, sizeof(path));
	AssertStrEq("no name", path, "");
	Look_ModelPath("models/a b.mdl", path, sizeof(path));
	AssertStrEq("refused character", path, "");
	char tiny[8];
	Look_ModelPath("models/player/long.mdl", tiny, sizeof(tiny));
	AssertStrEq("too long is left out, not cut", tiny, "");
}

void Test_Attribute()
{
	LookEntry entry;
	entry.Reset();
	AssertEq("style unknown", entry.style, -1);
	entry.Attribute(LOOK_ATTRIB_EFFECT, 13.0);
	entry.Attribute(LOOK_ATTRIB_PAINT, 12073019.0);
	entry.Attribute(LOOK_ATTRIB_PAINT_BLU, 5801378.0);
	entry.Attribute(LOOK_ATTRIB_STYLE, 0.0);
	entry.Attribute(2, 5.0);
	AssertEq("effect", entry.effect, 13);
	AssertEq("paint", entry.paint, 12073019);
	AssertEq("BLU paint", entry.paint2, 5801378);
	AssertEq("style", entry.style, 0);
	entry.Attribute(LOOK_ATTRIB_PAINT, 1.0e30);
	AssertEq("out of range", entry.paint, 0);
	entry.Attribute(LOOK_ATTRIB_EFFECT, -1.0);
	AssertEq("negative", entry.effect, 0);
}

void Test_Fingerprint()
{
	LookEntry a[LOOK_ITEMS_MAX];
	LookEntry b[LOOK_ITEMS_MAX];
	for (int i = 0; i < 3; i++)
	{
		a[i].Reset();
		b[i].Reset();
		a[i].def = 100 + i;
		b[i].def = 102 - i;
	}
	Look_Sort(a, 3);
	Look_Sort(b, 3);
	AssertEq("sorted first", b[0].def, 100);
	AssertEq("sorted last", b[2].def, 102);
	AssertEq("same items, other order", Look_Fingerprint(a, 3), Look_Fingerprint(b, 3));
	b[1].paint = 12073019;
	AssertEq("another paint is another look", Look_Fingerprint(a, 3) == Look_Fingerprint(b, 3), false);
	b[1].paint = 0;
	strcopy(b[1].model, LOOK_MODEL_LEN, "player/items/hat_s1");
	AssertEq("another style is another look", Look_Fingerprint(a, 3) == Look_Fingerprint(b, 3), false);
	AssertEq("fewer items is another look", Look_Fingerprint(a, 3) == Look_Fingerprint(a, 2), false);
}
