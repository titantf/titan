// titan-admin: website IP bans in game (#673).
//
// Enforcement: titan-api's bootstrap holds the active IP bans (`IpBan`) as
// salted hashes (`ipbans` server section, cached on disk, so it also works
// while the API is down). A banned address is refused in `OnClientConnect`,
// and players already in game are checked on every bootstrap. A ban made on
// this server counts at once: its address (and the SteamID64 of a StAC ban, or
// of a staff ban the website has not answered yet) is kept in memory until a later bootstrap or snapshot carries it (at most
// 7 minutes after the website accepted it, while the API is online). The
// accounts are also in a file (hold-file.inc): a plugin update or a restart
// while the website is down must not let a banned player back in.
//
// Mirroring: an admin's `sm_banip` becomes `admin.ban {withIp}` when the
// address is exactly one connected player, else `admin.ip.ban`; `sm_unban
// <ip>` becomes `admin.ip.unban`. Accepted bans are not stored locally.
//
// An IP address is never printed, logged, written to that file or sent in a log event.

#define IPBAN_HASH_CHARS 16
#define IPBAN_KICK "This connection is banned from Titan. Appeal at titan.tf/support"
/** A ban younger than this may be missing in a bootstrap that was already on its way. */
#define IPBAN_SETTLE_SECONDS 60
/** By then a refresh (every 300 s in titan-api) carried it: the website's data decides. */
#define IPBAN_HOLD_SECONDS 420
/** The file of the accounts in g_hFresh, and how long a permanent ban stays in it (ADMIN_INGAME_BAN_MAX_MINUTES). */
#define IPBAN_HOLD_FILE "bans"
#define IPBAN_FILE_SECONDS 604800
/** What an address in a log line or a reason becomes (same as the website). */
#define IPBAN_MASK "[address]"

/** A ban made here that the website's data may not show yet. */
enum struct FreshBan
{
	int end;   // unix seconds, 0 = permanent
	int sent;  // when the website accepted it, 0 = still queued
	bool lost; // still queued, and no answer will come: the plugin was loaded anew, or it was told "still queued"
}

static StringMap g_hFresh; // IP address or SteamID64 → FreshBan

void IpBans_Init()
{
	g_hFresh = new StringMap();
	HoldFile_Load(g_hFresh, IPBAN_HOLD_FILE, sizeof(FreshBan), FreshBan::end);
	StringMapSnapshot keys = g_hFresh.Snapshot();
	char key[64];
	FreshBan ban;
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, key, sizeof(key));
		if (g_hFresh.GetArray(key, ban, sizeof(ban)) && ban.sent == 0)
		{
			ban.lost = true;
			g_hFresh.SetArray(key, ban, sizeof(ban));
		}
	}
	delete keys;
}

/** Keep or drop (`ban.end` -1) a held ban, and write the accounts to the file: a crash must not lose one either. */
static void IpBans_Put(const char[] key, FreshBan ban)
{
	if (ban.end == -1 ? !g_hFresh.Remove(key) : !g_hFresh.SetArray(key, ban, sizeof(ban)))
	{
		return;
	}
	if (StrContains(key, ".") != -1)
	{
		return; // an address
	}
	StringMap accounts = new StringMap();
	StringMapSnapshot keys = g_hFresh.Snapshot();
	char account[64];
	FreshBan held;
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, account, sizeof(account));
		if (StrContains(account, ".") != -1 || !g_hFresh.GetArray(account, held, sizeof(held)))
		{
			continue;
		}
		if (held.end == 0)
		{
			held.end = GetTime() + IPBAN_FILE_SECONDS;
		}
		accounts.SetArray(account, held, sizeof(held));
	}
	delete keys;
	HoldFile_Save(accounts, IPBAN_HOLD_FILE, sizeof(FreshBan), FreshBan::end);
	delete accounts;
}

/** The website is back: the ban of before the reload is on its way to it now. */
static void IpBans_Found(const char[] key, FreshBan ban)
{
	if (ban.lost && TitanAPI_IsOnline())
	{
		ban.lost = false;
		ban.sent = TitanAPI_Now();
		IpBans_Put(key, ban);
	}
}

