// Tests of the pure parts of the mission reader (titan-mvm/rating-load-pure.sp, #1483): when the last
// robot of a wave can be out, and what a wave holds.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/rating-load-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm mission reader",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/rating-load-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-load");
	Tests_Run("Load_ClassHealth", Test_ClassHealth);
	Tests_Run("Load_SpawnSeconds", Test_SpawnSeconds);
	Tests_Run("Load_WaveSeconds", Test_WaveSeconds);
	Tests_Run("Load_WaveSeconds with a circle", Test_Circle);
	Tests_Run("Load_WaveSeconds with groups that only wait (#6763)", Test_OnlyWaits);
	Tests_Run("Load_WaveUnits", Test_WaveUnits);
	Tests_Run("Load_Readable", Test_Readable);
	Tests_Run("Load_Known", Test_Known);
	Tests_Run("Load_Whole", Test_Whole);
	Tests_Run("Load_Busters", Test_Busters);
	Tests_Run("Load_Left", Test_Left);
	Tests_End();
}

/** Adds `total` robots of 100 health, `together` at a time. */
static void Spawn(ArrayList wave, const char[] name, int total, int together, float before, float between, const char[] after = "", bool support = false)
{
	LoadSpawn spawn;
	strcopy(spawn.name, sizeof(spawn.name), name);
	strcopy(spawn.afterDead, sizeof(spawn.afterDead), after);
	spawn.total = total;
	spawn.together = together;
	spawn.before = before;
	spawn.between = between;
	spawn.support = support;
	spawn.units.robots = 1.0;
	spawn.units.health = 100.0;
	wave.PushArray(spawn);
}

void Test_ClassHealth()
{
	AssertEq("scout", Load_ClassHealth("Scout"), 125);
	AssertEq("heavy", Load_ClassHealth("HeavyWeapons"), 300);
	AssertEq("soldier", Load_ClassHealth("Soldier"), 200);
	AssertEq("no class", Load_ClassHealth(""), 200);
}

void Test_SpawnSeconds()
{
	AssertEq("one robot", RoundToNearest(Load_SpawnSeconds(1, 1, 5.0, 10.0)), 5);
	AssertEq("ten, two at a time", RoundToNearest(Load_SpawnSeconds(10, 2, 5.0, 10.0)), 45);
	AssertEq("a rest is a group too", RoundToNearest(Load_SpawnSeconds(11, 2, 5.0, 10.0)), 55);
	AssertEq("no SpawnCount", RoundToNearest(Load_SpawnSeconds(3, 0, 0.0, 10.0)), 20);
	AssertEq("no robots", RoundToNearest(Load_SpawnSeconds(0, 1, 5.0, 10.0)), 5);
}

void Test_WaveSeconds()
{
	ArrayList wave = new ArrayList(sizeof(LoadSpawn));
	AssertEq("an empty wave", Load_WaveSeconds(wave), 0);
	// The file has them in the wrong order: c waits for b, b waits for a.
	Spawn(wave, "c", 2, 1, 10.0, 5.0, "b");
	Spawn(wave, "b", 2, 1, 10.0, 5.0, "a");
	Spawn(wave, "a", 2, 1, 10.0, 5.0);
	AssertEq("one after the other", Load_WaveSeconds(wave), 45);
	Spawn(wave, "d", 2, 1, 100.0, 5.0);
	AssertEq("beside them, but longer", Load_WaveSeconds(wave), 105);
	Spawn(wave, "", 100, 1, 0.0, 60.0, "", true);
	AssertEq("support does not count", Load_WaveSeconds(wave), 105);
	delete wave;
}

void Test_Circle()
{
	ArrayList wave = new ArrayList(sizeof(LoadSpawn));
	Spawn(wave, "a", 1, 1, 10.0, 0.0, "b");
	AssertEq("waits for nobody in the wave", Load_WaveSeconds(wave), 10);
	Spawn(wave, "b", 1, 1, 10.0, 0.0, "a");
	AssertEq("both wait for the other", Load_WaveSeconds(wave), -1);
	delete wave;
}

/** Adds a group without robots. */
static void Wait(ArrayList wave, const char[] name, float before, const char[] after = "", bool support = false)
{
	LoadSpawn spawn;
	strcopy(spawn.name, sizeof(spawn.name), name);
	strcopy(spawn.afterDead, sizeof(spawn.afterDead), after);
	spawn.total = 10; // nothing spawns, so this and the time between do not count
	spawn.before = before;
	spawn.between = 60.0;
	spawn.support = support;
	wave.PushArray(spawn);
}

void Test_OnlyWaits()
{
	ArrayList wave = new ArrayList(sizeof(LoadSpawn));
	Spawn(wave, "a", 2, 1, 10.0, 5.0);
	Wait(wave, "buffer", 62.0, "a");
	Spawn(wave, "b", 2, 1, 10.0, 5.0, "buffer");
	AssertEq("b waits for it", Load_WaveSeconds(wave), 92);
	Wait(wave, "", 999.0, "", true);
	AssertEq("support does not count", Load_WaveSeconds(wave), 92);
	Wait(wave, "", 120.0);
	AssertEq("the wave does not end before it", Load_WaveSeconds(wave), 120);
	LoadUnits sum;
	Load_WaveUnits(wave, sum);
	AssertEq("no robots from it", Load_Whole(sum.Count()), 4);
	delete wave;
}

