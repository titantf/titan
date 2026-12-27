// TitanAPI natives that queue events in the outbox and ask for a flush
// (registered in natives.sp, Natives_Register).

public any Native_Emit(Handle plugin, int numParams)
{
	char type[TYPE_LEN], unused[4];
	GetNativeString(2, type, sizeof(type));
	return Outbox_Emit(GetNativeCell(1), type, view_as<JSONObject>(GetNativeCell(3)),
		view_as<TitanEmitFlags>(GetNativeCell(4)), unused, 0);
}

public any Native_EmitEx(Handle plugin, int numParams)
{
	char type[TYPE_LEN], eventId[EVENT_ID_LEN];
	GetNativeString(2, type, sizeof(type));
	bool ok = Outbox_Emit(GetNativeCell(1), type, view_as<JSONObject>(GetNativeCell(3)),
		view_as<TitanEmitFlags>(GetNativeCell(4)), eventId, sizeof(eventId));
	SetNativeString(5, eventId, GetNativeCell(6));
	return ok;
}

public any Native_EmitWithCallback(Handle plugin, int numParams)
{
	char type[TYPE_LEN], unused[4];
	GetNativeString(2, type, sizeof(type));
	return Outbox_Emit(GetNativeCell(1), type, view_as<JSONObject>(GetNativeCell(3)),
		view_as<TitanEmitFlags>(GetNativeCell(4)), unused, 0, plugin, GetNativeFunction(5), GetNativeCell(6));
}

/** The row is in the outbox before its chain waits: a crash in between sends it early, never not at all. */
public any Native_EmitHeld(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char type[TYPE_LEN], eventId[EVENT_ID_LEN];
	GetNativeString(2, type, sizeof(type));
	bool ok = Outbox_Emit(client, type, view_as<JSONObject>(GetNativeCell(3)),
		view_as<TitanEmitFlags>(GetNativeCell(4)) | TitanEmit_NoDeadline, eventId, sizeof(eventId),
		plugin, GetNativeFunction(8), GetNativeCell(9));
	if (ok)
	{
		char chain[CHAIN_LEN];
		Outbox_ChainKey(client == 0 ? "" : g_sSteamId[client], type, chain, sizeof(chain));
		Sync_DeferChain(chain, GetNativeCell(5));
	}
	SetNativeString(6, eventId, GetNativeCell(7));
	return ok;
}

public any Native_ReleaseHeld(Handle plugin, int numParams)
{
	char eventId[EVENT_ID_LEN];
	GetNativeString(1, eventId, sizeof(eventId));
	return Outbox_Release(SeqFromEventId(eventId), view_as<JSONObject>(GetNativeCell(2)));
}

public any Native_FlushNow(Handle plugin, int numParams)
{
	Counters_FlushAll(false);
	Sync_TryFlush(true);
	return 0;
}

/** The next tick sends what is ready (no counter flush, no immediate deadline). */
public any Native_RequestFlush(Handle plugin, int numParams)
{
	g_bFlushRequested = true;
	return 0;
}

public any Native_SetWaitText(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (Players_HasSession(client))
	{
		char text[WAIT_LABEL_LEN];
		GetNativeString(2, text, sizeof(text));
		Wait_SetText(client, text, view_as<float>(GetNativeCell(3)));
	}
	return 0;
}

public any Native_QueueEvent(Handle plugin, int numParams)
{
	char type[TYPE_LEN], steamid[STEAMID_LEN], unused[4];
	GetNativeString(1, type, sizeof(type));
	GetNativeString(2, steamid, sizeof(steamid));
	JSONObject payload = view_as<JSONObject>(GetNativeCell(3));
	if (steamid[0] == '\0')
	{
		return Outbox_Emit(0, type, payload, TitanEmit_ServerScoped, unused, 0);
	}
	int client = Players_FindBySteamId(steamid);
	if (client == 0)
	{
		return false;
	}
	return Outbox_Emit(client, type, payload, TitanEmit_Default, unused, 0);
}

public any Native_GetOutboxStats(Handle plugin, int numParams)
{
	int depth, oldestAgeS, dropped24h;
	Outbox_Stats(depth, oldestAgeS, dropped24h);
	SetNativeCellRef(1, depth);
	SetNativeCellRef(2, oldestAgeS);
	SetNativeCellRef(3, dropped24h);
	return g_State;
}
