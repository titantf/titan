// titan-consumables: refunds of consumes whose effect could not be delivered
// (`store.consume.undelivered`, emitted by Results_Undelivered) and their
// results (Results_OnRefund), and the call-out of the API-only consumables.
// Split from results.sp for its length.

/** The chat call-out (and server log line) of an applied API-only consumable. */
void Results_CallOutApiOnly(int client, const char[] fn)
{
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	if (StrEqual(fn, "Item_PartyPack"))
	{
		Titan_PrintPlainAll("%s opened a \x07AC00E6Party Pack\x01: +20%% XP for everyone on this server for 30 minutes!", name);
		LogMessage("Party Pack: %L started +20%% XP for everyone on this server for 30 minutes", client);
	}
	else if (StrEqual(fn, "Item_ContractBooster"))
	{
		Titan_PrintPlainAll("%s used a \x07008EC1Contract Booster\x01: double contract progress for 45 minutes!", name);
		LogMessage("Contract Booster: %L doubled their contract progress for 45 minutes", client);
	}
}

/** Ask the server to refund a consume whose effect could not be delivered (also the Chat Megaphone's wait). */
void Results_Undelivered(int client, const char[] consumeEventId, const char[] fn = "")
{
	bool alive = IsPlayerAlive(client);
	JSONObject payload = new JSONObject();
	payload.SetString("consumeEventId", consumeEventId);
	payload.SetString("reason", alive ? "notDelivered" : "dead");
	bool queued = TitanAPI_Emit(client, TITAN_EV_STORE_CONSUME_UNDELIVERED, payload, TITAN_EV_STORE_CONSUME_UNDELIVERED_FLAGS);
	delete payload;
	Cons_Log(client, fn, queued ? (alive ? "undelivered refund=queued alive=1" : "undelivered refund=queued alive=0")
		: "refuse kind=fault reason=refund_not_queued");
	if (queued)
	{
		Titan_PrintToChat(client, "The item could not be used right now. It will be returned to your inventory.");
	}
	else
	{
		Titan_PrintToChat(client, "The item could not be used right now, and its refund could not be queued. Contact staff with the time if it is missing.");
	}
}

/** titan-api closes the player's session next: the last moment a refund can be queued. */
public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	Results_OnLeaving(client, mapChange);
}

/** The player leaves, or the map ends with them on it: every use that can no longer happen is given back. */
void Results_OnLeaving(int client, bool mapChange)
{
	Results_RefundWaiting(client);
	Reanimate_OnLeaving(client, mapChange);
	Designer_ResetClient(client);
	if (mapChange)
	{
		Megaphone_OnMapChange(client);
	}
}

/**
 * Consumes that still wait for the website: their refund is queued behind them. The
 * answer may come when nobody is here any more, or on the next map.
 */
static void Results_RefundWaiting(int client)
{
	if (!g_bApi || !Cons_IsHuman(client))
	{
		return;
	}
	int userid = GetClientUserId(client);
	StringMapSnapshot keys = g_Pending.Snapshot();
	char eventId[80];
	ConsumePending pending;
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, eventId, sizeof(eventId));
		if (g_Pending.GetArray(eventId, pending, sizeof(pending)) && pending.userid == userid && pending.state == CONSUME_WAIT
			&& !Results_IsServerSide(pending.func) && TitanSpell_Index(pending.func) == -1) // the website gives those, and keeps a spell
		{
			pending.state = CONSUME_REFUNDING; // its answer runs no effect any more
			g_Pending.SetArray(eventId, pending, sizeof(pending));
			Results_Undelivered(client, eventId, pending.func);
		}
	}
	delete keys;
}

void Results_OnRefund(const char[] steamId64, TitanEventStatus status, const char[] code)
{
	if (status == TitanEvent_Retry)
	{
		return; // still queued: the final result follows
	}
	int client = g_bApi ? TitanAPI_FindClientBySteamId64(steamId64) : 0;
	if (client == 0 || status == TitanEvent_Duplicate || StrEqual(code, "ALREADY_REFUNDED"))
	{
		return;
	}
	if (status == TitanEvent_Applied)
	{
		Titan_PrintPlain(client, "Your unused consumable was returned to your inventory.");
		Slots_Load(client);
		return;
	}
	// CONSUME_NOT_FOUND: the consume itself was refused, so nothing was taken (its refusal was shown).
	// NOT_REFUNDABLE: it failed on its own chance (FailChance_Fizzled told them).
	bool rule = StrEqual(code, "CONSUME_NOT_FOUND") || StrEqual(code, "NOT_REFUNDABLE");
	char what[96];
	Format(what, sizeof(what), "refuse kind=%s reason=refund_refused:%s", rule ? "rule" : "fault", code[0] != '\0' ? code : "-");
	Cons_Log(client, "", what);
	LogMessage("store.consume.undelivered refused for %N: %s", client, code);
	if (!rule)
	{
		Titan_PrintPlain(client, "\x07FF4040Your unused item could not be returned automatically (%s). Contact staff with the time and we will return it.", code[0] != '\0' ? code : "no reason given");
	}
}
