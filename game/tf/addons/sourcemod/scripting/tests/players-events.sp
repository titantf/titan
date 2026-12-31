// The detail pages of !events (titan-players/events_data.sp). Part of test-titan-players.sp (run by players-pages.sp).

#include "../titan-players/events_data.sp"
#include "../titan-players/lunar_pure.sp"

void Events_RunTests()
{
	Tests_Run("events: every entry has all its texts", Test_EventTexts);
	Tests_Run("events: the Christmas page has the dates of today's weather", Test_EventChristmas);
	Tests_Run("events: Lunar New Year has the days of its year", Test_EventLunar);
	Tests_Run("events: no page promises what no plugin does", Test_EventOldPromises);
}

void Test_EventTexts()
{
	AssertEq("when", sizeof(g_sEventDetailWhen), sizeof(g_sEventDetailKeys));
	AssertEq("type", sizeof(g_sEventDetailType), sizeof(g_sEventDetailKeys));
	AssertEq("description", sizeof(g_sEventDetailDescription), sizeof(g_sEventDetailKeys));
	AssertEq("changes", sizeof(g_sEventDetailChanges), sizeof(g_sEventDetailKeys));
	for (int i = 0; i < sizeof(g_sEventDetailKeys); i++)
	{
		AssertTrue(g_sEventDetailKeys[i], g_sEventDetailWhen[i][0] != '\0' && g_sEventDetailType[i][0] != '\0'
			&& g_sEventDetailDescription[i][0] != '\0' && g_sEventDetailChanges[i][0] != '\0');
	}
}

// No plugin changes the chat on April Fools or forces zombie skins at Halloween (!zombie is each player's choice).
void Test_EventOldPromises()
{
	for (int i = 0; i < sizeof(g_sEventDetailKeys); i++)
	{
		AssertTrue("no UwU chat", StrContains(g_sEventDetailChanges[i], "UwU") == -1);
		AssertTrue("no cursed chat", StrContains(g_sEventDetailChanges[i], "Cursed Chat") == -1);
		AssertTrue("no forced zombie skins", StrContains(g_sEventDetailChanges[i], "Forced Zombie") == -1);
		AssertTrue("lifetime Titan Plus counts", StrContains(g_sEventDetailDescription[i], "not available for you") == -1);
	}
}

void Test_EventLunar()
{
	char dates[32];
	AssertTrue("the day before", !Lunar_IsActive(2027, 2, 5) && Lunar_IsUpcoming(2027, 2, 5));
	AssertTrue("New Year's Day", Lunar_IsActive(2027, 2, 6) && !Lunar_IsUpcoming(2027, 2, 6));
	AssertTrue("the Lantern Festival", Lunar_IsActive(2027, 2, 20));
	AssertTrue("the day after", !Lunar_IsActive(2027, 2, 21) && !Lunar_IsUpcoming(2027, 2, 21));
	AssertTrue("soon from 21 January", Lunar_IsUpcoming(2027, 1, 21) && !Lunar_IsUpcoming(2027, 1, 20));
	AssertTrue("over two months", Lunar_IsActive(2028, 1, 26) && Lunar_IsActive(2028, 2, 9) && !Lunar_IsActive(2028, 2, 10));
	AssertTrue("not in summer", !Lunar_IsActive(2027, 7, 1) && !Lunar_IsUpcoming(2027, 7, 1));
	AssertTrue("a year without a date", !Lunar_IsActive(2026, 2, 17) && !Lunar_IsUpcoming(2026, 2, 1));
	Lunar_Dates(2026, 12, 29, dates, sizeof(dates));
	AssertStrEq("the next one", dates, "6 - 20 Feb");
	Lunar_Dates(2027, 2, 20, dates, sizeof(dates));
	AssertStrEq("on its last day", dates, "6 - 20 Feb");
	Lunar_Dates(2027, 2, 21, dates, sizeof(dates));
	AssertStrEq("over two months, as text", dates, "26 Jan - 9 Feb");
	Lunar_Dates(2031, 1, 1, dates, sizeof(dates));
	AssertStrEq("no date known", dates, "January or February");
}

void Test_EventChristmas()
{
	int at = -1;
	for (int i = 0; i < sizeof(g_sEventDetailKeys); i++)
	{
		if (StrEqual(g_sEventDetailKeys[i], "Christmas"))
		{
			at = i;
		}
	}
	AssertTrue("listed", at != -1);
	if (at == -1)
	{
		return;
	}
	AssertStrEq("the season", g_sEventDetailWhen[at], "25 Nov - 5 Jan");
	// The fog is there all season; the snowy nights are Christmas week (titan-seasonal Theme_WeekWindow).
	AssertTrue("fog, no dates of its own", StrContains(g_sEventDetailChanges[at], "- Winter Fog\n") != -1);
	AssertTrue("snowy nights", StrContains(g_sEventDetailChanges[at], "- Snowy Nights (24 - 31 Dec)") != -1);
	AssertTrue("the old dates are gone", StrContains(g_sEventDetailChanges[at], "10 Dec") == -1);
}
