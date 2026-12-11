// titan-chat: include/titan/chat.inc — capture a client's next chat line
// (used by titan-plus for the Titan+ tag entry, legacy "The Designer").

static PrivateForward g_CaptureFwd[MAXPLAYERS + 1];
static any g_CaptureData[MAXPLAYERS + 1];
static Handle g_CaptureTimer[MAXPLAYERS + 1];

void Capture_RegisterNatives()
{
	CreateNative("TitanChat_CaptureInput", Native_CaptureInput);
	CreateNative("TitanChat_CancelCapture", Native_CancelCapture);
}

bool Capture_IsActive(int client)
{
	return g_CaptureFwd[client] != null;
}

static void Capture_Clear(int client)
{
	delete g_CaptureFwd[client];
	g_CaptureData[client] = 0;
	if (g_CaptureTimer[client] != null)
	{
		KillTimer(g_CaptureTimer[client]);
		g_CaptureTimer[client] = null;
	}
}

/** Deliver `text` ("" on timeout/disconnect) to the capturing plugin, exactly once. */
void Capture_Deliver(int client, const char[] text)
{
	PrivateForward fwd = g_CaptureFwd[client];
	any data = g_CaptureData[client];
	g_CaptureFwd[client] = null;
	g_CaptureData[client] = 0;
	if (g_CaptureTimer[client] != null)
	{
		KillTimer(g_CaptureTimer[client]);
		g_CaptureTimer[client] = null;
	}
	if (fwd == null)
	{
		return;
	}
	Call_StartForward(fwd);
	Call_PushCell(client);
	Call_PushString(text);
	Call_PushCell(data);
	Call_Finish();
	delete fwd;
}

void Capture_OnDisconnect(int client)
{
	if (Capture_IsActive(client))
	{
		Capture_Deliver(client, "");
	}
	Capture_Clear(client);
}

public Action Timer_CaptureTimeout(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	g_CaptureTimer[client] = null;
	if (Capture_IsActive(client))
	{
		Capture_Deliver(client, "");
	}
	return Plugin_Stop;
}

public any Native_CaptureInput(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (!Chat_IsHuman(client))
	{
		return ThrowNativeError(SP_ERROR_PARAM, "Invalid client %d", client);
	}
	if (Capture_IsActive(client))
	{
		return false;
	}
	PrivateForward fwd = new PrivateForward(ET_Ignore, Param_Cell, Param_String, Param_Cell);
	fwd.AddFunction(plugin, GetNativeFunction(2));
	g_CaptureFwd[client] = fwd;
	g_CaptureData[client] = GetNativeCell(3);
	float timeout = view_as<float>(GetNativeCell(4));
	if (timeout > 0.0)
	{
		g_CaptureTimer[client] = CreateTimer(timeout, Timer_CaptureTimeout, GetClientUserId(client));
	}
	return true;
}

public any Native_CancelCapture(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client > 0 && client <= MaxClients)
	{
		Capture_Clear(client);
	}
	return 0;
}
