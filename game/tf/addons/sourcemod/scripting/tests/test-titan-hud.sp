// Tests of titan-hud's pure text logic (titan-hud/pure.sp), the level progression,
// ranks, the AFK line, the level bar, the spectator block and the right panel
// composition and the overhead title colour. The panel's pages are in
// hud-pages.sp, its Auto mode in hud-auto.sp. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include <titan/level-curve>
#include "../titan-hud/pure.sp"
#include "../titan-hud/pages.sp"
#include "../titan-hud/page-turn.sp"
#include "../titan-hud/auto.sp"
#include <titan/common/shimmer>
#include <titan/common/shimmer-letters>
#include <titan/common/utf8>
#include "hud-pages.sp"
#include "hud-auto.sp"
#include "../titan-hud/unusual_data.sp"
#include "../titan-hud/unusual-pure.sp"
#include "hud-unusual.sp"
#include "../titan-hud/target-pure.sp"
#include "hud-target.sp"
#include "../titan-hud/logo-pure.sp"
#include "hud-logo.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-hud",
	author = "Titan",
	description = "SourceMod tests of titan-hud/pure.sp and auto.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-hud");
	Tests_Run("TitanLevel_Progress", Test_Progression);
	Tests_Run("Hud_FormatIdle", Test_FormatIdle);
	Tests_Run("Level_FormatBar", Test_LevelBar);
	Tests_Run("Panel_FormatSpectators", Test_Spectators);
	Tests_Run("Panel_Find", Test_PanelFind);
	Tests_Run("Panel_BuildBlocks", Test_PanelBlocks);
	Tests_Run("Panel_Layout", Test_PanelPages);
	Tests_Run("Panel_PageText limit", Test_PanelLimit);
	Tests_Run("Panel_ShowAll", Test_PanelShowAll);
	Tests_Run("Panel_Turn", Test_PanelTurn);
	Tests_Run("Panel_Clip", Test_PanelClip);
	Tests_Run("Auto_FromLine", Test_AutoFromLine);
	Tests_Run("Auto_Rank", Test_AutoRank);
	Tests_Run("Auto_Rank stays calm", Test_AutoCalm);
	Tests_Run("Auto tracked only", Test_AutoTrackedOnly);
	Tests_Run("Auto_Blocks pages", Test_AutoPages);
	Tests_Run("Panel_Text stays steady on Auto", Test_AutoSteady);
	Tests_Run("Titan_HintSafe", Test_HintSafe);
	Tests_Run("Titan_Wrap", Test_Wrap);
	Tests_Run("Hud_ParseRgb", Test_ParseRgb);
	Tests_Run("Hud_TitlePath", Test_TitlePath);
	Tests_Run("Hud_TitleColor", Test_TitleColor);
	Tests_Run("Titan_ShimmerColor", Test_Shimmer);
	Tests_Run("Titan_GradientColor", Test_Gradient);
	Tests_Run("Titan_LetterLayout", Test_Letters);
	Tests_Run("Target_Lines", Test_TargetLines);
	Tests_Run("Logo_Hold", Test_LogoHold);
	Tests_Run("Logo_Y", Test_LogoPlace);
	Tests_Run("Unusual_Parse", Test_UnusualParse);
	Tests_Run("Unusual_Offset", Test_UnusualOffset);
	Tests_Run("Unusual_Height", Test_UnusualHeight);
	Tests_Run("Unusual_Nearest", Test_UnusualNearest);
	Tests_Run("Unusual_StoneSlot", Test_UnusualStones);
	Tests_End();
}

void Test_Progression()
{
	int current, span;
	TitanLevel_Progress(1500, current, span);
	AssertEq("early current", current, 500);
	AssertEq("early span", span, 1000);
	TitanLevel_Progress(25000, current, span);
	AssertEq("25,000 current", current, 0);
	AssertEq("25,000 span", span, 1000);
	TitanLevel_Progress(70000, current, span);
	AssertEq("later current", current, 5000);
	AssertEq("later span", span, 20000);
	TitanLevel_Progress(199566000, current, span);
	AssertEq("tier current", current, 1000);
	AssertEq("tier span", span, 40000);
}

