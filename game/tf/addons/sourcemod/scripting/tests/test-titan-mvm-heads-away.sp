// A boss head while titan.tf is away (titan-mvm/heads-keep.sp, #4163, #4593), on a bot. The test is the site.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <ripext>
#undef REQUIRE_PLUGIN
#include <titan/api>
#define REQUIRE_PLUGIN
#include <titan/common/chat>
#include <titan/events/items>
#include <titan/found-weapon-rules>

#include "harness.sp"
#include "../titan-mvm/heads-pure.sp"

#define HEADS_SOUND_PICKUP "ui/item_robot_arm_pickup.wav"
#define TITAN_PAINTED_BYTES 112
#define TITAN_CHAT_NAME_BYTES 200
#define HEAD_ON_GROUND 4711 // stands for the entity reference of a head

// What heads-keep.sp uses of the rest of titan-mvm.
int g_iHeadRef[1] = { HEAD_ON_GROUND };
int g_iHeadClass[1] = { 3 };
int g_iHeadSize[1] = { HEADS_FF2 };
char g_sHeadKey[1][BOSS_HEAD_KEY_BYTES] = { "saxtonhale" };
float g_fHeadsNext[MAXPLAYERS + 1];
bool g_bHeadsFullTold[MAXPLAYERS + 1];
StringMap g_hHeadsKept;

static int s_iBot;
static bool s_bTakes;      // titan-api takes the event into its queue
static int s_iAsked;       // events it got
static char s_sBoss[BOSS_HEAD_KEY_BYTES];
static any s_Data;
static int s_iGone;        // heads taken off the ground
static int s_iBack;        // heads that are there for the others again
static int s_iStopped;
static int s_iFull;

void Heads_Answered(int ref, bool kept)
{
	AssertEq("the answer is for this head", ref, HEAD_ON_GROUND);
	s_iGone += kept ? 1 : 0;
	s_iBack += kept ? 0 : 1;
}

void BossHeads_Stop() { s_iStopped++; }
void BossHeads_SetFull(int client) { s_iFull += client == s_iBot ? 1 : 0; }
void TitanChat_StyledName(int client, char[] buffer, int maxlen) { FormatEx(buffer, maxlen, "%N", client); }

void TitanRarity_PaintNamed(const char[] quality, const char[] title, const char[] fallback, char[] painted, int maxlen)
{
	FormatEx(painted, maxlen, "%s%s%s", fallback, quality, title);
}

bool Site_Emit(int client, const char[] type, JSONObject payload, TitanEmitFlags flags, TitanResultCallback callback, any data)
{
	s_iAsked += client == s_iBot && StrEqual(type, TITAN_EV_ITEMS_HEAD_KEEP) && callback != INVALID_FUNCTION ? 1 : 0;
	AssertTrue("the event may wait in the queue", (flags & TitanEmit_FailIfOffline) == TitanEmit_Default);
	payload.GetString("boss", s_sBoss, sizeof(s_sBoss));
	s_Data = data;
	return s_bTakes;
}

#define TitanAPI_EmitWithCallback Site_Emit
#include "../titan-mvm/heads-keep.sp"

public Plugin myinfo =
{
	name = "Titan tests: boss heads while the site is away",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/heads-keep.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	g_hHeadsKept = new StringMap();
	PrecacheSound(HEADS_SOUND_PICKUP);
	Tests_Begin("titan-mvm-heads-away");
	Tests_Run("a bot joins", Test_Bot);
	Tests_Run("titan-api does not take the head", Test_NotTaken);
	Tests_Run("no answer, then a late yes", Test_LateYes);
	Tests_Run("the answer never came", Test_GivenUp);
	Tests_Run("a Slender Fortress head", Test_Slender);
	Tests_Run("a robot head does not count", Test_Robot);
	Tests_End();
	if (s_iBot > 0 && IsClientInGame(s_iBot))
	{
		KickClient(s_iBot);
	}
}

static void Reset(bool takes)
{
	s_bTakes = takes;
	s_iAsked = s_iGone = s_iBack = s_iStopped = s_iFull = 0;
	s_sBoss[0] = '\0';
	Heads_ForgetKept();
}

static void Answer(TitanEventStatus status, const char[] code)
{
	Heads_OnKept(status, "test:1", code, null, s_Data);
}

void Test_Bot()
{
	s_iBot = CreateFakeClient("Boss heads");
	AssertTrue("it is in the game", s_iBot > 0 && IsClientInGame(s_iBot));
}

void Test_NotTaken()
{
	Reset(false);
	AssertFalse("the player gets nothing", Heads_Keep(s_iBot, 0));
	AssertEq("titan-api was asked once", s_iAsked, 1);
	AssertStrEq("for this boss", s_sBoss, "saxtonhale");
	AssertEq("the head stays on the ground", s_iGone, 0);
	AssertTrue("the next try waits a little", g_fHeadsNext[s_iBot] > GetGameTime());
}

void Test_LateYes()
{
	Reset(true);
	AssertTrue("the event waits in the queue", Heads_Keep(s_iBot, 0));
	AssertEq("no answer: the head stays on the ground", s_iGone, 0);
	AssertEq("and is not offered to a second player", s_iBack, 0);
	Answer(TitanEvent_Applied, "");
	AssertEq("the site said yes: it goes", s_iGone, 1);
	AssertEq("once", s_iBack, 0);
}

void Test_GivenUp()
{
	static const TitanEventStatus lost[] = { TitanEvent_Expired, TitanEvent_Offline, TitanEvent_Dropped };
	for (int i = 0; i < sizeof(lost); i++)
	{
		Reset(true);
		AssertTrue("the event waits in the queue", Heads_Keep(s_iBot, 0));
		Answer(lost[i], "");
		AssertEq("the head is not taken away", s_iGone, 0);
		AssertEq("it is there for the others again", s_iBack, 1);
		AssertEq("boss heads go on", s_iStopped, 0);
		AssertEq("the player is not at the limit of the day", s_iFull, 0);
	}
}

void Test_Slender()
{
	Reset(false);
	AssertFalse("not taken: the player gets nothing", Heads_Send(s_iBot, 3, HEADS_SF, "slenderman", INVALID_ENT_REFERENCE));
	AssertStrEq("for this boss", s_sBoss, "slenderman");
	Reset(true);
	AssertTrue("the event waits in the queue", Heads_Send(s_iBot, 3, HEADS_SF, "slenderman", INVALID_ENT_REFERENCE));
	Answer(TitanEvent_Dropped, "");
	AssertEq("no head on the ground is touched", s_iGone + s_iBack, 0);
	AssertEq("boss heads go on", s_iStopped, 0);
}

void Test_Robot()
{
	int account = GetSteamAccountID(s_iBot);
	Reset(true);
	AssertTrue("the event waits in the queue", Heads_Send(s_iBot, 3, HEADS_ROBOT, "", HEAD_ON_GROUND));
	AssertEq("it counts for this mission", Heads_Kept(account), 1);
	Answer(TitanEvent_Dropped, "");
	AssertEq("not saved: it does not", Heads_Kept(account), 0);
	AssertEq("a robot head is not put back", s_iBack, 0);
}
