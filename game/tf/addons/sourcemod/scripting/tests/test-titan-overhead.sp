// Tests of the shared overhead layout (include/titan/overhead.inc, #1445) and
// of the hidden player rule (include/titan/hidden.inc, #1446): the gap above
// the head is the same at every player size, sizes stay within their limits,
// and a title, an emote and the AFK sprite never overlap; and of the rules for
// the look a disguised Spy copies (#1841). Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include <titan/hidden>
#include <titan/overhead>

/** Tiny, normal, a giant, and the biggest boss (sm_spawnlegend's limit). */
static const float s_Scales[] = { 0.5, 1.0, 1.75, 3.0 };

/** Icon sizes at normal size: small, an emote or the AFK sprite, and one that meets TF2's limit. */
static const float s_Icons[] = { 12.8, TITAN_OVERHEAD_ICON_SIZE, 50.0 };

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
	Tests_Run("normal size", Test_Normal);
	Tests_Run("same gap at every size", Test_Gap);
	Tests_Run("sizes and limits", Test_Limits);
	Tests_Run("icon sizes are ones TF2 can send", Test_Icon);
	Tests_Run("title and icon stack", Test_Stack);
	Tests_Run("crouched", Test_Ducked);
	Tests_Run("bad scales", Test_BadScale);
	Tests_Run("resized titles", Test_TitleSize);
	Tests_Run("bad title sizes", Test_BadTitleSize);
	Tests_Run("Titan_HidesCondition", Test_Hides);
	Tests_Run("props of Prop Hunt", Test_Props);
	Tests_Run("who sees a disguise", Test_DisguiseSeen);
	Tests_Run("disguise steps", Test_DisguiseNext);
	Tests_End();
}

static bool Near(float a, float b)
{
	return FloatAbs(a - b) < 0.01;
}

void Test_Normal()
{
	AssertTrue("height 86.75", Near(Titan_OverheadTextHeight(1.0, false), 86.75));
	AssertTrue("the letters end below the third person crosshair", Titan_OverheadTextTop(1.0, false) < 95.0);
	AssertTrue("text size 7.5", Near(Titan_OverheadTextSize(1.0), 7.5));
	AssertTrue("emote size 32", Near(Titan_OverheadIconSize(1.0), 32.0));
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
		float emote = Titan_OverheadIconHeight(scale, false, false) - 0.5 * Titan_OverheadIconSize(scale);
		AssertTrue("gap under a lone emote", Near(emote - head, TITAN_OVERHEAD_GAP));
	}
}

void Test_Limits()
{
	AssertTrue("0.5 stays readable", Near(Titan_OverheadTextSize(0.5), 5.625));
	AssertTrue("1.75 grows", Near(Titan_OverheadTextSize(1.75), 13.125));
	AssertTrue("3.0 is capped", Near(Titan_OverheadTextSize(3.0), 15.0));
	AssertTrue("emote at 0.5", Near(Titan_OverheadIconSize(0.5), 24.0));
	AssertTrue("emote at 3.0", Near(Titan_OverheadIconSize(3.0), 64.0));
}

