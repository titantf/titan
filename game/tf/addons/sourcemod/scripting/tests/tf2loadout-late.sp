// When the site is slow or away (titan/ask-again, titantf/titan#2652), and what the
// chat says when loadout weapons are off (#2656). Part of test-titan-tf2loadout.sp.

public void Test_AskWait()
{
	AssertEq("first", RoundToNearest(Titan_AskWait(0)), 5);
	AssertEq("second", RoundToNearest(Titan_AskWait(1)), 10);
	AssertEq("third", RoundToNearest(Titan_AskWait(2)), 20);
	AssertEq("fourth", RoundToNearest(Titan_AskWait(3)), 40);
	AssertEq("then once a minute", RoundToNearest(Titan_AskWait(4)), 60);
	AssertEq("after hours too", RoundToNearest(Titan_AskWait(500)), 60);
	AssertEq("never at once", RoundToNearest(Titan_AskWait(-1)), 5);
}

public void Test_Refused()
{
	AssertTrue("normal server: nothing", !Tf2L_IsRefused(Tf2Slot_Primary, PvpOff_None));
	AssertTrue("mode: weapons", Tf2L_IsRefused(Tf2Slot_Primary, PvpOff_Mode) && Tf2L_IsRefused(Tf2Slot_Melee, PvpOff_Mode));
	AssertTrue("mode: hats and taunts are on", !Tf2L_IsRefused(Tf2Slot_Cosmetic, PvpOff_Mode) && !Tf2L_IsRefused(Tf2Slot_Taunt, PvpOff_Mode));
	AssertTrue("match: weapons", Tf2L_IsRefused(Tf2Slot_Secondary, PvpOff_Match));
	AssertTrue("Medieval: guns", Tf2L_IsRefused(Tf2Slot_Secondary, PvpOff_Medieval));
	AssertTrue("Medieval: melee is on", !Tf2L_IsRefused(Tf2Slot_Melee, PvpOff_Medieval));
	AssertTrue("no slot", !Tf2L_IsRefused(Tf2Slot_None, PvpOff_Mode));
}

public void Test_RefusedText()
{
	char text[192];
	Tf2L_RefusedText(PvpOff_None, text, sizeof(text));
	AssertStrEq("nothing is off", text, "");
	Tf2L_RefusedText(PvpOff_Mode, text, sizeof(text));
	AssertStrEq("mode", text, "You get the hats and taunts of a TF2 loadout here, not its weapons: this game mode has its own weapons or rules.");
	Tf2L_RefusedText(PvpOff_Medieval, text, sizeof(text));
	AssertStrEq("Medieval", text, "A TF2 loadout gives no primary or secondary weapon here: this map is in Medieval mode.");
	Tf2L_RefusedText(PvpOff_Melee, text, sizeof(text));
	AssertStrEq("Sudden Death", text, "A TF2 loadout gives no primary or secondary weapon here: Sudden Death is melee only.");
}