/** Same ranges as `publicIp` in apps/server/src/services/game/server-admin/ip-bans.ts. */
bool IpBans_IsPublic(const char[] ip)
{
	char parts[5][8];
	if (ExplodeString(ip, ".", parts, sizeof(parts), sizeof(parts[])) != 4)
	{
		return false;
	}
	int a, b;
	if (!IsCharNumeric(parts[0][0]) || StringToIntEx(parts[0], a) != strlen(parts[0]) || StringToIntEx(parts[1], b) == 0)
	{
		return false;
	}
	return a > 0 && a != 10 && a != 127 && a < 224
		&& !(a == 169 && b == 254)
		&& !(a == 172 && b >= 16 && b <= 31)
		&& !(a == 192 && b == 168)
		&& !(a == 198 && (b == 18 || b == 19))
		&& !(a == 100 && b >= 64 && b <= 127);
}

/** Enforce a ban from now on while its event is queued. */
void IpBans_Hold(const char[] key, int minutes)
{
	FreshBan ban;
	ban.end = minutes > 0 ? TitanAPI_Now() + minutes * 60 : 0;
	IpBans_Put(key, ban);
}

/** The website answered the ban of `key`: drop it, or keep it until its data shows it. */
void IpBans_Settle(const char[] key, TitanEventStatus status)
{
	FreshBan ban;
	if (!g_hFresh.GetArray(key, ban, sizeof(ban)))
	{
		return;
	}
	if (status == TitanEvent_Retry)
	{
		// titan-api still sends the event, but calls back only once: IpBans_Found settles it.
		ban.lost = true;
		IpBans_Put(key, ban);
		return;
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		IpBans_Forget(key);
		return;
	}
	ban.sent = TitanAPI_Now();
	IpBans_Put(key, ban);
}

void IpBans_Forget(const char[] key)
{
	FreshBan ban;
	ban.end = -1;
	IpBans_Put(key, ban);
}

static bool IpBans_IsHeld(const char[] key)
{
	FreshBan ban;
	if (!g_hFresh.GetArray(key, ban, sizeof(ban)))
	{
		return false;
	}
	IpBans_Found(key, ban);
	int now = TitanAPI_Now();
	// A refresh with the same data answers 304 and fires no TitanAPI_OnBootstrap,
	// so a ban lifted on the website before the next refresh would stay held.
	if ((ban.end > 0 && ban.end <= now) || (ban.sent > 0 && now - ban.sent >= IPBAN_HOLD_SECONDS && TitanAPI_IsOnline()))
	{
		IpBans_Forget(key);
		return false;
	}
	return true;
}

/** True when the address is banned on the website or was banned here moments ago. */
static bool IpBans_IsBanned(const char[] ip)
{
	if (!g_bApi || !IpBans_IsPublic(ip))
	{
		return false;
	}
	if (IpBans_IsHeld(ip))
	{
		return true;
	}
	char salt[64], text[128], hash[65], path[48];
	if (!TitanAPI_GetServerString("ipbans.salt", salt, sizeof(salt)) || salt[0] == '\0')
	{
		return false;
	}
	FormatEx(text, sizeof(text), "%s|%s", salt, ip);
	Sha256Hex(text, hash, sizeof(hash));
	hash[IPBAN_HASH_CHARS] = '\0';
	FormatEx(path, sizeof(path), "ipbans.hashes.%s", hash);
	int end;
	return TitanAPI_GetServerInt(path, end) && (end == 0 || end > TitanAPI_Now());
}

/** Refuse a banned address before the player joins. Bots have no address. */
public bool OnClientConnect(int client, char[] rejectmsg, int maxlen)
{
	char ip[64];
	if (IsFakeClient(client) || !GetClientIP(client, ip, sizeof(ip)) || !IpBans_IsBanned(ip))
	{
		return true;
	}
	LogMessage("ipban: refused %N, the connection is banned", client);
	strcopy(rejectmsg, maxlen, IPBAN_KICK);
	return false;
}

