// Tests of the New Year contract (titantf/titan#1684): when the notice goes out,
// which midnights have just passed (titan-seasonal/newyear_pure.sp) and who
// counts for one (titan-law/newyear_pure.sp); and which other texts the countdown's
// line on the HUD makes way for (#3254, titan-seasonal/newyear_show_pure.sp).
// Part of test-titan-seasonal.sp, which includes it.

#define TOKYO 1798729200 // 2026-12-31 15:00 UTC

void NewYearContract_RunTests()
{
	Tests_Run("New Year notice", Test_NewYearNotice);
	Tests_Run("New Year midnight passed", Test_NewYearPassed);
	Tests_Run("New Year show counts once", Test_NewYearLawStep);
	Tests_Run("New Year line makes way for news", Test_NewYearHud);
}

void Test_NewYearHud()
{
	AssertTrue("a new wave or a level-up", NY_HudCovers(-1.0, TITAN_HUD_NEWS_Y));
	AssertTrue("a text over its second line", NY_HudCovers(-1.0, 0.35));
	AssertTrue("not a Legend's, over it", !NY_HudCovers(-1.0, TITAN_HUD_TOP_Y));
	AssertTrue("not a tank's, under it", !NY_HudCovers(-1.0, TITAN_HUD_TANK_Y));
	AssertTrue("not a REM's, under it", !NY_HudCovers(-1.0, TITAN_HUD_MUSIC_Y));
	AssertTrue("not one at the side", !NY_HudCovers(0.03, TITAN_HUD_NEWS_Y));
	AssertEq("as long as a new wave shows", NY_HudWait(5.5), 6);
	AssertEq("never for long", NY_HudWait(600.0), NY_HUD_WAIT_MOST);
	AssertEq("nothing to wait for", NY_HudWait(0.0), 0);
}

void Test_NewYearNotice()
{
	AssertTrue("not six minutes ahead", !NY_NoticeDue(TOKYO - 360, TOKYO, 0));
	AssertTrue("five minutes ahead", NY_NoticeDue(TOKYO - 300, TOKYO, 0));
	AssertTrue("once", !NY_NoticeDue(TOKYO - 295, TOKYO, TOKYO));
	AssertTrue("late, after a map change", NY_NoticeDue(TOKYO - 100, TOKYO, TOKYO - 3600));
	AssertTrue("the heads-up has the last minute", !NY_NoticeDue(TOKYO - NY_HEADS_UP, TOKYO, 0));
	AssertEq("says five", NY_NoticeMinutes(TOKYO - 297, TOKYO), 5);
	AssertEq("never one", NY_NoticeMinutes(TOKYO - 61, TOKYO), 2);
}

void Test_NewYearPassed()
{
	AssertEq("at midnight", NY_Passed(TOKYO, 600), TOKYO);
	AssertEq("ten minutes on", NY_Passed(TOKYO + 599, 600), TOKYO);
	AssertEq("no longer", NY_Passed(TOKYO + 600, 600), 0);
	AssertEq("a second before", NY_Passed(TOKYO - 1, 600), 0);
	AssertEq("the first, in Kiritimati", NY_Passed(TOKYO - 5 * 3600 + 30, 600), TOKYO - 5 * 3600);
	AssertEq("none before it", NY_Passed(TOKYO - 6 * 3600 + 30, 600), 0);
	AssertEq("the last, on Baker Island", NY_Passed(TOKYO + 21 * 3600 + 30, 600), TOKYO + 21 * 3600);
	AssertEq("none after it", NY_Passed(TOKYO + 22 * 3600 + 30, 600), 0);
	AssertEq("an ordinary day", NY_Passed(1790000000, 600), 0);
}

void Test_NewYearLawStep()
{
	int owner, looks;
	AssertTrue("one look is not enough", !NewYearLaw_Step(7, 0, true, owner, looks));
	AssertTrue("the second sends it", NewYearLaw_Step(7, 5, true, owner, looks));
	AssertTrue("once", !NewYearLaw_Step(7, 10, true, owner, looks) && !NewYearLaw_Step(7, 500, true, owner, looks));
	AssertTrue("the next in the slot has a turn", !NewYearLaw_Step(8, 200, true, owner, looks) && NewYearLaw_Step(8, 205, true, owner, looks));

	owner = 0;
	NewYearLaw_Step(9, NYLAW_JOIN, false, owner, looks);
	AssertTrue("waits for the contract", !NewYearLaw_Step(9, 300, false, owner, looks) && !NewYearLaw_Step(9, 400, true, owner, looks));
	AssertTrue("and sends it late", NewYearLaw_Step(9, 405, true, owner, looks));

	owner = 0;
	NewYearLaw_Step(10, NYLAW_JOIN + 1, true, owner, looks);
	AssertTrue("too late to join", !NewYearLaw_Step(10, NYLAW_JOIN + 6, true, owner, looks));
	AssertEq("not even seen", owner, 0);

	owner = 0;
	NewYearLaw_Step(11, 0, true, owner, looks);
	NewYearLaw_Step(11, 5, false, owner, looks);
	AssertTrue("a gone snapshot starts the looks again", !NewYearLaw_Step(11, 10, true, owner, looks));
}
