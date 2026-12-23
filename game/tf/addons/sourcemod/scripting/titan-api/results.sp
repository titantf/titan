// titan-api: the outcome of one event: the waiting player, the persistent forward, the per-call callback.

/* ------------------------------- callbacks --------------------------------- */

void Callbacks_Add(const char[] eventId, Handle plugin, Function fn, any data)
{
	PrivateForward fwd = new PrivateForward(ET_Ignore, Param_Cell, Param_String, Param_String, Param_Cell, Param_Cell);
	fwd.AddFunction(plugin, fn);
	DataPack pack = new DataPack();
	pack.WriteCell(fwd);
	pack.WriteCell(data);
	g_Callbacks.SetValue(eventId, pack);
}

/** Fire and forget a per-call callback (dropped when its plugin was unloaded). */
void Callbacks_Fire(const char[] eventId, TitanEventStatus status, const char[] code, JSONObject result)
{
	DataPack pack;
	if (!g_Callbacks.GetValue(eventId, pack))
	{
		return;
	}
	g_Callbacks.Remove(eventId);
	pack.Reset();
	PrivateForward fwd = view_as<PrivateForward>(pack.ReadCell());
	any data = pack.ReadCell();
	delete pack;
	if (fwd.FunctionCount > 0)
	{
		Call_StartForward(fwd);
		Call_PushCell(status);
		Call_PushString(eventId);
		Call_PushString(code);
		Call_PushCell(result);
		Call_PushCell(data);
		Call_Finish();
	}
	delete fwd;
}

/** Persistent forward + per-call callback for one event outcome. */
void Results_Dispatch(const char[] eventId, const char[] type, const char[] steamid,
	TitanEventStatus status, const char[] code, JSONObject result)
{
	if (status != TitanEvent_Retry)
	{
		Wait_End(eventId, type, steamid, status, code, result);
	}
	Call_StartForward(g_fwdEventResult);
	Call_PushString(eventId);
	Call_PushString(type);
	Call_PushString(steamid);
	Call_PushCell(status);
	Call_PushString(code);
	Call_PushCell(result);
	Call_Finish();
	if (status != TitanEvent_Retry)
	{
		if (StrEqual(type, "counters.delta"))
		{
			int client = Players_FindBySteamId(steamid);
			if (client > 0)
			{
				Counters_SettleInFlight(client, SeqFromEventId(eventId));
			}
		}
		Callbacks_Fire(eventId, status, code, result);
	}
}
