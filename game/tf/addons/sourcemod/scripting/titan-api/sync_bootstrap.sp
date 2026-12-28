// titan-api: the bootstrap (§7.3): event types, tuning and the server's flat values, from the API,
// the kv table or configs/titan/bootstrap.default.json (§7.5).

void Sync_RequestBootstrap()
{
	g_iNextBootstrap = 0;
	GetCurrentMap(g_sMap, sizeof(g_sMap));
}

/** When to ask again, from `wall`: every 5 minutes, and soon after the community week in hand ends. */
int Sync_NextBootstrap(int wall)
{
	char value[16];
	int left = -1;
	if (g_ServerFlat.GetString("community.week.expiresAt", value, sizeof(value)))
	{
		left = StringToInt(value) - TitanAPI_NowInternal();
	}
	// Spread, so the servers do not all ask in the same second.
	return wall + BootstrapWait(left, GetRandomInt(15, 45), BOOTSTRAP_SECONDS);
}

void Sync_FetchBootstrap()
{
	if (g_bBootstrapInFlight || !Config_IsUsable())
	{
		return;
	}
	char url[URL_LEN], etag[128];
	Config_Url("/bootstrap", url, sizeof(url));
	HTTPRequest request = new HTTPRequest(url);
	Config_Authorize(request);
	request.Timeout = g_iTimeout;
	if (g_ServerSections != null && Store_KvGetEtag("bootstrap", etag, sizeof(etag)) && g_ServerFlat.Size > 0) // a 304 has no live sections (#4042)
	{
		request.SetHeader("If-None-Match", "%s", etag);
	}
	g_bBootstrapInFlight = true;
	request.Get(OnBootstrapResponse);
}

public void OnBootstrapResponse(HTTPResponse response, any value, const char[] error)
{
	g_bBootstrapInFlight = false;
	if (error[0] != '\0')
	{
		return;
	}
	int status = view_as<int>(response.Status);
	if (status == 304)
	{
		return;
	}
	if (IsAuthFailure(response, status))
	{
		Sync_OnAuthFailure(status);
		return;
	}
	if (status != 200 || !IsJsonResponse(response))
	{
		return;
	}
	JSONObject data = view_as<JSONObject>(response.Data);
	if (data == null)
	{
		return;
	}
	char etag[128];
	if (!response.GetHeader("ETag", etag, sizeof(etag)))
	{
		etag[0] = '\0';
	}
	Sync_ApplyBootstrap(data, etag);
}

static void Sync_ApplyBootstrap(JSONObject data, const char[] etag)
{
	char key[PATH_LEN], value[VALUE_LEN], kvKey[PATH_LEN + 8];
	Store_Begin();
	JSONObject api = view_as<JSONObject>(data.Get("api"));
	if (api != null)
	{
		JSONObject events = view_as<JSONObject>(api.Get("events"));
		if (events != null)
		{
			g_Types.Clear();
			Store_KvDeletePrefix("type:");
			char cls[24], entry[96];
			JSONObjectKeys keys = events.Keys();
			while (keys.ReadKey(key, sizeof(key)))
			{
				JSONObject def = view_as<JSONObject>(events.Get(key));
				if (def == null)
				{
					continue;
				}
				def.GetString("class", cls, sizeof(cls));
				Format(entry, sizeof(entry), "%s|%d|%d|%d", cls, def.GetBool("immediate") ? 1 : 0,
					def.GetBool("serverScoped") ? 1 : 0, def.GetInt("v"));
				g_Types.SetString(key, entry);
				Format(kvKey, sizeof(kvKey), "type:%s", key);
				Store_KvSet(kvKey, entry);
				delete def;
			}
			delete keys;
			delete events;
		}
		JSONObject tuning = view_as<JSONObject>(api.Get("tuning"));
		if (tuning != null)
		{
			Sync_ApplyTuning(tuning);
			delete tuning;
		}
		delete api;
	}
	JSONObject flat = view_as<JSONObject>(data.Get("flat"));
	if (flat != null)
	{
		g_ServerFlat.Clear();
		Store_KvDeletePrefix("srv:");
		JSONObjectKeys keys = flat.Keys();
		while (keys.ReadKey(key, sizeof(key)))
		{
			flat.GetString(key, value, sizeof(value));
			g_ServerFlat.SetString(key, value);
			Format(kvKey, sizeof(kvKey), "srv:%s", key);
			Store_KvSet(kvKey, value);
		}
		delete keys;
		delete flat;
	}
	Store_KvSet("bootstrap", "1", etag);
	Store_Commit();

	delete g_ServerSections;
	g_ServerSections = view_as<JSONObject>(data.Get("sections"));
	if (data.HasKey("serverTime"))
	{
		Clock_Sync(data.GetInt("serverTime"));
	}
	Call_StartForward(g_fwdBootstrap);
	Call_Finish();
}

/** Plugin start: the last bootstrap from kv, else configs/titan/bootstrap.default.json (§7.5). */
void Sync_LoadCachedBootstrap()
{
	char key[PATH_LEN + 8], value[VALUE_LEN];
	DBStatement stmt = Store_Prepare("SELECT k, v FROM kv WHERE substr(k, 1, 5) = 'type:' OR substr(k, 1, 4) = 'srv:'");
	if (stmt != null)
	{
		if (Store_Exec(stmt))
		{
			while (SQL_FetchRow(stmt))
			{
				SQL_FetchString(stmt, 0, key, sizeof(key));
				SQL_FetchString(stmt, 1, value, sizeof(value));
				if (strncmp(key, "type:", 5) == 0)
				{
					g_Types.SetString(key[5], value);
				}
				else
				{
					g_ServerFlat.SetString(key[4], value);
				}
			}
		}
		delete stmt;
	}
	if (g_ServerFlat.Size == 0)
	{
		char path[PLATFORM_MAX_PATH];
		BuildPath(Path_SM, path, sizeof(path), "configs/titan/bootstrap.default.json");
		if (FileExists(path))
		{
			JSONObject defaults = JSONObject.FromFile(path);
			if (defaults != null)
			{
				JSONObject flat = view_as<JSONObject>(defaults.Get("flat"));
				if (flat != null)
				{
					JSONObjectKeys keys = flat.Keys();
					while (keys.ReadKey(key, sizeof(key)))
					{
						flat.GetString(key, value, sizeof(value));
						g_ServerFlat.SetString(key, value);
					}
					delete keys;
					delete flat;
				}
				delete defaults;
			}
		}
	}
	Outbox_RefreshCount();
	if (g_ServerFlat.Size > 0)
	{
		Call_StartForward(g_fwdBootstrap);
		Call_Finish();
	}
}
