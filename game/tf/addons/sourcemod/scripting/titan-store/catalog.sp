// titan-store: in-memory shop catalog, synced from `GET /catalog`
// (replaces every `SELECT … FROM store_items` of the legacy shop, rows 25,
// 63, 66–70). A full sync pages through the catalog; afterwards only the
// delta `?since=<rev>` is fetched when the bootstrap `catalog.rev` moves.
// Pages are cached by titan-api (kv) so the shop also opens while degraded.
//
// Menus are only ever served from memory (#41): the catalog is kept across map
// changes, filled at plugin start from titan-api's copy of the last full sync
// (no round trip), then brought up to date in the background by a delta, on
// every bootstrap / map start whose rev moved, and on a safety-net timer.

#define CATALOG_PAGE_SIZE "40"
#define CATALOG_CACHE_SECONDS 86400
/** Safety-net delta even when the bootstrap rev did not move (sold counts, a missed bootstrap). */
#define CATALOG_REFRESH_SECONDS 600.0
/** A sync whose answer never came (titan-api reloaded mid-sync) is given up after this long. */
#define CATALOG_SYNC_TIMEOUT 120.0

ArrayList g_Catalog;        // CatalogItem
StringMap g_CatalogIndex;   // id → index in g_Catalog
int g_iCatalogRev;          // rev of the data in g_Catalog (unix seconds)
int g_iCatalogTargetRev;    // rev being synced
bool g_bCatalogSyncing;
ArrayList g_CatalogBuild;   // full sync in progress
int g_iCatalogVersion;      // bumped on every change of g_Catalog (menus drop their sorted lists)

static int s_iSyncSerial;    // answers of a given-up sync are ignored
static float s_fSyncStarted;
static bool s_bSeeding;      // full sync read from titan-api's local copy (empty memory)
static bool s_bSeeded;       // tried once per plugin start (an empty seed must not loop)
static int s_iSeedRev;      // rev every seeded page must share (-1 = none yet)
static Handle s_hRefresh;

void Catalog_Init()
{
	if (g_Catalog == null)
	{
		g_Catalog = new ArrayList(sizeof(CatalogItem));
		g_CatalogIndex = new StringMap();
	}
	if (s_hRefresh == null)
	{
		// Not TIMER_FLAG_NO_MAPCHANGE: the catalog is server-wide and outlives the map.
		s_hRefresh = CreateTimer(CATALOG_REFRESH_SECONDS, Timer_CatalogRefresh, _, TIMER_REPEAT);
	}
}

public Action Timer_CatalogRefresh(Handle timer)
{
	Catalog_Sync(true);
	return Plugin_Continue;
}

int Catalog_Count()
{
	return g_Catalog == null ? 0 : g_Catalog.Length;
}

bool Catalog_Find(const char[] id, CatalogItem item)
{
	int index;
	if (g_CatalogIndex == null || !g_CatalogIndex.GetValue(id, index))
	{
		return false;
	}
	g_Catalog.GetArray(index, item);
	return true;
}

void Catalog_GetAt(int index, CatalogItem item)
{
	g_Catalog.GetArray(index, item);
}

static void Catalog_Reindex()
{
	g_CatalogIndex.Clear();
	CatalogItem item;
	for (int i = 0; i < g_Catalog.Length; i++)
	{
		g_Catalog.GetArray(i, item);
		g_CatalogIndex.SetValue(item.id, i);
	}
	g_iCatalogVersion++;
}

/**
 * Bring the catalog to the bootstrap rev (full sync first, then deltas).
 * force: fetch the delta even when the rev did not move (refresh timer).
 */
void Catalog_Sync(bool force = false)
{
	Catalog_Init();
	if (!g_bApi)
	{
		return;
	}
	if (g_bCatalogSyncing)
	{
		if (GetEngineTime() - s_fSyncStarted < CATALOG_SYNC_TIMEOUT)
		{
			return;
		}
		// The answer never came: start over (s_iSyncSerial drops a late one).
		g_bCatalogSyncing = false;
		delete g_CatalogBuild;
	}
	int rev = 0;
	TitanAPI_GetServerInt("catalog.rev", rev);
	if (!force && g_Catalog.Length > 0 && rev != 0 && rev == g_iCatalogRev)
	{
		return;
	}
	g_bCatalogSyncing = true;
	s_iSyncSerial++;
	s_fSyncStarted = GetEngineTime();
	g_iCatalogTargetRev = rev;
	if (g_Catalog.Length == 0 || g_iCatalogRev == 0)
	{
		delete g_CatalogBuild;
		g_CatalogBuild = new ArrayList(sizeof(CatalogItem));
		// Nothing in memory (plugin start): the last full sync titan-api kept
		// opens the shop at once; a live delta follows when it is built.
		s_bSeeding = g_Catalog.Length == 0 && !s_bSeeded;
		s_bSeeded = true;
		s_iSeedRev = -1;
		Catalog_RequestPage(0, false);
	}
	else
	{
		s_bSeeding = false;
		Catalog_RequestPage(0, true);
	}
}

