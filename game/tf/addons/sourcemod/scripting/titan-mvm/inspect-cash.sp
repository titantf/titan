// titan-mvm: the real cash of the player you inspect (titantf/titan#1327).
//
// A tap on the inspect key opens TF2's upgrade panel for the teammate you look at, or for yourself. Its
// cash line is always 0: TF2 sends a player's cash to that player only, and the panel does not even ask.
// The panel is drawn by the player's own game, so a server cannot correct it. The real cash goes in the
// chat at the same tap instead.
//
// TF2 opens the panel when the key was down for 0.2 seconds at most; held longer it shows your weapon.
// The key also closes the panel, so the same player is not told again right after.
//
// Log line (grep "cash:"):
//   cash: <player> inspected <player>, cash=<n>

#define INSPECT_TAP 0.3     // seconds: TF2's 0.2, and some for the network
#define INSPECT_AGAIN 10.0  // seconds before the same player's cash is told again

static float s_fInspectDown[MAXPLAYERS + 1];
static float s_fInspectTold[MAXPLAYERS + 1];
static int s_iInspectTold[MAXPLAYERS + 1];   // user id

void InspectCash_OnDisconnect(int client)
{
	s_fInspectDown[client] = 0.0;
	s_fInspectTold[client] = 0.0;
	s_iInspectTold[client] = 0;
}

/** From OnClientCommandKeyValues: TF2 sends the inspect key as "+inspect_server" and "-inspect_server". */
void InspectCash_OnCommand(int client, const char[] section)
{
	if (StrEqual(section, "+inspect_server", false))
	{
		s_fInspectDown[client] = GetGameTime();
		return;
	}
	if (!StrEqual(section, "-inspect_server", false) || s_fInspectDown[client] <= 0.0)
	{
		return;
	}
	float held = GetGameTime() - s_fInspectDown[client];
	s_fInspectDown[client] = 0.0;
	// Game time starts over at a map change.
	if (held >= 0.0 && held <= INSPECT_TAP)
	{
		InspectCash_Tell(client);
	}
}

static void InspectCash_Tell(int client)
{
	if (!Mvm_Playing() || !IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return;
	}
	int target = GetClientAimTarget(client, true);
	if (target < 1 || target > MaxClients)
	{
		target = client;
	}
	else if (!IsClientInGame(target) || GetClientTeam(target) != GetClientTeam(client))
	{
		return;
	}
	float now = GetGameTime(), since = now - s_fInspectTold[client];
	int userid = GetClientUserId(target);
	if (s_iInspectTold[client] == userid && since >= 0.0 && since < INSPECT_AGAIN)
	{
		return;
	}
	s_iInspectTold[client] = userid;
	s_fInspectTold[client] = now;
	int cash = GetEntProp(target, Prop_Send, "m_nCurrency");
	char amount[16];
	Titan_FormatNumber(cash, amount, sizeof(amount));
	if (target == client)
	{
		Titan_PrintToChat(client, "You have $%s.", amount);
	}
	else
	{
		char name[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(target, name, sizeof(name));
		Titan_PrintToChat(client, "%s has $%s.", name, amount);
	}
	LogMessage("cash: %L inspected %L, cash=%d", client, target, cash);
}
