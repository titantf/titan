// Tests of the pure parts of titan-merchants (titan-merchants/merchants_pure.sp,
// #340) and of its generated lines: where merchants may stand, who looks at one,
// the payload's way, the easter egg, and whom he looks at and how (#6847).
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
	Tests_Run("Merchants_SignParts", Test_SignParts);
	Tests_Run("Merchants_Nearest", Test_Nearest);
	Tests_Run("Merchants_Turn", Test_Turn);
	Tests_Run("HeadPose", Test_HeadPose);
	Tests_Run("Models", Test_Models);
	Tests_Run("Lines", Test_Lines);
	Tests_Run("Merchants_Choice", Test_Choice);
	Tests_Run("Merchants_VoiceMay", Test_VoiceMay);
	Tests_Run("Voices", Test_Voices);
	Tests_Run("Clothes", Test_Clothes);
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

void Test_SignParts()
{
	AssertEq("standing in him", Merchants_SignParts(20.0), 0);
	AssertEq("close by: how to open his menu too", Merchants_SignParts(120.0), MERCHANT_SIGN_PARTS);
	AssertEq("from a distance: name and job", Merchants_SignParts(1500.0), MERCHANT_SIGN_PARTS - 1);
	AssertEq("across the map", Merchants_SignParts(3000.0), 0);
}

void Test_Nearest()
{
	float far[5] = { -1.0, -1.0, -1.0, -1.0, -1.0 };
	AssertEq("nobody", Merchants_Nearest(far, 4, 0), 0);
	AssertEq("the one he looked at is gone", Merchants_Nearest(far, 4, 2), 0);
	far[2] = 300.0;
	far[4] = 200.0;
	AssertEq("the nearest", Merchants_Nearest(far, 4, 0), 4);
	far[2] = 180.0;
	AssertEq("he stays with the one he looks at", Merchants_Nearest(far, 4, 4), 4);
	far[2] = 100.0;
	AssertEq("until another is clearly nearer", Merchants_Nearest(far, 4, 4), 2);
	far[1] = 10.0;
	far[2] = -1.0;
	AssertEq("player 1 counts", Merchants_Nearest(far, 4, 2), 1);
}

void Test_Turn()
{
	AssertTrue("the short way over 180", FloatAbs(Merchants_Way(170.0, -170.0) - 20.0) < 0.01);
	AssertTrue("and back", FloatAbs(Merchants_Way(-170.0, 170.0) + 20.0) < 0.01);

	float feet, head;
	bool turning;
	AssertTrue("he starts to turn", Merchants_Turn(feet, head, turning, 30.0, false, 0.1));
	AssertTrue("a step, not a jump", head > 0.0 && head < 30.0);
	for (int i = 0; i < 20; i++)
	{
		Merchants_Turn(feet, head, turning, 30.0, false, 0.1);
	}
	AssertTrue("only his head for a small turn", feet == 0.0 && FloatAbs(head - 30.0) < 0.01);
	AssertFalse("and then he is still", Merchants_Turn(feet, head, turning, 30.0, false, 0.1));

	Merchants_Turn(feet, head, turning, 170.0, false, 0.1);
	AssertTrue("his feet follow a big one", turning && feet > 0.0);
	float most;
	for (int i = 0; i < 40; i++)
	{
		Merchants_Turn(feet, head, turning, 170.0, false, 0.1);
		most = head > most ? head : most;
	}
	AssertTrue("his head within its limit", most <= MERCHANT_HEAD_MOST);
	AssertTrue("he faces them", FloatAbs(Merchants_Way(feet + head, 170.0)) < 1.0);

	for (int i = 0; i < 40; i++)
	{
		Merchants_Turn(feet, head, turning, 10.0, true, 0.1);
	}
	AssertTrue("back to his own direction, feet and head", FloatAbs(feet - 10.0) < 0.6 && FloatAbs(head) < 0.6);
}

