// Mission rewards (legacy Client_AddXP + GetRandomItem + PrintItemMessageAll
// in Server_CompleteMission): granted server-side, announced from the
// `missions.rewarded` notice (one per winner).

void Notices_Rewarded(int client, JSONObject data)
{
	if (client <= 0 || !QL_IsHuman(client) || data == null)
	{
		return;
	}
	char name[MAX_NAME_LENGTH + 16];
	char xp[16];
	QL_FormatName(client, name, sizeof(name));
	QL_Number(data.GetInt("xp"), xp, sizeof(xp));
	QL_PrintItemMessageAll("%s completed the team contract and earned %s%s XP", name, QL_COLOR_MYTHIC, xp);

	char item[MISSION_NAME_LEN];
	char quality[32];
	data.GetString("itemName", item, sizeof(item));
	data.GetString("itemQuality", quality, sizeof(quality));
	TitanAPI_SanitizeRemoteText(item, sizeof(item));
	TitanAPI_SanitizeRemoteText(quality, sizeof(quality));
	if (item[0] != '\0')
	{
		QL_PrintItemMessageAll("%s received %s%s%s (%s) from the team contract", name, QL_COLOR_MYTHIC, item, QL_COLOR_WHITE, quality);
	}
}

/** A completion the server refused (spacing, pool, players, goal): tell the server. */
void Notices_OnResult(TitanEventStatus status, const char[] code)
{
	if (status == TitanEvent_Rejected || status == TitanEvent_Expired)
	{
		LogMessage("missions.complete not rewarded: %s", code);
		if (StrEqual(code, "TOO_SOON"))
		{
			Titan_PrintToChatAll("Team contract rewards are limited to one contract every 30 minutes.");
		}
		else if (StrEqual(code, "NOT_ENOUGH_PLAYERS"))
		{
			Titan_PrintToChatAll("Team contract rewards need more players on the server.");
		}
		else if (StrEqual(code, "GOAL_TOO_LOW"))
		{
			Titan_PrintToChatAll("Team contract rewards could not be granted: the goal was below the one for the players on the server.");
		}
		else
		{
			Titan_PrintToChatAll("Team contract rewards could not be granted.");
		}
	}
}
