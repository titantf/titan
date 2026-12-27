// titan-admin: SourceMod admin flags from the website (legacy role.sp, which
// queried `SELECT flags, expire FROM role` after PostAdminCheck).
//
// OnClientPreAdminCheck blocks the admin check (Plugin_Handled) until the
// player's `roles` section is loaded — from the API or titan-api's SQLite
// cache — together with the `bans` section, or 3 s passed (10 s while the
// API is online); a dev-server refusal of the player ends the wait at once.
// Then the core admin checks run (admins.cfg etc.), the
// website flags/immunity/group are merged in, the ban check runs and
// NotifyPostAdminCheck lets reserved slots, immunity, basecomm and
// admin-only commands see the right roles. Without a cached section (API down
// on first join) the player gets no website flags.
//
// Fail open (docs/game/STAFF-SYNC.md): when the live `roles` section did not
// arrive (API down, section error), the join goes on with the flags cached
// from an earlier snapshot (none on a first join), and the skip is sent once
// per player as `admin.log {kind: rolesCheckSkipped, message: reason}`; the
// API opens a `rolesCheckSkipped` alert for staff. The API only sends the
// flags meant for this server (a grant limited to other servers gives none).
//
// No root tier (#1312): admins and root get every flag but root (a-t) from the
// API and the titan-admins group; a `z` from anywhere is never applied here.
// `sm_adminflags` lists each admin's flags and the commands that still need
// root (proof: "adminflags: summary ... root holders 0").

#define ROLES_WAIT_SECONDS 3.0
#define ROLES_WAIT_ONLINE_SECONDS 10.0

bool g_bRolesPending[MAXPLAYERS + 1];
bool g_bRolesSkipLogged[MAXPLAYERS + 1];
float g_flRolesSince[MAXPLAYERS + 1];
AdminId g_RolesAdmin[MAXPLAYERS + 1] = { INVALID_ADMIN_ID, ... };

void Roles_Init()
{
	AddCommandListener(Command_ReloadAdmins, "sm_reloadadmins");
	RegAdminCmd("sm_adminflags", Command_AdminFlags, ADMFLAG_GENERIC, "List the admins in game with their flags, immunity and website role, the admin commands each can use, and any command that still needs root (z)");
}

void Roles_Reset(int client)
{
	g_bRolesPending[client] = false;
	g_bRolesSkipLogged[client] = false;
	g_flRolesSince[client] = 0.0;
	// Temp admins are freed by SourceMod on disconnect.
	g_RolesAdmin[client] = INVALID_ADMIN_ID;
}

static bool Roles_Available(int client)
{
	char role[16];
	return g_bApi && TitanAPI_IsPlayerLoaded(client) && TitanAPI_GetString(client, "roles.siteRole", role, sizeof(role));
}

/** Nothing left to wait for: roles and bans loaded, or the API refused the player here. */
static bool Roles_Ready(int client)
{
	return (Roles_Available(client) && Bans_Known(client)) || Bans_Restricted(client);
}

