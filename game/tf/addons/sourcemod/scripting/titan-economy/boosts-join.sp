// The boost hint of a join (#3423): it waits until the player has a class and
// the welcome page of the first seconds is gone.

/** Seconds after the first spawn with a class until the hint of a join shows. */
#define BOOSTS_JOIN_HINT_DELAY 12.0

static bool s_bJoinHint[MAXPLAYERS + 1]; // joined, and has no class yet
static bool s_bJoinShown[MAXPLAYERS + 1]; // the lines of this join were shown

void Boosts_JoinReset(int client)
{
	s_bJoinShown[client] = false;
}

/** The player is in the game and can read it (#3423): with a class, and not in the first seconds, which have the welcome page. */
static void Boosts_HintSoon(int client)
{
	s_bJoinHint[client] = true;
	if (TF2_GetClientTeam(client) > TFTeam_Spectator && TF2_GetPlayerClass(client) != TFClass_Unknown)
	{
		s_bJoinHint[client] = false;
		CreateTimer(BOOSTS_JOIN_HINT_DELAY, Timer_BoostsJoinHint, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public void Event_BoostsSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client != 0 && s_bJoinHint[client] && Economy_IsHuman(client))
	{
		Boosts_HintSoon(client);
	}
}

public Action Timer_BoostsJoinHint(Handle timer, int userId)
{
	int client = GetClientOfUserId(userId);
	if (client != 0 && Economy_IsHuman(client))
	{
		Boosts_ShowHint(client);
	}
	return Plugin_Stop;
}

/** Player data loaded. On a slow website that comes twice, the saved copy first (#3888). */
void Boosts_ShowOnJoin(int client)
{
	if (s_bJoinShown[client])
	{
		return;
	}
	s_bJoinShown[client] = true;
	if (Economy_IsHuman(client))
	{
		Boosts_HintSoon(client);
	}
	if (Boosts_Applies(client, BOOST_MVM))
	{
		Titan_PrintToChat(client, "MvM XP boost: +100％ XP, rising to +300％ when all %d defender slots are taken by players. Invite your friends!", Boosts_MvMFillSlots());
	}
	if (g_bRaidActive)
	{
		Titan_PrintToChat(client, "This server is running the daily raid gamemode (%s). 2x XP and 2x gems boosts are active.", g_sRaidGamemode);
	}
}
