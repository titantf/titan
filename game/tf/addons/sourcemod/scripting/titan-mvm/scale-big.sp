// titan-mvm: robots that a mission already gives very high health take only a part of the x1000
// factor (titantf/titan#1855). A custom mission made for strong weapons gives its bosses 50,000 to
// 125,000 health, and the factor of scale-x1000.sp made more than a million of that.
//
// Up to titan_mvm_scale_x1000_big health a robot takes the whole factor, for what is above only
// titan_mvm_scale_x1000_big_share percent of it, never less than the mission's own health
// (Scale_BigHealth in scale-pure.sp). So a robot with more health in its mission always has more here
// too. With 8 defenders (x6) a boss of 125,000 gets about 234,000.
//
// TF2 gives a robot its health as it spawns, with the attribute "hidden maxhealth non buffed" on it,
// so this lowers that attribute the frame after. Only while TF2x1000 is on: normal MvM and Machine
// Attacks maps never get here. Legends, tanks and guests have their own health.
//
// On Attack on Teufort maps such a robot keeps its mission health for a small team (scale-aot.sp, #6343).
//
// Included after charge.sp by titan-mvm.sp (g_bChargeGuest).
#include <tf2attributes>

/** "hidden maxhealth non buffed" in items_game.txt. */
#define SCALE_BIG_ATTRIBUTE 140

static ConVar s_cvBig;
static ConVar s_cvBigShare;

void ScaleBig_Init()
{
	s_cvBig = CreateConVar("titan_mvm_scale_x1000_big", "10000", "Mission health above which a robot takes only a part of the health factor while TF2x1000 is on (0 off)", _, true, 0.0, true, 10000000.0);
	s_cvBigShare = CreateConVar("titan_mvm_scale_x1000_big_share", "25", "Percent of the health factor for a robot's mission health above titan_mvm_scale_x1000_big", _, true, 0.0, true, 100.0);
	HookEvent("player_spawn", Event_ScaleBigSpawn);
}

public void Event_ScaleBigSpawn(Event event, const char[] name, bool dontBroadcast)
{
	if (g_bScaleX1000 && (g_iScaleDefenders > 0 || g_iScaleAot > 0) && s_cvBig.FloatValue > 0.0)
	{
		RequestFrame(Frame_ScaleBig, event.GetInt("userid"));
	}
}

public void Frame_ScaleBig(any userid)
{
	int client = GetClientOfUserId(userid);
	float factor = ScaleX1000_Multiplier();
	if (client == 0 || !g_bScaleX1000 || factor <= 1.0 || !(Scale_IsRobot(client) || ScaleAot_IsRobot(client)) || !IsPlayerAlive(client) || g_bChargeGuest[client])
	{
		return;
	}
	char title[MAX_NAME_LENGTH];
	GetClientName(client, title, sizeof(title));
	if (Charge_IsLegendName(title))
	{
		return;
	}
	int health = GetClientHealth(client);
	float base = float(health) / factor;
	int next = g_iScaleAot > 0 ? Scale_BossHealth(base, factor, s_cvBig.FloatValue) : Scale_BigHealth(base, factor, s_cvBig.FloatValue, s_cvBigShare.FloatValue);
	if (base <= s_cvBig.FloatValue || next >= health)
	{
		return;
	}
	if (GetFeatureStatus(FeatureType_Native, "TF2Attrib_SetByDefIndex") != FeatureStatus_Available)
	{
		LogError("MvM scale: %s keeps %d health, tf2attributes is not running", title, health);
		return;
	}
	Address own = TF2Attrib_GetByDefIndex(client, SCALE_BIG_ATTRIBUTE);
	float value = own == Address_Null ? 0.0 : TF2Attrib_GetValue(own);
	TF2Attrib_SetByDefIndex(client, SCALE_BIG_ATTRIBUTE, value - float(health - next));
	SetEntityHealth(client, next);
	LogMessage("MvM scale big robot %s: %d health instead of %d (%d in the mission, x%.2f instead of x%.2f), %d defenders", title, next, health, RoundToNearest(base), float(next) / base, factor, g_iScaleAot > 0 ? g_iScaleAot : g_iScaleDefenders);
}
