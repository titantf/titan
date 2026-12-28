// Tests of the timed event effects (titan-seasonal/effects_pure.sp, #381, #391,
// #392, #338). Part of test-titan-seasonal.sp, which includes it.

void Effects_RunTests()
{
	Tests_Run("Event effect times", Test_EffectRunsAt);
	Tests_Run("Event effect maps", Test_EffectOrangeOnly);
	Tests_Run("Event effect loot", Test_EffectLootOnly);
	Tests_Run("Event effect texts", Test_EffectTexts);
}

void Test_EffectRunsAt()
{
	AssertTrue("not a second early", !Effect_RunsAt(100, 200, 99));
	AssertTrue("from its start", Effect_RunsAt(100, 200, 100));
	AssertTrue("up to its last second", Effect_RunsAt(100, 200, 199));
	AssertTrue("over at its end", !Effect_RunsAt(100, 200, 200));
}

void Test_EffectOrangeOnly()
{
	AssertTrue("all crits", Effect_OrangeOnly("allCrits"));
	AssertTrue("boss fight", Effect_OrangeOnly("bossFight"));
	AssertTrue("supplies are everywhere", !Effect_OrangeOnly("supply"));
	AssertTrue("item boxes are everywhere", !Effect_OrangeOnly("itemBoxes"));
	AssertTrue("the nukes are everywhere", !Effect_OrangeOnly("armageddon"));
}

void Test_EffectLootOnly()
{
	AssertTrue("supplies are loot", Effect_LootOnly("supply"));
	AssertTrue("item boxes are loot", Effect_LootOnly("itemBoxes"));
	AssertTrue("all crits are not", !Effect_LootOnly("allCrits"));
	AssertTrue("a boss fight is not", !Effect_LootOnly("bossFight"));
	AssertTrue("the nukes are not", !Effect_LootOnly("armageddon"));
}

void Test_EffectTexts()
{
	char text[192];
	Effect_Rate(200, text, sizeof(text));
	AssertStrEq("twice", text, "2x");
	Effect_Rate(150, text, sizeof(text));
	AssertStrEq("half more", text, "1.5x");
	AssertTrue("supply", Effect_What("supply", 300, text, sizeof(text)));
	AssertStrEq("supply text", text, "supply drops, supply chests and item boxes come 3x as often.");
	AssertTrue("all crits text", Effect_What("allCrits", 100, text, sizeof(text)));
	AssertTrue("armageddon text", Effect_What("armageddon", 100, text, sizeof(text)));
	AssertTrue("says how to use the nuke", StrContains(text, "press Use") != -1);
	AssertTrue("armageddon where no nuke works", Effect_What("armageddon", 100, text, sizeof(text), false));
	AssertTrue("does not say to use it there", StrContains(text, "press Use") == -1);
	AssertTrue("boss fight text", Effect_What("bossFight", 100, text, sizeof(text)));
	AssertTrue("item boxes text", Effect_What("itemBoxes", 150, text, sizeof(text)));
	AssertTrue("an unknown kind is left out", !Effect_What("lowGravity", 100, text, sizeof(text)));
	Effect_Over("allCrits", text, sizeof(text));
	AssertStrEq("over", text, "critical hits are back to normal.");
}