void Test_FormatIdle()
{
	char text[72];
	Hud_FormatIdle(30, text, sizeof(text));
	AssertStrEq("seconds", text, "AFK for 30 secs");
	Hud_FormatIdle(60, text, sizeof(text));
	AssertStrEq("one minute is still seconds", text, "AFK for 60 secs");
	Hud_FormatIdle(119, text, sizeof(text));
	AssertStrEq("one minute", text, "AFK for 1 min");
	Hud_FormatIdle(120, text, sizeof(text));
	AssertStrEq("minutes", text, "AFK for 2 mins");
	Hud_FormatIdle(3660, text, sizeof(text));
	AssertStrEq("61 minutes", text, "AFK for 61 mins");
	Hud_FormatIdle(3720, text, sizeof(text));
	AssertStrEq("one hour", text, "AFK for 1 hour 2 mins");
	Hud_FormatIdle(7200, text, sizeof(text));
	AssertStrEq("two hours", text, "AFK for 2 hours 0 min");
	Hud_FormatIdle(6300, text, sizeof(text));
	AssertStrEq("an hour and 45 minutes is not two hours", text, "AFK for 1 hour 45 mins");
	Hud_FormatIdle(7199, text, sizeof(text));
	AssertStrEq("never 60 minutes", text, "AFK for 1 hour 59 mins");
}

/** "<current> " + `filled` bar cells + two spaces per empty cell. */
static void ExpectedBar(const char[] current, int filled, char[] out, int maxlen)
{
	Format(out, maxlen, "%s ", current);
	for (int i = 0; i < 10; i++)
	{
		StrCat(out, maxlen, i < filled ? "▬" : "  ");
	}
}

void Test_LevelBar()
{
	char bar[256], expected[256];
	Level_FormatBar("500", 50.0, bar, sizeof(bar));
	ExpectedBar("500", 6, expected, sizeof(expected));
	AssertStrEq("half (cells 0 to 50 filled)", bar, expected);
	Level_FormatBar("0", 0.0, bar, sizeof(bar));
	ExpectedBar("0", 1, expected, sizeof(expected));
	AssertStrEq("empty level shows one cell", bar, expected);
	Level_FormatBar("999", 100.0, bar, sizeof(bar));
	ExpectedBar("999", 10, expected, sizeof(expected));
	AssertStrEq("full", bar, expected);
	Level_FormatBar("12", 9.9, bar, sizeof(bar));
	ExpectedBar("12", 1, expected, sizeof(expected));
	AssertStrEq("just below the second cell", bar, expected);
}

void Test_Spectators()
{
	char out[256];
	Panel_FormatSpectators(0, "", true, 1, out, sizeof(out));
	AssertStrEq("nobody", out, "");
	Panel_FormatSpectators(1, "Bob\n", true, 1, out, sizeof(out));
	AssertStrEq("alive, list", out, "1 Spectator\nBob\n \n");
	Panel_FormatSpectators(2, "A\nB\n", true, 2, out, sizeof(out));
	AssertStrEq("alive, count only", out, "2 Spectators \n");
	Panel_FormatSpectators(2, "A\nB\n", false, 1, out, sizeof(out));
	AssertStrEq("spectating, list", out, "2 Spectating\nA\nB\n \n");
	Panel_FormatSpectators(3, "", false, 2, out, sizeof(out));
	AssertStrEq("spectating, count only", out, "3 Spectating \n");
}

void Test_PanelClip()
{
	char text[64];
	strcopy(text, sizeof(text), "short\n \n");
	Panel_Clip(text, 32);
	AssertStrEq("short text stays", text, "short\n \n");
	strcopy(text, sizeof(text), "first line\nsecond line\nthird line\n");
	Panel_Clip(text, 20);
	AssertStrEq("cut after the last whole line", text, "first line\n");
	strcopy(text, sizeof(text), "aaaaaaaa★★★★");
	Panel_Clip(text, 12);
	AssertStrEq("one long line keeps whole characters", text, "aaaaaaaa★");
	strcopy(text, sizeof(text), "Job\n1/5\n \nChallenge\n2/9\n(1h)\n \n");
	Panel_Clip(text, 30);
	AssertStrEq("a block that does not fit is left out whole", text, "Job\n1/5\n \n");
}

