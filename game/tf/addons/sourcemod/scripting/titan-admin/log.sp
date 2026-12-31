// titan-admin: staff action log (legacy titan/event.sp OnLogAction →
// `INSERT INTO serverlogs`). Every LogAction by an in-game player becomes
// `admin.log {kind: action}` (official servers); the website stores it as an
// admin ServerLog (status optional) with this server's name as hostname. IP
// addresses are taken out first (ipbans.sp). When the line is one of the
// stock basecomm / basecommands lines (`"<admin>" muted "<target>"`, gagged,
// silenced and their un- forms, kicked) or sm_warn's (warn.sp), `action`
// says which (contract ADMIN_LOG_ACTIONS, admin XP #1164).

static const char g_sLogVerbs[][] = {
	"muted", "unmuted", "gagged", "ungagged", "silenced", "unsilenced", "kicked", "warned"
};
static const char g_sLogActions[][] = {
	"mute", "unmute", "gag", "ungag", "silence", "unsilence", "kick", "warn"
};

/** Index into g_sLogActions of a `"<client>" <verb> "<target>"` line, or -1. */
static int Log_ActionOf(int client, int target, const char[] message)
{
	char expected[256];
	for (int i = 0; i < sizeof(g_sLogVerbs); i++)
	{
		FormatEx(expected, sizeof(expected), "\"%L\" %s \"%L\"", client, g_sLogVerbs[i], target);
		if (StrContains(message, expected) == 0)
		{
			return i;
		}
	}
	return -1;
}

public Action OnLogAction(Handle source, Identity ident, int client, int target, const char[] message)
{
	if (!Admin_IsHuman(client) || message[0] == '\0')
	{
		return Plugin_Continue;
	}
	// Before the check of the website: how long a mute lasts is told and kept on every server.
	Comms_OnStaffAction(client, target);
	if (!Admin_CanEmit())
	{
		return Plugin_Continue;
	}
	char name[MAX_NAME_LENGTH], targetSteamId[32], text[1024];
	strcopy(text, sizeof(text), message);
	IpBans_Redact(text, sizeof(text));
	GetClientName(client, name, sizeof(name));
	JSONObject payload = new JSONObject();
	payload.SetString("kind", "action");
	payload.SetString("message", text);
	payload.SetString("name", name);
	if (Admin_IsHuman(target) && target != client && TitanAPI_GetSteamId64(target, targetSteamId, sizeof(targetSteamId)))
	{
		payload.SetString("targetSteamId", targetSteamId);
		int action = Log_ActionOf(client, target, message);
		if (action != -1)
		{
			payload.SetString("action", g_sLogActions[action]);
		}
	}
	TitanAPI_Emit(client, TITAN_EV_ADMIN_LOG, payload, TITAN_EV_ADMIN_LOG_FLAGS);
	delete payload;
	return Plugin_Continue;
}
