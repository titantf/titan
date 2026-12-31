// titan-admin: website bans in game (§7.5, §9.3 item 7, §13 server-admin).
//
// Enforcement: the `bans` section (website `Ban`, authoritative) is checked
// when the admin check finishes and on every update; a banned player is
// kicked with the reason and expiry. A ban known from an earlier snapshot
// (titan-api's cache) is enforced even while the API is down.
//
// A missing answer does not block the join: when the section is missing (API
// unreachable, timed out, 5xx, refused) or came back as an error stub
// (NOT_PRESENT, UNAVAILABLE), the player joins, the skip is logged and sent
// as `admin.log {kind: banCheckSkipped, message: reason}` (queued while the
// API is down; the API opens a `banCheckSkipped` alert for staff), and the
// `bans` section is fetched again with backoff. A ban that shows up
// later still kicks (update forward or retry). While the API is online the
// answer may only be late (#4174: NOT_PRESENT until the API knows the player's
// session), so staff hear of it when BAN_ALERT_TRIES retries found none, or
// when the API went down meanwhile. The one error that refuses
// the join is DEV_SERVER_RESTRICTED: a dev-trust server only serves its dev
// list, so everyone else is told this is a staff test server.
//
// Mirroring (official servers): SourceBans++ bans (`SBPP_OnBanPlayer`, until
// SBPP is retired at cutover) and, without SBPP, basebans bans/unbans
// (`OnBanClient`, `OnBanIdentity`, `OnRemoveBan`) become `admin.ban` /
// `admin.unban` of the acting admin. A basebans ban that the website accepts
// is not stored locally (so a website unban lifts it): until the website
// accepts it the account is held in memory (IpBans_Hold), then the local ban
// of `sm_addban` is taken away. When the website cannot be reached the local
// ban is written as a fallback (Bans_Fallback); a refusal writes none. Bans by
// address go through ipbans.sp, StAC's own bans through anticheat.sp.
//
// What the admin and everyone read about a ban is in ban_texts.sp.

#define BAN_FALLBACK_COMMAND "titan-admin-fallback"
/** A local fallback ban ends, 7 days at most (ADMIN_INGAME_BAN_MAX_MINUTES): the website can not lift it (#5086). */
#define BAN_FALLBACK_MAX_MINUTES 10080
#define BAN_DEV_RESTRICTED "DEV_SERVER_RESTRICTED"
#define BAN_RETRY_FIRST_SECONDS 15.0
#define BAN_RETRY_MAX_TRIES 5
/** Staff hear of a missing answer at this retry: 15 + 30 + 60 s after the join. */
#define BAN_ALERT_TRIES 3

bool g_bBanSkipLogged[MAXPLAYERS + 1];
bool g_bBanRetrying[MAXPLAYERS + 1];
int g_iBanRetries[MAXPLAYERS + 1];

void Bans_Reset(int client)
{
	g_bBanSkipLogged[client] = false;
	g_bBanRetrying[client] = false;
	g_iBanRetries[client] = 0;
}

/**
 * Enforce the ban section. Returns true when the client was kicked.
 * `joining`: the admin check just finished; without bans data the player
 * joins and the lookup is retried in the background.
 */
bool Bans_Check(int client, bool joining)
{
	if (!Admin_IsHuman(client) || !g_bApi)
	{
		return false;
	}
	bool banned;
	bool known = TitanAPI_GetBool(client, "bans.banned", banned);
	if (known && banned && Bans_KickIfActive(client))
	{
		return true;
	}
	char error[64];
	Bans_SectionError(client, error, sizeof(error));
	if (StrEqual(error, BAN_DEV_RESTRICTED))
	{
		KickClient(client, "This is a staff test server. Find a public Titan server at titan.tf/servers");
		return true;
	}
	if (!known && joining)
	{
		char reason[64];
		Bans_SkipReason(error, reason, sizeof(reason));
		Bans_Skip(client, reason);
	}
	return false;
}

/** Kick for the ban in the section unless it already ran out. */
static bool Bans_KickIfActive(int client)
{
	int expiresAt;
	bool permanent;
	TitanAPI_GetBool(client, "bans.active.permanent", permanent);
	bool hasExpiry = TitanAPI_GetInt(client, "bans.active.expiresAt", expiresAt) && expiresAt > 0;
	if (!permanent && hasExpiry && expiresAt <= TitanAPI_Now())
	{
		return false;
	}
	char reason[256], until[64], scope[48];
	TitanAPI_GetString(client, "bans.active.reason", reason, sizeof(reason));
	// A ban limited to some servers (`bans.active.servers`, not "*") says so.
	if (TitanAPI_GetString(client, "bans.active.servers.0", scope, sizeof(scope)) && !StrEqual(scope, "*"))
	{
		strcopy(scope, sizeof(scope), " on this server");
	}
	else
	{
		scope[0] = '\0';
	}
	TitanAPI_SanitizeRemoteText(reason, sizeof(reason));
	if (permanent || !hasExpiry)
	{
		strcopy(until, sizeof(until), "permanent");
	}
	else
	{
		char when[48], zone[16];
		int offset = Titan_PlayerZone(client, zone, sizeof(zone));
		Titan_FormatZoneDateTime(expiresAt, offset, zone, when, sizeof(when));
		Format(until, sizeof(until), "until %s", when);
	}
	// The game cuts the text off after about 126 characters: a long reason, never the link.
	KickClient(client, "You are banned from Titan%s (%s). Appeal at titan.tf/support. Reason: %s", scope, until, reason[0] != '\0' ? reason : "no reason given");
	return true;
}

