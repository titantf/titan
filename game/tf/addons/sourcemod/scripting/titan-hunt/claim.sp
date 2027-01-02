// titan-hunt: the two events. `hunt.card.placed` tells the website the card is
// out, `hunt.card.claim` who walked into it, or into one that a holder dropped.
// The website decides: only its answer takes the card off the map.

#define HUNT_CLAIM_SECONDS 20.0    // an answer that takes longer is given up, the card stays
#define HUNT_AGAIN_SECONDS 5.0     // the same player tries again after a lost answer
#define HUNT_REFUSED_SECONDS 30.0  // and after a no
#define HUNT_PLACED_SECONDS 25.0   // `placed` goes out again with the next answer of the website
#define HUNT_SOUND_FOUND "misc/achievement_earned.wav"

static bool s_Waiting;             // one claim at a time
static float s_WaitUntil;
static int s_ClaimSerial;
static int s_ClaimUser;
static char s_ClaimId[HUNT_PLACEMENT_LEN]; // the placement or the drop
static char s_ClaimName[HUNT_NAME_LEN];
static bool s_ClaimDropped;        // about a card on the ground (ground.sp), not the hidden one
static int s_PlacedSerial;
static float s_PlacedNext;
static float s_NextTry[MAXPLAYERS + 1];

void Claim_ResetClient(int client)
{
	s_NextTry[client] = 0.0;
}

/** The hidden card went or another one came: answers still on their way are not about it. */
void Claim_Reset()
{
	if (!s_ClaimDropped)
	{
		s_Waiting = false;
		s_ClaimSerial++;
	}
	s_PlacedSerial++;
	s_PlacedNext = 0.0;
	g_Confirmed = false;
}

/** Tell the website where the card is, until it answers. */
void Claim_SendPlaced()
{
	float now = GetEngineTime();
	if (g_Confirmed || now < s_PlacedNext)
	{
		return;
	}
	s_PlacedNext = now + HUNT_PLACED_SECONDS;
	JSONObject payload = new JSONObject();
	payload.SetString("placement", g_Placement);
	payload.SetString("side", g_Side);
	payload.SetString("cover", g_Cover);
	payload.SetString("near", g_Near);
	TitanAPI_EmitWithCallback(0, TITAN_EV_HUNT_CARD_PLACED, payload, TITAN_EV_HUNT_CARD_PLACED_FLAGS, Claim_OnPlaced, s_PlacedSerial);
	delete payload;
}

public void Claim_OnPlaced(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if (data != s_PlacedSerial || !g_Out || result == null
		|| (status != TitanEvent_Applied && status != TitanEvent_Duplicate))
	{
		return;
	}
	if (result.GetBool("live"))
	{
		g_Confirmed = true;
		return;
	}
	LogMessage("[hunt] The website took %s back from this server", g_CardName);
	Card_Done();
}

/** A living player of a team who is really playing. */
static bool Claim_MayTake(int client)
{
	int team = GetClientTeam(client);
	return (team == 2 || team == 3) && GetEntityMoveType(client) != MOVETYPE_NOCLIP
		&& !TF2_IsPlayerInCondition(client, TFCond_HalloweenGhostMode) && !TitanAfk_Is(client);
}

/** Who touches a card now? Asked ten times a second, only while one is out. */
void Claim_Check(float now)
{
	if (s_Waiting && now < s_WaitUntil)
	{
		return;
	}
	s_Waiting = false;
	float feet[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (now < s_NextTry[client] || !IsClientInGame(client) || IsFakeClient(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, feet);
		char id[HUNT_PLACEMENT_LEN], name[HUNT_NAME_LEN];
		bool hidden = g_Out && g_Confirmed && Hunt_Touches(feet, g_Spot);
		if ((hidden || Ground_Touched(feet, id, sizeof(id), name, sizeof(name))) && Claim_MayTake(client))
		{
			s_ClaimDropped = !hidden;
			strcopy(s_ClaimId, sizeof(s_ClaimId), hidden ? g_Placement : id);
			strcopy(s_ClaimName, sizeof(s_ClaimName), hidden ? g_CardName : name);
			Claim_Send(client, now);
			return;
		}
	}
}

static void Claim_Send(int client, float now)
{
	s_Waiting = true;
	s_WaitUntil = now + HUNT_CLAIM_SECONDS;
	s_NextTry[client] = now + HUNT_AGAIN_SECONDS;
	s_ClaimUser = GetClientUserId(client);
	s_ClaimSerial++;
	JSONObject payload = new JSONObject();
	payload.SetString("placement", s_ClaimId);
	bool sent = TitanAPI_EmitWithCallback(client, TITAN_EV_HUNT_CARD_CLAIM, payload, TITAN_EV_HUNT_CARD_CLAIM_FLAGS, Claim_OnAnswer, s_ClaimSerial);
	delete payload;
	if (!sent && s_Waiting)
	{
		s_Waiting = false;
		Claim_Failed(client);
	}
}

static void Claim_Failed(int client)
{
	if (client > 0)
	{
		Titan_PrintToChat(client, "The website did not answer. The card is still here, touch it again.");
	}
}

public void Claim_OnAnswer(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if (data != s_ClaimSerial || status == TitanEvent_Retry)
	{
		return; // about an older card or claim, or titan-api sends it again
	}
	s_Waiting = false;
	int client = GetClientOfUserId(s_ClaimUser);
	if (client > 0 && !IsClientInGame(client))
	{
		client = 0;
	}
	if (status == TitanEvent_Rejected)
	{
		LogMessage("[hunt] Claim of %s refused: %s", s_ClaimName, code);
		if (client > 0)
		{
			s_NextTry[client] = GetEngineTime() + HUNT_REFUSED_SECONDS;
			Titan_PrintToChat(client, "You cannot take this card right now. Please try again later.");
		}
		return;
	}
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null)
	{
		Claim_Failed(client);
		return;
	}
	char answer[HUNT_WORD_LEN];
	result.GetString("result", answer, sizeof(answer));
	if (StrEqual(answer, "noAccount"))
	{
		if (client > 0)
		{
			s_NextTry[client] = GetEngineTime() + HUNT_REFUSED_SECONDS;
			Titan_PrintToChat(client, "You need a titan.tf account to take this card. Sign in at %stitan.tf%s, then touch it again.", TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT);
		}
		return;
	}
	if (StrEqual(answer, "yours"))
	{
		if (client > 0)
		{
			s_NextTry[client] = 0.0; // there may be more cards on the ground
			Holders_Add(client);
			if (s_ClaimDropped)
			{
				Titan_PrintPlain(client, "The %s%s%s is in your backpack now.", TITAN_COLOR_GOLD, s_ClaimName, TITAN_COLOR_DEFAULT);
			}
			else
			{
				Titan_PrintPlain(client, "You found the %s%s%s! It is in your backpack. Cards found so far: %d of %d.", TITAN_COLOR_GOLD, s_ClaimName, TITAN_COLOR_DEFAULT, result.GetInt("found"), HUNT_CARDS);
			}
			PrecacheSound(HUNT_SOUND_FOUND, true);
			EmitSoundToClient(client, HUNT_SOUND_FOUND);
		}
	}
	else if (client > 0)
	{
		Titan_PrintToChat(client, "This card is gone already.");
	}
	if (s_ClaimDropped)
	{
		Ground_Taken(s_ClaimId, s_ClaimName, StrEqual(answer, "yours") ? client : 0);
		return;
	}
	Card_Done();
}
