// Tests of the effects of Unusual titles (#1449: titan-hud/unusual-pure.sp).
// Part of test-titan-hud.sp, which includes it.

void Test_UnusualParse()
{
	char system[UNUSUAL_SYSTEM_LEN];
	AssertEq("hat", Unusual_Parse("hat superrare_burning1", system, sizeof(system)), UNUSUAL_HAT);
	AssertStrEq("hat system", system, "superrare_burning1");
	AssertEq("taunt", Unusual_Parse("taunt utaunt_firework_teamcolor_red", system, sizeof(system)), UNUSUAL_TAUNT);
	AssertStrEq("taunt system", system, "utaunt_firework_teamcolor_red");
	AssertEq("weapon", Unusual_Parse("weapon weapon_unusual_hot_scattergun", system, sizeof(system)), UNUSUAL_WEAPON);
	static const char bad[][] = { "", "hat", "hat ", "superrare_burning1", "shoe superrare_burning1", "hat a b", "hat a;b" };
	for (int i = 0; i < sizeof(bad); i++)
	{
		AssertEq(bad[i], Unusual_Parse(bad[i], system, sizeof(system)), UNUSUAL_NONE);
		AssertStrEq("no system", system, "");
	}
	char small[8];
	AssertEq("too long for the buffer", Unusual_Parse("hat superrare_burning1", small, sizeof(small)), UNUSUAL_NONE);
}

void Test_UnusualHeight()
{
	AssertTrue("a hat effect is at the middle of the letters",
		FloatAbs(Unusual_Height(UNUSUAL_HAT, 92.0, 12.0) - 96.8) < 0.01);
	AssertTrue("a taunt effect starts lower",
		FloatAbs(Unusual_Height(UNUSUAL_TAUNT, 92.0, 12.0) - 56.8) < 0.01);
}

void Test_UnusualNearest()
{
	float distance[5] = { 500.0, 100.0, -1.0, 300.0, 200.0 };
	bool shown[5];
	Unusual_Nearest(distance, shown, 5, 2);
	AssertTrue("the two nearest", !shown[0] && shown[1] && !shown[2] && !shown[3] && shown[4]);
	Unusual_Nearest(distance, shown, 5, 6);
	AssertTrue("under the limit all that may be seen", shown[0] && shown[1] && !shown[2] && shown[3] && shown[4]);

	float close[2] = { 100.0, 95.0 };
	bool keep[2] = { true, false };
	Unusual_Nearest(close, keep, 2, 1);
	AssertTrue("the one shown stays for a small difference", keep[0] && !keep[1]);
	close[1] = 50.0;
	Unusual_Nearest(close, keep, 2, 1);
	AssertTrue("a clearly nearer one takes over", !keep[0] && keep[1]);
}
