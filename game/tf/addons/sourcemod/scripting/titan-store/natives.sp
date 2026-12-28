// titan-store: natives of include/titan/store.inc (used by titan-items'
// inventory "Use" button and the store hub).

void Natives_Register()
{
	CreateNative("TitanStore_UseItem", Native_UseItem);
	CreateNative("TitanStore_OpenShop", Native_OpenShop);
	CreateNative("TitanStore_InspectItem", Native_InspectItem);
	CreateNative("TitanStore_FindItem", Native_FindItem);
}

static bool Natives_ValidClient(int client)
{
	if (!Store_IsHuman(client))
	{
		ThrowNativeError(SP_ERROR_NATIVE, "Invalid client %d", client);
		return false;
	}
	return true;
}

public any Native_UseItem(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (!Natives_ValidClient(client))
	{
		return false;
	}
	char inventoryId[32], fn[48], name[96], quality[24];
	GetNativeString(2, inventoryId, sizeof(inventoryId));
	GetNativeString(3, fn, sizeof(fn));
	GetNativeString(4, name, sizeof(name));
	GetNativeString(5, quality, sizeof(quality));
	return Use_Start(client, inventoryId, fn, name, quality);
}

public any Native_OpenShop(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (Natives_ValidClient(client))
	{
		Menus_ShowMain(client);
	}
	return 0;
}

public any Native_InspectItem(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (!Natives_ValidClient(client))
	{
		return false;
	}
	char id[STORE_ID_LEN];
	GetNativeString(2, id, sizeof(id));
	CatalogItem item;
	if (!Catalog_Find(id, item))
	{
		return false;
	}
	g_sCategory[client][0] = '\0'; // Back: the main menu, not the list of an earlier visit (#4295)
	Inspect_Show(client, id);
	return true;
}

/** Function → item id of s_sFindType, rebuilt when the catalog changed. */
static StringMap s_FindIndex;
static char s_sFindType[48];
static int s_iFindVersion = -1;

static void Natives_IndexType(const char[] type)
{
	if (s_FindIndex != null && s_iFindVersion == g_iCatalogVersion && StrEqual(type, s_sFindType))
	{
		return;
	}
	delete s_FindIndex;
	s_FindIndex = new StringMap();
	s_iFindVersion = g_iCatalogVersion;
	strcopy(s_sFindType, sizeof(s_sFindType), type);
	CatalogItem item;
	for (int i = 0; i < Catalog_Count(); i++)
	{
		Catalog_GetAt(i, item);
		// The callers show a price in credits (#233).
		if (item.cur == CURRENCY_CREDITS && item.func[0] != '\0' && StrEqual(item.type, type))
		{
			// The first item with a function wins, so its price does not jump.
			s_FindIndex.SetString(item.func, item.id, false);
		}
	}
}

public any Native_FindItem(Handle plugin, int numParams)
{
	char type[48], fn[48], id[STORE_ID_LEN];
	GetNativeString(1, type, sizeof(type));
	GetNativeString(2, fn, sizeof(fn));
	Natives_IndexType(type);
	CatalogItem item;
	if (!s_FindIndex.GetString(fn, id, sizeof(id)) || !Catalog_Find(id, item))
	{
		return false;
	}
	SetNativeString(3, item.id, GetNativeCell(4));
	SetNativeCellRef(5, Store_UnitPrice(item));
	return true;
}
