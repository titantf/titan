// titan-partner: titan.tf staff as SourceMod admins (titantf/titan#57).
//
// On partner servers titan trusts (Renown and its Attack on Teufort servers),
// titan staff turn `titanStaff` on for the server on titan.tf. The plugin then
// makes titan's mods, admins and root SourceMod admins here, with the flags
// they hold on titan's own servers (admins get a to t, never z), so nobody
// hand-edits admins_simple.ini for them.
//
// The list comes from a signed GET (`/api/partner/v1/staff`, the payload is
// the empty string) at every map start and every `refreshSeconds` the API
// names (5 minutes). When it changes, the admin cache is rebuilt: new staff get
// their flags, removed staff lose them. The admins are added in
// OnRebuildAdminCache next to the server's own (admins_simple.ini, admins.cfg,
// other plugins): an admin the server already has keeps its flags and gains
// titan's. titan.tf not answering keeps the last list; a 401 (key revoked) or
// `enabled: false` empties it. `titan_partner_admins 0` turns it off here.

#define STAFF_MAX 128
/** sha256 of the empty payload the staff GET is signed with. */
#define STAFF_EMPTY_SHA256 "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
#define STAFF_RETRY 60

enum struct StaffAdmin
{
	char steamId3[32];
	char flags[32];
	int immunity;
	char name[64];
}

static ArrayList g_hStaff;
static char g_sStaffApplied[16384];
static char g_sStaffNext[16384];
static bool g_bStaffKnown;
static bool g_bStaffEnabled;
static bool g_bStaffInFlight;
static int g_iStaffNextFetch;
static int g_iStaffRefresh = 300;
static int g_iStaffLastStatus = -1;

void Staff_Init()
{
	g_hStaff = new ArrayList(sizeof(StaffAdmin));
}

int Staff_Count()
{
	return g_hStaff.Length;
}

/** From Timer_Tick: asks titan.tf again once the refresh time has passed. */
void Staff_Tick()
{
	if (GetTime() >= g_iStaffNextFetch)
	{
		Staff_Fetch();
	}
}

/** Asks titan.tf for its staff now (map start, key or convar change, refresh). */
void Staff_Fetch()
{
	if (g_bStaffInFlight)
	{
		return;
	}
	g_iStaffNextFetch = GetTime() + g_iStaffRefresh;
	if (!g_bKeyOk)
	{
		// No key (or a titan server): nothing to say unless titan's staff were admins.
		if (Staff_Count() > 0)
		{
			Staff_Set(null, false);
		}
		return;
	}
	if (!g_cvAdmins.BoolValue)
	{
		Staff_Set(null, false);
		return;
	}
	char url[256];
	g_cvUrl.GetString(url, sizeof(url));
	if (ReplaceString(url, sizeof(url), "/xp-reports", "/staff") == 0)
	{
		LogError("titan_partner_url does not end in /xp-reports: Titan staff admins are not fetched");
		return;
	}
	char timestamp[16];
	IntToString(GetTime(), timestamp, sizeof(timestamp));
	char canonical[192];
	FormatEx(canonical, sizeof(canonical), "titan-partner-v1\n%s\n%s\n%s", g_sPartnerId, timestamp, STAFF_EMPTY_SHA256);
	char signature[65];
	HmacSha256Hex(g_sKeyHash, canonical, signature, sizeof(signature));

	HTTPRequest request = new HTTPRequest(url);
	request.SetHeader("Authorization", "Bearer tpk_%s", g_sPartnerId);
	request.SetHeader("x-titan-timestamp", "%s", timestamp);
	request.SetHeader("x-titan-signature", "%s", signature);
	request.Timeout = 20;
	g_bStaffInFlight = true;
	request.Get(OnStaffResponse);
}

static bool Staff_IsJson(HTTPResponse response)
{
	char contentType[96];
	return response.GetHeader("Content-Type", contentType, sizeof(contentType))
		&& StrContains(contentType, "json", false) != -1;
}

