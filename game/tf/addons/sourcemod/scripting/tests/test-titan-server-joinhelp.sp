// Tests of titan-server/joinhelp-pure.sp (#4921): how long after a drop a player is still told
// what to do, and where they find the wrong file.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/joinhelp-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server join help",
	author = "Titan",
	description = "SourceMod tests of titan-server/joinhelp-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-joinhelp");
	Tests_Run("JoinHelp_Window longer when the file is another one", Test_JoinHelpWindow);
	Tests_Run("JoinHelp_Message names every folder TF2 reads maps from", Test_JoinHelpFolders);
	Tests_End();
}

void Test_JoinHelpWindow()
{
	AssertTrue("another file: back after 108 s", JoinHelp_Window(JoinDrop_MapDiffers) >= 108);
	AssertTrue("another file: not for good", JoinHelp_Window(JoinDrop_MapDiffers) <= 300);
	AssertTrue("missing: a restart can cure it", JoinHelp_Window(JoinDrop_MapMissing) == 60);
	AssertTrue("downloads off", JoinHelp_Window(JoinDrop_DownloadOff) == 60);
}

void Test_JoinHelpFolders()
{
	char message[256];
	// 28 letters, one more than our longest map name.
	JoinHelp_Message(JoinDrop_MapDiffers, "mvm_a_map_name_of_28_letters", message, sizeof(message));
	AssertTrue("fits the engine's text", strlen(message) < JOINHELP_MESSAGE);
	AssertTrue("tf/maps", StrContains(message, "tf/maps") != -1);
	AssertTrue("tf/download", StrContains(message, "tf/download") != -1);
	AssertTrue("tf/custom", StrContains(message, "tf/custom") != -1);
	AssertTrue("the help page", StrContains(message, "titan.tf/missing-map") != -1);
}
