// titan-admin: StAC bans go to the website (#673).
//
// StAC bans through SourceMod as the server: `BanClient(…, "stac")`, or
// `sm_addban` / `sm_banip` when Steam has not confirmed the client. Those
// calls arrive in the basebans forwards (bans.sp) and become
// `admin.anticheat.ban` (account + IP) or `admin.anticheat.ipban` (IP only:
// an unconfirmed SteamID may be someone else's). The website marks the ban
// `[StAC]` and staff lift it there. The local ban is written only when the
// website cannot be reached (Bans_Fallback), never after a refusal.

#define STAC_COMMAND "stac"
#define STAC_REASON "[StAC]"

static ConVar g_hBanIp;

void Anticheat_Init()
{
	g_hBanIp = CreateConVar("titan_anticheat_ban_ip", "1", "A StAC ban also bans the player's IP address on the website (staff see it on titan.tf/admin/ip-bans).", _, true, 0.0, true, 1.0);
}

/** True for a ban StAC made (it has no admin behind it). */
bool Anticheat_IsBan(int source, const char[] command, const char[] reason)
{
	return source == 0 && (StrEqual(command, STAC_COMMAND) || StrContains(reason, STAC_REASON) == 0);
}

/** StAC banned a client Steam has confirmed. True when the website gets the ban. */
bool Anticheat_BanClient(int client, int minutes, const char[] reason)
{
	char steamId[32], steam2[64], name[MAX_NAME_LENGTH], styled[TITAN_CHAT_NAME_BYTES], ip[64], text[256];
	if (!Admin_CanEmit())
	{
		LogMessage("StAC ban of %L counts on this server only: this server has no `admin` capability", client);
		return false;
	}
	if (!Admin_IsHuman(client)
		|| !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId))
		|| !GetClientAuthId(client, AuthId_Steam2, steam2, sizeof(steam2)))
	{
		return false;
	}
	bool withIp = g_hBanIp.BoolValue && GetClientIP(client, ip, sizeof(ip)) && IpBans_IsPublic(ip);
	GetClientName(client, name, sizeof(name));
	TitanChat_StyledName(client, styled, sizeof(styled));
	Bans_Reason(reason, text, sizeof(text));
	JSONObject payload = new JSONObject();
	payload.SetInt("minutes", minutes < 0 ? 0 : minutes);
	payload.SetString("reason", text);
	payload.SetString("targetName", name);
	payload.SetBool("withIp", withIp);
	DataPack pack = Anticheat_Pack(minutes, text, steam2, steamId, withIp ? ip : "", name, styled);
	bool queued = TitanAPI_EmitWithCallback(client, TITAN_EV_ADMIN_ANTICHEAT_BAN, payload, TITAN_EV_ADMIN_ANTICHEAT_BAN_FLAGS, Anticheat_OnResult, pack);
	delete payload;
	if (!queued)
	{
		delete pack;
		return false;
	}
	LogMessage("StAC ban of %L sent to the website (%s)", client, text);
	IpBans_Hold(steamId, minutes);
	if (withIp)
	{
		IpBans_Hold(ip, minutes);
	}
	return true;
}

/** StAC banned by SteamID or address. True when the website gets an IP ban. */
bool Anticheat_BanIdentity(const char[] identity, int minutes, const char[] reason)
{
	char ip[64], text[256];
	if (!Admin_CanEmit())
	{
		return false;
	}
	strcopy(ip, sizeof(ip), identity);
	if (!IpBans_IsPublic(ip))
	{
		int client = Anticheat_FindClient(identity);
		if (client == 0 || !g_hBanIp.BoolValue || !GetClientIP(client, ip, sizeof(ip)) || !IpBans_IsPublic(ip))
		{
			return false;
		}
	}
	Bans_Reason(reason, text, sizeof(text));
	JSONObject payload = new JSONObject();
	payload.SetString("ip", ip);
	payload.SetInt("minutes", minutes < 0 ? 0 : minutes);
	payload.SetString("reason", text);
	// Offline fallback: the address only. The SteamID is unverified and may be someone else's.
	DataPack pack = Anticheat_Pack(minutes, text, ip, "", ip);
	bool queued = TitanAPI_EmitWithCallback(0, TITAN_EV_ADMIN_ANTICHEAT_IPBAN, payload, TITAN_EV_ADMIN_ANTICHEAT_IPBAN_FLAGS, Anticheat_OnResult, pack);
	delete payload;
	if (!queued)
	{
		delete pack;
		return false;
	}
	IpBans_Hold(ip, minutes);
	IpBans_Sweep();
	return true;
}

/** Connected human with this Steam2 id, confirmed by Steam or not. */
static int Anticheat_FindClient(const char[] steam2)
{
	char other[64];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientConnected(client) && !IsFakeClient(client)
			&& GetClientAuthId(client, AuthId_Steam2, other, sizeof(other), false) && StrEqual(steam2, other))
		{
			return client;
		}
	}
	return 0;
}

/** `identity` is banned locally when the website cannot be reached. The names are for the line everyone reads. */
static DataPack Anticheat_Pack(int minutes, const char[] reason, const char[] identity, const char[] steamId, const char[] ip, const char[] name = "", const char[] styled = "")
{
	DataPack pack = new DataPack();
	pack.WriteCell(minutes);
	pack.WriteString(reason);
	pack.WriteString(identity);
	pack.WriteString(steamId);
	pack.WriteString(ip);
	pack.WriteString(name);
	pack.WriteString(styled);
	return pack;
}

public void Anticheat_OnResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if (status == TitanEvent_Retry)
	{
		return; // still queued
	}
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	char reason[256], identity[64], steamId[32], ip[64], name[MAX_NAME_LENGTH], styled[TITAN_CHAT_NAME_BYTES];
	int minutes = pack.ReadCell();
	pack.ReadString(reason, sizeof(reason));
	pack.ReadString(identity, sizeof(identity));
	pack.ReadString(steamId, sizeof(steamId));
	pack.ReadString(ip, sizeof(ip));
	pack.ReadString(name, sizeof(name));
	pack.ReadString(styled, sizeof(styled));
	delete pack;
	IpBans_Settle(steamId, status);
	IpBans_Settle(ip, status);
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		Bans_Announce(styled, name);
		return;
	}
	if (status == TitanEvent_Rejected)
	{
		LogError("The website refused a StAC ban (%s); not banned on this server", code);
		return;
	}
	LogError("The website could not be reached for a StAC ban; banned on this server only");
	Bans_Fallback(status, identity, minutes, reason, 0);
}