/** Kick a player whose address or SteamID is banned. Returns true when kicked. */
bool IpBans_Check(int client)
{
	char key[64];
	if (!g_bApi || !Admin_IsHuman(client) || IsClientInKickQueue(client))
	{
		return false;
	}
	bool banned = GetClientIP(client, key, sizeof(key)) && IpBans_IsBanned(key);
	if (!banned)
	{
		banned = TitanAPI_GetSteamId64(client, key, sizeof(key)) && IpBans_IsHeld(key);
	}
	if (banned)
	{
		LogMessage("ipban: kicked %L, the connection or account is banned", client);
		KickClient(client, "%s", IPBAN_KICK);
	}
	return banned;
}

/** New website data: forget the held bans it now carries, then check everyone in game. */
void IpBans_OnBootstrap()
{
	StringMapSnapshot keys = g_hFresh.Snapshot();
	char key[64];
	FreshBan ban;
	int now = TitanAPI_Now();
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, key, sizeof(key));
		g_hFresh.GetArray(key, ban, sizeof(ban));
		IpBans_Found(key, ban);
		if ((ban.sent > 0 && now - ban.sent >= IPBAN_SETTLE_SECONDS) || (ban.end > 0 && ban.end <= now))
		{
			IpBans_Forget(key);
		}
	}
	delete keys;
	IpBans_Sweep();
}

void IpBans_Sweep()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		IpBans_Check(client);
	}
}

/** The only connected human with this address; 0 when there is none or more than one. */
int IpBans_FindClient(const char[] ip)
{
	char other[64];
	int found;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Admin_IsHuman(client) && GetClientIP(client, other, sizeof(other)) && StrEqual(ip, other))
		{
			if (found != 0)
			{
				return 0;
			}
			found = client;
		}
	}
	return found;
}

/* ---------------------------- sm_banip, sm_unban ---------------------------- */

/** An admin banned an address. True when the website gets the ban (skip the local one). */
bool IpBans_OnStaffBan(int actor, const char[] ip, int minutes, const char[] reason)
{
	if (!Admin_IsHuman(actor) || !Admin_CanEmit() || !IpBans_IsPublic(ip))
	{
		return false; // server console, community server or LAN address: stays local
	}
	char steamId[32], name[MAX_NAME_LENGTH];
	int target = IpBans_FindClient(ip);
	bool queued;
	if (target != 0 && TitanAPI_GetSteamId64(target, steamId, sizeof(steamId)))
	{
		GetClientName(target, name, sizeof(name));
		queued = Bans_EmitBan(actor, steamId, name, minutes, reason, "titan", ip, true);
	}
	else
	{
		queued = IpBans_Emit(actor, ip, minutes, reason);
	}
	if (queued)
	{
		IpBans_Hold(ip, minutes);
		IpBans_Sweep();
	}
	return queued;
}

static bool IpBans_Emit(int actor, const char[] ip, int minutes, const char[] reason)
{
	char name[MAX_NAME_LENGTH], text[256];
	GetClientName(actor, name, sizeof(name));
	Bans_Reason(reason, text, sizeof(text));
	JSONObject payload = new JSONObject();
	payload.SetString("ip", ip);
	payload.SetInt("minutes", minutes < 0 ? 0 : minutes);
	payload.SetString("reason", text);
	payload.SetString("name", name);
	DataPack pack = Bans_Pack(actor, minutes, ip, text);
	bool queued = TitanAPI_EmitWithCallback(actor, TITAN_EV_ADMIN_IP_BAN, payload, TITAN_EV_ADMIN_IP_BAN_FLAGS, Bans_OnBanResult, pack);
	delete payload;
	if (!queued)
	{
		delete pack;
	}
	return queued;
}