public void OnStaffResponse(HTTPResponse response, any value, const char[] error)
{
	g_bStaffInFlight = false;
	if (error[0] != '\0')
	{
		if (g_iStaffLastStatus != 0)
		{
			LogError("titan.tf did not answer the staff list (%s): Titan staff admins stay as they are", error);
		}
		g_iStaffLastStatus = 0;
		g_iStaffNextFetch = GetTime() + STAFF_RETRY;
		return;
	}
	int status = view_as<int>(response.Status);
	bool changed = status != g_iStaffLastStatus;
	g_iStaffLastStatus = status;
	if (status == 401)
	{
		if (changed)
		{
			LogError("titan.tf did not accept the partner key for the staff list (401): Titan staff admins removed");
		}
		Staff_Set(null, false);
		return;
	}
	JSONObject data = null;
	if (status == 200 && Staff_IsJson(response))
	{
		data = view_as<JSONObject>(response.Data);
	}
	if (data == null)
	{
		if (changed)
		{
			LogError("titan.tf answered %d to the staff list: Titan staff admins stay as they are", status);
		}
		g_iStaffNextFetch = GetTime() + STAFF_RETRY;
		return;
	}
	int refresh = data.GetInt("refreshSeconds");
	g_iStaffRefresh = refresh < 60 ? 60 : (refresh > 3600 ? 3600 : refresh);
	g_iStaffNextFetch = GetTime() + g_iStaffRefresh;
	bool enabled = data.GetBool("enabled");
	ArrayList fresh = new ArrayList(sizeof(StaffAdmin));
	JSONArray admins = view_as<JSONArray>(data.Get("admins"));
	if (admins != null)
	{
		for (int i = 0; i < admins.Length && fresh.Length < STAFF_MAX; i++)
		{
			StaffAdmin entry;
			JSONObject row = view_as<JSONObject>(admins.Get(i));
			row.GetString("steamId3", entry.steamId3, sizeof(entry.steamId3));
			row.GetString("flags", entry.flags, sizeof(entry.flags));
			row.GetString("name", entry.name, sizeof(entry.name));
			entry.immunity = row.GetInt("immunity");
			delete row;
			if (enabled && strncmp(entry.steamId3, "[U:1:", 5) == 0 && entry.flags[0] != '\0')
			{
				fresh.PushArray(entry);
			}
		}
		delete admins;
	}
	Staff_Set(fresh, enabled);
	delete fresh;
}

/** Takes a new list (null: none). Rebuilds the admin cache only when it changed. */
static void Staff_Set(ArrayList fresh, bool enabled)
{
	int count = fresh == null ? 0 : fresh.Length;
	int pos = 0;
	g_sStaffNext[0] = '\0';
	StaffAdmin entry;
	for (int i = 0; i < count; i++)
	{
		fresh.GetArray(i, entry);
		pos += FormatEx(g_sStaffNext[pos], sizeof(g_sStaffNext) - pos, "%s %s %d %s;", entry.steamId3, entry.flags, entry.immunity, entry.name);
	}
	bool listChanged = !StrEqual(g_sStaffNext, g_sStaffApplied);
	bool stateChanged = !g_bStaffKnown || enabled != g_bStaffEnabled;
	g_bStaffKnown = true;
	g_bStaffEnabled = enabled;
	if (listChanged)
	{
		strcopy(g_sStaffApplied, sizeof(g_sStaffApplied), g_sStaffNext);
		g_hStaff.Clear();
		for (int i = 0; i < count; i++)
		{
			fresh.GetArray(i, entry);
			g_hStaff.PushArray(entry);
		}
		// Every admin source runs again (OnRebuildAdminCache below adds titan's)
		// and the players in game are checked again.
		DumpAdminCache(AdminCache_Admins, true);
	}
	if (!(listChanged || stateChanged))
	{
		return;
	}
	if (enabled)
	{
		LogMessage("titan-partner: %d titan.tf staff are SourceMod admins on this server", count);
	}
	else
	{
		LogMessage("titan-partner: titan.tf staff are not admins on this server (off on titan.tf, titan_partner_admins 0 or no key)");
	}
}

public void OnRebuildAdminCache(AdminCachePart part)
{
	if (part != AdminCache_Admins || g_hStaff == null)
	{
		return;
	}
	StaffAdmin entry;
	AdminFlag flag;
	for (int i = 0; i < g_hStaff.Length; i++)
	{
		g_hStaff.GetArray(i, entry);
		AdminId admin = FindAdminByIdentity(AUTHMETHOD_STEAM, entry.steamId3);
		if (admin == INVALID_ADMIN_ID)
		{
			admin = CreateAdmin(entry.name);
			if (!admin.BindIdentity(AUTHMETHOD_STEAM, entry.steamId3))
			{
				RemoveAdmin(admin);
				continue;
			}
		}
		for (int c = 0; entry.flags[c] != '\0'; c++)
		{
			// Never root here, whatever the answer says.
			if (entry.flags[c] != 'z' && FindFlagByChar(entry.flags[c], flag))
			{
				admin.SetFlag(flag, true);
			}
		}
		if (admin.ImmunityLevel < entry.immunity)
		{
			admin.ImmunityLevel = entry.immunity;
		}
	}
}

/** One line for sm_titan_partner. */
void Staff_Status(int client)
{
	if (!g_cvAdmins.BoolValue)
	{
		ReplyToCommand(client, "[titan-partner] Titan staff admins: off here (titan_partner_admins 0)");
		return;
	}
	ReplyToCommand(client, "[titan-partner] Titan staff admins: %s, %d admin(s), last answer %d, next check in %d s",
		g_bStaffEnabled ? "on" : "off on titan.tf", Staff_Count(), g_iStaffLastStatus, g_iStaffNextFetch > GetTime() ? g_iStaffNextFetch - GetTime() : 0);
}
