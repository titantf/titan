// titan-consumables: the emit of a gated consumable use (#41). The unit is
// queued in the durable outbox as `store.consume` and counted as spent, and a
// client-side effect runs in the same frame; server-side items wait for the
// result (results.sp).

/**
 * Queue `store.consume` (durable outbox; the event id is the idempotency key)
 * and run the effect now. Server-side items wait for their result.
 *
 * Client-side items are queued without a deadline and without FailIfOffline:
 * the effect already ran from the cache, so the spend must land even when the
 * API link drops for a while (#39 cause 1). Only server-side items, where the
 * player waits for the backend's roll, still need the API online.
 */
void Slots_Emit(int client, int slot, int targetUserId, const char[] choice = "")
{
	float startedAt = GetEngineTime();
	int index = slot - 1;
	if (!g_bApi)
	{
		Cons_Refuse(client, g_sSlotFunction[client][index], true, "api_missing", "Items cannot be used on this server right now (its service plugin is not running). The item was not consumed.");
		LogError("titan-api is not loaded; consumables are disabled.");
		return;
	}
	int failChance = FailChance_Agreed(client, g_sSlotRef[client][index]); // #310
	bool serverSide = failChance > 0 || Results_WaitsForResult(g_sSlotFunction[client][index]); // the Cash Pack waits too
	if (serverSide && !TitanAPI_IsOnline())
	{
		Cons_Refuse(client, g_sSlotFunction[client][index], true, "offline", "This item is opened by the titan.tf service, which this server cannot reach right now. The item was not consumed; try again in a minute.");
		return;
	}
	if (serverSide && g_flWaitUntil[client] > startedAt)
	{
		Cons_Refuse(client, g_sSlotFunction[client][index], false, "busy", "Your last item is still being opened. Try again in a moment.");
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("itemRef", g_sSlotRef[client][index]);
	payload.SetInt("slot", Slots_WireSlot(slot));
	if (failChance > 0)
	{
		payload.SetInt("failChance", failChance); // the server decides, never with more than this
	}
	if (StrEqual(choice, SPELLS_REPLACE))
	{
		payload.SetBool("replace", true); // #1681: the player agreed to end the spell that is on
	}
	char eventId[80];
	TitanEmitFlags flags = serverSide ? TITAN_EV_STORE_CONSUME_FLAGS : TitanEmit_NoDeadline;
	bool queued = TitanAPI_EmitEx(client, TITAN_EV_STORE_CONSUME, payload, flags, eventId, sizeof(eventId));
	delete payload;
	if (!queued)
	{
		Cons_Refuse(client, g_sSlotFunction[client][index], true, "queue_failed", "The item could not be queued (the server's event queue is full or offline). The item was not consumed; try again in a minute.");
		return;
	}
	if (!serverSide)
	{
		// Send within about a second instead of the 5 s debounce, keeping the normal lifetime.
		TitanAPI_RequestFlush();
	}
	if (serverSide)
	{
		Cons_Log(client, g_sSlotFunction[client][index], "use path=wait");
	}
	else if (TitanAPI_IsOnline())
	{
		Cons_Log(client, g_sSlotFunction[client][index], "use path=cache");
	}
	else
	{
		Cons_Log(client, g_sSlotFunction[client][index], "use path=cache offline=1");
	}
	ConsumePending pending;
	pending.userid = GetClientUserId(client);
	pending.slot = slot;
	pending.target = targetUserId;
	TitanAPI_GetSessionId(client, pending.session, sizeof(pending.session));
	strcopy(pending.itemRef, sizeof(pending.itemRef), g_sSlotRef[client][index]);
	strcopy(pending.func, sizeof(pending.func), g_sSlotFunction[client][index]);
	strcopy(pending.name, sizeof(pending.name), g_sSlotName[client][index]);
	strcopy(pending.quality, sizeof(pending.quality), g_sSlotQuality[client][index]);
	strcopy(pending.choice, sizeof(pending.choice), choice);
	pending.queuedAt = startedAt;
	pending.state = CONSUME_WAIT;
	Slots_AddSpent(client, pending.itemRef, 1);
	if (serverSide)
	{
		g_flWaitUntil[client] = startedAt + CONSUME_WAIT_LOCK;
		Results_KeepWaiting(client, eventId, pending.func);
	}
	else
	{
		pending.state = Results_ApplyNow(client, pending, eventId) ? CONSUME_APPLIED : CONSUME_REFUNDING;
		TitanPerf_Log("c", "cache", startedAt);
	}
	g_Pending.SetArray(eventId, pending, sizeof(pending));
}