void Test_WaveUnits()
{
	ArrayList wave = new ArrayList(sizeof(LoadSpawn));
	Spawn(wave, "", 20, 4, 0.0, 5.0);
	Spawn(wave, "", 50, 4, 0.0, 5.0, "", true);
	// Ten robots in squads of a giant and four small ones: two giants.
	LoadSpawn squad;
	squad.total = 10;
	squad.together = 5;
	squad.units.robots = 4.0;
	squad.units.health = 400.0;
	squad.units.giants = 1.0;
	squad.units.giantHealth = 3000.0;
	wave.PushArray(squad);
	LoadSpawn tank;
	tank.total = 1;
	tank.units.tanks = 1.0;
	tank.units.tankHealth = 25000.0;
	wave.PushArray(tank);
	LoadUnits sum;
	Load_WaveUnits(wave, sum);
	delete wave;
	AssertEq("robots", Load_Whole(sum.robots), 28);
	AssertEq("their health", Load_Whole(sum.health), 2800);
	AssertEq("giants", Load_Whole(sum.giants), 2);
	AssertEq("their health", Load_Whole(sum.giantHealth), 6000);
	AssertEq("tanks", Load_Whole(sum.tanks), 1);
	AssertEq("tank health", Load_Whole(sum.tankHealth), 25000);
}

void Test_Readable()
{
	LoadUnits sum;
	AssertEq("no robots", Load_Readable(sum, 60), false);
	sum.robots = 1400.0;
	sum.tanks = 9.0;
	AssertEq("a big wave", Load_Readable(sum, 1859), true);
	AssertEq("a circle", Load_Readable(sum, -1), false);
	AssertEq("hours", Load_Readable(sum, 9998), false);
	sum.giantHealth = 90000000.0;
	AssertEq("a boss that is not to be killed", Load_Readable(sum, 60), false);
	sum.giantHealth = 0.0;
	sum.robots = 5000.0;
	AssertEq("robots without an end", Load_Readable(sum, 60), false);
}

/** One wave that a script ends: it is all zeros, and the wave after it is as it was. */
void Test_Known()
{
	LoadUnits sum;
	int seconds = 90;
	sum.robots = 40.0;
	sum.health = 8000.0;
	AssertTrue("a wave of robots", Load_Known(sum, seconds));
	AssertEq("its robots", Load_Whole(sum.robots), 40);
	AssertEq("its seconds", seconds, 90);
	sum.tanks = 1.0;
	sum.tankHealth = 90000000.0;
	AssertFalse("a tank that is not to be killed", Load_Known(sum, seconds));
	AssertEq("nothing of it", Load_Whole(sum.Count() + sum.health + sum.giantHealth + sum.tankHealth), 0);
	AssertEq("no seconds", seconds, 0);
	sum.robots = 40.0;
	seconds = -1;
	AssertFalse("groups that wait for each other", Load_Known(sum, seconds));
	AssertEq("never a time below 0", seconds, 0);
}

void Test_Busters()
{
	AssertEq("two minutes", Load_Busters(1, 1, 0, 30.0, 45.0, 120), 3);
	AssertEq("a sentry has to earn it", Load_Busters(1, 1, 0, 0.0, 1.0, 60), 3);
	AssertEq("over before the first", Load_Busters(1, 1, 0, 90.0, 30.0, 60), 0);
	AssertEq("not yet", Load_Busters(2, 3, 2, 0.0, 30.0, 60), 0);
	AssertEq("its first wave", Load_Busters(3, 3, 2, 0.0, 30.0, 20), 1);
	AssertEq("no longer", Load_Busters(5, 3, 2, 0.0, 30.0, 60), 0);
	AssertEq("length not known", Load_Busters(1, 1, 0, 0.0, 30.0, 0), 0);
}

/** Adds a wave with `giants` giants and one tank of 20,000 health. */
static void Hold(ArrayList waves, int seconds, float giants, int busters, bool known = true)
{
	LoadLeft wave;
	wave.known = known;
	wave.seconds = seconds;
	wave.giants = giants;
	wave.tanks = 1.0;
	wave.tankHealth = 20000.0;
	wave.busters = busters;
	waves.PushArray(wave);
}

void Test_Left()
{
	ArrayList waves = new ArrayList(sizeof(LoadLeft));
	AssertEq("no waves", Load_Whole(Load_Left(waves, 1, TITAN_LEFT_GIANTS, 1500)), 0);
	Hold(waves, 300, 4.0, 2);
	Hold(waves, 600, 6.0, 3);
	Hold(waves, 600, 9.0, 1);
	AssertEq("two waves fit into 25 minutes", Load_Whole(Load_Left(waves, 1, TITAN_LEFT_GIANTS, 1500)), 10);
	AssertEq("all fit", Load_Whole(Load_Left(waves, 1, TITAN_LEFT_GIANTS, 1560)), 19);
	AssertEq("from the second on", Load_Whole(Load_Left(waves, 2, TITAN_LEFT_GIANTS, 1500)), 15);
	AssertEq("tanks", Load_Whole(Load_Left(waves, 2, TITAN_LEFT_TANKS, 1500)), 2);
	AssertEq("their health", Load_Whole(Load_Left(waves, 2, TITAN_LEFT_TANK_HEALTH, 1500)), 40000);
	AssertEq("Sentry Busters", Load_Whole(Load_Left(waves, 2, TITAN_LEFT_BUSTERS, 1500)), 4);
	AssertEq("after the last wave", Load_Whole(Load_Left(waves, 4, TITAN_LEFT_GIANTS, 1500)), 0);
	Hold(waves, 0, 0.0, 0, false);
	Hold(waves, 60, 5.0, 0);
	AssertEq("nothing after a wave of a script", Load_Whole(Load_Left(waves, 3, TITAN_LEFT_GIANTS, 1500)), 9);
	delete waves;
}

void Test_Whole()
{
	AssertEq("rounded", Load_Whole(12.6), 13);
	AssertEq("never over what the website takes", Load_Whole(9.0e12), 2000000000);
}
