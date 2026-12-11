// titan-chat: weddings plugin glue (legacy titan/external/couple.sp, row 275).
// The third-party weddings plugin (include/weddings.inc) keeps its own MySQL
// tables; the website's couples (/couples, the leaderboard, the profile couple
// card) read Mongo `Marriage` only, so every change is relayed as a game event:
//   OnWedding(proposer, accepter) -> `social.wedding` for the accepter (records
//                                    the Marriage + one activity-feed entry)
//   OnDivorce(divorcer, partner)  -> `social.divorce` for the divorcer
//   GetMarriageScore(client)      -> `social.coupleScore` when the player
//                                    unloads (disconnect / map change), if the
//                                    score changed since the last report
// No weddings include is needed for the forwards: a public function with the
// forward's name is enough. GetMarriageScore is optional (weddings missing).

native int GetMarriageScore(int client);

static int g_iCoupleScoreSent[MAXPLAYERS + 1] = { -1, ... };

void Wedding_MarkOptionalNatives()
{
	MarkNativeAsOptional("GetMarriageScore");
}

void Wedding_OnClientPutInServer(int client)
{
	g_iCoupleScoreSent[client] = -1;
}

public void OnWedding(int proposer, int accepter)
{
	if (!g_bApi || !Chat_IsHuman(proposer) || !Chat_IsHuman(accepter))
	{
		return;
	}
	char partner[24];
	if (!TitanAPI_GetSteamId64(proposer, partner, sizeof(partner)))
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("partnerSteamId", partner);
	TitanAPI_Emit(accepter, TITAN_EV_SOCIAL_WEDDING, payload, TITAN_EV_SOCIAL_WEDDING_FLAGS);
	delete payload;
	g_iCoupleScoreSent[proposer] = 0;
	g_iCoupleScoreSent[accepter] = 0;
}

public void OnDivorce(int divorcer, int partner)
{
	if (!g_bApi || !Chat_IsHuman(divorcer))
	{
		return;
	}
	JSONObject payload = new JSONObject();
	TitanAPI_Emit(divorcer, TITAN_EV_SOCIAL_DIVORCE, payload, TITAN_EV_SOCIAL_DIVORCE_FLAGS);
	delete payload;
	g_iCoupleScoreSent[divorcer] = -1;
	if (partner > 0 && partner <= MaxClients)
	{
		g_iCoupleScoreSent[partner] = -1;
	}
}

/** Last chance to report the couple score of a married player (disconnect or map change). */
void Wedding_OnPlayerUnloading(int client)
{
	if (!g_bApi || !Chat_IsHuman(client)
		|| GetFeatureStatus(FeatureType_Native, "GetMarriageScore") != FeatureStatus_Available)
	{
		return;
	}
	int score = GetMarriageScore(client);
	if (score < 0 || score == g_iCoupleScoreSent[client])
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetInt("score", score);
	if (TitanAPI_Emit(client, TITAN_EV_SOCIAL_COUPLE_SCORE, payload, TITAN_EV_SOCIAL_COUPLE_SCORE_FLAGS))
	{
		g_iCoupleScoreSent[client] = score;
	}
	delete payload;
}
