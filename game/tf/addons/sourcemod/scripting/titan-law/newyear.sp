// `newyear_show` (#1684): one point for everyone who is on the server when one
// of the 27 New Year midnights passes (titan-seasonal). Playing, in spectator,
// AFK or while the server plays for them: being here is the whole task.
//
// A map change or a slow join must not cost it, so a player who comes in up to
// four minutes after midnight counts too. It is sent once their campaign
// contract is loaded and has been for two looks in a row (titan-challenges reads
// the same snapshot), at most ten minutes after midnight; the API takes it for
// fifteen (apps/server, services/challenges/newyear-show.ts). Players belong to
// the userid in the slot, which stays the same over a map change.
//
// A look reads the player's whole contract list (up to 96, with their
// objectives), so players are looked at in turn, one a frame.

#include <titan/common/frame-turns>

#define NYLAW_EVERY 5.0

static int s_iNYLawAt;                      // the midnight below
static int s_iNYLawOwner[MAXPLAYERS + 1];   // userid seen in the slot, below 0 once it was sent
static int s_iNYLawLooks[MAXPLAYERS + 1];
static int s_iNYLawSeen;
static int s_iNYLawSent;
static TitanFrameTurns s_NYLawTurns;        // who is still to be looked at in this round

void NewYearLaw_Init()
{
	CreateTimer(NYLAW_EVERY, Timer_NewYearLaw, _, TIMER_REPEAT);
}

/** The unix time of a midnight that has just passed, 0 for none or without titan-seasonal. */
static int NewYearLaw_Midnight()
{
	if (GetFeatureStatus(FeatureType_Native, "TitanSeasonal_NewYearPassed") != FeatureStatus_Available)
	{
		return 0;
	}
	return TitanSeasonal_NewYearPassed(NYLAW_SEND);
}

static void NewYearLaw_Begin(int at)
{
	s_iNYLawAt = at;
	s_iNYLawSeen = 0;
	s_iNYLawSent = 0;
	s_NYLawTurns.Clear();
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		s_iNYLawOwner[client] = 0;
		s_iNYLawLooks[client] = 0;
	}
}

public Action Timer_NewYearLaw(Handle timer)
{
	int at = NewYearLaw_Midnight();
	if (at != s_iNYLawAt)
	{
		if (s_iNYLawAt != 0)
		{
			LogMessage("titan-law: New Year show %d: %d players here, sent for %d with the contract", s_iNYLawAt, s_iNYLawSeen, s_iNYLawSent);
		}
		NewYearLaw_Begin(at);
	}
	if (at == 0)
	{
		return Plugin_Continue;
	}
	int since = GetTime() - at;
	s_NYLawTurns.Clear();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && NewYearLaw_Wants(GetClientUserId(client), since, s_iNYLawOwner[client]))
		{
			s_NYLawTurns.Add(GetClientUserId(client));
		}
	}
	if (s_NYLawTurns.Waiting())
	{
		RequestFrame(Frame_NewYearLaw);
	}
	return Plugin_Continue;
}

void Frame_NewYearLaw()
{
	int userid = s_NYLawTurns.Take();
	if (userid == 0)
	{
		return;
	}
	RequestFrame(Frame_NewYearLaw);
	int client = GetClientOfUserId(userid);
	if (client != 0 && QL_IsHuman(client))
	{
		NewYearLaw_Look(client, userid);
	}
}

static void NewYearLaw_Look(int client, int userid)
{
	int before = s_iNYLawOwner[client];
	bool ready = Titan_HasCampaignModule(client, LAW_NEWYEAR_SHOW);
	bool send = NewYearLaw_Step(userid, GetTime() - s_iNYLawAt, ready, s_iNYLawOwner[client], s_iNYLawLooks[client]);
	if (before != userid && s_iNYLawOwner[client] != before)
	{
		s_iNYLawSeen++;
	}
	if (send && Law_Fire(client, 0, LAW_NEWYEAR_SHOW))
	{
		s_iNYLawSent++;
	}
}
