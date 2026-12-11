// titan-api: configs/titan/api.cfg (gitignored; template api.example.cfg), §3.
// The token is read from the file only (never a cvar, never logged). The
// `titan_api_url` cvar may only point at the api.cfg host or a host listed in
// api.cfg `allowed_hosts` (the Bearer token is never sent to a host that came
// from a cvar alone); every effective base_url change is logged (LogAction).

static char s_sAppliedUrl[URL_LEN];

/** Host[:port] of an http(s) URL, lower-case ("" when malformed). */
static void Config_HostOf(const char[] url, char[] host, int maxlen)
{
	host[0] = '\0';
	int start = StrContains(url, "://");
	if (start == -1)
	{
		return;
	}
	strcopy(host, maxlen, url[start + 3]);
	int slash = FindCharInString(host, '/');
	if (slash != -1)
	{
		host[slash] = '\0';
	}
	for (int i = 0; host[i] != '\0'; i++)
	{
		host[i] = CharToLower(host[i]);
	}
}

/** The cvar host equals the file's host or is in its comma/space separated allow-list. */
static bool Config_HostAllowed(const char[] overrideUrl, const char[] fileUrl, const char[] allowed)
{
	char host[256], fileHost[256];
	Config_HostOf(overrideUrl, host, sizeof(host));
	Config_HostOf(fileUrl, fileHost, sizeof(fileHost));
	if (host[0] == '\0')
	{
		return false;
	}
	if (StrEqual(host, fileHost))
	{
		return true;
	}
	char list[16][128];
	char normalized[512];
	strcopy(normalized, sizeof(normalized), allowed);
	ReplaceString(normalized, sizeof(normalized), " ", ",");
	int n = ExplodeString(normalized, ",", list, sizeof(list), sizeof(list[]));
	for (int i = 0; i < n; i++)
	{
		TrimString(list[i]);
		if (list[i][0] != '\0' && StrEqual(host, list[i], false))
		{
			return true;
		}
	}
	return false;
}

void Config_Load()
{
	g_sBaseUrl[0] = '\0';
	g_sToken[0] = '\0';
	g_bAllowInsecure = false;
	g_iTimeout = 10;
	g_bHibernation = false;

	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "configs/titan/api.cfg");
	KeyValues kv = new KeyValues("TitanAPI");
	if (!FileExists(path) || !kv.ImportFromFile(path))
	{
		delete kv;
		SetApiState(TitanApi_Misconfigured, "configs/titan/api.cfg missing (copy api.example.cfg)");
		return;
	}
	kv.GetString("base_url", g_sBaseUrl, sizeof(g_sBaseUrl), "");
	kv.GetString("token", g_sToken, sizeof(g_sToken), "");
	g_bAllowInsecure = kv.GetNum("allow_insecure", 0) != 0;
	g_iTimeout = kv.GetNum("timeout", 10);
	g_bHibernation = kv.GetNum("hibernation", 0) != 0;
	char allowed[512];
	kv.GetString("allowed_hosts", allowed, sizeof(allowed), "");
	delete kv;

	char override[URL_LEN];
	g_cvUrl.GetString(override, sizeof(override));
	TrimString(override);
	if (override[0] != '\0')
	{
		if (Config_HostAllowed(override, g_sBaseUrl, allowed))
		{
			strcopy(g_sBaseUrl, sizeof(g_sBaseUrl), override);
		}
		else
		{
			LogError("%s titan_api_url \"%s\" ignored: its host is neither the api.cfg host nor in api.cfg allowed_hosts", PLUGIN_TAG, override);
		}
	}
	TrimString(g_sBaseUrl);
	TrimString(g_sToken);
	int len = strlen(g_sBaseUrl);
	while (len > 0 && g_sBaseUrl[len - 1] == '/')
	{
		g_sBaseUrl[--len] = '\0';
	}
	if (g_iTimeout < 2 || g_iTimeout > 60)
	{
		g_iTimeout = 10;
	}
	if (!StrEqual(s_sAppliedUrl, g_sBaseUrl))
	{
		if (s_sAppliedUrl[0] != '\0')
		{
			LogAction(-1, -1, "%s API base_url changed from \"%s\" to \"%s\"", PLUGIN_TAG, s_sAppliedUrl, g_sBaseUrl);
		}
		strcopy(s_sAppliedUrl, sizeof(s_sAppliedUrl), g_sBaseUrl);
	}

	if (g_sBaseUrl[0] == '\0')
	{
		SetApiState(TitanApi_Misconfigured, "base_url is empty");
		return;
	}
	if (StrContains(g_sBaseUrl, "https://", false) != 0
		&& !(g_bAllowInsecure && StrContains(g_sBaseUrl, "http://", false) == 0))
	{
		SetApiState(TitanApi_Misconfigured, "base_url must be https (or set allow_insecure for local dev)");
		return;
	}
	if (strlen(g_sToken) < 16 || StrContains(g_sToken, "gs_") != 0 || StrContains(g_sToken, "xxxxxxxx") != -1)
	{
		SetApiState(TitanApi_Misconfigured, "token missing or still the placeholder");
		return;
	}
	if (g_State == TitanApi_Misconfigured)
	{
		// A fixed config is probed right away; the probe sets the state.
		g_State = TitanApi_Starting;
	}
}

bool Config_IsUsable()
{
	return g_sBaseUrl[0] != '\0' && g_sToken[0] != '\0' && g_State != TitanApi_Misconfigured;
}

/** Hibernation stops timers and HTTP callbacks; titan-api disables it unless allowed (§4.3). */
void Config_ApplyHibernation()
{
	if (g_bHibernation)
	{
		return;
	}
	ConVar cv = FindConVar("tf_allow_server_hibernation");
	if (cv != null)
	{
		cv.SetInt(0);
	}
}

/** Fingerprint for status output: first 6 hex chars of sha256(token). */
void Config_TokenFingerprint(char[] out, int maxlen)
{
	if (g_sToken[0] == '\0')
	{
		strcopy(out, maxlen, "none");
		return;
	}
	char hex[72];
	Sha256Hex(g_sToken, hex, sizeof(hex));
	hex[6] = '\0';
	strcopy(out, maxlen, hex);
}

/** Authorization + JSON headers on a request (token never logged). */
void Config_Authorize(HTTPRequest request)
{
	request.SetHeader("Authorization", "Bearer %s", g_sToken);
	request.SetHeader("Accept", "application/json");
	request.SetHeader("User-Agent", "titan-api/%s", TITAN_VERSION);
}

/** base_url + path (path starts with '/'). */
void Config_Url(const char[] path, char[] url, int maxlen)
{
	Format(url, maxlen, "%s%s", g_sBaseUrl, path);
}