static void Catalog_RequestPage(int page, bool delta)
{
	StringMap query = new StringMap();
	char value[16];
	IntToString(page, value, sizeof(value));
	query.SetString("page", value);
	query.SetString("limit", CATALOG_PAGE_SIZE);
	query.SetString("gems", "1"); // this plugin shows prices in gems (#233)
	if (delta)
	{
		IntToString(g_iCatalogRev, value, sizeof(value));
		query.SetString("since", value);
	}
	DataPack pack = new DataPack();
	pack.WriteCell(s_iSyncSerial);
	pack.WriteCell(page);
	pack.WriteCell(delta);
	// Full pages are cached for degraded starts; deltas are not (they depend on `since`).
	// While seeding, a cached full page answers locally (next frame, no round trip).
	int fresh = !delta && s_bSeeding ? CATALOG_CACHE_SECONDS : 0;
	TitanAPI_Get("/catalog", query, Catalog_OnPage, pack, delta ? 0 : CATALOG_CACHE_SECONDS, 0, fresh);
	delete query;
}

static void Catalog_ReadItem(JSONObject json, CatalogItem item)
{
	json.GetString("id", item.id, sizeof(item.id));
	json.GetString("q", item.quality, sizeof(item.quality));
	json.GetString("n", item.name, sizeof(item.name));
	json.GetString("t", item.type, sizeof(item.type));
	json.GetString("f", item.func, sizeof(item.func));
	item.cur = Store_ReadCurrency(json, "cur");
	item.price = json.GetInt("p");
	item.sale = json.GetFloat("s");
	item.slot = json.GetInt("l");
	item.sold = json.GetInt("sold");
	item.at = json.GetInt("at");
	// Optional keys (absent on items without a level or a base item).
	item.lmin = json.HasKey("lmin") ? json.GetInt("lmin") : 0;
	item.lmax = json.HasKey("lmax") ? json.GetInt("lmax") : 0;
	item.parent[0] = '\0';
	if (json.HasKey("pid"))
	{
		json.GetString("pid", item.parent, sizeof(item.parent));
	}
}

public void Catalog_OnPage(int httpStatus, JSON body, const char[] error, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int serial = pack.ReadCell();
	int page = pack.ReadCell();
	bool delta = pack.ReadCell();
	delete pack;
	if (serial != s_iSyncSerial)
	{
		return; // a sync that was given up
	}

	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("items"))
	{
		if (error[0] != '\0')
		{
			LogMessage("Catalog sync failed (page %d): %s", page, error);
		}
		g_bCatalogSyncing = false;
		s_bSeeding = false;
		delete g_CatalogBuild;
		return;
	}
	if (page == 0 && root.HasKey("categories"))
	{
		// The website shop's categories for Browse Shop (#1322).
		JSONArray categories = view_as<JSONArray>(root.Get("categories"));
		Categories_Read(categories);
		delete categories;
	}
	int pages = root.GetInt("pages");
	int rev = root.GetInt("rev");
	if (s_bSeeding && !delta)
	{
		if (s_iSeedRev == -1)
		{
			s_iSeedRev = rev;
		}
		else if (rev != s_iSeedRev)
		{
			// Pages kept from different syncs may overlap or miss items: fetch them all live.
			s_bSeeding = false;
			g_CatalogBuild.Clear();
			Catalog_RequestPage(0, false);
			return;
		}
	}
	JSONArray items = view_as<JSONArray>(root.Get("items"));
	CatalogItem item;
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject json = view_as<JSONObject>(items.Get(i));
		Catalog_ReadItem(json, item);
		bool gone = json.HasKey("gone") && json.GetBool("gone");
		delete json;
		if (delta)
		{
			Catalog_Apply(item, gone);
		}
		else if (!gone)
		{
			g_CatalogBuild.PushArray(item);
		}
	}
	delete items;

	if (page + 1 < pages)
	{
		Catalog_RequestPage(page + 1, delta);
		return;
	}
	if (!delta)
	{
		delete g_Catalog;
		g_Catalog = g_CatalogBuild;
		g_CatalogBuild = null;
		Inspect_ForgetAll();
	}
	Catalog_Reindex();
	g_iCatalogRev = rev > 0 ? rev : g_iCatalogTargetRev;
	g_bCatalogSyncing = false;
	if (s_bSeeding)
	{
		// The seed may be up to a day old: catch up with the live delta now.
		s_bSeeding = false;
		Catalog_Sync(true);
		return;
	}
	// The old wait of the first shop page; nobody waits on it now.
	TitanPerf_Log("shop-page", "bg", s_fSyncStarted);
}

/** Delta: upsert a changed item, drop an item no longer sold. */
static void Catalog_Apply(const CatalogItem item, bool gone)
{
	int index;
	bool known = g_CatalogIndex.GetValue(item.id, index);
	// Its description may have changed too: the next inspect reads it again.
	Inspect_Forget(item.id);
	if (gone)
	{
		if (known)
		{
			g_Catalog.Erase(index);
			Catalog_Reindex();
		}
		return;
	}
	if (known)
	{
		g_Catalog.SetArray(index, item);
	}
	else
	{
		g_CatalogIndex.SetValue(item.id, g_Catalog.PushArray(item));
	}
	g_iCatalogVersion++;
}