/** The `error` of the live `bans` section stub ("" when the section has data or is missing). */
static void Bans_SectionError(int client, char[] error, int maxlen)
{
	error[0] = '\0';
	JSONObject section = view_as<JSONObject>(TitanAPI_GetJSON(client, "bans"));
	if (section == null)
	{
		return;
	}
	if (section.HasKey("error"))
	{
		section.GetString("error", error, maxlen);
	}
	delete section;
}

/** True when the player's bans section is loaded (from the API or the cache). */
bool Bans_Known(int client)
{
	bool banned;
	return g_bApi && TitanAPI_GetBool(client, "bans.banned", banned);
}

/** True when the API said this dev-trust server does not serve the player. */
bool Bans_Restricted(int client)
{
	if (!g_bApi)
	{
		return false;
	}
	char error[64];
	Bans_SectionError(client, error, sizeof(error));
	return StrEqual(error, BAN_DEV_RESTRICTED);
}

/** Let a join without a ban answer through and retry the lookup; staff hear of it now only when the API is down. */
static void Bans_Skip(int client, const char[] reason)
{
	if (TitanAPI_GetState() != TitanApi_Online)
	{
		Bans_LogSkipped(client, reason);
	}
	else
	{
		LogMessage("ban check: %L joined before the ban answer (%s); asking again", client, reason);
	}
	if (!g_bBanRetrying[client])
	{
		g_bBanRetrying[client] = true;
		g_iBanRetries[client] = 0;
		CreateTimer(BAN_RETRY_FIRST_SECONDS, Timer_BansRetry, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** Backoff retry (15 s, 30 s, 60 s, ...): ask for the `bans` section again until it arrives. */
public Action Timer_BansRetry(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !g_bBanRetrying[client] || !g_bApi)
	{
		return Plugin_Stop;
	}
	// An answer that arrived in the meantime (ban or restriction) kicks here.
	if (Bans_Check(client, false) || Bans_Known(client))
	{
		g_bBanRetrying[client] = false;
		LogMessage("ban check: the late ban answer for %L is there", client);
		return Plugin_Stop;
	}
	if (++g_iBanRetries[client] > BAN_RETRY_MAX_TRIES)
	{
		g_bBanRetrying[client] = false;
		LogMessage("banCheckSkipped: no ban answer for %L after %d tries; giving up until the next update", client, BAN_RETRY_MAX_TRIES);
		return Plugin_Stop;
	}
	if (g_iBanRetries[client] >= BAN_ALERT_TRIES || TitanAPI_GetState() != TitanApi_Online)
	{
		char error[64], reason[64];
		Bans_SectionError(client, error, sizeof(error));
		Bans_SkipReason(error, reason, sizeof(reason));
		Bans_LogSkipped(client, reason);
	}
	TitanAPI_RefreshPlayer(client, "bans");
	float delay = BAN_RETRY_FIRST_SECONDS * Pow(2.0, float(g_iBanRetries[client]));
	CreateTimer(delay, Timer_BansRetry, userId, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

/** Log the missing ban answer and tell staff, once per player. */
static void Bans_LogSkipped(int client, const char[] reason)
{
	if (g_bBanSkipLogged[client])
	{
		return;
	}
	g_bBanSkipLogged[client] = true;
	LogMessage("banCheckSkipped: %L plays without a ban answer (%s); retrying", client, reason);
	if (!Admin_CanEmit())
	{
		TitanStaffAlert_Send("banCheckSkipped", reason); // needs no `admin` capability (#3159)
		return;
	}
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	JSONObject payload = new JSONObject();
	payload.SetString("kind", "banCheckSkipped");
	payload.SetString("message", reason);
	payload.SetString("name", name);
	TitanAPI_Emit(client, TITAN_EV_ADMIN_LOG, payload, TITAN_EV_ADMIN_LOG_FLAGS);
	delete payload;
}

/**
 * Queue `admin.ban` for `target` by `actor`. `fallbackAuth` (Steam2) is
 * banned locally when the website cannot be reached ("" = no fallback). `withIp` bans
 * the target's address too (sm_banip); the fallback is then that address.
 * `local`: basebans writes the ban of `fallbackAuth` itself (sm_addban).
 * `styled`: the target's chat name, for the line everyone reads once the ban counts ("" = no line).
 */
bool Bans_EmitBan(int actor, const char[] targetSteamId, const char[] targetName, int minutes, const char[] reason, const char[] source, const char[] fallbackAuth, bool withIp = false, bool local = false, const char[] styled = "")
{
	if (!Admin_IsHuman(actor) || !Admin_CanEmit())
	{
		return false;
	}
	char name[MAX_NAME_LENGTH], text[256];
	GetClientName(actor, name, sizeof(name));
	Bans_Reason(reason, text, sizeof(text));
	JSONObject payload = new JSONObject();
	payload.SetString("targetSteamId", targetSteamId);
	payload.SetString("targetName", targetName);
	payload.SetInt("minutes", minutes < 0 ? 0 : minutes);
	payload.SetString("reason", text);
	payload.SetString("source", source);
	payload.SetString("name", name);
	if (withIp)
	{
		payload.SetBool("withIp", true);
	}
	DataPack pack = Bans_Pack(actor, minutes, fallbackAuth, text, local, targetName, styled);
	bool queued = TitanAPI_EmitWithCallback(actor, TITAN_EV_ADMIN_BAN, payload, TITAN_EV_ADMIN_BAN_FLAGS, Bans_OnBanResult, pack);
	delete payload;
	if (!queued)
	{
		delete pack;
	}
	else if (!TitanAPI_IsOnline())
	{
		Bans_TellQueued(actor, targetName[0] != '\0' ? targetName : BAN_NAME_PLAYER);
	}
	return queued;
}

/** The reason an event carries: never empty, no IP address. */
void Bans_Reason(const char[] reason, char[] text, int maxlen)
{
	strcopy(text, maxlen, reason);
	IpBans_Redact(text, maxlen);
	TrimString(text);
	if (text[0] == '\0')
	{
		strcopy(text, maxlen, "No reason given");
	}
}

/** What Bans_OnBanResult reads. `fallback`: Steam2 id or address to ban locally while the website is offline. */
DataPack Bans_Pack(int actor, int minutes, const char[] fallback, const char[] reason, bool local = false, const char[] name = "", const char[] styled = "")
{
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(actor));
	pack.WriteCell(minutes);
	pack.WriteString(fallback);
	pack.WriteString(reason);
	pack.WriteCell(local);
	pack.WriteString(name);
	pack.WriteString(styled);
	return pack;
}

public void Bans_OnBanResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int actor = GetClientOfUserId(pack.ReadCell());
	int minutes = pack.ReadCell();
	char fallback[64], reason[256];
	pack.ReadString(fallback, sizeof(fallback));
	pack.ReadString(reason, sizeof(reason));
	bool local = view_as<bool>(pack.ReadCell());
	char name[MAX_NAME_LENGTH], styled[TITAN_CHAT_NAME_BYTES];
	pack.ReadString(name, sizeof(name));
	pack.ReadString(styled, sizeof(styled));
	delete pack;
	if (name[0] == '\0')
	{
		strcopy(name, sizeof(name), IpBans_IsPublic(fallback) ? BAN_NAME_ADDRESS : BAN_NAME_PLAYER);
	}
	IpBans_Settle(fallback, status);
	char steamId[32];
	if (SteamId_To64(fallback, steamId, sizeof(steamId)))
	{
		if (status == TitanEvent_Retry)
		{
			IpBans_Settle(steamId, status); // no ban on the website yet: the player stays out
		}
		else
		{
			IpBans_Forget(steamId); // the `bans` section or the local ban decides now
		}
	}
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		Bans_Announce(styled, name);
		if (local)
		{
			// Else a website unban would not lift the ban on this server.
			RemoveBan(fallback, BANFLAG_AUTHID, BAN_FALLBACK_COMMAND, actor);
		}
		Bans_TellRecorded(actor, result);
		return;
	}
	if (status == TitanEvent_Retry)
	{
		Bans_TellQueued(actor, name); // titan-api calls back only once
		return;
	}
	Bans_TellNotRecorded(actor, status, code, name, fallback, local);
	if (!local)
	{
		Bans_Fallback(status, fallback, minutes, reason, actor);
	}
}

/**
 * The local SourceMod ban, only when the website could not be reached
 * (offline, expired, dropped). A refusal (no right, RATE_LIMITED, BAD_IP)
 * bans nothing. It lasts 7 days at most, like every in-game ban.
 */
void Bans_Fallback(TitanEventStatus status, const char[] identity, int minutes, const char[] reason, int actor)
{
	if (status == TitanEvent_Rejected || identity[0] == '\0')
	{
		return;
	}
	bool byIp = IpBans_IsPublic(identity);
	if (minutes <= 0 || minutes > BAN_FALLBACK_MAX_MINUTES)
	{
		minutes = BAN_FALLBACK_MAX_MINUTES;
	}
	BanIdentity(identity, minutes, byIp ? BANFLAG_IP : BANFLAG_AUTHID, reason, BAN_FALLBACK_COMMAND, actor);
}

static void Bans_EmitUnban(int actor, const char[] targetSteamId)
{
	if (!Admin_IsHuman(actor) || !Admin_CanEmit())
	{
		return;
	}
	char name[MAX_NAME_LENGTH];
	GetClientName(actor, name, sizeof(name));
	JSONObject payload = new JSONObject();
	payload.SetString("targetSteamId", targetSteamId);
	payload.SetString("name", name);
	payload.SetString("reason", "");
	TitanAPI_EmitWithCallback(actor, TITAN_EV_ADMIN_UNBAN, payload, TITAN_EV_ADMIN_UNBAN_FLAGS, Bans_OnUnbanResult, GetClientUserId(actor));
	delete payload;
	if (!TitanAPI_IsOnline())
	{
		PrintToChat(actor, "%sThe website can't be reached now. A ban on titan.tf stays until it can.", TITAN_CHAT_TAG);
	}
}

/* ------------------------------- SourceBans++ ------------------------------- */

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

/* ------------------------- basebans (after cutover) ------------------------- */

public Action OnBanClient(int client, int time, int flags, const char[] reason, const char[] kickMessage, const char[] command, any source)
{
	if (g_bSbpp || StrEqual(command, BAN_FALLBACK_COMMAND) || !Admin_IsHuman(client))
	{
		return Plugin_Continue;
	}
	if (Anticheat_IsBan(view_as<int>(source), command, reason))
	{
		return Anticheat_BanClient(client, time, reason) ? Plugin_Handled : Plugin_Continue;
	}
	char steamId[32], steam2[64], targetName[MAX_NAME_LENGTH], styled[TITAN_CHAT_NAME_BYTES];
	GetClientName(client, targetName, sizeof(targetName));
	TitanChat_StyledName(client, styled, sizeof(styled));
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId))
		|| !GetClientAuthId(client, AuthId_Steam2, steam2, sizeof(steam2))
		|| !Bans_EmitBan(view_as<int>(source), steamId, targetName, time, reason, "titan", steam2, false, false, styled))
	{
		Bans_LocalOnly(view_as<int>(source), targetName);
		return Plugin_Continue;
	}
	// Website ban queued: skip the local banned_user.cfg entry (the kick still happens),
	// and keep the player out until the website has answered.
	IpBans_Hold(steamId, time <= 0 || time > BAN_FALLBACK_MAX_MINUTES ? BAN_FALLBACK_MAX_MINUTES : time);
	return Plugin_Handled;
}

