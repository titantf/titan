// Tests of titan-server/botstuck-pure.sp (#2301, #4739): which log line is a stuck bot, which bot is moved, and
// which one is wedged at the same place again.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/botstuck-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server stuck bots",
	author = "Titan",
	description = "SourceMod tests of titan-server/botstuck-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-botstuck");
	Tests_Run("BotStuck_Read reads a bot's line", Test_Read);
	Tests_Run("BotStuck_Read leaves other lines", Test_ReadOther);
	Tests_Run("BotStuck_ShouldMove", Test_ShouldMove);
	Tests_Run("BotStuck_IsRepeat", Test_IsRepeat);
	Tests_End();
}

void Test_Read()
{
	int userid;
	float seconds;
	AssertTrue("a bot", BotStuck_Read("\"Some Bot<12><BOT><Blue>\" stuck (position \"8764.00 9526.00 192.00\") (duration \"31.50\") ", userid, seconds));
	AssertEq("its user id", userid, 12);
	AssertEq("its seconds", RoundToFloor(seconds), 31);
	AssertTrue("a name with < and >", BotStuck_Read("\"<BOT> <3><345><BOT><Red>\" stuck (position \"-1.00 2.00 -3.00\") (duration \"1528.25\") ", userid, seconds));
	AssertEq("its user id", userid, 345);
	AssertEq("its seconds", RoundToFloor(seconds), 1528);
}

void Test_ReadOther()
{
	int userid;
	float seconds;
	AssertFalse("a player", BotStuck_Read("\"Somebody<7><[U:1:1]><Red>\" stuck (position \"1.00 2.00 3.00\") (duration \"31.50\") ", userid, seconds));
	AssertFalse("a bot that is free again", BotStuck_Read("\"Some Bot<12><BOT><Blue>\" UN-STUCK (position \"1.00 2.00 3.00\")", userid, seconds));
	AssertFalse("a kill", BotStuck_Read("\"Some Bot<12><BOT><Blue>\" killed \"Other<13><BOT><Red>\" with \"bat\"", userid, seconds));
	AssertFalse("no duration", BotStuck_Read("\"Some Bot<12><BOT><Blue>\" stuck (position \"1.00 2.00 3.00\")", userid, seconds));
	AssertFalse("cut short", BotStuck_Read("><BOT><Blue>\" stuck (position \"1.00 2.00 3.00\") (duration \"31.50\")", userid, seconds));
	AssertFalse("nothing", BotStuck_Read("", userid, seconds));
}

void Test_ShouldMove()
{
	AssertTrue("20 s, never moved", BotStuck_ShouldMove(20.0, 1000000, 900.0));
	AssertFalse("not yet", BotStuck_ShouldMove(19.9, 1000000, 900.0));
	AssertFalse("moved a moment ago", BotStuck_ShouldMove(60.0, 29, 900.0));
	AssertTrue("moved 30 s ago", BotStuck_ShouldMove(20.0, 30, 900.0));
	AssertFalse("stuck where it spawned", BotStuck_ShouldMove(600.0, 1000000, 100.0));
}

void Test_IsRepeat()
{
	AssertTrue("the same corner 30 s later", BotStuck_IsRepeat(30, 2.0));
	AssertTrue("two minutes later", BotStuck_IsRepeat(120, 128.0));
	AssertFalse("much later", BotStuck_IsRepeat(121, 2.0));
	AssertFalse("another corner", BotStuck_IsRepeat(30, 129.0));
	AssertFalse("never moved on this map", BotStuck_IsRepeat(1000000, 0.0));
}
