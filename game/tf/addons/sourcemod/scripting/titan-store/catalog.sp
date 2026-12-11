// titan-store: in-memory shop catalog, synced from `GET /catalog`
// (replaces every `SELECT … FROM store_items` of the legacy shop, rows 25,
// 63, 66–70). A full sync pages through the catalog; afterwards only the
// delta `?since=<rev>` is fetched when the bootstrap `catalog.rev` moves.
// Pages are cached by titan-api (kv) so the shop also opens while degraded.

#define CATALOG_PAGE_SIZE "40"
#define CATALOG_CACHE_SECONDS 86400

ArrayList g_Catalog;        // CatalogItem
StringMap g_CatalogIndex;   // id → index in g_Catalog
int g_iCatalogRev;          // rev of the data in g_Catalog (unix seconds)
int g_iCatalogTargetRev;    // rev being synced
bool g_bCatalogSyncing;
ArrayList g_CatalogBuild;   // full sync in progress

void Catalog_Init()
{
	if (g_Catalog == null)
	{
		g_Catalog = new ArrayList(sizeof(CatalogItem));
		g_CatalogIndex = new StringMap();
	}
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
}

/** Bring the catalog to the bootstrap rev (full sync first, then deltas). */
void Catalog_Sync()
{
	Catalog_Init();
	if (!g_bApi || g_bCatalogSyncing)
	{
		return;
	}
	int rev = 0;
	TitanAPI_GetServerInt("catalog.rev", rev);
	if (g_Catalog.Length > 0 && rev != 0 && rev == g_iCatalogRev)
	{
		return;
	}
	g_bCatalogSyncing = true;
	g_iCatalogTargetRev = rev;
	if (g_Catalog.Length == 0 || g_iCatalogRev == 0)
	{
		delete g_CatalogBuild;
		g_CatalogBuild = new ArrayList(sizeof(CatalogItem));
		Catalog_RequestPage(0, false);
	}
	else
	{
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
	if (delta)
	{
		IntToString(g_iCatalogRev, value, sizeof(value));
		query.SetString("since", value);
	}
	DataPack pack = new DataPack();
	pack.WriteCell(page);
	pack.WriteCell(delta);
	// Full pages are cached for degraded starts; deltas are not (they depend on `since`).
	TitanAPI_Get("/catalog", query, Catalog_OnPage, pack, delta ? 0 : CATALOG_CACHE_SECONDS);
	delete query;
}

static void Catalog_ReadItem(JSONObject json, CatalogItem item)
{
	json.GetString("id", item.id, sizeof(item.id));
	json.GetString("q", item.quality, sizeof(item.quality));
	json.GetString("n", item.name, sizeof(item.name));
	json.GetString("t", item.type, sizeof(item.type));
	json.GetString("f", item.func, sizeof(item.func));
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
	int page = pack.ReadCell();
	bool delta = pack.ReadCell();
	delete pack;

	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("items"))
	{
		if (error[0] != '\0')
		{
			LogMessage("Catalog sync failed (page %d): %s", page, error);
		}
		g_bCatalogSyncing = false;
		delete g_CatalogBuild;
		return;
	}
	int pages = root.GetInt("pages");
	int rev = root.GetInt("rev");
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
	}
	Catalog_Reindex();
	g_iCatalogRev = rev > 0 ? rev : g_iCatalogTargetRev;
	g_bCatalogSyncing = false;
}

/** Delta: upsert a changed item, drop an item no longer sold. */
static void Catalog_Apply(const CatalogItem item, bool gone)
{
	int index;
	bool known = g_CatalogIndex.GetValue(item.id, index);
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
}
