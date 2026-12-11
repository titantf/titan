// titan-server: stock TF2 broadcast suppression and the custom chat lines that
// replace them (legacy titan/function/block.sp and titan/function/broadcast.sp,
// hooked in Pre mode by core.sp:421-441). Only the client broadcast is turned
// off (Event.BroadcastDisabled): other plugins' hooks still see every event.
// - suppressed: player_connect_client ("joined the game", titan-players prints
//   its own join lines), player_team (non-silent), server_cvar,
//   arena_match_maxstreak and player_disconnect;
// - player_disconnect: "<name> <reason>" unless the reason is a plain
//   "Disconnect…" (kicks, bans, timeouts stay visible);
// - player_buyback: "<name> has bought back to life for N credits!" + sound;
// - player_used_powerup_bottle: "<name> has used their CRITS Power Up Canteen!"
//   + sound;
// - teamplay_teambalanced_player: "<name> was moved to the other team for
//   game balance".
// Dropped on purpose: the grouped `item_found` lines (they parsed items_game.txt
// and the client language files); the stock item_found broadcast stays.
// `titan_custom_broadcasts 0` restores every stock broadcast.

#define SOUND_POWERUP "mvm/mvm_used_powerup.wav"
#define SOUND_BUYBACK "mvm/mvm_bought_in.wav"

ConVar g_cvCustomBroadcasts;

void GameEvents_Init()
{
	g_cvCustomBroadcasts = CreateConVar("titan_custom_broadcasts", "1", "1 = replace stock connect/team/cvar/disconnect/buyback/canteen/autobalance broadcasts (legacy core.sp).", _, true, 0.0, true, 1.0);
	HookEvent("player_connect_client", Event_SuppressBroadcast, EventHookMode_Pre);
	HookEvent("server_cvar", Event_SuppressBroadcast, EventHookMode_Pre);
	HookEvent("arena_match_maxstreak", Event_SuppressBroadcast, EventHookMode_Pre);
	HookEvent("player_team", Event_TeamBroadcast, EventHookMode_Pre);
	HookEvent("player_disconnect", Event_DisconnectBroadcast, EventHookMode_Pre);
	HookEvent("player_buyback", Event_BuybackBroadcast, EventHookMode_Pre);
	HookEvent("player_used_powerup_bottle", Event_CanteenBroadcast, EventHookMode_Pre);
	HookEvent("teamplay_teambalanced_player", Event_AutoBalanceBroadcast, EventHookMode_Pre);
}

void GameEvents_OnMapStart()
{
	PrecacheSound(SOUND_POWERUP, true);
	PrecacheSound(SOUND_BUYBACK, true);
}

static bool GameEvents_Enabled()
{
	return g_cvCustomBroadcasts.BoolValue;
}

/** The event's `player` field is a client index (not a userid) on these MvM events. */
static int GameEvents_PlayerIndex(Event event)
{
	int client = event.GetInt("player");
	return client > 0 && client <= MaxClients && IsClientInGame(client) ? client : 0;
}

public Action Event_SuppressBroadcast(Event event, const char[] name, bool dontBroadcast)
{
	if (GameEvents_Enabled())
	{
		event.BroadcastDisabled = true;
	}
	return Plugin_Continue;
}

public Action Event_TeamBroadcast(Event event, const char[] name, bool dontBroadcast)
{
	if (GameEvents_Enabled() && !event.GetBool("silent"))
	{
		event.BroadcastDisabled = true;
	}
	return Plugin_Continue;
}

public Action Event_DisconnectBroadcast(Event event, const char[] name, bool dontBroadcast)
{
	if (!GameEvents_Enabled())
	{
		return Plugin_Continue;
	}
	event.BroadcastDisabled = true;
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client <= 0 || !IsClientInGame(client) || IsFakeClient(client))
	{
		return Plugin_Continue;
	}
	char reason[128], prefix[MAX_NAME_LENGTH + 2];
	event.GetString("reason", reason, sizeof(reason));
	if (reason[0] == '\0' || StrContains(reason, "Disconnect", false) != -1)
	{
		return Plugin_Continue;
	}
	// The engine prefixes some reasons with the player's name ("<name> timed out").
	Format(prefix, sizeof(prefix), "%N ", client);
	ReplaceString(reason, sizeof(reason), prefix, "");
	PrintToChatAll("\x0799CCFF%N \x07FFFFFF%s", client, reason);
	return Plugin_Continue;
}

public Action Event_BuybackBroadcast(Event event, const char[] name, bool dontBroadcast)
{
	if (!GameEvents_Enabled())
	{
		return Plugin_Continue;
	}
	event.BroadcastDisabled = true;
	int client = GameEvents_PlayerIndex(event);
	if (client != 0)
	{
		PrintToChatAll("\x0799CCFF%N \x07FFFFFFhas bought back to life for \x0799CCFF%d\x07FFFFFF credits!", client, event.GetInt("cost"));
		EmitSoundToAll(SOUND_BUYBACK);
	}
	return Plugin_Continue;
}

public Action Event_CanteenBroadcast(Event event, const char[] name, bool dontBroadcast)
{
	if (!GameEvents_Enabled())
	{
		return Plugin_Continue;
	}
	event.BroadcastDisabled = true;
	int client = GameEvents_PlayerIndex(event);
	if (client == 0)
	{
		return Plugin_Continue;
	}
	char kind[32];
	switch (event.GetInt("type"))
	{
		case 1: strcopy(kind, sizeof(kind), "CRITS");
		case 2: strcopy(kind, sizeof(kind), "ÜBERCHARGE");
		case 3: strcopy(kind, sizeof(kind), "RECALL");
		case 4: strcopy(kind, sizeof(kind), "AMMO REFILL");
		case 5: strcopy(kind, sizeof(kind), "UPGRADE BUILDINGS");
		default: strcopy(kind, sizeof(kind), "POWER UP");
	}
	PrintToChatAll("\x0799CCFF%N \x07FFFFFFhas used their \x0732CD32%s \x07FFFFFFPower Up Canteen!", client, kind);
	EmitSoundToAll(SOUND_POWERUP, _, _, _, _, 0.2, 100);
	return Plugin_Continue;
}

public Action Event_AutoBalanceBroadcast(Event event, const char[] name, bool dontBroadcast)
{
	if (!GameEvents_Enabled())
	{
		return Plugin_Continue;
	}
	event.BroadcastDisabled = true;
	int client = GameEvents_PlayerIndex(event);
	if (client != 0)
	{
		PrintToChatAll("\x0799CCFF%N \x07FFFFFFwas moved to the other team for game balance", client);
	}
	return Plugin_Continue;
}
