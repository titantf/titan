// titan-chat: built-in weddings (#764), the writes. Every change is a game
// event (social.propose / accept / decline / cancelProposal / divorce) sent at
// once with TitanAPI_EmitWithCallback; its `{outcome}` answer (divorce:
// `{removed}`) becomes one chat line for the player, and one for the other
// player when they are in game here. Both read their couple again afterwards.

#define COUPLE_EV_PROPOSE 0
#define COUPLE_EV_ACCEPT 1
#define COUPLE_EV_DECLINE 2
#define COUPLE_EV_CANCEL 3
#define COUPLE_EV_DIVORCE 4

#define COUPLE_HEART "\x07EF4293♥\x07FFFFFF"

/** Send one weddings event for `client`. `partnerId`/`partnerName`: the other player ("" for cancel without one). */
void Couples_Emit(int client, int kind, const char[] partnerId, const char[] partnerName)
{
	if (!g_bApi)
	{
		Chat_Reply(client, "Service temporarily unavailable.");
		return;
	}
	char type[48];
	TitanEmitFlags flags;
	switch (kind)
	{
		case COUPLE_EV_PROPOSE:
		{
			strcopy(type, sizeof(type), TITAN_EV_SOCIAL_PROPOSE);
			flags = TITAN_EV_SOCIAL_PROPOSE_FLAGS;
		}
		case COUPLE_EV_ACCEPT:
		{
			strcopy(type, sizeof(type), TITAN_EV_SOCIAL_ACCEPT);
			flags = TITAN_EV_SOCIAL_ACCEPT_FLAGS;
		}
		case COUPLE_EV_DECLINE:
		{
			strcopy(type, sizeof(type), TITAN_EV_SOCIAL_DECLINE);
			flags = TITAN_EV_SOCIAL_DECLINE_FLAGS;
		}
		case COUPLE_EV_CANCEL:
		{
			strcopy(type, sizeof(type), TITAN_EV_SOCIAL_CANCEL_PROPOSAL);
			flags = TITAN_EV_SOCIAL_CANCEL_PROPOSAL_FLAGS;
		}
		default:
		{
			strcopy(type, sizeof(type), TITAN_EV_SOCIAL_DIVORCE);
			flags = TITAN_EV_SOCIAL_DIVORCE_FLAGS;
		}
	}
	JSONObject payload = new JSONObject();
	if (kind == COUPLE_EV_PROPOSE || kind == COUPLE_EV_ACCEPT || kind == COUPLE_EV_DECLINE)
	{
		payload.SetString("partnerSteamId", partnerId);
	}
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(kind);
	pack.WriteString(partnerId);
	pack.WriteString(partnerName);
	// A player waits for the answer: send now instead of after the 5 s debounce.
	bool queued = TitanAPI_EmitWithCallback(client, type, payload, flags | TitanEmit_Immediate, Couples_OnResult, pack);
	delete payload;
	if (!queued)
	{
		delete pack;
		Chat_Reply(client, "Service temporarily unavailable. Please try again later.");
	}
}

public void Couples_OnResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int kind = pack.ReadCell();
	char partnerId[COUPLE_ID], partnerName[COUPLE_NAME];
	pack.ReadString(partnerId, sizeof(partnerId));
	pack.ReadString(partnerName, sizeof(partnerName));
	delete pack;
	int partner = Couples_FindClient(partnerId);
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (client == 0)
		{
			return;
		}
		if (status == TitanEvent_Rejected)
		{
			Chat_Reply(client, "That did not work. Please try again later.");
		}
		else
		{
			Chat_Reply(client, "Service temporarily unavailable. Please try again later.");
		}
		return;
	}
	char outcome[24];
	if (kind == COUPLE_EV_DIVORCE)
	{
		bool removed = result != null && result.HasKey("removed") && result.GetBool("removed");
		strcopy(outcome, sizeof(outcome), removed ? "ok" : "noMarriage");
	}
	else if (result != null && result.HasKey("outcome"))
	{
		result.GetString("outcome", outcome, sizeof(outcome));
	}
	char name[CHAT_MAX_FORMATTED], other[CHAT_MAX_FORMATTED];
	if (client > 0)
	{
		Format_Name(client, name, sizeof(name));
		StrCat(name, sizeof(name), C_WHITE);
		Couples_ChatName(partnerId, partnerName, other, sizeof(other));
		Couples_Tell(client, partner, kind, outcome, name, other, partnerId[0] != '\0');
		Couples_Fetch(client);
	}
	if (partner > 0)
	{
		Couples_Fetch(partner);
	}
}

/** Everyone here: a new couple. */
static void Couples_AnnounceWedding(const char[] name, const char[] other)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Chat_IsHuman(i))
		{
			Titan_PrintPlain(i, "%s %s and %s just got married! %s", COUPLE_HEART, name, other, COUPLE_HEART);
		}
	}
}

/**
 * The chat lines for one answer. `name`: the acting player, `other`: the other
 * player (both formatted), `known`: whether the other player is known.
 */
