// Part of test-titan-robotweapons.sp: Titan loadout weapons outside MvM (#1648),
// titan-robotweapons/pvp-rules.sp: where they are off, and the limits of a
// robot's stats against players.

void Test_PvpOff()
{
	AssertEq("a normal map", Pvp_OffFor(false, "", false, false, false), PvpOff_None);
	AssertEq("an MvM map, in tournament mode as always", Pvp_OffFor(true, "mvm", true, false, false), PvpOff_None);
	AssertEq("Machine Attacks", Pvp_OffFor(true, "machine-attacks", true, false, false), PvpOff_None);
	AssertEq("x1000", Pvp_OffFor(false, "x1000", false, false, false), PvpOff_None);
	AssertEq("Slender Fortress", Pvp_OffFor(false, "slender-fortress", false, false, false), PvpOff_Mode);
	AssertEq("Freak Fortress", Pvp_OffFor(false, "freakfortress", false, false, false), PvpOff_Mode);
	AssertEq("Saxton Hale", Pvp_OffFor(false, "official-vsh", false, false, false), PvpOff_Mode);
	AssertEq("MW2 (arena_mw2_ maps, in the Minigames vote)", Pvp_OffFor(false, "mw2", false, false, false), PvpOff_Mode);
	AssertEq("Randomizer", Pvp_OffFor(false, "randomizer", false, false, false), PvpOff_Mode);
	AssertEq("a mode with the players' own weapons", Pvp_OffFor(false, "class-wars", false, false, false), PvpOff_None);
	AssertEq("a ranked or mixed match", Pvp_OffFor(false, "", true, false, false), PvpOff_Match);
	AssertEq("Medieval mode", Pvp_OffFor(false, "", false, true, false), PvpOff_Medieval);
	AssertEq("melee-only Sudden Death", Pvp_OffFor(false, "", false, false, true), PvpOff_Melee);
	for (PvpOff off = PvpOff_Mode; off <= PvpOff_Event; off++)
	{
		char reason[64];
		Pvp_Reason(off, reason, sizeof(reason));
		AssertTrue("each has a reason", reason[0] != '\0');
	}
}

/** The one value of a weapon with this one stat, against players. */
static float PvpOne(const char[] classname, int attr, float value)
{
	int attrs[1];
	float values[1];
	attrs[0] = attr;
	values[0] = value;
	return Pvp_Limit(classname, attrs, values, 1) == 1 ? values[0] : -1.0;
}

static bool PvpNear(float a, float b)
{
	return FloatAbs(a - b) < 0.001;
}

void Test_PvpLimits()
{
	AssertTrue("a giant's damage", PvpNear(PvpOne("tf_weapon_rocketlauncher", 2, 3.0), 1.1));
	AssertTrue("a small bonus stays", PvpNear(PvpOne("tf_weapon_rocketlauncher", 2, 1.05), 1.05));
	AssertTrue("a drawback stays", PvpNear(PvpOne("tf_weapon_rocketlauncher", 1, 0.4), 0.4));
	AssertTrue("a drawback that is none", PvpNear(PvpOne("tf_weapon_rocketlauncher", 1, 5.0), 1.0));
	AssertTrue("the Direct Hit keeps its own bonus", PvpNear(PvpOne("tf_weapon_rocketlauncher_directhit", 2, 1.25), 1.25));
	AssertTrue("shots", PvpNear(PvpOne("tf_weapon_minigun", 6, 0.1), 0.8));
	AssertTrue("below zero", PvpNear(PvpOne("tf_weapon_minigun", 6, -1.0), 0.8));
	AssertTrue("reload", PvpNear(PvpOne("tf_weapon_rocketlauncher", 97, 0.1), 0.6));
	AssertTrue("health per second", PvpNear(PvpOne("tf_weapon_minigun", 57, 500.0), 3.0));
	AssertTrue("the look", PvpNear(PvpOne("tf_weapon_minigun", 2014, 7.0), 7.0));
	AssertTrue("crits on a kill are gone", PvpOne("tf_weapon_minigun", 31, 5.0) == -1.0);
	AssertTrue("another projectile is gone", PvpOne("tf_weapon_scattergun", 280, 2.0) == -1.0);

	int attrs[4] = { 2, 31, 45, 107 };
	float values[4] = { 2.0, 5.0, 3.0, 1.5 };
	AssertEq("one of four goes", Pvp_Limit("tf_weapon_scattergun", attrs, values, 4), 3);
	AssertTrue("in order", attrs[0] == 2 && attrs[1] == 45 && attrs[2] == 107);
	AssertTrue("damage and pellets together", PvpNear(values[0] * values[1], 1.1));
	AssertTrue("move speed", PvpNear(values[2], 1.1));

	int heals[2] = { 16, 110 };
	float health[2] = { 8.0, 50.0 };
	Pvp_Limit("tf_weapon_scattergun", heals, health, 2);
	AssertTrue("health on hit adds up", PvpNear(health[0] + health[1], 10.0));

	int none[2] = { 2, 45 };
	float zero[2] = { 0.0, 9.0 };
	Pvp_Limit("tf_weapon_scattergun", none, zero, 2);
	AssertTrue("no damage at all", zero[0] == 0.0 && zero[1] <= 1.1);
}

/** The best normal hit of a stock weapon (point blank, full charge), and that no robot's stats make it kill a class it did not. */
static void PvpHit(const char[] classname, float hit)
{
	static const float classHealth[] = { 125.0, 150.0, 175.0, 200.0, 300.0 };
	int attrs[3] = { 2, 45, 1 };
	float values[3] = { 100.0, 100.0, 100.0 };
	int count = Pvp_Limit(classname, attrs, values, 3);
	float strong = hit;
	for (int i = 0; i < count; i++)
	{
		strong *= values[i];
	}
	for (int i = 0; i < sizeof(classHealth); i++)
	{
		AssertTrue(classname, hit >= classHealth[i] || strong < classHealth[i]);
	}
}

void Test_PvpOneShot()
{
	PvpHit("tf_weapon_rocketlauncher", 112.0);
	PvpHit("tf_weapon_scattergun", 113.0); // the Force-A-Nature
	PvpHit("tf_weapon_grenadelauncher", 100.0);
	PvpHit("tf_weapon_pipebomblauncher", 138.0);
	PvpHit("tf_weapon_compound_bow", 120.0);
	PvpHit("tf_weapon_sniperrifle", 150.0);
	PvpHit("tf_weapon_sniperrifle_classic", 150.0);
	PvpHit("tf_weapon_shotgun_primary", 90.0);
	PvpHit("tf_weapon_revolver", 60.0);
	PvpHit("tf_weapon_crossbow", 75.0);
	PvpHit("tf_weapon_sword", 65.0);
	PvpHit("tf_weapon_fists", 65.0);
	PvpHit("tf_weapon_shovel", 65.0);
}
