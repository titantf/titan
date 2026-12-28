// Tests of titan-server/hitloop-pure.sp (#2837): hits that cause each other without end are stopped, normal ones are not.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/hitloop-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server hit loops",
	author = "Titan",
	description = "SourceMod tests of titan-server/hitloop-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

int g_iTestHits;
int g_iTestFound;

public void OnPluginStart()
{
	Tests_Begin("titan-server-hitloop");
	Tests_Run("one after another", Test_Row);
	Tests_Run("as deep as allowed", Test_Deep);
	Tests_Run("a loop", Test_Loop);
	Tests_Run("a loop that hits three per step", Test_Fan);
	Tests_Run("a hit without its end", Test_Reset);
	Tests_Run("a reflected hit", Test_Reflect);
	Tests_Run("two players who reflect", Test_ReflectLoop);
	Tests_End();
}

/** A hit that causes `fan` more hits, until `depth` or until it is blocked. */
void Hit(int depth, int fan)
{
	g_iTestHits++;
	HitLoopStep step = HitLoop_Enter();
	if (step == HitLoop_Found)
	{
		g_iTestFound++;
	}
	if (step == HitLoop_Fine && depth > 1)
	{
		for (int i = 0; i < fan; i++)
		{
			Hit(depth - 1, fan);
		}
	}
	HitLoop_Leave();
}

void Start()
{
	HitLoop_Reset();
	g_iTestHits = g_iTestFound = 0;
}

void Test_Row()
{
	Start();
	for (int i = 0; i < HITLOOP_LIMIT * 3; i++)
	{
		Hit(1, 0);
	}
	AssertEq("many hits in one frame are no loop", g_iTestFound, 0);
	AssertEq("depth is back", g_iHitDepth, 0);
}

void Test_Deep()
{
	Start();
	Hit(HITLOOP_LIMIT, 1);
	AssertEq("the limit itself is fine", g_iTestFound, 0);
	AssertEq("all hits ran", g_iTestHits, HITLOOP_LIMIT);
}

void Test_Loop()
{
	Start();
	Hit(100000, 1);
	AssertEq("found once", g_iTestFound, 1);
	AssertEq("stopped one past the limit", g_iTestHits, HITLOOP_LIMIT + 1);
	AssertEq("depth is back", g_iHitDepth, 0);
	AssertTrue("the next hit is fine", HitLoop_Enter() == HitLoop_Fine);
}

void Test_Fan()
{
	Start();
	Hit(100000, 3);
	AssertEq("found once", g_iTestFound, 1);
	AssertEq("the way back is short", g_iTestHits, 1 + HITLOOP_LIMIT * 3);
}

void Test_Reset()
{
	Start();
	for (int i = 0; i < HITLOOP_LIMIT * 2; i++)
	{
		HitLoop_Enter();
		HitLoop_Reset();
	}
	AssertTrue("the next frame starts at 0", HitLoop_Enter() == HitLoop_Fine);
	HitLoop_Reset();
	HitLoop_Leave();
	AssertEq("never below 0", g_iHitDepth, 0);
}

void Test_Reflect()
{
	Start();
	AssertTrue("the shot is fine", HitLoop_Enter() == HitLoop_Fine);
	AssertTrue("it goes back once", HitLoop_Enter(true) == HitLoop_Fine);
	AssertTrue("a normal hit inside the reflected one is fine", HitLoop_Enter() == HitLoop_Fine);
	AssertTrue("a reflected one, deeper, is not", HitLoop_Enter(true) == HitLoop_Reflected);
	HitLoop_Leave();
	HitLoop_Leave();
	AssertTrue("nor is one right after it", HitLoop_Enter(true) == HitLoop_Reflected);
	HitLoop_Leave();
	HitLoop_Leave();
	AssertTrue("the same shot can come back from another player", HitLoop_Enter(true) == HitLoop_Fine);
	HitLoop_Leave();
	HitLoop_Leave();
	AssertEq("depth is back", g_iHitDepth, 0);
	AssertTrue("a hit that is reflected without a shot around it", HitLoop_Enter(true) == HitLoop_Fine);
	HitLoop_Reset();
	AssertTrue("the next frame knows of none", HitLoop_Enter(true) == HitLoop_Fine);
}

/** Every hit is sent back, as the crash had it: over after the second time, far from the limit. */
void Test_ReflectLoop()
{
	Start();
	int hits = 1;
	HitLoopStep step = HitLoop_Enter();
	while (step == HitLoop_Fine && hits < 1000)
	{
		hits++;
		step = HitLoop_Enter(true);
	}
	AssertTrue("stopped as a reflected hit", step == HitLoop_Reflected);
	AssertEq("the shot, one back, one blocked", hits, 3);
	AssertFalse("not a loop to report", g_bHitLoop);
}