/** An admin used sm_unban with an address. */
void IpBans_OnStaffUnban(int actor, const char[] ip)
{
	if (!Admin_IsHuman(actor) || !Admin_CanEmit() || !IpBans_IsPublic(ip))
	{
		return;
	}
	char name[MAX_NAME_LENGTH];
	GetClientName(actor, name, sizeof(name));
	JSONObject payload = new JSONObject();
	payload.SetString("ip", ip);
	payload.SetString("name", name);
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(actor));
	pack.WriteString(ip);
	if (!TitanAPI_EmitWithCallback(actor, TITAN_EV_ADMIN_IP_UNBAN, payload, TITAN_EV_ADMIN_IP_UNBAN_FLAGS, IpBans_OnUnbanResult, pack))
	{
		delete pack;
	}
	delete payload;
}

public void IpBans_OnUnbanResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if (status == TitanEvent_Retry)
	{
		return; // still queued
	}
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int actor = GetClientOfUserId(pack.ReadCell());
	char ip[64];
	pack.ReadString(ip, sizeof(ip));
	delete pack;
	bool lifted = status == TitanEvent_Applied || status == TitanEvent_Duplicate;
	if (lifted)
	{
		IpBans_Forget(ip);
	}
	if (actor == 0)
	{
		return;
	}
	if (lifted)
	{
		PrintToChat(actor, "%sThe IP ban was lifted on the website. Other servers follow within 5 minutes.", TITAN_CHAT_TAG);
	}
	else
	{
		PrintToChat(actor, "%sThe website did not lift an IP ban (%s). See titan.tf/admin/ip-bans.", TITAN_CHAT_TAG, code[0] != '\0' ? code : "offline");
	}
}

/**
 * The website answered `sm_unban <SteamID>` (Bans_EmitUnban). SourceMod already
 * said "Removed bans matching", which is only about the list on this server.
 */
public void Bans_OnUnbanResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userId)
{
	int actor = GetClientOfUserId(userId);
	if (actor == 0)
	{
		return;
	}
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		PrintToChat(actor, "%sThe website lifted the ban. If someone else banned this player too, that ban stays.", TITAN_CHAT_TAG);
	}
	else if (status == TitanEvent_Retry)
	{
		PrintToChat(actor, "%sThe website has not lifted the ban yet. Check the player's page on titan.tf in a few minutes.", TITAN_CHAT_TAG);
	}
	else if (StrEqual(code, "WEB_UNBAN_REQUIRED"))
	{
		PrintToChat(actor, "%sThe player is still banned: someone else gave this ban. It can only be lifted on titan.tf.", TITAN_CHAT_TAG);
	}
	else if (StrEqual(code, "NOT_BANNED"))
	{
		PrintToChat(actor, "%sThis player has no ban on the website.", TITAN_CHAT_TAG);
	}
	else
	{
		PrintToChat(actor, "%sThe website did not lift the ban (%s).", TITAN_CHAT_TAG, code[0] != '\0' ? code : "offline");
	}
}

/**
 * Every IPv4 address in `text` becomes `[address]`, like `hideIps` on the
 * website: staff log lines (`sm_banip`, `sm_unban`, `sm_rcon addip 0 …`) and
 * ban reasons.
 */
void IpBans_Redact(char[] text, int maxlen)
{
	char[] out = new char[maxlen];
	int o;
	for (int i = 0; text[i] != '\0' && o < maxlen - 1; )
	{
		int len = (i == 0 || !IsCharNumeric(text[i - 1])) ? IpBans_AddressAt(text[i]) : 0;
		if (len > 0)
		{
			o += strcopy(out[o], maxlen - o, IPBAN_MASK);
			i += len;
			continue;
		}
		out[o++] = text[i++];
	}
	out[o] = '\0';
	strcopy(text, maxlen, out);
}

/** Length of the IPv4 address `text` starts with (four groups of 1 to 3 digits), else 0. */
static int IpBans_AddressAt(const char[] text)
{
	int i;
	for (int group = 0; group < 4; group++)
	{
		if (group > 0 && text[i++] != '.')
		{
			return 0;
		}
		int digits;
		while (digits < 3 && IsCharNumeric(text[i]))
		{
			i++;
			digits++;
		}
		if (digits == 0)
		{
			return 0;
		}
	}
	return IsCharNumeric(text[i]) ? 0 : i;
}
