// titan-admin: website bans in game (§7.5, §9.3 item 7, §13 server-admin).
//
// Enforcement: the `bans` section (website `Ban`, authoritative) is checked
// when the admin check finishes and on every update; a banned player is
// kicked with the reason and expiry. The check fails closed: a player who
// joins without any bans data (API degraded and nothing cached, or the
// snapshot still missing after the admin check wait) is kicked with a
// try-again message, and the join is queued as
// `admin.log {kind: banCheckSkipped}` for staff to review. The same applies
// when titan-api is not loaded (titan-admin.sp, OnClientPostAdminCheck).
//
// Mirroring (official servers): SourceBans++ bans (`SBPP_OnBanPlayer`, until
// SBPP is retired at cutover) and, without SBPP, basebans bans/unbans
// (`OnBanClient`, `OnBanIdentity`, `OnRemoveBan`) become `admin.ban` /
// `admin.unban` of the acting admin. A basebans ban that the website accepts
// is not stored locally (so a website unban lifts it); when the website
// rejects it the local ban is written as a fallback.

#define BAN_FALLBACK_COMMAND "titan-admin-fallback"

bool g_bBanSkipLogged[MAXPLAYERS + 1];

void Bans_Reset(int client)
{
	g_bBanSkipLogged[client] = false;
}

/**
 * Enforce the ban section. Returns true when the client was kicked.
 * `joining`: the admin check just finished; without bans data the player is kicked.
 */
bool Bans_Check(int client, bool joining)
{
	if (!Admin_IsHuman(client) || !g_bApi)
	{
		return false;
	}
	bool banned;
	if (!TitanAPI_GetBool(client, "bans.banned", banned))
	{
		// Fail closed: a join without bans data is refused. After the join an
		// update without the section changes nothing (the player was checked).
		if (joining)
		{
			Bans_KickUnverified(client);
			return true;
		}
		return false;
	}
	if (!banned)
	{
		return false;
	}
	int expiresAt;
	bool permanent;
	TitanAPI_GetBool(client, "bans.active.permanent", permanent);
	bool hasExpiry = TitanAPI_GetInt(client, "bans.active.expiresAt", expiresAt) && expiresAt > 0;
	if (!permanent && hasExpiry && expiresAt <= TitanAPI_Now())
	{
		return false;
	}
	char reason[256], until[64];
	TitanAPI_GetString(client, "bans.active.reason", reason, sizeof(reason));
	TitanAPI_SanitizeRemoteText(reason, sizeof(reason));
	if (permanent || !hasExpiry)
	{
		strcopy(until, sizeof(until), "permanent");
	}
	else
	{
		// Worked out from the timestamp: FormatTime() prints the game box's own zone.
		char when[48];
		Titan_FormatUtcDateTime(expiresAt, when, sizeof(when));
		Format(until, sizeof(until), "until %s", when);
	}
	KickClient(client, "You are banned from Titan (%s): %s. Appeal at titan.tf/support", until, reason[0] != '\0' ? reason : "no reason given");
	return true;
}

/** True when the player's bans section is loaded (from the API or the cache). */
bool Bans_Known(int client)
{
	bool banned;
	return g_bApi && TitanAPI_GetBool(client, "bans.banned", banned);
}

/** Refuse a join whose ban status could not be checked (fail closed). */
void Bans_KickUnverified(int client)
{
	if (g_bApi && !g_bBanSkipLogged[client])
	{
		g_bBanSkipLogged[client] = true;
		Bans_LogSkipped(client);
	}
	KickClient(client, "Titan could not check your ban status right now. Please try again in a minute");
}

static void Bans_LogSkipped(int client)
{
	if (!Admin_CanEmit())
	{
		return;
	}
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	JSONObject payload = new JSONObject();
	payload.SetString("kind", "banCheckSkipped");
	payload.SetString("message", "");
	payload.SetString("name", name);
	TitanAPI_Emit(client, TITAN_EV_ADMIN_LOG, payload, TITAN_EV_ADMIN_LOG_FLAGS);
	delete payload;
}

/** Legacy titan/event.sp ban message. */
static void Bans_Announce(int target)
{
	PrintToChatAll("%s%N has been struck by the ban hammer", TITAN_CHAT_TAG, target);
	PrintCenterTextAll("%N has been struck by the ban hammer", target);
}

/**
 * Queue `admin.ban` for `target` by `actor`. `fallbackAuth` (Steam2) is
 * banned locally when the website rejects it ("" = no fallback).
 */
