// Tests of the public lines when several players finish a campaign step or level up
// together (#5080): titan-challenges/together-pure.sp and titan-economy/levels-pure.sp.
#pragma semicolon 1
#pragma newdecls required
#pragma dynamic 65536

#include <sourcemod>

#include "harness.sp"

/** As in include/titan/chat.inc, which needs plugins this server does not run. */
#define TITAN_CHAT_NAME_BYTES 200

#include "../titan-challenges/together-pure.sp"
#include "../titan-economy/levels-pure.sp"

#define TEAM 10

public Plugin myinfo =
{
	name = "Titan tests: together",
	author = "Titan",
	description = "SourceMod tests of campaign and level lines of several players",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-together");
	Tests_Run("a whole team finishes the same step", Test_Team);
	Tests_Run("one player alone", Test_Alone);
	Tests_Run("different steps and rewards stay apart", Test_Apart);
	Tests_Run("Together_IsRare", Test_Rare);
	Tests_Run("Together_Others", Test_Others);
	Tests_Run("Levels_Put", Test_Levels);
	Tests_End();
}

void Put(ArrayList lines, int client, TogetherKind kind, const char[] text, const char[] quality = "", const char[] many = "")
{
	TogetherLine line;
	line.kind = kind;
	strcopy(line.text, sizeof(line.text), text);
	strcopy(line.quality, sizeof(line.quality), quality);
	if (kind == Together_Reward)
	{
		strcopy(line.method, sizeof(line.method), "earned from a campaign contract");
		line.rare = Together_IsRare(quality, many);
	}
	FormatEx(line.who, sizeof(line.who), "Player %d", client);
	Together_Merge(lines, line, client);
}

/** What one player gets for the last step of a pack. */
void Finish(ArrayList lines, int client)
{
	Put(lines, client, Together_Contract, "Reach wave 90");
	Put(lines, client, Together_Pack, "Endurance");
	Put(lines, client, Together_Reward, "5,000 XP", "Mythic", "XP");
	Put(lines, client, Together_Reward, "1 Uncommon Chest", "Uncommon", "Uncommon Chests");
	Put(lines, client, Together_Reward, "1 Epic Chest", "Epic", "Epic Chests");
}

int Public(ArrayList lines)
{
	int players = Together_Players(lines);
	int total;
	TogetherLine line;
	for (int i = 0; i < lines.Length; i++)
	{
		lines.GetArray(i, line);
		total += Together_IsPublic(line, players) ? 1 : 0;
	}
	return total;
}

void Test_Team()
{
	ArrayList lines = new ArrayList(sizeof(TogetherLine));
	for (int client = 1; client <= TEAM; client++)
	{
		Finish(lines, client);
	}
	AssertEq("players", Together_Players(lines), TEAM);
	AssertEq("public lines: contract, pack and the rare chest", Public(lines), 3);
	TogetherLine line;
	lines.GetArray(0, line);
	AssertEq("one contract line for all", line.count, TEAM);
	AssertStrEq("it names the first", line.who, "Player 1");
	AssertTrue("it knows who took part", line.by[1] && line.by[TEAM] && !line.by[TEAM + 1]);
	lines.GetArray(1, line);
	AssertTrue("the pack line comes next", line.kind == Together_Pack);
	AssertEq("one pack line for all", line.count, TEAM);
	delete lines;
}

void Test_Alone()
{
	ArrayList lines = new ArrayList(sizeof(TogetherLine));
	Finish(lines, 7);
	AssertEq("everything is told as before", Public(lines), 5);
	Put(lines, 7, Together_Contract, "Reach wave 90");
	TogetherLine line;
	lines.GetArray(0, line);
	AssertEq("the same player counts once", line.count, 1);
	AssertEq("still one player", Together_Players(lines), 1);
	delete lines;
}

void Test_Apart()
{
	ArrayList lines = new ArrayList(sizeof(TogetherLine));
	Put(lines, 1, Together_Contract, "Reach wave 90");
	Put(lines, 2, Together_Contract, "Destroy 5 tanks");
	Put(lines, 2, Together_Pack, "Reach wave 90");
	Put(lines, 1, Together_Reward, "1 Epic Chest", "Epic", "Epic Chests");
	Put(lines, 2, Together_Reward, "1 Rare Chest", "Rare", "Rare Chests");
	AssertEq("five lines", lines.Length, 5);
	AssertEq("all of them public", Public(lines), 5);
	delete lines;
}

void Test_Rare()
{
	AssertTrue("a Rare item", Together_IsRare("Rare", "Rare Chests"));
	AssertTrue("an Iconic item", Together_IsRare("Iconic", "Iconic Hats"));
	AssertTrue("Titan+", Together_IsRare("Unique", ""));
	AssertTrue("not a Common item", !Together_IsRare("Common", "Common Chests"));
	AssertTrue("not an Uncommon item", !Together_IsRare("Uncommon", "Uncommon Chests"));
	AssertTrue("not XP", !Together_IsRare("Mythic", "XP"));
	AssertTrue("not credits", !Together_IsRare("Mythic", "Credits"));
	AssertTrue("not gems", !Together_IsRare("Mythic", "Gems"));
	AssertTrue("not a reward without a quality", !Together_IsRare("", ""));
}

void Test_Others()
{
	char text[32];
	Together_Others(1, text, sizeof(text));
	AssertStrEq("one player", text, "");
	Together_Others(2, text, sizeof(text));
	AssertStrEq("two players", text, " and 1 other player");
	Together_Others(100, text, sizeof(text));
	AssertStrEq("a full server", text, " and 99 other players");
}

void Test_Levels()
{
	ArrayList lines = new ArrayList(sizeof(LevelLine));
	LevelLine line;
	for (int client = 1; client <= 3; client++)
	{
		line.client = client;
		strcopy(line.text, sizeof(line.text), "Level 5");
		Levels_Put(lines, line);
	}
	line.client = 2;
	strcopy(line.text, sizeof(line.text), "Level 6");
	Levels_Put(lines, line);
	AssertEq("one line per player", lines.Length, 3);
	AssertTrue("three players share a line", lines.Length > LEVELS_NAMED);
	lines.GetArray(1, line);
	AssertStrEq("the newest level", line.text, "Level 6");
	delete lines;
}
