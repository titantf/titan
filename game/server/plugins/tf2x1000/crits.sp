// tf2x1000: the crits that the Frontier Justice, the Diamondback and the Manmelter earn (titantf/titan#3433). TF2 counts
// them in m_iRevengeCrits and cuts that to 35 at each shot. TF2 gets up to LIMITS_CRITS_SHOWN of them; the rest waits
// here and fills the count up again after each shot.

static int critBank[MAXPLAYERS + 1];  // earned, not in TF2's count yet
static int critsSeen[MAXPLAYERS + 1]; // TF2's count when we last looked: the Manmelter adds to it by itself

/** Starts over with what TF2 counts now. */
void Crits_Reset(int client)
{
	critBank[client] = 0;
	critsSeen[client] = IsClientInGame(client) ? GetEntProp(client, Prop_Send, "m_iRevengeCrits") : 0;
}

/** Adds crits to what the player has. A negative amount takes some away. */
void Crits_Give(int client, int amount)
{
	Crits_Set(client, GetEntProp(client, Prop_Send, "m_iRevengeCrits"), amount);
}

static void Crits_Set(int client, int crits, int amount)
{
	if (crits == 0)
	{
		critBank[client] = 0; // the count is full while the bank has any: TF2 took them (a respawn, another weapon)
	}
	int total = crits + critBank[client] + amount;
	int shown = Limits_CritsShown(total);
	critBank[client] = total > shown ? total - shown : 0;
	critsSeen[client] = shown;
	if (shown != crits)
	{
		SetEntProp(client, Prop_Send, "m_iRevengeCrits", shown);
	}
}

/** Each command of a living player: fills TF2's count up, and gives the Manmelter `each` crits instead of TF2's one. */
void Crits_Think(int client, bool manmelter, int each)
{
	if (!manmelter && critBank[client] == 0)
	{
		return;
	}
	int crits = GetEntProp(client, Prop_Send, "m_iRevengeCrits");
	int gained = manmelter ? crits - critsSeen[client] : 0;
	Crits_Set(client, crits, gained > 0 ? gained * (each - 1) : 0);
}