static void Couples_Tell(int client, int partner, int kind, const char[] outcome, const char[] name, const char[] other, bool known)
{
	if (StrEqual(outcome, "unofficial"))
	{
		Chat_Reply(client, "Weddings are only recorded on official titan.tf servers.");
		return;
	}
	if (StrEqual(outcome, "married"))
	{
		Chat_Reply(client, "You are already married. Type %s!divorce%s first.", C_BLUE, C_WHITE);
		return;
	}
	if (StrEqual(outcome, "partnerMarried"))
	{
		Titan_PrintPlain(client, "%s is already married.", other);
		return;
	}
	if (StrEqual(outcome, "accepted"))
	{
		Couples_AnnounceWedding(name, other);
		return;
	}
	switch (kind)
	{
		case COUPLE_EV_PROPOSE:
		{
			if (StrEqual(outcome, "duplicate"))
			{
				Titan_PrintPlain(client, "You already proposed to %s. Waiting for an answer.", other);
			}
			else if (StrEqual(outcome, "ok"))
			{
				Titan_PrintPlain(client, "You proposed to %s! Take it back with %s!revoke%s.", other, C_BLUE, C_WHITE);
				if (partner > 0)
				{
					Titan_PrintPlain(partner, "%s proposed to you! Type %s!proposals%s to accept or decline.", name, C_BLUE, C_WHITE);
				}
			}
			else
			{
				Couples_Unknown(client);
			}
		}
		case COUPLE_EV_ACCEPT:
		{
			if (StrEqual(outcome, "noProposal"))
			{
				Titan_PrintPlain(client, "%s has no open proposal to you anymore.", other);
			}
			else if (StrEqual(outcome, "ok"))
			{
				Couples_AnnounceWedding(other, name);
			}
			else
			{
				Couples_Unknown(client);
			}
		}
		case COUPLE_EV_DECLINE:
		{
			if (StrEqual(outcome, "noProposal"))
			{
				Titan_PrintPlain(client, "%s has no open proposal to you anymore.", other);
			}
			else if (StrEqual(outcome, "ok"))
			{
				Titan_PrintPlain(client, "You declined the proposal of %s.", other);
				if (partner > 0)
				{
					Titan_PrintPlain(partner, "%s declined your proposal.", name);
				}
			}
			else
			{
				Couples_Unknown(client);
			}
		}
		case COUPLE_EV_CANCEL:
		{
			if (StrEqual(outcome, "noProposal"))
			{
				Chat_Reply(client, "You have no open proposal.");
			}
			else if (StrEqual(outcome, "ok"))
			{
				if (known)
				{
					Titan_PrintPlain(client, "You took back your proposal to %s.", other);
				}
				else
				{
					Chat_Reply(client, "You took back your proposal.");
				}
				if (partner > 0)
				{
					Titan_PrintPlain(partner, "%s took back their proposal to you.", name);
				}
			}
			else
			{
				Couples_Unknown(client);
			}
		}
		case COUPLE_EV_DIVORCE:
		{
			if (StrEqual(outcome, "ok"))
			{
				Titan_PrintPlain(client, "You divorced %s.", other);
				if (partner > 0)
				{
					Titan_PrintPlain(partner, "%s divorced you.", name);
				}
			}
			else
			{
				Chat_Reply(client, "You are not married.");
			}
		}
	}
}

/** Name of an incoming proposal by SteamID64, "" when it is gone. */
void Couples_IncomingName(int client, const char[] steamId, char[] out, int maxlen)
{
	out[0] = '\0';
	for (int i = 0; i < g_Couple[client].incoming; i++)
	{
		if (StrEqual(g_sCoupleInId[client][i], steamId))
		{
			strcopy(out, maxlen, g_sCoupleInName[client][i]);
			return;
		}
	}
}

/** An answered proposal leaves the list at once: from `steamId`, or the player's own ("").
 *  The answer of the website reads the couple again, so one it refused comes back. */
void Couples_DropProposal(int client, const char[] steamId)
{
	if (!g_bApi)
	{
		return;
	}
	if (steamId[0] == '\0')
	{
		g_Couple[client].outgoingId[0] = '\0';
		g_Couple[client].outgoingName[0] = '\0';
		return;
	}
	int kept = 0;
	for (int i = 0; i < g_Couple[client].incoming; i++)
	{
		if (StrEqual(g_sCoupleInId[client][i], steamId))
		{
			continue;
		}
		if (kept != i)
		{
			strcopy(g_sCoupleInId[client][kept], COUPLE_ID, g_sCoupleInId[client][i]);
			strcopy(g_sCoupleInName[client][kept], COUPLE_NAME, g_sCoupleInName[client][i]);
		}
		kept++;
	}
	g_Couple[client].incoming = kept;
}

/** An answer this plugin does not know yet (a newer website): the change went through. */
static void Couples_Unknown(int client)
{
	Chat_Reply(client, "Done.");
}
