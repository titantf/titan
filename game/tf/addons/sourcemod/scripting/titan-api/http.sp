// titan-api: generic reads, TitanAPI_Get (§7.4). GET relative to base_url with
// the server token; query values are percent-encoded by ripext. Optional
// SQLite cache (kv 'get:<path>?<sorted query>') served while degraded.

static char s_Body[16384];

static void Http_CacheKey(const char[] path, StringMap query, char[] key, int maxlen)
{
	Format(key, maxlen, "get:%s", path);
	if (query == null || query.Size == 0)
	{
		return;
	}
	ArrayList names = new ArrayList(ByteCountToCells(64));
	StringMapSnapshot snap = query.Snapshot();
	char name[64], value[256];
	for (int i = 0; i < snap.Length; i++)
	{
		snap.GetKey(i, name, sizeof(name));
		names.PushString(name);
	}
	delete snap;
	names.SortCustom(Http_SortStrings);
	for (int i = 0; i < names.Length; i++)
	{
		names.GetString(i, name, sizeof(name));
		query.GetString(name, value, sizeof(value));
		StrCat(key, maxlen, i == 0 ? "?" : "&");
		StrCat(key, maxlen, name);
		StrCat(key, maxlen, "=");
		StrCat(key, maxlen, value);
	}
	delete names;
}

public int Http_SortStrings(int index1, int index2, Handle array, Handle hndl)
{
	char a[64], b[64];
	ArrayList list = view_as<ArrayList>(array);
	list.GetString(index1, a, sizeof(a));
	list.GetString(index2, b, sizeof(b));
	return strcmp(a, b);
}

/** Call a TitanHttpCallback (dropped if its plugin is gone). */
static void Http_Call(PrivateForward fwd, int status, JSON body, const char[] error, any data)
{
	if (fwd.FunctionCount > 0)
	{
		Call_StartForward(fwd);
		Call_PushCell(status);
		Call_PushCell(body);
		Call_PushString(error);
		Call_PushCell(data);
		Call_Finish();
	}
}

static JSON Http_Parse(const char[] text)
{
	if (text[0] == '[')
	{
		return JSONArray.FromString(text);
	}
	if (text[0] == '{')
	{
		return JSONObject.FromString(text);
	}
	return null;
}

void Http_Get(Handle plugin, const char[] path, StringMap query, Function fn, any data, int cacheSeconds, int waitSeconds)
{
	PrivateForward fwd = new PrivateForward(ET_Ignore, Param_Cell, Param_Cell, Param_String, Param_Cell);
	fwd.AddFunction(plugin, fn);
	char cacheKey[512];
	Http_CacheKey(path, query, cacheKey, sizeof(cacheKey));

	bool offline = g_State == TitanApi_Degraded || g_State == TitanApi_Misconfigured || !Config_IsUsable();
	if (offline || path[0] != '/')
	{
		JSON cached = null;
		if (cacheSeconds > 0 && Store_KvGet(cacheKey, s_Body, sizeof(s_Body), 86400))
		{
			cached = Http_Parse(s_Body);
		}
		Http_Call(fwd, cached != null ? 200 : 0, cached, cached != null ? "" : "offline", data);
		delete cached;
		delete fwd;
		return;
	}

	char url[URL_LEN];
	Config_Url(path, url, sizeof(url));
	HTTPRequest request = new HTTPRequest(url);
	Config_Authorize(request);
	request.Timeout = waitSeconds > 0 ? waitSeconds + 10 : g_iTimeout;
	if (query != null && query.Size > 0)
	{
		StringMapSnapshot snap = query.Snapshot();
		char name[64], value[256];
		for (int i = 0; i < snap.Length; i++)
		{
			snap.GetKey(i, name, sizeof(name));
			query.GetString(name, value, sizeof(value));
			request.AppendQueryParam(name, "%s", value);
		}
		delete snap;
	}
	if (waitSeconds > 0)
	{
		request.AppendQueryParam("wait", "%d", waitSeconds);
	}
	DataPack pack = new DataPack();
	pack.WriteCell(fwd);
	pack.WriteCell(data);
	pack.WriteCell(cacheSeconds);
	pack.WriteString(cacheKey);
	request.Get(OnHttpGetResponse, pack);
}

public void OnHttpGetResponse(HTTPResponse response, any value, const char[] error)
{
	DataPack pack = view_as<DataPack>(value);
	pack.Reset();
	PrivateForward fwd = view_as<PrivateForward>(pack.ReadCell());
	any data = pack.ReadCell();
	int cacheSeconds = pack.ReadCell();
	char cacheKey[512];
	pack.ReadString(cacheKey, sizeof(cacheKey));
	delete pack;

	if (error[0] != '\0')
	{
		JSON cached = null;
		if (cacheSeconds > 0 && Store_KvGet(cacheKey, s_Body, sizeof(s_Body), 86400))
		{
			cached = Http_Parse(s_Body);
		}
		Http_Call(fwd, cached != null ? 200 : 0, cached, error, data);
		delete cached;
		delete fwd;
		return;
	}
	int status = view_as<int>(response.Status);
	JSON body = null;
	// Only statuses that carry JSON are read (§4.7: Data raises on non-JSON bodies).
	if ((status == 200 || status == 400 || status == 404 || status == 409 || status == 429)
		&& IsJsonResponse(response))
	{
		body = response.Data;
	}
	if (status == 200 && body != null && cacheSeconds > 0
		&& body.ToString(s_Body, sizeof(s_Body), JSON_COMPACT))
	{
		Store_KvSet(cacheKey, s_Body);
	}
	// Only an unusable TOKEN trips the breaker; a business 403
	// (FORBIDDEN_CAPABILITY, NOT_PRESENT, ROLE …) is the caller's answer.
	if (IsAuthFailure(response, status))
	{
		Sync_OnAuthFailure(status);
	}
	Http_Call(fwd, status, body, "", data);
	delete fwd;
}