/** body_yaw is pose 1 of every merchant's model, and the game sends it as Merchants_HeadPose says. */
void Test_HeadPose()
{
	AssertTrue("straight ahead is the middle", FloatAbs(Merchants_HeadPose(0.0) - 0.5) < 0.001);
	char model[PLATFORM_MAX_PATH];
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		FormatEx(model, sizeof(model), "models/player/%s.mdl", g_sMerchantClass[who]);
		int prop = Merge_Prop(model);
		AssertTrue("prop made", prop != -1);
		if (prop == -1)
		{
			continue;
		}
		SetVariantString("self.SetPoseParameter(self.LookupPoseParameter(\"body_yaw\"),-30.0)");
		AcceptEntityInput(prop, "RunScriptCode");
		float sent = GetEntPropFloat(prop, Prop_Send, "m_flPoseParameter", 1);
		RemoveEntity(prop);
		AssertTrue("30 degrees to his left", FloatAbs(sent - Merchants_HeadPose(30.0)) < 0.01);
	}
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
	for (int i = 0; i < sizeof(g_sMerchantClothes); i++)
	{
		AssertTrue(g_sMerchantClothes[i], FileExists(g_sMerchantClothes[i], true));
	}
}

void Test_Choice()
{
	AssertEq("one line", Merchants_Choice(1, 0, 0.9), 0);
	AssertEq("the first time, any", Merchants_Choice(3, -1, 0.0), 0);
	AssertEq("up to the last", Merchants_Choice(3, -1, 0.99), 2);
	AssertEq("not the same again", Merchants_Choice(3, 0, 0.0), 1);
	AssertEq("nor in the middle", Merchants_Choice(3, 1, 0.6), 2);
	AssertEq("one before it stays", Merchants_Choice(3, 2, 0.6), 1);
	AssertEq("two take turns", Merchants_Choice(2, 1, 0.99), 0);
}

void Test_VoiceMay()
{
	float next;
	AssertTrue("the first one", Merchants_VoiceMay(10.0, next, 4.0));
	AssertFalse("not over it", Merchants_VoiceMay(12.0, next, 4.0));
	AssertTrue("after the pause", Merchants_VoiceMay(14.0, next, 4.0));
	AssertFalse("and a pause again", Merchants_VoiceMay(17.9, next, 4.0));
}

/** Everybody has an outfit, and only his own class's hat is hidden for it. */
void Test_Clothes()
{
	int all;
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		AssertEq("they follow each other", g_iMerchantClothes[who][0], all);
		AssertTrue("more than a hat", g_iMerchantClothes[who][1] > 1);
		for (int i = 0; i < g_iMerchantClothes[who][1]; i++)
		{
			AssertTrue("made for his class", StrContains(g_sMerchantClothes[all + i], g_sMerchantClass[who]) != -1);
		}
		all += g_iMerchantClothes[who][1];

		char model[PLATFORM_MAX_PATH];
		FormatEx(model, sizeof(model), "models/player/%s.mdl", g_sMerchantClass[who]);
		int prop = Merge_Prop(model);
		AssertTrue("prop made", prop != -1);
		if (prop == -1)
		{
			continue;
		}
		SetVariantString("local hat=self.FindBodygroupByName(\"hat\");if(hat>=0)self.SetBodygroup(hat,1)");
		AcceptEntityInput(prop, "RunScriptCode");
		int bare = GetEntProp(prop, Prop_Send, "m_nBody");
		RemoveEntity(prop);
		AssertEq("the body without his hat", g_iMerchantBare[who], bare);
	}
	AssertEq("no piece is left over", all, sizeof(g_sMerchantClothes));
}

/** TF2 has every voice line, and each is of his own class. */
void Test_Voices()
{
	int all;
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		for (int say = 0; say < Say_Count; say++)
		{
			AssertEq("they follow each other", g_iMerchantVoiceFirst[who][say], all);
			AssertTrue("each kind has one", g_iMerchantVoices[who][say] > 0);
			for (int i = 0; i < g_iMerchantVoices[who][say]; i++)
			{
				char sample[PLATFORM_MAX_PATH];
				int channel, level, pitch;
				float volume;
				bool there = GetGameSoundParams(g_sMerchantVoice[all + i], channel, level, volume, pitch, sample, sizeof(sample));
				AssertTrue(g_sMerchantVoice[all + i], there && sample[0] != '\0');
				AssertEq("his class", StrContains(g_sMerchantVoice[all + i], g_sMerchantClass[who], false), 0);
			}
			all += g_iMerchantVoices[who][say];
		}
	}
	AssertEq("no voice line is left over", all, sizeof(g_sMerchantVoice));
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