Action Roles_OnPreAdminCheck(int client)
{
	if (IsFakeClient(client) || !g_bApi)
	{
		return Plugin_Continue;
	}
	g_bRolesPending[client] = true;
	g_flRolesSince[client] = GetEngineTime();
	if (Roles_Ready(client))
	{
		RequestFrame(Roles_FinishFrame, GetClientUserId(client));
	}
	else
	{
		CreateTimer(0.1, Timer_RolesWait, GetClientUserId(client), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	return Plugin_Handled;
}

public Action Timer_RolesWait(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !g_bRolesPending[client])
	{
		return Plugin_Stop;
	}
	// Wait for both sections; online, the snapshot is on its way, so give it
	// longer before the player joins without them (the ban lookup then retries).
	float wait = TitanAPI_GetState() == TitanApi_Online ? ROLES_WAIT_ONLINE_SECONDS : ROLES_WAIT_SECONDS;
	if (Roles_Ready(client) || GetEngineTime() - g_flRolesSince[client] >= wait)
	{
		Roles_Finish(client);
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

public void Roles_FinishFrame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (client > 0)
	{
		Roles_Finish(client);
	}
}

/**
 * A snapshot arrived: finish a pending admin check once nothing is left to
 * wait for, else re-apply. A snapshot fetched before the session.start is
 * applied carries `bans` as a NOT_PRESENT stub; the wait goes on for the
 * refetch (or its timeout) instead of skipping the ban check.
 */
void Roles_OnPlayerLoaded(int client)
{
	if (g_bRolesPending[client])
	{
		if (Roles_Ready(client))
		{
			Roles_Finish(client);
		}
		return;
	}
	Roles_Apply(client);
	Bans_Check(client, false);
}

static void Roles_Finish(int client)
{
	if (!g_bRolesPending[client] || !IsClientInGame(client))
	{
		return;
	}
	g_bRolesPending[client] = false;
	RunAdminCacheChecks(client);
	Roles_Apply(client);
	if (Bans_Check(client, true))
	{
		return; // kicked
	}
	Roles_CheckLive(client);
	NotifyPostAdminCheck(client);
}

/** Joined without a live `roles` section: log it once with the reason (cached flags stay). */
static void Roles_CheckLive(int client)
{
	if (g_bRolesSkipLogged[client] || Bans_Restricted(client))
	{
		return;
	}
	char error[64];
	JSONObject section = view_as<JSONObject>(TitanAPI_GetJSON(client, "roles"));
	if (section != null)
	{
		if (section.HasKey("error"))
		{
			section.GetString("error", error, sizeof(error));
		}
		bool live = !section.HasKey("error");
		delete section;
		if (live)
		{
			return;
		}
	}
	else if (TitanAPI_GetState() == TitanApi_Online && TitanAPI_IsPlayerFromCache(client))
	{
		return; // joined on the cached copy; the live answer is on its way
	}
	char reason[96];
	if (error[0] != '\0')
	{
		strcopy(reason, sizeof(reason), error);
	}
	else
	{
		switch (TitanAPI_GetState())
		{
			case TitanApi_Degraded: strcopy(reason, sizeof(reason), "API unreachable (timeout or 5xx)");
			case TitanApi_Misconfigured: strcopy(reason, sizeof(reason), "API refused the server (401/403)");
			case TitanApi_Starting: strcopy(reason, sizeof(reason), "API not answered yet");
			default: strcopy(reason, sizeof(reason), "section missing");
		}
	}
	StrCat(reason, sizeof(reason), Roles_Available(client) ? ", cached flags kept" : ", no cached flags");
	g_bRolesSkipLogged[client] = true;
	LogMessage("rolesCheckSkipped: %L joined without a live roles answer (%s)", client, reason);
	if (!Admin_CanEmit())
	{
		return;
	}
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	JSONObject payload = new JSONObject();
	payload.SetString("kind", "rolesCheckSkipped");
	payload.SetString("message", reason);
	payload.SetString("name", name);
	TitanAPI_Emit(client, TITAN_EV_ADMIN_LOG, payload, TITAN_EV_ADMIN_LOG_FLAGS);
	delete payload;
}

#define OWNERS_GROUP "titan-owners" // game/server/setup-admins.sh

/** Merge the website flags into the client's admin (creating a temp admin when needed). */
void Roles_Apply(int client)
{
	if (!Admin_IsHuman(client) || !g_bApi || g_bRolesPending[client])
	{
		return;
	}
	char role[16], flags[32], group[64];
	if (!TitanAPI_GetString(client, "roles.siteRole", role, sizeof(role)))
	{
		return;
	}
	TitanAPI_GetString(client, "roles.flags", flags, sizeof(flags));
	TitanAPI_GetString(client, "roles.group", group, sizeof(group));
	int immunity;
	TitanAPI_GetInt(client, "roles.immunity", immunity);

	// Drop the admin we created earlier (flags may have shrunk or expired).
	if (g_RolesAdmin[client] != INVALID_ADMIN_ID)
	{
		if (GetUserAdmin(client) == g_RolesAdmin[client])
		{
			RemoveAdmin(g_RolesAdmin[client]);
		}
		g_RolesAdmin[client] = INVALID_ADMIN_ID;
	}
	if (flags[0] == '\0' && immunity == 0)
	{
		return;
	}
	AdminId admin = GetUserAdmin(client);
	if (admin == INVALID_ADMIN_ID)
	{
		char name[MAX_NAME_LENGTH];
		GetClientName(client, name, sizeof(name));
		admin = CreateAdmin(name);
		SetUserAdmin(client, admin, true);
		g_RolesAdmin[client] = admin;
	}
	GroupId groupId = group[0] != '\0' ? FindAdmGroup(group) : INVALID_GROUP_ID;
	if (groupId != INVALID_GROUP_ID)
	{
		AdminFlag list[AdminFlags_TOTAL];
		int count = FlagBitsToArray(groupId.GetFlags(), list, sizeof(list));
		for (int i = 0; i < count; i++)
		{
			if (list[i] != Admin_Root)
			{
				admin.SetFlag(list[i], true);
			}
		}
	}
	else
	{
		AdminFlag flag;
		for (int i = 0; flags[i] != '\0'; i++)
		{
			if (flags[i] == 'z')
			{
				continue; // no root tier on the game servers (#1312)
			}
			if (FindFlagByChar(flags[i], flag))
			{
				admin.SetFlag(flag, true);
			}
			else
			{
				LogError("Unknown admin flag '%c' for %N", flags[i], client);
			}
		}
	}
	if (admin.ImmunityLevel < immunity)
	{
		admin.ImmunityLevel = immunity;
	}
	GroupId owners = StrEqual(role, "root") ? FindAdmGroup(OWNERS_GROUP) : INVALID_GROUP_ID;
	if (owners != INVALID_GROUP_ID)
	{
		admin.InheritGroup(owners); // no flags: it allows the owners' commands (#1765)
	}
}

/** The admin cache was rebuilt (sm_reloadadmins): our temp admins are gone, re-apply. */
void Roles_OnAdminCacheRebuilt()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_RolesAdmin[client] = INVALID_ADMIN_ID;
	}
	RequestFrame(Roles_ReapplyAll);
}

