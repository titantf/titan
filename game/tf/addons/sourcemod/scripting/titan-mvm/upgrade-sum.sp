// titan-mvm: what a player spent on upgrades is added up once, not once for each upgrade they own (#3476).
//
// After every buy TF2 gives the player their whole kit again (CTFPlayer::Regenerate) and puts every upgrade they own on it
// again. For each of those CUpgrades::ReportUpgrade goes over all they ever bought and looks for each item in their loadout,
// to tell the team how much they spent. That is upgrades x upgrades: late in a Machine Attacks mission, with hundreds of
// them, one buy stopped the server for a quarter of a second or more.
//
// An upgrade that is put on again is not a new one: in MvM ReportUpgrade does nothing else for it. So those calls are held
// back, and TF2 adds it up once in the next frame. A new upgrade goes through at once, with its sound and its statistics.
//
// The hook on ReportUpgrade is the one of upgrade-refund.sp. On load it logs
//   titan-mvm: spending is added up once per frame (#3476)
// and for a large one, at most once a minute for each player:
//   titan-mvm: spending of account=... added up once, not 312 times (#3476)
// Without the gamedata (tf2.titan.txt) it logs an error and TF2 does it all.

/** Sums in one frame that are worth a log line. */
#define UPSUM_LOG_MIN 100
#define UPSUM_LOG_EVERY 60

static Handle s_hUpSumCall;
static int s_iUpSumStation = INVALID_ENT_REFERENCE;
static int s_iUpSumUser[MAXPLAYERS + 1];      // the user id of who needs a sum in the next frame, 0 nobody
static int s_iUpSumHeld[MAXPLAYERS + 1];      // sums held back this frame
static int s_iUpSumLogged[MAXPLAYERS + 1];
static bool s_bUpSumQueued;
static bool s_bUpSumOurs;                     // our own call: let TF2 do it

/** From UpRefund_Init, when the hook is on. */
void UpSum_Init(GameData conf)
{
	StartPrepSDKCall(SDKCall_Entity);
	PrepSDKCall_SetFromConf(conf, SDKConf_Signature, UPREFUND_REPORT);
	PrepSDKCall_AddParameter(SDKType_CBasePlayer, SDKPass_Pointer);
	for (int i = 0; i < 4; i++) // item, attribute, quality, cost
	{
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
	}
	for (int i = 0; i < 3; i++) // given back, new, a canteen's
	{
		PrepSDKCall_AddParameter(SDKType_Bool, SDKPass_Plain);
	}
	s_hUpSumCall = EndPrepSDKCall();
	if (s_hUpSumCall == null)
	{
		LogError("titan-mvm: spending is added up for each upgrade, which is slow (gamedata tf2.titan.txt) (#3476)");
		return;
	}
	LogMessage("titan-mvm: spending is added up once per frame (#3476)");
}

/** From UpRefund_OnReport, outside a full refund. */
MRESReturn UpSum_OnReport(int station, DHookParam params)
{
	if (s_bUpSumOurs || s_hUpSumCall == null || params.IsNull(1) || params.Get(7) || !Mvm_Playing())
	{
		return MRES_Ignored;
	}
	int client = params.Get(1);
	if (client < 1 || client > MaxClients || !IsClientInGame(client))
	{
		return MRES_Ignored;
	}
	s_iUpSumStation = EntIndexToEntRef(station);
	s_iUpSumUser[client] = GetClientUserId(client);
	s_iUpSumHeld[client]++;
	if (!s_bUpSumQueued)
	{
		s_bUpSumQueued = true;
		RequestFrame(UpSum_Add);
	}
	return MRES_Supercede;
}

public void UpSum_Add()
{
	s_bUpSumQueued = false;
	bool station = IsValidEntity(s_iUpSumStation);
	int now = GetTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		int user = s_iUpSumUser[client];
		int held = s_iUpSumHeld[client];
		s_iUpSumUser[client] = 0;
		s_iUpSumHeld[client] = 0;
		if (user == 0 || !station || GetClientOfUserId(user) != client || !IsClientInGame(client))
		{
			continue;
		}
		s_bUpSumOurs = true;
		SDKCall(s_hUpSumCall, s_iUpSumStation, client, 0, 0, 0, 0, false, false, false);
		s_bUpSumOurs = false;
		if (held >= UPSUM_LOG_MIN && now - s_iUpSumLogged[client] >= UPSUM_LOG_EVERY)
		{
			s_iUpSumLogged[client] = now;
			LogMessage("titan-mvm: spending of account=%d added up once, not %d times (#3476)", GetSteamAccountID(client, false), held);
		}
	}
}
