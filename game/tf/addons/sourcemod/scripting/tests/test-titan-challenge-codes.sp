// Tests of the slots that count a law module (titan-challenges/codes-pure.sp).
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"

/** As in titan-challenges/globals.sp. */
#define CHALLENGES_MAX 96
#include "../titan-challenges/codes-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: challenge codes",
	author = "Titan",
	description = "SourceMod tests of titan-challenges/codes-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-challenge-codes");
	Tests_Run("nothing counts", Test_None);
	Tests_Run("only the slots of the module", Test_Slots);
	Tests_Run("every slot of a full list", Test_Full);
	Tests_Run("a done contract leaves the list", Test_Erase);
	Tests_End();
}

void Test_None()
{
	int mask[CODES_WORDS];
	AssertTrue("no slots loaded", !Codes_Get(null, "kill", mask));
	StringMap codes = new StringMap();
	AssertTrue("empty list", !Codes_Get(codes, "kill", mask));
	Codes_Add(codes, "kill", 0);
	AssertTrue("another module", !Codes_Get(codes, "kill_all", mask));
	delete codes;
}

void Test_Slots()
{
	int mask[CODES_WORDS];
	StringMap codes = new StringMap();
	Codes_Add(codes, "kill", 3);
	Codes_Add(codes, "distance", 4);
	Codes_Add(codes, "kill", 40);
	Codes_Add(codes, "kill", 40); // two objectives of one contract
	AssertTrue("kill counts", Codes_Get(codes, "kill", mask));
	for (int slot = 0; slot < CHALLENGES_MAX; slot++)
	{
		char name[32];
		FormatEx(name, sizeof(name), "kill, slot %d", slot);
		AssertTrue(name, Codes_Has(mask, slot) == (slot == 3 || slot == 40));
	}
	AssertTrue("distance counts", Codes_Get(codes, "distance", mask));
	AssertTrue("distance, slot 4", Codes_Has(mask, 4));
	AssertTrue("distance, slot 3", !Codes_Has(mask, 3));
	delete codes;
}

/** The slots behind a finished one move up: their points must not stop, nor go to a neighbour. */
void Test_Erase()
{
	int mask[CODES_WORDS];
	StringMap codes = new StringMap();
	Codes_Add(codes, "kill", 3);
	Codes_Add(codes, "kill", 10);
	Codes_Add(codes, "kill", 32);
	Codes_Add(codes, "distance", 95);
	Codes_Erase(codes, 10);
	AssertTrue("kill still counts", Codes_Get(codes, "kill", mask));
	for (int slot = 0; slot < CHALLENGES_MAX; slot++)
	{
		char name[32];
		FormatEx(name, sizeof(name), "kill, slot %d", slot);
		AssertTrue(name, Codes_Has(mask, slot) == (slot == 3 || slot == 31));
	}
	AssertTrue("distance still counts", Codes_Get(codes, "distance", mask));
	AssertTrue("distance moved up", Codes_Has(mask, 94) && !Codes_Has(mask, 95));
	delete codes;
}

void Test_Full()
{
	int mask[CODES_WORDS];
	StringMap codes = new StringMap();
	for (int slot = 0; slot < CHALLENGES_MAX; slot++)
	{
		Codes_Add(codes, "kill", slot);
	}
	AssertTrue("kill counts", Codes_Get(codes, "kill", mask));
	for (int slot = 0; slot < CHALLENGES_MAX; slot++)
	{
		char name[32];
		FormatEx(name, sizeof(name), "slot %d", slot);
		AssertTrue(name, Codes_Has(mask, slot));
	}
	delete codes;
}