public void Roles_ReapplyAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Admin_IsHuman(client) && !g_bRolesPending[client])
		{
			Roles_Apply(client);
		}
	}
}

/** Legacy: `sm_reloadadmins` also refreshes every player's roles from the website. */
public Action Command_ReloadAdmins(int client, const char[] command, int args)
{
	if (!CheckCommandAccess(client, command, ADMFLAG_BAN) || !g_bApi)
	{
		return Plugin_Continue;
	}
	ReplyToCommand(client, "%sRefreshing roles..", client > 0 ? TITAN_TAG_PLAIN : "");
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Admin_IsHuman(i))
		{
			TitanAPI_RefreshPlayer(i, "roles,bans");
		}
	}
	return Plugin_Continue;
}

/** Admin flag bits as letters ("abc..."). */
static void Roles_FlagLetters(int bits, char[] out, int maxlen)
{
	out[0] = '\0';
	int c;
	for (int i = 0; i < view_as<int>(AdminFlags_TOTAL); i++)
	{
		AdminFlag flag = view_as<AdminFlag>(i);
		if ((bits & FlagToBit(flag)) != 0 && FindFlagChar(flag, c))
		{
			Format(out, maxlen, "%s%c", out, c);
		}
	}
}

/** Flags a command needs: its override (admin_overrides.cfg) or its registration. */
int Roles_CommandFlags(const char[] name, int registered)
{
	int flags;
	return GetCommandOverride(name, Override_Command, flags) ? flags : registered;
}

