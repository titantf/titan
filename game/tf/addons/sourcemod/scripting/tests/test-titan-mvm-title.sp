// Tests of the search for a mission by the title it gives itself (titan-mvm/mission-title-pure.sp, #1981)
// and of the lines of a mission file (titan-mvm/popfile-lines.sp).
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/mission-title-pure.sp"

#define TITLE_LINE "NetProps.SetPropString(ent, `m_iszMvMPopfileName`, `Int Low Carbon Steal`)"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm mission title",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/mission-title-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-title");
	Tests_Run("Title_Is", Test_Is);
	Tests_Run("Title_InLine", Test_InLine);
	Tests_Run("Title_OfMap", Test_OfMap);
	Tests_Run("Title_Find", Test_Find);
	Tests_Run("PopLines_Next", Test_Lines);
	Tests_End();
}

void Test_Is()
{
	AssertTrue("a title", Title_Is("Int Low Carbon Steal"));
	AssertTrue("a short title", Title_Is("Abc"));
	AssertFalse("a file", Title_Is("scripts/population/mvm_bigrock_advanced1.pop"));
	AssertFalse("a file without a folder", Title_Is("mvm_bigrock.pop"));
	AssertFalse("no mission", Title_Is(""));
}

void Test_InLine()
{
	AssertTrue("its line", Title_InLine(TITLE_LINE, "Int Low Carbon Steal"));
	AssertFalse("a part of the title", Title_InLine(TITLE_LINE, "Low Carbon Steal"));
	AssertFalse("another title", Title_InLine(TITLE_LINE, "Adv Molybdenum"));
	AssertFalse("a line that sets something else", Title_InLine("Name `Int Low Carbon Steal`", "Int Low Carbon Steal"));
}

void Test_OfMap()
{
	AssertTrue("the map's first mission", Title_OfMap("mvm_a.pop", "mvm_a"));
	AssertTrue("another one", Title_OfMap("mvm_a_adv_b.pop", "mvm_a"));
	AssertFalse("another map", Title_OfMap("mvm_ab.pop", "mvm_a"));
	AssertFalse("not a mission", Title_OfMap("mvm_a_adv_b.txt", "mvm_a"));
}

static void WriteMission(const char[] folder, const char[] name, const char[] line)
{
	char path[PLATFORM_MAX_PATH];
	FormatEx(path, sizeof(path), "%s%s", folder, name);
	File file = OpenFile(path, "w");
	file.WriteLine("WaveSchedule");
	file.WriteLine("%s", line);
	delete file;
}

void Test_Find()
{
	static const char names[][] = { "mvm_a_adv_other.pop", "mvm_a_int_steal.pop", "mvm_b_int_steal.pop" };
	char folder[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH], expected[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, folder, sizeof(folder), "data/titan-mvm-title-test");
	CreateDirectory(folder, 511);
	StrCat(folder, sizeof(folder), "/");
	WriteMission(folder, names[0], "Name `Int Low Carbon Steal`");
	WriteMission(folder, names[1], TITLE_LINE);
	WriteMission(folder, names[2], TITLE_LINE);
	bool found = Title_Find(folder, "mvm_a", "Int Low Carbon Steal", path, sizeof(path));
	char none[PLATFORM_MAX_PATH] = "old";
	bool other = Title_Find(folder, "mvm_a", "Adv Molybdenum", none, sizeof(none));
	FormatEx(expected, sizeof(expected), "%s%s", folder, names[1]);
	char file[PLATFORM_MAX_PATH];
	for (int i = 0; i < sizeof(names); i++)
	{
		FormatEx(file, sizeof(file), "%s%s", folder, names[i]);
		DeleteFile(file);
	}
	RemoveDir(folder);
	AssertTrue("found", found);
	AssertStrEq("the mission of this map", path, expected);
	AssertFalse("a title no mission has", other);
	AssertStrEq("no file then", none, "");
}

/** The same lines as File.ReadLine: an empty one, one longer than the text, one longer than a block, no end at the last. */
void Test_Lines()
{
	char path[PLATFORM_MAX_PATH], line[64], expected[64];
	BuildPath(Path_SM, path, sizeof(path), "data/titan-mvm-lines-test.pop");
	File file = OpenFile(path, "w");
	file.WriteString("WaveSchedule\r\n\n{\n", false);
	for (int i = 0; i < POPLINES_BLOCK; i++)
	{
		file.WriteInt8('a' + i % 26);
	}
	file.WriteString("\n\tWave // the first\n}", false);
	delete file;

	file = OpenFile(path, "r", true);
	bool open = PopLines_Open(path), same = true, more = file != null;
	int lines;
	while (more && same)
	{
		more = file.ReadLine(expected, sizeof(expected));
		same = PopLines_Next(line, sizeof(line)) == more && (!more || StrEqual(line, expected));
		lines += more ? 1 : 0;
	}
	delete file;
	PopLines_Close();
	DeleteFile(path);
	AssertTrue("open", open);
	AssertTrue("the same lines", same);
	AssertTrue("all of them", lines > POPLINES_BLOCK / sizeof(line));
	AssertFalse("nothing after it is closed", PopLines_Next(line, sizeof(line)));
	AssertFalse("no such file", PopLines_Open(path));
}
