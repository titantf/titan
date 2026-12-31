// titan-consumables: refunds of consumes whose effect could not be delivered
// (`store.consume.undelivered`, emitted by Results_Undelivered) and their
// results (Results_OnRefund), and the call-out of the API-only consumables.
// Split from results.sp for its length.

/** A use that started but whose effect is still to come: given back when the map ends first. */
enum struct HeldUse
{
	int client; // the index: userids find nobody any more when the map ends
	float at;   // GetGameTime() of the use
	char eventId[80];
	char fn[48];
}

static ArrayList s_hHeld;
static Handle s_hHeldTimer;

/** Before any player is looked at: the uses that the last run did not finish. */
void Results_Init()
{
	char path[PLATFORM_MAX_PATH];
	ConVar port = FindConVar("hostport"); // servers of one install share the data folder
	BuildPath(Path_SM, path, sizeof(path), "data/titan-consumables-open-%d.txt", port != null ? port.IntValue : 0);
	Keep_Load(path);
}

/** The player is back after a restart of the server or of this plugin: what they used and never got is given back. */
void Results_RefundLeft(int client)
{
	char steamId[24];
	if (!g_bApi || !Cons_IsHuman(client) || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return;
	}
	KeptUse use;
	while (Keep_NextLeft(steamId, use))
	{
		if (!Results_EmitUndelivered(client, use.eventId, "notDelivered"))
		{
			return; // stays in the file for the next time they load
		}
		Keep_Drop(use.eventId);
		ConsumePending pending;
		pending.state = CONSUME_REFUNDING; // when its answer still comes, it runs no effect
		pending.queuedAt = GetEngineTime();
		strcopy(pending.func, sizeof(pending.func), use.fn);
		g_Pending.SetArray(use.eventId, pending, sizeof(pending));
		Cons_Log(client, use.fn, "undelivered refund=queued restart=1");
	}
}

/** A use that waits for the website's answer before its effect runs. What the website gives itself, and a spell, is never lost. */
void Results_KeepWaiting(int client, const char[] eventId, const char[] fn)
{
	if (!Results_IsServerSide(fn) && TitanSpell_Index(fn) == -1)
	{
		Results_Keep(client, eventId, fn);
	}
}

/** The use `eventId` is paid and its effect is still to come. Whoever starts it calls Keep_Drop when it came. */
void Results_Keep(int client, const char[] eventId, const char[] fn)
{
	char steamId[24];
	if (g_bApi && TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Keep_Add(eventId, steamId, fn);
	}
}

/** While uses are held: those that happened leave the file, or a restart later on the map would give them back. */
public Action Timer_HeldHappened(Handle timer)
{
	bool open = false;
	HeldUse held;
	for (int i = 0; i < s_hHeld.Length; i++)
	{
		s_hHeld.GetArray(i, held, sizeof(held));
		if (Results_IsStillToCome(held.client, held.fn, GetGameTime() - held.at))
		{
			open = true;
		}
		else
		{
			Keep_Drop(held.eventId);
		}
	}
	if (open)
	{
		return Plugin_Continue;
	}
	s_hHeldTimer = null;
	return Plugin_Stop;
}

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

static bool Results_EmitUndelivered(int client, const char[] consumeEventId, const char[] reason)
{
	JSONObject payload = new JSONObject();
	payload.SetString("consumeEventId", consumeEventId);
	payload.SetString("reason", reason);
	bool queued = TitanAPI_Emit(client, TITAN_EV_STORE_CONSUME_UNDELIVERED, payload, TITAN_EV_STORE_CONSUME_UNDELIVERED_FLAGS);
	delete payload;
	return queued;
}

