// titan-seasonal: word of the next New Year show some minutes ahead (#1684), so
// players can stay for it, and the native that tells titan-law when a midnight
// has just passed (its `newyear_show` counts for everyone who was here). Only
// the 27 real midnights count (newyear_pure.sp): no test, no preview, and none
// while `titan_newyear` is 0. The notice reads each player's contracts, so it
// goes to one player a frame.

#include <titan/common/frame-turns>

static int s_iNoticeAt; // the midnight the notice went out for
static TitanFrameTurns s_NoticeTurns; // who is still to be told, and what:
static char s_sNoticeFirst[40];
static char s_sNoticeZone[16];
static int s_iNoticeYear;
static int s_iNoticeMinutes;
static int s_iNoticeTold;
static int s_iNoticeContracts;

void NYNotice_Init()
{
	CreateTimer(5.0, Timer_NYNotice, _, TIMER_REPEAT);
}

static bool NYNotice_On()
{
	ConVar cv = FindConVar("titan_newyear");
	return cv != null && cv.BoolValue;
}

/** A midnight's countdown begins before an item's show started now would be over (#1979). */
bool NYNotice_Near()
{
	int at, hours, year;
	int now = GetTime();
	return NYNotice_On() && NY_NextMidnight(now, at, hours, year, 0) && Fw_MeetsNewYear(now, at);
}

public Action Timer_NYNotice(Handle timer)
{
	int at, hours, year;
	int now = GetTime();
	if (!NYNotice_On() || !NY_NextMidnight(now, at, hours, year, 0) || !NY_NoticeDue(now, at, s_iNoticeAt))
	{
		return Plugin_Continue;
	}
	s_iNoticeAt = at;
	NY_FirstPlace(hours, s_sNoticeFirst, sizeof(s_sNoticeFirst));
	NY_ZoneLabel(hours, s_sNoticeZone, sizeof(s_sNoticeZone));
	s_iNoticeYear = year;
	s_iNoticeMinutes = NY_NoticeMinutes(now, at);
	s_iNoticeTold = 0;
	s_iNoticeContracts = 0;
	s_NoticeTurns.Clear();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Seasonal_IsHuman(client))
		{
			s_NoticeTurns.Add(GetClientUserId(client));
		}
	}
	RequestFrame(Frame_NYNotice);
	return Plugin_Continue;
}

void Frame_NYNotice()
{
	int userid = s_NoticeTurns.Take();
	if (userid == 0)
	{
		LogMessage("New Year: notice %s, %d min ahead, told %d players, %d with the contract", s_sNoticeZone, s_iNoticeMinutes, s_iNoticeTold, s_iNoticeContracts);
		return;
	}
	RequestFrame(Frame_NYNotice);
	int client = GetClientOfUserId(userid);
	if (client == 0 || !Seasonal_IsHuman(client))
	{
		return;
	}
	s_iNoticeTold++;
	bool contract = g_bApi && Titan_HasCampaignModule(client, LAW_NEWYEAR_SHOW);
	s_iNoticeContracts += contract ? 1 : 0;
	Titan_PrintPlain(client, "%sNew Year fireworks in %d minutes\x01: it will be %d in %s (%s).%s", NY_COLOR, s_iNoticeMinutes, s_iNoticeYear, s_sNoticeFirst, s_sNoticeZone,
		contract ? " Be on a server then and your New Year contract counts, AFK too." : "");
}

/** TitanSeasonal_NewYearPassed (include/titan/seasonal.inc). */
public any Native_NewYearPassed(Handle plugin, int numParams)
{
	return NYNotice_On() ? NY_Passed(GetTime(), GetNativeCell(1)) : 0;
}