/** TF2 sends a sprite's scale in steps of 0.25 from 0.25 to 64: a size between two steps is drawn at another size than the layout uses. */
void Test_Icon()
{
	for (int i = 0; i < sizeof(s_Icons); i++)
	{
		for (float scale = 0.1; scale < 4.0; scale += 0.07)
		{
			float size = Titan_OverheadIconSize(scale, s_Icons[i]);
			float steps = size / 0.25;
			AssertTrue("on a step", Near(steps, float(RoundToNearest(steps))));
			AssertTrue("within TF2's limits", size >= 0.25 && size <= 64.0);
		}
	}
	AssertTrue("12.8 is drawn at 13", Near(Titan_OverheadIconSize(1.0, 12.8), 13.0));
	AssertTrue("the limit holds", Near(Titan_OverheadIconSize(2.0, 50.0), 64.0));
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
		for (int j = 0; j < sizeof(s_Icons); j++)
		{
			AssertTrue("icon above the title", Clears(s_Scales[i], false, s_Icons[j]));
			AssertTrue("icon above the title, crouched", Clears(s_Scales[i], true, s_Icons[j]));
		}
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

/** The text size of a title at `percent` over a player of this scale. */
static float Resized(float scale, int percent)
{
	return Titan_OverheadTextSize(scale, Titan_OverheadTitleBase(scale, percent));
}

/** A Title Resizer's size (#1676): it scales the title, inside the limits a normal title has. */
void Test_TitleSize()
{
	AssertTrue("normal size", Near(Titan_OverheadTitleBase(1.75, 100), TITAN_OVERHEAD_TITLE_SIZE));
	AssertTrue("125%", Near(Resized(1.0, 125), 9.375));
	AssertTrue("smallest", Near(Resized(1.0, TITAN_OVERHEAD_SIZE_MIN), 5.625));
	AssertTrue("biggest", Near(Resized(1.0, TITAN_OVERHEAD_SIZE_MAX), 11.25));
	AssertTrue("grows with the player", Near(Resized(1.2, 125), 11.25));
	AssertTrue("the biggest title ends below the third person crosshair",
		Titan_OverheadTextTop(1.0, false, Titan_OverheadTitleBase(1.0, TITAN_OVERHEAD_SIZE_MAX)) < 98.0);
	for (int i = 0; i < sizeof(s_Scales); i++)
	{
		for (int percent = TITAN_OVERHEAD_SIZE_MIN; percent <= TITAN_OVERHEAD_SIZE_MAX; percent += 5)
		{
			float scale = s_Scales[i];
			float base = Titan_OverheadTitleBase(scale, percent);
			float size = Titan_OverheadTextSize(scale, base);
			AssertTrue("within the title's limits", size > 5.624 && size < 15.001);
			float letters = Titan_OverheadTextHeight(scale, false, base) - TITAN_OVERHEAD_TEXT_BELOW * size;
			AssertTrue("the same gap above the head", Near(letters - Titan_OverheadHeadTop(scale, false), TITAN_OVERHEAD_GAP));
			float emote = Titan_OverheadIconHeight(scale, false, true, _, base) - 0.5 * Titan_OverheadIconSize(scale);
			AssertTrue("an emote stays above the letters",
				Near(emote - Titan_OverheadTextTop(scale, false, base), TITAN_OVERHEAD_STACK_GAP));
		}
	}
}

/** Whatever the API sends, a title is never drawn outside the limits (#1676). */
void Test_BadTitleSize()
{
	AssertTrue("none is normal", Titan_OverheadTitlePercent(0) == TITAN_OVERHEAD_SIZE_NORMAL);
	AssertTrue("negative is normal", Titan_OverheadTitlePercent(-50) == TITAN_OVERHEAD_SIZE_NORMAL);
	AssertTrue("too small", Titan_OverheadTitlePercent(10) == TITAN_OVERHEAD_SIZE_MIN);
	AssertTrue("too big", Titan_OverheadTitlePercent(900) == TITAN_OVERHEAD_SIZE_MAX);
	AssertTrue("too big, drawn", Near(Resized(1.0, 900), 11.25));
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

void Test_Props()
{
	AssertTrue("a prop", Titan_PropsHide("Prop Hunt", 2));
	AssertFalse("a hunter", Titan_PropsHide("Prop Hunt", 3));
	AssertFalse("a spectator", Titan_PropsHide("Prop Hunt", 1));
	AssertFalse("RED in another mode", Titan_PropsHide("Freak Fortress x10", 2));
	AssertFalse("no server type", Titan_PropsHide("", 2));
}

void Test_DisguiseSeen()
{
	AssertTrue("RED Spy, BLU viewer", Titan_SeesDisguise(2, 3));
	AssertTrue("BLU Spy, RED viewer", Titan_SeesDisguise(3, 2));
	AssertFalse("own team", Titan_SeesDisguise(2, 2));
	AssertFalse("spectator", Titan_SeesDisguise(2, 1));
	AssertFalse("no team yet", Titan_SeesDisguise(3, 0));
	AssertFalse("Spy without a team", Titan_SeesDisguise(0, 2));
	AssertTrue("a Spy of the viewer's team wears a mask", Titan_DisguiseMasked(8, 2, 2));
	AssertFalse("a Spy of the other team", Titan_DisguiseMasked(8, 3, 2));
	AssertFalse("a Scout of the viewer's team", Titan_DisguiseMasked(1, 2, 2));
}

void Test_DisguiseNext()
{
	AssertTrue("not disguised", Titan_DisguiseNext(false, 0, 0, 0, false, 0, 0, 0, false) == TitanDisguise_None);
	AssertTrue("a new disguise", Titan_DisguiseNext(false, 0, 0, 0, true, 3, 2, 7, true) == TitanDisguise_Start);
	AssertTrue("nobody to copy", Titan_DisguiseNext(false, 0, 0, 0, true, 3, 2, 0, false) == TitanDisguise_Start);
	AssertTrue("someone to copy now", Titan_DisguiseNext(true, 3, 2, 0, true, 3, 2, 7, true) == TitanDisguise_Start);
	AssertTrue("the same one", Titan_DisguiseNext(true, 3, 2, 7, true, 3, 2, 7, true) == TitanDisguise_Follow);
	AssertTrue("the target died", Titan_DisguiseNext(true, 3, 2, 7, true, 3, 2, 7, false) == TitanDisguise_Keep);
	AssertTrue("the target left", Titan_DisguiseNext(true, 3, 2, 7, true, 3, 2, 0, false) == TitanDisguise_Keep);
	AssertTrue("another target", Titan_DisguiseNext(true, 3, 2, 7, true, 3, 2, 8, true) == TitanDisguise_Start);
	AssertTrue("another class", Titan_DisguiseNext(true, 3, 2, 7, true, 6, 2, 7, true) == TitanDisguise_Start);
	AssertTrue("another team", Titan_DisguiseNext(true, 3, 2, 7, true, 3, 3, 7, true) == TitanDisguise_Start);
	AssertTrue("over", Titan_DisguiseNext(true, 3, 2, 7, false, 0, 0, 0, false) == TitanDisguise_End);
}