public Action OnBanIdentity(const char[] identity, int time, int flags, const char[] reason, const char[] command, any source)
{
	if (g_bSbpp || StrEqual(command, BAN_FALLBACK_COMMAND))
	{
		return Plugin_Continue;
	}
	if (Anticheat_IsBan(view_as<int>(source), command, reason))
	{
		return Anticheat_BanIdentity(identity, time, reason) ? Plugin_Handled : Plugin_Continue;
	}
	if (flags & BANFLAG_IP)
	{
		if (IpBans_OnStaffBan(view_as<int>(source), identity, time, reason))
		{
			return Plugin_Handled;
		}
		Bans_LocalOnly(view_as<int>(source), BAN_NAME_ADDRESS);
		return Plugin_Continue;
	}
	char steamId[32];
	if (SteamId_To64(identity, steamId, sizeof(steamId)))
	{
		// Offline ban: the website accepts it only for players who left this server < 1 h ago.
		if (!Bans_EmitBan(view_as<int>(source), steamId, "", time, reason, "titan", identity, false, true))
		{
			Bans_LocalOnly(view_as<int>(source), BAN_NAME_PLAYER);
		}
	}
	return Plugin_Continue;
}

public Action OnRemoveBan(const char[] identity, int flags, const char[] command, any source)
{
	if (g_bSbpp || StrEqual(command, BAN_FALLBACK_COMMAND))
	{
		return Plugin_Continue;
	}
	char steamId[32];
	if (SteamId_To64(identity, steamId, sizeof(steamId)))
	{
		IpBans_Forget(steamId);
		Bans_EmitUnban(view_as<int>(source), steamId);
	}
	else if (flags & BANFLAG_IP)
	{
		IpBans_OnStaffUnban(view_as<int>(source), identity);
	}
	return Plugin_Continue;
}