void Test_HintSafe()
{
	char text[64];
	strcopy(text, sizeof(text), "Defusing 40%\nReward: 500 XP each\n \n");
	Titan_HintSafe(text, sizeof(text));
	AssertStrEq("a real percent sign, never a key bind (#1283, #1307)", text, "Defusing 40％\nReward: 500 XP each\n \n");
	Titan_HintSafe(text, sizeof(text));
	AssertStrEq("running it twice changes nothing", text, "Defusing 40％\nReward: 500 XP each\n \n");
	strcopy(text, sizeof(text), "ab★");
	text[4] = '\0';
	Titan_HintSafe(text, sizeof(text));
	AssertStrEq("a cut character is dropped (#1307)", text, "ab");
	strcopy(text, sizeof(text), "★x");
	text[0] = 'y';
	AssertEq("stray continuation bytes are dropped", Titan_Utf8Clean(text), 2);
	AssertStrEq("only whole characters stay", text, "yx");
	strcopy(text, sizeof(text), "Team ★ King's Guard");
	Titan_HintSafe(text, sizeof(text));
	AssertStrEq("whole text stays", text, "Team ★ King's Guard");
}

void Test_Wrap()
{
	char out[96];
	Titan_Wrap("Hold the point", out, sizeof(out), 34, 2);
	AssertStrEq("a short objective stays on one line", out, "Hold the point");
	Titan_Wrap("Push the cart to your side's goal before the other team pushes it to theirs", out, sizeof(out), 34, 2);
	AssertStrEq("a long objective breaks at spaces and ends in dots (#1251)", out, "Push the cart to your side's goal\nbefore the other team pushes it...");
	Titan_Wrap("★★★★★★★★★★★★★★★★★★★★", out, sizeof(out), 10, 1);
	AssertStrEq("a long word is cut at a whole character", out, "★★...");
	Titan_Wrap("", out, sizeof(out), 34, 2);
	AssertStrEq("no objective, no lines", out, "");
}

void Test_ParseRgb()
{
	int rgb[3];
	AssertTrue("plain", Hud_ParseRgb("ff8000", rgb));
	AssertEq("plain r", rgb[0], 255);
	AssertEq("plain g", rgb[1], 128);
	AssertEq("plain b", rgb[2], 0);
	AssertTrue("hash and capitals", Hud_ParseRgb("#00FF7f", rgb));
	AssertEq("hash g", rgb[1], 255);
	AssertEq("hash b", rgb[2], 127);
	AssertTrue("first run of a gradient", Hud_ParseRgb("112233,ffffff", rgb));
	AssertEq("gradient r", rgb[0], 0x11);
	AssertEq("gradient b", rgb[2], 0x33);
	AssertFalse("empty", Hud_ParseRgb("", rgb));
	AssertFalse("short", Hud_ParseRgb("fff", rgb));
	AssertFalse("not hex", Hud_ParseRgb("zz0000", rgb));
}

void Test_TitlePath()
{
	char path[TITLE_PATH_LEN];
	Hud_TitlePath(0, "name", path, sizeof(path));
	AssertStrEq("the shared title", path, "profile.title.name");
	Hud_TitlePath(1, "name", path, sizeof(path));
	AssertStrEq("the Scout's own", path, "profile.title.classes.1.name");
	Hud_TitlePath(9, "gradient", path, sizeof(path));
	AssertStrEq("the longest field fits", path, "profile.title.classes.9.gradient");
}

void Test_TitleColor()
{
	int rgb[3];
	Hud_TitleColor("", rgb);
	AssertEq("no colour is white", rgb[0] + rgb[1] + rgb[2], 765);
	Hud_TitleColor("ff0000", rgb);
	AssertEq("red reads: kept r", rgb[0], 255);
	AssertEq("red reads: kept g", rgb[1], 0);
	Hud_TitleColor("ffd700", rgb);
	AssertEq("gold kept", rgb[1], 215);
	Hud_TitleColor("000080", rgb);
	AssertTrue("navy lifted to 4.5:1", Hud_ContrastOnBlack(rgb) >= 4.5);
	AssertTrue("navy stays blue", rgb[2] > rgb[0] && rgb[2] > rgb[1]);
	AssertTrue("navy not white", rgb[0] < 200);
	Hud_TitleColor("000000", rgb);
	AssertTrue("black lifted to 4.5:1", Hud_ContrastOnBlack(rgb) >= 4.5);
	AssertTrue("black becomes grey", rgb[0] == rgb[1] && rgb[1] == rgb[2] && rgb[0] < 255);
	Hud_TitleColor("800080", rgb);
	AssertTrue("purple lifted", Hud_ContrastOnBlack(rgb) >= 4.5);
	AssertEq("purple keeps no green", rgb[1], 0);
}

