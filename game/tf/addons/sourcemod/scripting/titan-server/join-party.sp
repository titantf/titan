// titan-server: members of one titan.tf party join the same team (titantf/titan#4954).
// The website names the members of a player's party who are on this server (snapshot section `party`,
// official servers only). titan-api has it in memory before most players are in the game. Not there yet,
// an older website, or the website is away: null here, and the player joins the smaller team as ever.
// Read once, when the player's team is picked: nobody who plays is moved, and it is told to nobody.
// The rule itself is Join_PartyTeam (join-pure.sp).

static bool Join_ListHas(JSONArray list, const char[] steamId)
{
	char id[32];
	for (int i = 0; list != null && i < list.Length; i++)
	{
		if (list.GetString(i, id, sizeof(id)) && StrEqual(id, steamId))
		{
			return true;
		}
	}
	return false;
}

/** The members of the client's party on this server, or null. The caller deletes it. */
static JSONArray Join_GetPartyHere(int client)
{
	return view_as<JSONArray>(TitanAPI_GetJSON(client, "party.here"));
}

/** This player's own list names `steamId`. */
static bool Join_IsInPartyOf(int client, const char[] steamId)
{
	JSONArray here = Join_GetPartyHere(client);
	bool found = Join_ListHas(here, steamId);
	delete here;
	return found;
}

/** The team of the client's party, TFTeam_Unassigned for none. `red` and `blue`: the other players there, without bots. */
TFTeam Join_FindPartyTeam(int client, int red, int blue)
{
	char steamId[32], otherId[32];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return TFTeam_Unassigned;
	}
	int partyRed = 0, partyBlue = 0;
	JSONArray here = Join_GetPartyHere(client);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i == client || !Server_IsHuman(i))
		{
			continue;
		}
		TFTeam team = TF2_GetClientTeam(i);
		if ((team != TFTeam_Red && team != TFTeam_Blue) || !TitanAPI_GetSteamId64(i, otherId, sizeof(otherId)))
		{
			continue;
		}
		// Of two who join together, only the later one has the other in the list.
		if (!Join_ListHas(here, otherId) && !Join_IsInPartyOf(i, steamId))
		{
			continue;
		}
		if (team == TFTeam_Red)
		{
			partyRed++;
		}
		else
		{
			partyBlue++;
		}
	}
	delete here;
	return view_as<TFTeam>(Join_PartyTeam(partyRed, partyBlue, red, blue,
		GetTeamClientCount(JOIN_TEAM_RED), GetTeamClientCount(JOIN_TEAM_BLUE),
		FindConVar("mp_teams_unbalance_limit").IntValue));
}
