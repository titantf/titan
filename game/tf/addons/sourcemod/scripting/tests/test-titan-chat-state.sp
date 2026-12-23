// Tests of the state in front of a chat line (titan/common/chat-state.inc, #1535): TF2's own *DEAD* and
// *SPEC*, the stars around an equipped tag, and team chat.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/chat-state>

#include "harness.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-chat state",
	author = "Titan",
	description = "SourceMod tests of titan/common/chat-state.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-chat-state");
	Tests_Run("no tag", Test_NoTag);
	Tests_Run("a tag", Test_Tag);
	Tests_Run("a tag with stars", Test_StarredTag);
	Tests_Run("team chat", Test_TeamChat);
	Tests_End();
}

void Test_NoTag()
{
	char state[96];
	Titan_ChatState(false, true, false, "", "", state, sizeof(state));
	AssertStrEq("spectator", state, "*SPEC* ");
	Titan_ChatState(true, false, false, "", "", state, sizeof(state));
	AssertStrEq("dead", state, "*DEAD* ");
	Titan_ChatState(false, false, false, "", "", state, sizeof(state));
	AssertStrEq("alive: nothing", state, "");
}

void Test_Tag()
{
	char state[96];
	Titan_ChatState(false, true, false, "GHOST", "FFA600", state, sizeof(state));
	AssertStrEq("spectator", state, "\x07FFA600*GHOST*\x01 ");
	Titan_ChatState(true, false, false, "On a Break", "FFFFFF", state, sizeof(state));
	AssertStrEq("dead, ten characters and the stars", state, "\x07FFFFFF*On a Break*\x01 ");
}

void Test_StarredTag()
{
	char tag[64];
	Titan_StarTag("*GHOST*", "*SPEC*", tag, sizeof(tag));
	AssertStrEq("no second pair", tag, "*GHOST*");
	Titan_StarTag("**GHOST", "*SPEC*", tag, sizeof(tag));
	AssertStrEq("one star on each side", tag, "*GHOST*");
	Titan_StarTag("A*B", "*SPEC*", tag, sizeof(tag));
	AssertStrEq("a star between the words stays", tag, "*A*B*");
	Titan_StarTag("***", "*SPEC*", tag, sizeof(tag));
	AssertStrEq("only stars: TF2's own word", tag, "*SPEC*");
}

void Test_TeamChat()
{
	char state[96];
	Titan_ChatState(false, true, true, "", "", state, sizeof(state));
	AssertStrEq("spectator", state, "*SPEC*(TEAM) ");
	Titan_ChatState(true, false, true, "", "", state, sizeof(state));
	AssertStrEq("dead", state, "*DEAD*(TEAM) ");
	Titan_ChatState(false, true, true, "GHOST", "FFA600", state, sizeof(state));
	AssertStrEq("spectator with a tag", state, "\x07FFA600*GHOST*\x01(TEAM) ");
	Titan_ChatState(false, false, true, "", "", state, sizeof(state));
	AssertStrEq("alive", state, "(TEAM) ");
}