void Test_Shimmer()
{
	int rgb[3];
	Titan_ShimmerColor(TITAN_SHIMMER_PLUS, 0.0, rgb, 7.0);
	AssertEq("starts on the first Titan+ stop", (rgb[0] << 16) | (rgb[1] << 8) | rgb[2], 0x9EFFEF);
	Titan_ShimmerColor(TITAN_SHIMMER_PLUS, 1.0, rgb, 7.0);
	AssertEq("one stop later", (rgb[0] << 16) | (rgb[1] << 8) | rgb[2], 0xD1FFD6);
	Titan_ShimmerColor(TITAN_SHIMMER_PLUS, 0.5, rgb, 7.0);
	AssertTrue("halfway between the first two", rgb[0] > 0x9E && rgb[0] < 0xD1 && rgb[2] < 0xEF && rgb[2] > 0xD6);
	Titan_ShimmerColor(TITAN_SHIMMER_PLUS, 6.5, rgb, 7.0);
	AssertTrue("the last stop blends back into the first", rgb[0] < 0xFF && rgb[0] > 0x9E && rgb[2] > 0xA3 && rgb[2] < 0xEF);
	Titan_ShimmerColor(TITAN_SHIMMER_PLUS, 15.0, rgb, 7.0);
	AssertEq("loops", (rgb[0] << 16) | (rgb[1] << 8) | rgb[2], 0xD1FFD6);
	for (int i = 0; i < TITAN_SHIMMER_STOPS; i++)
	{
		Titan_ShimmerStop(TITAN_SHIMMER_PLUS, i, rgb);
		AssertTrue("every Titan+ stop reads on black", Hud_ContrastOnBlack(rgb) >= 4.5);
		Titan_ShimmerStop(TITAN_SHIMMER_RAINBOW, i, rgb);
		AssertTrue("every rainbow stop reads on black", Hud_ContrastOnBlack(rgb) >= 4.5);
	}
}

// Title gradients (#1343): the same numbers as contracts/title-gradient.test.ts.
void Test_Gradient()
{
	int stops[TITAN_GRADIENT_STOPS_MAX], count, rgb[3];
	float period;
	AssertEq("a sweep spec", Titan_ParseGradient("sweep 4 FF0000 0000FF", stops, count, period), TITAN_GRADIENT_SWEEP);
	AssertEq("two stops", count, 2);
	AssertEq("first stop", stops[0], 0xFF0000);
	AssertEq("second stop", stops[1], 0x0000FF);
	AssertTrue("its loop", period == 4.0);
	Titan_GradientColor(TITAN_GRADIENT_SWEEP, stops, count, period, 0.0, 0.0, rgb);
	AssertEq("starts on the first stop", (rgb[0] << 16) | (rgb[1] << 8) | rgb[2], 0xFF0000);
	Titan_GradientColor(TITAN_GRADIENT_SWEEP, stops, count, period, 1.0, 0.0, rgb);
	AssertEq("halfway to the second", (rgb[0] << 16) | (rgb[1] << 8) | rgb[2], 0x800080);
	Titan_GradientColor(TITAN_GRADIENT_SWEEP, stops, count, period, 2.0, 0.0, rgb);
	AssertEq("on the second", (rgb[0] << 16) | (rgb[1] << 8) | rgb[2], 0x0000FF);
	Titan_GradientColor(TITAN_GRADIENT_SWEEP, stops, count, period, 2.0, 1.0, rgb);
	AssertEq("the right edge is half a loop behind", (rgb[0] << 16) | (rgb[1] << 8) | rgb[2], 0xFF0000);
	Titan_GradientColor(TITAN_GRADIENT_PULSE, stops, count, period, 2.0, 1.0, rgb);
	AssertEq("a pulse is one colour across the word", (rgb[0] << 16) | (rgb[1] << 8) | rgb[2], 0x0000FF);
	Titan_GradientColor(TITAN_GRADIENT_SWEEP, stops, count, period, 9.0, 0.0, rgb);
	AssertEq("loops", (rgb[0] << 16) | (rgb[1] << 8) | rgb[2], 0x800080);

	AssertEq("a pulse spec", Titan_ParseGradient("pulse 6.5 8CE0A8 7DB4E6 C7A6FF", stops, count, period), TITAN_GRADIENT_PULSE);
	AssertEq("three stops", count, 3);
	AssertTrue("half seconds", period == 6.5);
	AssertEq("empty", Titan_ParseGradient("", stops, count, period), TITAN_GRADIENT_NONE);
	AssertEq("no stops left behind", count, 0);
	AssertEq("one stop", Titan_ParseGradient("sweep 7 FF0000", stops, count, period), TITAN_GRADIENT_NONE);
	AssertEq("unknown mode", Titan_ParseGradient("spin 7 FF0000 00FF00", stops, count, period), TITAN_GRADIENT_NONE);
	AssertEq("no loop", Titan_ParseGradient("sweep 0 FF0000 00FF00", stops, count, period), TITAN_GRADIENT_NONE);
	AssertEq("bad colour", Titan_ParseGradient("sweep 7 FF0000 00GG00", stops, count, period), TITAN_GRADIENT_NONE);
	AssertEq("nine stops", Titan_ParseGradient("sweep 7 111111 222222 333333 444444 555555 666666 777777 888888 999999", stops, count, period), TITAN_GRADIENT_NONE);

	AssertEq("the Titan+ fallback sweeps", Titan_PlusGradient(stops, count, period), TITAN_GRADIENT_SWEEP);
	AssertEq("seven Titan+ stops", count, TITAN_SHIMMER_STOPS);
	AssertEq("first Titan+ stop", stops[0], 0x9EFFEF);
	Titan_GradientColor(TITAN_GRADIENT_SWEEP, stops, count, period, 1.0, 0.0, rgb);
	int plus[3];
	Titan_ShimmerColor(TITAN_SHIMMER_PLUS, 1.0, plus, 7.0);
	AssertTrue("the Titan+ gradient matches the old shimmer", rgb[0] == plus[0] && rgb[1] == plus[1] && rgb[2] == plus[2]);
}

