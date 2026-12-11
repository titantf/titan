// titan-consumables: the consumable game-event hooks of the legacy
// titan/item/function/event.sp (teamplay_round_start, player_spawn,
// player_death) plus the Saxxy re-gold on spawn from titan/event.sp.

void Events_Init()
{
	HookEvent("teamplay_round_start", Event_RoundStart, EventHookMode_PostNoCopy);
	HookEvent("player_spawn", Event_PlayerSpawn);
	HookEvent("player_death", Event_PlayerDeath);
}

public void Event_RoundStart(Event event, const char[] name, bool dontBroadcast)
{
	Reanimate_OnRoundStart();
}

public void Event_PlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Cons_IsHuman(client))
	{
		Player_OnSpawn(client);
	}
}

public void Event_PlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Cons_IsHuman(client))
	{
		Player_OnDeath(client);
	}
}
