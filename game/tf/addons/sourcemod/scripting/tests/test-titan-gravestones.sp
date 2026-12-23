// Tests of the gravestones' pure parts (titan-hud/gravestones-pure.sp, #255):
// one stone per player, the server cap, and whose message a player reads.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/item-effects-data>

#include "harness.sp"
#include "../titan-hud/gravestones-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: gravestones",
	author = "Titan",
	description = "SourceMod tests of titan-hud/gravestones-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-gravestones");
	Tests_Run("Grave_PickSlot", Test_PickSlot);
	Tests_Run("Grave_PickNear", Test_PickNear);
	Tests_End();
}

void Test_PickSlot()
{
	int owners[TITAN_FX_GRAVESTONE_CAP];
	float until[TITAN_FX_GRAVESTONE_CAP];
	for (int death = 0; death < TITAN_FX_GRAVESTONE_CAP; death++)
	{
		int slot = Grave_PickSlot(owners, until, TITAN_FX_GRAVESTONE_CAP, 100 + death);
		AssertEq("the next free stone", slot, death);
		owners[slot] = 100 + death;
		until[slot] = 20.0 + float(death);
	}
	AssertEq("a player's second death moves their own stone",
		Grave_PickSlot(owners, until, TITAN_FX_GRAVESTONE_CAP, 105), 5);
	AssertEq("at the cap the oldest stone goes", Grave_PickSlot(owners, until, TITAN_FX_GRAVESTONE_CAP, 200), 0);
	until[0] = 90.0;
	AssertEq("the oldest is the one that ends first", Grave_PickSlot(owners, until, TITAN_FX_GRAVESTONE_CAP, 200), 1);
	owners[7] = 0;
	AssertEq("a freed stone is used first", Grave_PickSlot(owners, until, TITAN_FX_GRAVESTONE_CAP, 200), 7);
}

/** The pick of a player at the origin among five stones, with the plugin's own numbers. */
static int Pick(const float spots[][3], int sight, int shown)
{
	float eye[3];
	return Grave_PickNear(spots, 5, eye, sight, shown, 700.0, 64.0, 150.0, 3);
}

void Test_PickNear()
{
	float spots[5][3];
	spots[0][0] = 600.0;
	spots[1][0] = 100.0;
	spots[2][1] = 300.0;
	spots[3][0] = -400.0;
	spots[4][1] = -720.0;
	AssertEq("no stone in sight", Pick(spots, 0, 0), 0);
	AssertEq("one in range, no aiming", Pick(spots, 1 << 0, 0), 1 << 0);
	AssertEq("beyond the range", Pick(spots, 1 << 4, 0), 0);
	AssertEq("one that shows stays a little further", Pick(spots, 1 << 4, 1 << 4), 1 << 4);
	AssertEq("the three nearest", Pick(spots, 31, 0), (1 << 1) | (1 << 2) | (1 << 3));
	AssertEq("one behind a wall leaves room for the next", Pick(spots, 31 & ~(1 << 2), 0), (1 << 0) | (1 << 1) | (1 << 3));
	spots[2][0] = 150.0;
	spots[2][1] = 0.0;
	AssertEq("of two side by side the nearer", Pick(spots, (1 << 1) | (1 << 2), 0), 1 << 1);
	AssertEq("the one that shows stays", Pick(spots, (1 << 1) | (1 << 2), 1 << 2), 1 << 2);
}
