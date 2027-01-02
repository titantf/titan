// Drop ticks (legacy Timer_DropQuests every 300 s and at round end, plus
// Client_SyncQuests). The drop itself is server-side: the `quest:drop`
// counter only asks the server to run its (idempotent) drop check, and the
// flush pushes unsent quest progress. It runs quietly: players no longer see
// a "Syncing Contracts.." hint every 5 minutes (#1250).
//
// Time limits (#349): a contract whose time ran out leaves its slot here within
// seconds, and the same drop check frees the slot on the server.

#define QUESTS_TICK_SECONDS 300.0
#define QUESTS_EXPIRE_SECONDS 5.0

void Timer_Init()
{
	CreateTimer(QUESTS_TICK_SECONDS, Timer_DropTick, _, TIMER_REPEAT);
	CreateTimer(QUESTS_EXPIRE_SECONDS, Timer_ExpireTick, _, TIMER_REPEAT);
	HookEvent("teamplay_round_win", Timer_RoundEnd);
	HookEvent("mvm_wave_complete", Timer_RoundEnd);
}

static void Timer_AddDropCheck(int client)
{
	char key[32];
	Format(key, sizeof(key), "%s:drop", TITAN_COUNTER_QUEST);
	TitanAPI_AddCounter(client, key, 1);
}

static void Timer_RequestDropCheck()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!g_bLoaded[client] || !QL_IsHuman(client))
		{
			continue;
		}
		Timer_AddDropCheck(client);
	}
	TitanAPI_FlushCounters();
}

public Action Timer_DropTick(Handle timer)
{
	Timer_RequestDropCheck();
	return Plugin_Continue;
}

/** Clear the player's contracts whose time ran out; false when there are none. */
static bool Timer_ExpireQuests(int client)
{
	bool any = false;
	for (int slot = 0; slot < QUESTS_MAX; slot++)
	{
		int index = Quest_Index(client, slot);
		if (!Quest_Expired(index))
		{
			continue;
		}
		Titan_PrintPlain(client, "Your daily contract '%s' ran out of time.", g_Quest[index].description);
		Cache_ClearSlot(client, slot);
		g_iQuestCount[client]--;
		any = true;
	}
	return any;
}

public Action Timer_ExpireTick(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!g_bLoaded[client] || !QL_IsHuman(client) || !Timer_ExpireQuests(client))
		{
			continue;
		}
		Panel_Forget(client);
		Panel_Refresh(client);
		Timer_AddDropCheck(client);
		TitanAPI_FlushCounters(client, true);
	}
	return Plugin_Continue;
}

public void Timer_RoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	Timer_RequestDropCheck();
}
