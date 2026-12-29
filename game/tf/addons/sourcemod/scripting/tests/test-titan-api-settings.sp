// Tests of titan-api/settings.sp: a setting that is changed in game reaches the other plugins on the next frame, once,
// and only when it changed (titantf/titan#4499). Run: game/tests/plugin-tests.sh "titan-api-settings" <out>.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <ripext>
#undef REQUIRE_PLUGIN
#include <titan/api>
#define REQUIRE_PLUGIN

#include "harness.sp"

#define PATH_LEN 160
#define VALUE_LEN 512
#define STEP 0.3

// What settings.sp uses of titan-api.
StringMap g_Flat[MAXPLAYERS + 1];
JSONObject g_SettingsPatch[MAXPLAYERS + 1];
int g_iNextCounterFlush[MAXPLAYERS + 1];
int g_iCounterFlushSec = 30;
bool g_bLoaded[MAXPLAYERS + 1];

int s_iBot, s_iTold, s_iSent;
bool s_bAnswer;
char s_sSeen[16];

int TitanAPI_NowInternal()
{
	return GetTime();
}

bool Players_HasSession(int client)
{
	return g_bLoaded[client];
}

bool Outbox_Emit(int client, const char[] type, JSONObject payload, TitanEmitFlags flags, char[] eventId, int maxlen)
{
	s_iSent += client == s_iBot && StrEqual(type, "player.settings.set") && payload.HasKey("patch") && flags == TitanEmit_Default ? 1 : 0;
	strcopy(eventId, maxlen, "");
	return true;
}

void Players_SetOnlyHere(int client, const char[] path, const char[] value)
{
	g_Flat[client].SetString(path, value);
}

/** Stands for every plugin with a copy: it reads the setting again, and may set another one. */
void Players_FireSectionsUpdated(int client, ArrayList sections)
{
	char section[64];
	sections.GetString(0, section, sizeof(section));
	if (client == s_iBot && sections.Length == 1 && StrEqual(section, "settings"))
	{
		s_iTold++;
		g_Flat[client].GetString("settings.hideEffects", s_sSeen, sizeof(s_sSeen));
	}
	if (s_bAnswer)
	{
		Players_SetSettingInt(client, "answer", 1);
	}
}

#include "../titan-api/settings.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-api settings",
	author = "Titan",
	description = "SourceMod tests of titan-api/settings.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-api-settings");
	s_iBot = CreateFakeClient("settings");
	g_Flat[s_iBot] = new StringMap();
	g_SettingsPatch[s_iBot] = new JSONObject();
	g_bLoaded[s_iBot] = true;
	CreateTimer(1.0, Timer_Step, 0);
}

Action Timer_Step(Handle timer, int step)
{
	switch (step)
	{
		case 0: Tests_Run("two changes in one frame", Test_Change);
		case 1: Tests_Run("the others hear it once; the same value again", Test_Heard);
		case 2: Tests_Run("nothing to hear; the change back", Test_Same);
		case 3: Tests_Run("the change back is heard; not loaded yet", Test_Back);
		case 4: Tests_Run("a player who is not loaded; loaded again", Test_NotLoaded);
		case 5: Tests_Run("a plugin that answers with a setting", Test_Answer);
		case 6: Tests_Run("the answer ends", Test_AnswerEnds);
		case 7: Tests_Run("one event with every change", Test_Flush);
		default:
		{
			Tests_End();
			KickClient(s_iBot);
			return Plugin_Stop;
		}
	}
	CreateTimer(STEP, Timer_Step, step + 1);
	return Plugin_Stop;
}

void Test_Change()
{
	AssertTrue("the bot is in game", s_iBot > 0 && IsClientInGame(s_iBot));
	Players_SetSettingInt(s_iBot, "hideEffects", 1);
	Players_SetSettingString(s_iBot, "chatPrefix", "a");
	char value[16];
	AssertTrue("a read sees it at once", g_Flat[s_iBot].GetString("settings.hideEffects", value, sizeof(value)) && StrEqual(value, "1"));
	AssertEq("nobody hears it inside the call", s_iTold, 0);
}

void Test_Heard()
{
	AssertEq("heard once", s_iTold, 1);
	AssertTrue("with the new value", StrEqual(s_sSeen, "1"));
	Players_SetSettingInt(s_iBot, "hideEffects", 1);
}

void Test_Same()
{
	AssertEq("no change, nothing to hear", s_iTold, 1);
	Players_SetSettingInt(s_iBot, "hideEffects", 0);
}

void Test_Back()
{
	AssertEq("heard again", s_iTold, 2);
	AssertTrue("with the old value", StrEqual(s_sSeen, "0"));
	g_bLoaded[s_iBot] = false;
	Players_SetSettingInt(s_iBot, "hideEffects", 1);
}

void Test_NotLoaded()
{
	AssertEq("the load tells it later", s_iTold, 2);
	g_bLoaded[s_iBot] = true;
	s_bAnswer = true;
	Players_SetSettingInt(s_iBot, "hideEffects", 0);
}

void Test_Answer()
{
	AssertEq("the change and the answer", s_iTold, 4);
}

void Test_AnswerEnds()
{
	AssertEq("no more after it", s_iTold, 4);
	s_bAnswer = false;
	g_Flat[s_iBot].SetString("settings.hideEffects", "1"); // the site's older value came in
	Players_KeepUnsentSettings(s_iBot);
	char value[16];
	AssertTrue("the change that is not sent yet stays", g_Flat[s_iBot].GetString("settings.hideEffects", value, sizeof(value)) && StrEqual(value, "0"));
}

void Test_Flush()
{
	AssertTrue("a flush is due", g_iNextCounterFlush[s_iBot] > 0);
	Players_FlushSettings(s_iBot);
	Players_FlushSettings(s_iBot);
	AssertEq("one event", s_iSent, 1);
	AssertEq("nothing is left to send", g_SettingsPatch[s_iBot].Size, 0);
}
