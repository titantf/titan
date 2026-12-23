// Tests of the clean-up of a player's own text for chat (#1537,
// include/titan/common/nametext.inc): line breaks, control characters and
// block filler go, letters, symbols and emoji stay.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/nametext>

#include "harness.sp"

public Plugin myinfo =
{
	name = "Titan tests: names in chat",
	author = "Titan",
	description = "SourceMod tests of include/titan/common/nametext.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-chat-names");
	Tests_Run("Titan_CleanNameText drops filler", Test_Dropped);
	Tests_Run("Titan_CleanNameText keeps names", Test_Kept);
	Tests_End();
}

void Check(const char[] label, const char[] name, const char[] want)
{
	char text[128];
	strcopy(text, sizeof(text), name);
	Titan_CleanNameText(text);
	AssertStrEq(label, text, want);
}

void Test_Dropped()
{
	Check("typed line breaks and blocks", "\\n\\n\\n\\n\\n[1000] ██▓▒░ Medic", "[1000]  Medic");
	Check("real line breaks", "\n\r\nMedic\n", "Medic");
	Check("colour bytes", "\x03Medic\x01", "Medic");
	Check("a text direction switch", "Med\xE2\x80\xAEic", "Medic");
	Check("empty letters", "\xE3\x85\xA4Medic\xE2\xA0\x80", "Medic");
	Check("only filler", "\\n██\n", "");
}

void Test_Kept()
{
	static const char names[][] = {
		"Poot Man",
		"¯\\_(ツ)_/¯",
		"Søren Ünal",
		"Иван",
		"王小明",
		"علي",
		"한국",
		"★ Star ♥ ■",
		"👩‍🚀 Pilot",
		"a\\b"
	};
	for (int i = 0; i < sizeof(names); i++)
	{
		Check(names[i], names[i], names[i]);
	}
}
