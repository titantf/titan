// Tests of the pure part of the AFK time in a wave (titan-mvm/wave-afk-pure.sp, #1985): when it starts,
// what does not count, and who is never AFK.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/wave-afk-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm wave AFK",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/wave-afk-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-wave-afk");
	Tests_Run("AFK starts at the last input", Test_LastInput);
	Tests_Run("a player who gives input now and then is never AFK", Test_Active);
	Tests_Run("the bot's time is AFK at once", Test_Bot);
	Tests_Run("breaks and dead time do not count", Test_Breaks);
	Tests_Run("the first seconds after joining do not count", Test_Join);
	Tests_Run("watching the fight is time away (#3585)", Test_Watch);
	Tests_Run("more than half is too long, half is not", Test_TooLong);
	Tests_Run("a player without a class did not play", Test_NoClass);
	Tests_End();
}

/** A player who joined long ago, at the start of a wave. */
static void Fresh(WaveAway player)
{
	WaveAway empty;
	player = empty;
	player.joined = WAVE_AFK_JOIN;
	player.NewWave();
}

static void Play(WaveAway player, int seconds, bool fights, bool input = false, bool away = false)
{
	for (int i = 0; i < seconds; i++)
	{
		player.Second(fights, input, away);
	}
}

static void Is(WaveAway player, int afk, int alive)
{
	AssertEq("seconds AFK", player.afk, afk);
	AssertEq("seconds alive", player.alive, alive);
}

void Test_LastInput()
{
	WaveAway player;
	Fresh(player);
	Play(player, 10, true, true);
	Play(player, WAVE_AFK_AFTER - 1, true);
	Is(player, 0, 39);
	Play(player, 1, true);
	Is(player, 30, 40);
	Play(player, 20, true);
	Is(player, 50, 60);
	Play(player, 5, true, true);
	Play(player, 10, true);
	Is(player, 50, 75);
}

static void Watch(WaveAway player, int seconds)
{
	for (int i = 0; i < seconds; i++)
	{
		player.Watch();
	}
}

void Test_Watch()
{
	WaveAway player;
	Fresh(player);
	Watch(player, 100);
	Play(player, 20, true, true);
	Is(player, 100, 120);
	AssertTrue("joined the team as the wave ended", WaveAway_TooLong(player.afk, player.alive));
	Fresh(player);
	Watch(player, 40);
	Play(player, 60, true, true);
	AssertFalse("fought most of it", WaveAway_TooLong(player.afk, player.alive));
	// New on the server: some seconds in the spectators before they pick a team.
	WaveAway joins;
	Watch(joins, 5);
	Play(joins, 12, true, true);
	Is(joins, 0, 2);
}

void Test_TooLong()
{
	AssertTrue("51 of 100 s", WaveAway_TooLong(51, 100));
	AssertFalse("50 of 100 s", WaveAway_TooLong(50, 100));
	AssertFalse("no second alive", WaveAway_TooLong(0, 0));
	AssertTrue("a whole long mission", WaveAway_TooLong(7200, 7200));
	// An Engineer at the sentry who turns the view every 20 s, for a wave of 5 minutes.
	WaveAway player;
	Fresh(player);
	for (int i = 0; i < 15; i++)
	{
		Play(player, 19, true);
		Play(player, 1, true, true);
	}
	AssertFalse("an Engineer at the sentry", WaveAway_TooLong(player.afk, player.alive));
}

void Test_NoClass()
{
	AssertTrue("nothing seen", WaveAway_NoClass(0));
	AssertTrue("no class at the start of the wave", WaveAway_NoClass(1 << 0));
	AssertFalse("a Scout", WaveAway_NoClass(1 << 1));
	AssertFalse("a Spy", WaveAway_NoClass(1 << 9));
	AssertFalse("picked one later in the wave", WaveAway_NoClass(1 << 0 | 1 << 6));
}

void Test_Active()
{
	WaveAway player;
	Fresh(player);
	for (int i = 0; i < 10; i++)
	{
		Play(player, 25, true);
		Play(player, 1, true, true);
	}
	Is(player, 0, 260);
}

void Test_Bot()
{
	WaveAway player;
	Fresh(player);
	Play(player, 10, true, true, true);
	Is(player, 10, 10);
	Play(player, 10, true, true);
	Is(player, 10, 20);
}

void Test_Breaks()
{
	WaveAway player;
	Fresh(player);
	Play(player, 60, false);
	player.NewWave();
	Is(player, 0, 0);
	// AFK since the break: from the first second of the wave.
	Play(player, 10, true);
	Is(player, 10, 10);
	Play(player, 40, false);
	Is(player, 10, 10);
	// Dying is no input: who never does anything stays AFK.
	Play(player, 10, true);
	Is(player, 20, 20);
}

void Test_Join()
{
	WaveAway player;
	Play(player, WAVE_AFK_JOIN, true);
	Is(player, 0, 0);
	Play(player, 5, true, true);
	Is(player, 0, 5);
}
