// Tests of a giant's weapon sounds (include/titan/giant-sounds-rules.inc,
// #1520): which weapons have them, that this TF2 has every sound, and when a
// held one plays them. The minigun's loop is TF2's own; what starts and stops
// the giant one is the team number the weapon shows, checked here through a
// pickup, shots, a drop and a death.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>

#include "harness.sp"
#include <titan/giant-sounds-rules>

#define RED 2
#define BLU 3
#define GIANT 1.75

public Plugin myinfo =
{
	name = "Titan tests: titan giant sounds",
	author = "Titan",
	description = "SourceMod tests of include/titan/giant-sounds-rules.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-giant-sounds");
	Tests_Run("Titan_GiantSoundsOf", Test_Of);
	Tests_Run("Titan_GiantSoundsHeld", Test_Held);
	Tests_Run("TF2 has every sound", Test_Exist);
	Tests_Run("minigun loop starts and stops", Test_MinigunLoop);
	Tests_Run("rocket launcher", Test_Rocket);
	Tests_Run("weapon without giant sounds", Test_None);
	Tests_Run("a weapon takes the number and gives it back", Test_Entity);
	Tests_End();
}

void Test_Of()
{
	AssertEq("Minigun", Titan_GiantSoundsOf(15), TitanGiantSounds_Minigun);
	AssertEq("Minigun a player owns", Titan_GiantSoundsOf(202), TitanGiantSounds_Minigun);
	AssertEq("Deflector", Titan_GiantSoundsOf(850), TitanGiantSounds_Minigun);
	AssertEq("Rocket Launcher", Titan_GiantSoundsOf(18), TitanGiantSounds_Rocket);
	AssertEq("Rocket Launcher a player owns", Titan_GiantSoundsOf(205), TitanGiantSounds_Rocket);
	AssertEq("last skin", Titan_GiantSoundsOf(15150), TitanGiantSounds_Rocket);
	AssertEq("Natascha", Titan_GiantSoundsOf(41), TitanGiantSounds_None);
	AssertEq("Black Box", Titan_GiantSoundsOf(228), TitanGiantSounds_None);
	AssertEq("Flame Thrower", Titan_GiantSoundsOf(21), TitanGiantSounds_None);
	AssertEq("Grenade Launcher", Titan_GiantSoundsOf(19), TitanGiantSounds_None);
	AssertEq("Scattergun", Titan_GiantSoundsOf(13), TitanGiantSounds_None);
}

void Test_Held()
{
	AssertEq("a giant's", Titan_GiantSoundsHeld(15, GIANT), TitanGiantSounds_Minigun);
	AssertEq("a normal robot's", Titan_GiantSoundsHeld(15, 1.0), TitanGiantSounds_None);
	AssertEq("a normal robot's rocket launcher", Titan_GiantSoundsHeld(18, 1.0), TitanGiantSounds_None);
}

void Test_Exist()
{
	char sample[PLATFORM_MAX_PATH];
	int channel, level, pitch;
	float volume;
	for (int i = 0; i < sizeof(TITAN_GIANT_SOUND_LIST); i++)
	{
		AssertTrue(TITAN_GIANT_SOUND_LIST[i],
			GetGameSoundParams(TITAN_GIANT_SOUND_LIST[i], channel, level, volume, pitch, sample, sizeof(sample)));
	}
}

void Test_MinigunLoop()
{
	TitanGiantSounds gun = TitanGiantSounds_Minigun;
	AssertEq("picked up: giant", Titan_GiantSoundTeam(gun, true, false, RED), TITAN_GIANT_SOUND_TEAM);
	for (int shot = 0; shot < 3; shot++)
	{
		// The players' PCs see the number between shots only: it never changes for them, so the loop goes on.
		AssertEq("while the server fires: the owner's team", Titan_GiantSoundTeam(gun, true, true, RED), RED);
		AssertEq("after the shot: giant", Titan_GiantSoundTeam(gun, true, false, RED), TITAN_GIANT_SOUND_TEAM);
	}
	AssertEq("dropped, broken or dead: the owner's", Titan_GiantSoundTeam(gun, false, false, RED), RED);
	AssertEq("the same mid-shot", Titan_GiantSoundTeam(gun, false, true, RED), RED);
	AssertEq("and on BLU", Titan_GiantSoundTeam(gun, false, false, BLU), BLU);
}

void Test_Rocket()
{
	TitanGiantSounds launcher = TitanGiantSounds_Rocket;
	AssertEq("carried", Titan_GiantSoundTeam(launcher, true, false, RED), TITAN_GIANT_SOUND_TEAM);
	AssertEq("the shot everyone nearby hears", Titan_GiantSoundTeam(launcher, true, true, RED), TITAN_GIANT_SOUND_TEAM);
	AssertEq("gone", Titan_GiantSoundTeam(launcher, false, false, RED), RED);
}

void Test_None()
{
	AssertEq("carried", Titan_GiantSoundTeam(TitanGiantSounds_None, true, false, RED), RED);
	AssertEq("firing", Titan_GiantSoundTeam(TitanGiantSounds_None, true, true, BLU), BLU);
}

void Test_Entity()
{
	int weapon = CreateEntityByName("tf_weapon_minigun");
	AssertTrue("made", weapon > MaxClients);
	SetEntProp(weapon, Prop_Send, "m_iTeamNum", TITAN_GIANT_SOUND_TEAM);
	int giant = GetEntProp(weapon, Prop_Send, "m_iTeamNum");
	SetEntProp(weapon, Prop_Send, "m_iTeamNum", RED);
	int back = GetEntProp(weapon, Prop_Send, "m_iTeamNum");
	RemoveEntity(weapon);
	AssertEq("giant", giant, TITAN_GIANT_SOUND_TEAM);
	AssertEq("back", back, RED);
}