void Test_Letters()
{
	char title[] = "Titan+";
	AssertEq("TF2 Build width of Titan+", Titan_BuildWidth(title), 221);
	char odd[] = "Tix";
	odd[2] = 0xE9;
	AssertEq("non-ASCII has no width", Titan_BuildWidth(odd), -1);
	char message[64];
	float spacing, centre, last = -1.0;
	int word = Titan_BuildWidth(title);
	for (int i = 0; i < 6; i++)
	{
		AssertTrue("each letter of Titan+ is placed", Titan_LetterLayout(title, i, message, sizeof(message), spacing, centre));
		int lead = 0;
		while (message[lead] == ' ')
		{
			lead++;
		}
		AssertEq("the letter itself", message[lead], title[i]);
		// The letter's pen on its own entity is its pen in the whole word.
		float alone = Titan_BuildPen(message, spacing, lead);
		float inWord = Titan_BuildPen(title, 0.0, i);
		AssertTrue("the letter sits where it does in the word", FloatAbs(alone - inWord) < 0.01);
		// As wide as the word: the same render bounds, never culled before the word.
		AssertTrue("as wide as the word", -2.0 * Titan_BuildPen(message, spacing, 0) >= float(word) - 0.01);
		AssertTrue("left to right", centre > last && centre > 0.0 && centre < 1.0);
		last = centre;
	}
	AssertFalse("a space draws nothing", Titan_LetterLayout("Titan Plus", 5, message, sizeof(message), spacing, centre));
	AssertTrue("the letter after a space", Titan_LetterLayout("Titan Plus", 6, message, sizeof(message), spacing, centre));
	AssertFalse("past the end", Titan_LetterLayout(title, 6, message, sizeof(message), spacing, centre));
	// The right edge shows what the left edge showed TITAN_SHIMMER_SPREAD seconds ago.
	int left[3], right[3];
	Titan_ShimmerLetterColor(TITAN_SHIMMER_PLUS, 10.0, 0.0, left);
	Titan_ShimmerLetterColor(TITAN_SHIMMER_PLUS, 10.0 + TITAN_SHIMMER_SPREAD, 1.0, right);
	AssertTrue("the gradient moves left to right", left[0] == right[0] && left[1] == right[1] && left[2] == right[2]);
	Titan_ShimmerLetterColor(TITAN_SHIMMER_PLUS, 10.0, 1.0, right);
	AssertTrue("letters differ at one time", left[0] != right[0] || left[1] != right[1] || left[2] != right[2]);
}
