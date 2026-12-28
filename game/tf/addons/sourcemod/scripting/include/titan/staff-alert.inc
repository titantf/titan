// An alert of this server for the staff on Discord (titantf/titan#3159): titan-mvm
// (a wave whose robots do not come) and titan-admin (a join without a ban or role
// check). It goes to POST /server/staff-alert, which takes it from every official
// server: no `admin` capability and no player is needed. The website makes one post
// of one incident, however often it is told.
//
// TitanAPI_Post does not keep what it could not send, so the alert waits here and is
// sent again each minute, for half an hour. One alert per kind waits at a time. The
// server log says what became of it.
#if defined _titan_staff_alert_included
 #endinput
#endif
#define _titan_staff_alert_included

#include <titan/api>

#define STAFF_ALERT_ROUTE "/server/staff-alert"
#define STAFF_ALERT_AGAIN 60.0
#define STAFF_ALERT_TRIES 30

enum struct StaffAlertWait
{
	int id;
	int at;
	int tries;
	char kind[24];
	char message[384];
}

static ArrayList s_hStaffAlerts;
static int s_iStaffAlertId;

/** Tell staff. `kind`: STAFF_ALERT_KINDS in packages/game-contract. Plain text, no player names. */
stock void TitanStaffAlert_Send(const char[] kind, const char[] message)
{
	if (GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available)
	{
		LogMessage("staff alert not sent (%s): titan-api is not loaded", kind);
		return;
	}
	if (s_hStaffAlerts == null)
	{
		s_hStaffAlerts = new ArrayList(sizeof(StaffAlertWait));
	}
	StaffAlertWait wait;
	for (int i = 0; i < s_hStaffAlerts.Length; i++)
	{
		s_hStaffAlerts.GetArray(i, wait);
		if (StrEqual(wait.kind, kind))
		{
			return; // on its way already
		}
	}
	wait.id = ++s_iStaffAlertId;
	wait.at = GetTime();
	wait.tries = 0;
	strcopy(wait.kind, sizeof(wait.kind), kind);
	strcopy(wait.message, sizeof(wait.message), message);
	s_hStaffAlerts.PushArray(wait);
	TitanStaffAlert_Post(wait.id);
}

static void TitanStaffAlert_Post(int id)
{
	int index = s_hStaffAlerts.FindValue(id, StaffAlertWait::id);
	if (index == -1)
	{
		return;
	}
	StaffAlertWait wait;
	s_hStaffAlerts.GetArray(index, wait);
	if (GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available)
	{
		TitanStaffAlert_Again(index, "titan-api is not loaded");
		return;
	}
	JSONObject body = new JSONObject();
	body.SetInt("at", wait.at);
	body.SetString("kind", wait.kind);
	body.SetString("message", wait.message);
	TitanAPI_Post(STAFF_ALERT_ROUTE, body, TitanStaffAlert_OnAnswer, id);
	delete body;
}

public void TitanStaffAlert_OnAnswer(int status, JSON body, const char[] error, any id)
{
	int index = s_hStaffAlerts.FindValue(id, StaffAlertWait::id);
	if (index == -1)
	{
		return;
	}
	StaffAlertWait wait;
	s_hStaffAlerts.GetArray(index, wait);
	if (status == 200)
	{
		LogMessage("staff alert sent (%s): %s", wait.kind, wait.message);
		s_hStaffAlerts.Erase(index);
		return;
	}
	char why[128];
	FormatEx(why, sizeof(why), "HTTP %d %s", status, error);
	if (status == 0 || status == 429 || status >= 500)
	{
		TitanStaffAlert_Again(index, why);
		return;
	}
	// A no, such as from a server that is not official: the same answer next time.
	LogMessage("staff alert not sent (%s): %s", wait.kind, why);
	s_hStaffAlerts.Erase(index);
}

/** Send it again in a minute, or give up after STAFF_ALERT_TRIES. */
static void TitanStaffAlert_Again(int index, const char[] why)
{
	StaffAlertWait wait;
	s_hStaffAlerts.GetArray(index, wait);
	wait.tries++;
	if (wait.tries >= STAFF_ALERT_TRIES)
	{
		LogMessage("staff alert not sent (%s), gave up after %d tries: %s", wait.kind, wait.tries, why);
		s_hStaffAlerts.Erase(index);
		return;
	}
	if (wait.tries == 1)
	{
		LogMessage("staff alert waits (%s), sent again each minute: %s", wait.kind, why);
	}
	s_hStaffAlerts.SetArray(index, wait);
	CreateTimer(STAFF_ALERT_AGAIN, Timer_TitanStaffAlert, wait.id);
}

public Action Timer_TitanStaffAlert(Handle timer, any id)
{
	TitanStaffAlert_Post(id);
	return Plugin_Stop;
}