/** A command only owners have (#1765): it asks for root and the group titan-owners allows it. */
bool Roles_IsOwnerCommand(const char[] name)
{
	GroupId owners = FindAdmGroup(OWNERS_GROUP);
	OverrideRule rule;
	return owners != INVALID_GROUP_ID && owners.GetCommandOverride(name, Override_Command, rule) && rule == Command_Allow;
}

/** Admin commands (any flag) `client` may use. */
static int Roles_ReachableCommands(int client)
{
	char name[64];
	int reachable;
	CommandIterator it = new CommandIterator();
	while (it.Next())
	{
		it.GetName(name, sizeof(name));
		int flags = Roles_CommandFlags(name, it.Flags);
		if (flags != 0 && CheckCommandAccess(client, name, flags))
		{
			reachable++;
		}
	}
	delete it;
	return reachable;
}

/**
 * sm_adminflags (#1312): no one holds root (z) here and every admin reaches
 * every admin command but the owners' (#1765). One line per admin in game
 * (Titan+ only players are skipped), the commands that still need root, and a
 * summary that also goes to the SourceMod log.
 */
public Action Command_AdminFlags(int client, int args)
{
	char letters[32], name[64], rootOnly[256];
	GroupId group = FindAdmGroup("titan-admins");
	if (group != INVALID_GROUP_ID)
	{
		Roles_FlagLetters(group.GetFlags(), letters, sizeof(letters));
		ReplyToCommand(client, "adminflags: group titan-admins %s", letters);
	}
	else
	{
		ReplyToCommand(client, "adminflags: group titan-admins not loaded");
	}
	int adminCommands, rootCommands, ownerCommands;
	CommandIterator it = new CommandIterator();
	while (it.Next())
	{
		it.GetName(name, sizeof(name));
		int flags = Roles_CommandFlags(name, it.Flags);
		if (flags == 0)
		{
			continue;
		}
		adminCommands++;
		if ((flags & ADMFLAG_ROOT) != 0)
		{
			if (Roles_IsOwnerCommand(name))
			{
				ownerCommands++;
				continue;
			}
			rootCommands++;
			Format(rootOnly, sizeof(rootOnly), "%s%s%s", rootOnly, rootOnly[0] != '\0' ? ", " : "", name);
		}
	}
	delete it;
	int admins, rootHolders;
	char role[16];
	for (int target = 1; target <= MaxClients; target++)
	{
		int bits = Admin_IsHuman(target) ? GetUserFlagBits(target) : 0;
		if ((bits & ~(ADMFLAG_CUSTOM4 | ADMFLAG_CUSTOM6)) == 0)
		{
			continue;
		}
		admins++;
		if ((bits & ADMFLAG_ROOT) != 0)
		{
			rootHolders++;
		}
		strcopy(role, sizeof(role), "?");
		if (g_bApi)
		{
			TitanAPI_GetString(target, "roles.siteRole", role, sizeof(role));
		}
		Roles_FlagLetters(bits, letters, sizeof(letters));
		AdminId admin = GetUserAdmin(target);
		ReplyToCommand(client, "adminflags: %L flags %s immunity %d role %s root %s commands %d/%d",
			target, letters, admin != INVALID_ADMIN_ID ? admin.ImmunityLevel : 0, role,
			(bits & ADMFLAG_ROOT) != 0 ? "yes" : "no", Roles_ReachableCommands(target), adminCommands);
	}
	ReplyToCommand(client, "adminflags: commands for owners only %d", ownerCommands);
	ReplyToCommand(client, "adminflags: commands needing root %d%s%s", rootCommands, rootCommands > 0 ? ": " : "", rootOnly);
	ReplyToCommand(client, "adminflags: summary admins %d, root holders %d, admin commands %d, needing root %d",
		admins, rootHolders, adminCommands, rootCommands);
	LogMessage("adminflags: summary admins %d, root holders %d, admin commands %d, needing root %d (%L)",
		admins, rootHolders, adminCommands, rootCommands, client);
	return Plugin_Handled;
}