/** Ask the server to refund a consume whose effect could not be delivered (also the Chat Megaphone's wait). */
void Results_Undelivered(int client, const char[] consumeEventId, const char[] fn = "")
{
	bool alive = IsPlayerAlive(client);
	bool queued = Results_EmitUndelivered(client, consumeEventId, alive ? "notDelivered" : "dead");
	Keep_Drop(consumeEventId);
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
	Results_RefundHeld(client, mapChange);
	Reanimate_OnLeaving(client, mapChange);
	Bridge_OnLeaving(client, mapChange);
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

/** The effect of `eventId` started. Remembered when it comes later: after a few seconds or at the round end. */
void Results_Hold(int client, const char[] eventId, const char[] fn)
{
	if (!Results_IsStillToCome(client, fn, 0.0))
	{
		return;
	}
	if (s_hHeld == null)
	{
		s_hHeld = new ArrayList(sizeof(HeldUse));
	}
	HeldUse held;
	for (int i = s_hHeld.Length - 1; i >= 0; i--)
	{
		s_hHeld.GetArray(i, held, sizeof(held));
		if (held.client == client && StrEqual(held.fn, fn))
		{
			s_hHeld.Erase(i); // the last one happened
			Keep_Drop(held.eventId);
		}
	}
	held.client = client;
	held.at = GetGameTime();
	strcopy(held.eventId, sizeof(held.eventId), eventId);
	strcopy(held.fn, sizeof(held.fn), fn);
	s_hHeld.PushArray(held, sizeof(held));
	Results_Keep(client, eventId, fn);
	if (s_hHeldTimer == null)
	{
		s_hHeldTimer = CreateTimer(2.0, Timer_HeldHappened, _, TIMER_REPEAT);
	}
}

/** The effect of `fn`, used `age` seconds ago by `client`, has not come yet. */
static bool Results_IsStillToCome(int client, const char[] fn, float age)
{
	if (StrEqual(fn, "Item_Nuke") || StrEqual(fn, ARMAGEDDON_FUNCTION) || StrEqual(fn, "Item_DudNuke"))
	{
		return age < NUKE_DELAY;
	}
	if (StrEqual(fn, "Item_ThanosSnap"))
	{
		return age < SNAP_DELAY;
	}
	if (StrEqual(fn, "Item_MonoculusEgg"))
	{
		return age < MONOCULUS_DELAY;
	}
	if (StrEqual(fn, "Item_SpaceWarp"))
	{
		return Player_IsTeleporting(client);
	}
	if (StrEqual(fn, "Item_HorsemannEgg"))
	{
		return Horsemann_IsUnsettled(client);
	}
	if (StrEqual(fn, "Item_EncoreTicket"))
	{
		return Takeover_HoldsAtMapEnd(TAKEOVER_ENCORE, client);
	}
	if (StrEqual(fn, ROUNDFIRE_FUNCTION))
	{
		return RoundFire_IsArmed(client);
	}
	if (StrEqual(fn, ROYALDELIVERY_FUNCTION))
	{
		return RoyalDelivery_IsComing(client);
	}
	if (StrEqual(fn, SPINWHEEL_FUNCTION))
	{
		return SpinWheel_IsUnsettled(client);
	}
	if (StrEqual(fn, SAXTON_FUNCTION))
	{
		return Saxton_IsUnsettled(client);
	}
	return StrEqual(fn, BOTSPAWNER_FUNCTION) && BotSpawner_IsUnsettled(client);
}

/** The map ends before the effect came: the item goes back. A player who leaves by themselves gets nothing back. */
static void Results_RefundHeld(int client, bool mapChange)
{
	if (s_hHeld == null)
	{
		return;
	}
	bool refund = mapChange && g_bApi && Cons_IsHuman(client);
	HeldUse held;
	for (int i = s_hHeld.Length - 1; i >= 0; i--)
	{
		s_hHeld.GetArray(i, held, sizeof(held));
		if (held.client != client)
		{
			continue;
		}
		s_hHeld.Erase(i);
		if (!refund || !Results_IsStillToCome(client, held.fn, GetGameTime() - held.at))
		{
			Keep_Drop(held.eventId);
			continue;
		}
		if (StrEqual(held.fn, "Item_EncoreTicket"))
		{
			Takeover_Clear(TAKEOVER_ENCORE); // the tickets it took over stay spent
		}
		LogMessage("%s: %L refunded (the map ended before it happened)", held.fn, client);
		Results_Undelivered(client, held.eventId, held.fn);
	}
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
