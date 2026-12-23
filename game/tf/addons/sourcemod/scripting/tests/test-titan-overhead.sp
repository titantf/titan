// Tests of the shared overhead layout (include/titan/overhead.inc, #1445) and
// of the hidden player rule (include/titan/hidden.inc, #1446): the gap above
// the head is the same at every player size, sizes stay within their limits,
// and a title, an emote and the AFK sprite never overlap. Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include <titan/hidden>
#include <titan/overhead>

#define EMOTE_UNITS 12.8
#define AFK_UNITS 15.36

/** Tiny, normal, a giant, and the biggest boss (sm_spawnlegend's limit). */
static const float s_Scales[] = { 0.5, 1.0, 1.75, 3.0 };

public Plugin myinfo =
{
	name = "Titan tests: titan overhead",
	author = "Titan",
	description = "SourceMod tests of include/titan/overhead.inc and hidden.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-overhead");
	Tests_Run("normal size keeps the old title", Test_Normal);
	Tests_Run("same gap at every size", Test_Gap);
	Tests_Run("sizes and limits", Test_Limits);
	Tests_Run("title, emote and AFK sprite stack", Test_Stack);
	Tests_Run("crouched", Test_Ducked);
	Tests_Run("bad scales", Test_BadScale);
	Tests_Run("Titan_HidesCondition", Test_Hides);
	Tests_End();
}

static bool Near(float a, float b)
{
	return FloatAbs(a - b) < 0.01;
}

void Test_Normal()
{
	AssertTrue("height 92", Near(Titan_OverheadTextHeight(1.0, false), 92.0));
	AssertTrue("text size 12", Near(Titan_OverheadTextSize(1.0), 12.0));
	AssertTrue("emote size", Near(Titan_OverheadIconSize(1.0, EMOTE_UNITS), EMOTE_UNITS));
}

void Test_Gap()
{
	for (int i = 0; i < sizeof(s_Scales); i++)
	{
		float scale = s_Scales[i];
		float head = Titan_OverheadHeadTop(scale, false);
		AssertTrue("head top follows the scale", Near(head, 82.0 * scale));
		float letters = Titan_OverheadTextHeight(scale, false) - TITAN_OVERHEAD_TEXT_BELOW * Titan_OverheadTextSize(scale);
		AssertTrue("gap under the title", Near(letters - head, TITAN_OVERHEAD_GAP));
		float emote = Titan_OverheadIconHeight(scale, false, false, EMOTE_UNITS) - 0.5 * Titan_OverheadIconSize(scale, EMOTE_UNITS);
		AssertTrue("gap under a lone emote", Near(emote - head, TITAN_OVERHEAD_GAP));
	}
}

void Test_Limits()
{
	AssertTrue("0.5 stays readable", Near(Titan_OverheadTextSize(0.5), 9.0));
	AssertTrue("1.75 grows", Near(Titan_OverheadTextSize(1.75), 21.0));
	AssertTrue("3.0 is capped", Near(Titan_OverheadTextSize(3.0), 24.0));
	AssertTrue("emote at 0.5", Near(Titan_OverheadIconSize(0.5, EMOTE_UNITS), 9.6));
	AssertTrue("emote at 3.0", Near(Titan_OverheadIconSize(3.0, EMOTE_UNITS), 25.6));
}

/** An icon `units` big over the title: its bottom is just above the title's letters. */
static bool Clears(float scale, bool ducked, float units)
{
	float bottom = Titan_OverheadIconHeight(scale, ducked, true, units) - 0.5 * Titan_OverheadIconSize(scale, units);
	return Near(bottom - Titan_OverheadTextTop(scale, ducked), TITAN_OVERHEAD_STACK_GAP);
}

void Test_Stack()
{
	for (int i = 0; i < sizeof(s_Scales); i++)
	{
		AssertTrue("emote above the title", Clears(s_Scales[i], false, EMOTE_UNITS));
		AssertTrue("AFK sprite above the title", Clears(s_Scales[i], false, AFK_UNITS));
		AssertTrue("emote above the title, crouched", Clears(s_Scales[i], true, EMOTE_UNITS));
		AssertTrue("AFK sprite above the title, crouched", Clears(s_Scales[i], true, AFK_UNITS));
	}
}

void Test_Ducked()
{
	for (int i = 0; i < sizeof(s_Scales); i++)
	{
		float drop = Titan_OverheadTextHeight(s_Scales[i], false) - Titan_OverheadTextHeight(s_Scales[i], true);
		AssertTrue("the title goes down with the head", Near(drop, 20.0 * s_Scales[i]));
	}
}

void Test_BadScale()
{
	AssertTrue("0 is normal", Near(Titan_OverheadScale(0.0), 1.0));
	AssertTrue("negative is normal", Near(Titan_OverheadScale(-2.0), 1.0));
	AssertTrue("too big", Near(Titan_OverheadScale(500.0), TITAN_OVERHEAD_MAX_SCALE));
	AssertTrue("too small", Near(Titan_OverheadScale(0.001), TITAN_OVERHEAD_MIN_SCALE));
}

void Test_Hides()
{
	AssertTrue("cloak", Titan_HidesCondition(TFCond_Cloaked));
	AssertTrue("Dead Ringer", Titan_HidesCondition(TFCond_DeadRingered));
	AssertTrue("invisible", Titan_HidesCondition(TFCond_Stealthed));
	AssertTrue("invisibility fading", Titan_HidesCondition(TFCond_StealthedUserBuffFade));
	AssertTrue("disguised", Titan_HidesCondition(TFCond_Disguised));
	AssertFalse("taunting", Titan_HidesCondition(TFCond_Taunting));
	AssertFalse("disguising", Titan_HidesCondition(TFCond_Disguising));
	AssertFalse("ubercharged", Titan_HidesCondition(TFCond_Ubercharged));
}
