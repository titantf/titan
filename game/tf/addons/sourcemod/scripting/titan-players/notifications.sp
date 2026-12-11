// titan-players: unread website notifications reminder (legacy
// titan/notification.sp, row 189). Every 120 s players with the
// `unreadNotifications` setting are reminded of `social.unreadNotifications`
// (kept fresh by the notifications change-stream rev watch; no per-player
// polling).

static Handle g_hNotifyTimer;

void Notifications_Init()
{
}

void Notifications_OnMapStart()
{
	g_hNotifyTimer = CreateTimer(120.0, Timer_CheckNotifications, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_CheckNotifications(Handle timer)
{
	if (timer != g_hNotifyTimer)
	{
		return Plugin_Stop;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Players_IsHuman(client) || !g_Player[client].loaded || Setting_Get(client, "unreadNotifications", 1) == 0)
		{
			continue;
		}
		if (g_Player[client].unread >= 1)
		{
			PrintToChat(client, "\x01%sYou have %d unread notifications. Type !inbox to view.", C_LIGHTYELLOW, g_Player[client].unread);
		}
	}
	return Plugin_Continue;
}
