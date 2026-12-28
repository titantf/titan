// tf2x1000: damage numbers above 32,767 (titantf/titan#3435). player_hurt and npc_hurt have 16 bits with a sign for the
// damage and the health, so a hit of 226,500 was 29,892 on the screen and some hits had no number. The players get a
// copy of the event with the most it can carry. Plugins on the server still read the real numbers.

static const char HURT_PLAYER[][] =
{
	"userid", "attacker", "health", "damageamount", "custom", "weaponid", "bonuseffect", "showdisguisedcrit", "crit",
	"minicrit", "allseecrit"
};
static const char HURT_NPC[][] = { "entindex", "attacker_player", "health", "damageamount", "weaponid", "crit", "boss" };

void Hurt_Start()
{
	HookEvent("player_hurt", Hurt_OnPlayer, EventHookMode_Pre);
	HookEventEx("npc_hurt", Hurt_OnNpc, EventHookMode_Pre);
}

static bool Hurt_Fits(Event event)
{
	return !cvarEnabled.BoolValue || event.BroadcastDisabled
		|| (event.GetInt("damageamount") <= LIMITS_EVENT_MOST && event.GetInt("health") <= LIMITS_EVENT_MOST);
}

public Action Hurt_OnPlayer(Event event, const char[] name, bool dontBroadcast)
{
	if (Hurt_Fits(event))
	{
		return Plugin_Continue;
	}
	Event copy = CreateEvent("player_hurt", true);
	if (copy != null)
	{
		for (int i = 0; i < sizeof(HURT_PLAYER); i++)
		{
			copy.SetInt(HURT_PLAYER[i], Limits_EventNumber(event.GetInt(HURT_PLAYER[i])));
		}
		Hurt_Send(event, copy);
	}
	return Plugin_Continue;
}

public Action Hurt_OnNpc(Event event, const char[] name, bool dontBroadcast)
{
	if (Hurt_Fits(event))
	{
		return Plugin_Continue;
	}
	Event copy = CreateEvent("npc_hurt", true);
	if (copy != null)
	{
		for (int i = 0; i < sizeof(HURT_NPC); i++)
		{
			copy.SetInt(HURT_NPC[i], Limits_EventNumber(event.GetInt(HURT_NPC[i])));
		}
		Hurt_Send(event, copy);
	}
	return Plugin_Continue;
}

/** The copy goes to the people, the real event stays on the server. */
static void Hurt_Send(Event event, Event copy)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client))
		{
			copy.FireToClient(client);
		}
	}
	copy.Cancel();
	event.BroadcastDisabled = true;
}
