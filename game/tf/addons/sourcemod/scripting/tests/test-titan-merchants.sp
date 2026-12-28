// Tests of the pure parts of titan-merchants (titan-merchants/merchants_pure.sp,
// #340) and of its generated lines: where merchants may stand, who looks at one,
// the payload's way and the easter egg.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <titan/common/entity>
#include <titan/spots/track>

#include "harness.sp"
#include "../titan-merchants/lines.sp"
#include "../titan-merchants/merchants_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-merchants",
	author = "Titan",
	description = "SourceMod tests of the merchants: modes, looking at one, the payload's way, lines",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-merchants");
	Tests_Run("Merchants_ModeOk", Test_ModeOk);
	Tests_Run("Merchants_Aims", Test_Aims);
	Tests_Run("TitanTrack_LineDistance", Test_LineDistance);
	Tests_Run("Merchants_Poke", Test_Poke);
	Tests_Run("Models", Test_Models);
	Tests_Run("Lines", Test_Lines);
	Tests_Run("Titan_MergeOnto", Test_MergeOnto);
	Tests_End();
}

/** A real prop, spawned as a merchant and his weapon are; -1 when it could not be made. */
int Merge_Prop(const char[] model)
{
	PrecacheModel(model, true);
	int prop = CreateEntityByName("prop_dynamic_override");
	if (prop <= MaxClients)
	{
		return -1;
	}
	DispatchKeyValue(prop, "model", model);
	DispatchKeyValue(prop, "solid", "0");
	DispatchSpawn(prop);
	return prop;
}

/** The hold that a merchant's weapon, a zombie's body and a pet's parts share (#3175). */
void Test_MergeOnto()
{
	int body = Merge_Prop("models/player/heavy.mdl");
	int part = Merge_Prop("models/weapons/w_models/w_shotgun.mdl");
	AssertTrue("body made", body != -1);
	AssertTrue("part made", part != -1);
	if (body == -1 || part == -1)
	{
		return;
	}
	Titan_SetParent(body, part);
	SetEntProp(part, Prop_Send, "m_fEffects", 0x201);
	bool loose = Titan_IsMerged(body, part);
	Titan_MergeOnto(body, part, 0x201);
	bool merged = Titan_IsMerged(body, part);
	Titan_MergeOnto(body, part, 0x201, "head");
	bool onHead = Titan_IsMerged(body, part);
	RemoveEntity(part);
	RemoveEntity(body);
	AssertFalse("parented only: loose", loose);
	AssertTrue("merged", merged);
	AssertTrue("merged on an attachment", onHead);
}

void Test_ModeOk()
{
	AssertTrue("a map without a mode", Merchants_ModeOk(false, "", "normal x1000"));
	AssertTrue("a mode in the list", Merchants_ModeOk(false, "x1000", "normal x1000"));
	AssertFalse("a mode that is not in it", Merchants_ModeOk(false, "dodgeball", "normal x1000"));
	AssertFalse("half a name is no name", Merchants_ModeOk(false, "jump", "normal jump-up"));
	AssertFalse("without normal in the list", Merchants_ModeOk(false, "", "x1000"));
	AssertFalse("never in Mann vs. Machine", Merchants_ModeOk(true, "x1000", "normal x1000 mvm"));
}

void Test_Aims()
{
	float feet[3], angles[3], him[3];
	him[0] = 80.0;
	AssertTrue("near and looking at him", Merchants_Aims(feet, angles, him));
	angles[1] = 90.0;
	AssertFalse("looking to the side", Merchants_Aims(feet, angles, him));
	angles[1] = 180.0;
	AssertFalse("with the back to him", Merchants_Aims(feet, angles, him));
	angles[1] = 0.0;
	angles[0] = 80.0;
	AssertFalse("looking at the floor", Merchants_Aims(feet, angles, him));
	angles[0] = 0.0;
	him[2] = 200.0;
	AssertFalse("a floor above", Merchants_Aims(feet, angles, him));
	him[2] = 0.0;
	him[0] = 200.0;
	AssertFalse("too far away", Merchants_Aims(feet, angles, him));
}

void Test_LineDistance()
{
	float a[3], b[3], at[3];
	b[0] = 100.0;
	at[0] = 50.0;
	at[1] = 30.0;
	AssertTrue("beside the middle", FloatAbs(TitanTrack_LineDistance(at, a, b) - 30.0) < 0.01);
	at[0] = 140.0;
	at[1] = 30.0;
	AssertTrue("past the end", FloatAbs(TitanTrack_LineDistance(at, a, b) - 50.0) < 0.01);
	AssertTrue("a track of one point", FloatAbs(TitanTrack_LineDistance(at, b, b) - 50.0) < 0.01);
}

void Test_Poke()
{
	int pokes;
	for (int i = 1; i < MERCHANT_POKES; i++)
	{
		AssertFalse("not yet", Merchants_Poke(pokes, 2.0));
	}
	AssertTrue("the fifth in a row", Merchants_Poke(pokes, 2.0));
	AssertEq("and from the start again", pokes, 0);
	pokes = MERCHANT_POKES - 1;
	AssertFalse("a pause breaks the row", Merchants_Poke(pokes, MERCHANT_POKE_SECONDS + 1.0));
	AssertEq("this one counts", pokes, 1);
}

void Test_Models()
{
	char model[PLATFORM_MAX_PATH];
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		FormatEx(model, sizeof(model), "models/player/%s.mdl", g_sMerchantClass[who]);
		AssertTrue("the game has his class", FileExists(model, true));
		Merchants_Weapon(g_sMerchantClass[who], g_sMerchantHeld[who], model, sizeof(model));
		AssertTrue("the game has his weapon", FileExists(model, true));
		Merchants_Weapon(g_sMerchantClass[who], g_sMerchantEggHeld[who], model, sizeof(model));
		AssertTrue("and the other one", FileExists(model, true));
	}
}

void Test_Lines()
{
	int all;
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		for (int say = 0; say < Say_Count; say++)
		{
			AssertEq("the lines follow each other", g_iMerchantFirst[who][say], all);
			AssertTrue("each kind has a line", g_iMerchantLines[who][say] > 0);
			all += g_iMerchantLines[who][say];
		}
	}
	AssertEq("no line is left over", all, sizeof(g_sMerchantLine));
}
