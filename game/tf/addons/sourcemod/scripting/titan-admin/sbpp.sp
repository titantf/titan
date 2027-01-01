// titan-admin: the bans of SourceBans++, until it is retired. It keeps its own ban
// row, so the website gets a copy and nothing is kept here.

public void SBPP_OnBanPlayer(int admin, int target, int time, const char[] reason)
{
	if (!Admin_IsHuman(target))
	{
		return;
	}
	if (Anticheat_IsBan(admin, "", reason))
	{
		Anticheat_BanClient(target, time, reason);
		return;
	}
	char steamId[32], targetName[MAX_NAME_LENGTH], styled[TITAN_CHAT_NAME_BYTES];
	GetClientName(target, targetName, sizeof(targetName));
	TitanChat_StyledName(target, styled, sizeof(styled));
	Bans_Announce(styled, targetName); // SourceBans++ has the ban already
	if (g_bApi && TitanAPI_GetSteamId64(target, steamId, sizeof(steamId)))
	{
		// SourceBans++ keeps its own ban row: no local fallback needed.
		Bans_EmitBan(admin, steamId, targetName, time, reason, "sbpp", "");
	}
}