static bool Bans_EmitBan(int actor, const char[] targetSteamId, const char[] targetName, int minutes, const char[] reason, const char[] source, const char[] fallbackAuth)
{
	if (!Admin_IsHuman(actor) || !Admin_CanEmit())
	{
		return false;
	}
	char name[MAX_NAME_LENGTH], text[256];
	GetClientName(actor, name, sizeof(name));
	strcopy(text, sizeof(text), reason);
	TrimString(text);
	if (text[0] == '\0')
	{
		strcopy(text, sizeof(text), "No reason given");
	}
	JSONObject payload = new JSONObject();
	payload.SetString("targetSteamId", targetSteamId);
	payload.SetString("targetName", targetName);
	payload.SetInt("minutes", minutes < 0 ? 0 : minutes);
	payload.SetString("reason", text);
	payload.SetString("source", source);
	payload.SetString("name", name);
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(actor));
	pack.WriteCell(minutes);
	pack.WriteString(fallbackAuth);
	pack.WriteString(text);
	bool queued = TitanAPI_EmitWithCallback(actor, TITAN_EV_ADMIN_BAN, payload, TITAN_EV_ADMIN_BAN_FLAGS, Bans_OnBanResult, pack);
	delete payload;
	if (!queued)
	{
		delete pack;
	}
	return queued;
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
	delete pack;
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		if (actor > 0)
		{
			if (result != null && result.HasKey("capped") && result.GetBool("capped"))
			{
				// In-game bans are capped to 7 days; longer ones are a website action.
				PrintToChat(actor, "%sThe ban was recorded on the website for 7 days (in-game bans are capped; extend it on the website).", TITAN_CHAT_TAG);
			}
			else
			{
				PrintToChat(actor, "%sThe ban was recorded on the website.", TITAN_CHAT_TAG);
			}
		}
		return;
	}
	if (status == TitanEvent_Retry)
	{
		return; // still queued
	}
	if (actor > 0)
	{
		PrintToChat(actor, "%sThe website did not record the ban (%s).", TITAN_CHAT_TAG, code[0] != '\0' ? code : "offline");
	}
	if (fallback[0] != '\0')
	{
		BanIdentity(fallback, minutes, BANFLAG_AUTHID, reason, BAN_FALLBACK_COMMAND, actor);
	}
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
	TitanAPI_Emit(actor, TITAN_EV_ADMIN_UNBAN, payload, TITAN_EV_ADMIN_UNBAN_FLAGS);
	delete payload;
}

/* ------------------------------- SourceBans++ ------------------------------- */

public void SBPP_OnBanPlayer(int admin, int target, int time, const char[] reason)
{
	if (!Admin_IsHuman(target))
	{
		return;
	}
	Bans_Announce(target);
	char steamId[32], targetName[MAX_NAME_LENGTH];
	if (g_bApi && TitanAPI_GetSteamId64(target, steamId, sizeof(steamId)))
	{
		GetClientName(target, targetName, sizeof(targetName));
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
	Bans_Announce(client);
	char steamId[32], steam2[64], targetName[MAX_NAME_LENGTH];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId))
		|| !GetClientAuthId(client, AuthId_Steam2, steam2, sizeof(steam2)))
	{
		return Plugin_Continue;
	}
	GetClientName(client, targetName, sizeof(targetName));
	// Website ban queued: skip the local banned_user.cfg entry (the kick still happens).
	return Bans_EmitBan(view_as<int>(source), steamId, targetName, time, reason, "titan", steam2) ? Plugin_Handled : Plugin_Continue;
}

public Action OnBanIdentity(const char[] identity, int time, int flags, const char[] reason, const char[] command, any source)
{
	if (g_bSbpp || StrEqual(command, BAN_FALLBACK_COMMAND))
	{
		return Plugin_Continue;
	}
	char steamId[32];
	if (SteamId_To64(identity, steamId, sizeof(steamId)))
	{
		// Offline ban: the website accepts it only for players who left this server < 1 h ago.
		Bans_EmitBan(view_as<int>(source), steamId, "", time, reason, "titan", "");
	}
	return Plugin_Continue;
}

public Action OnRemoveBan(const char[] identity, int flags, const char[] command, any source)
{
	if (g_bSbpp)
	{
		return Plugin_Continue;
	}
	char steamId[32];
	if (SteamId_To64(identity, steamId, sizeof(steamId)))
	{
		Bans_EmitUnban(view_as<int>(source), steamId);
	}
	return Plugin_Continue;
}
