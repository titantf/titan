// titan-store: natives of include/titan/store.inc (used by titan-items'
// inventory "Use" button and the store hub).

void Natives_Register()
{
	CreateNative("TitanStore_UseItem", Native_UseItem);
	CreateNative("TitanStore_OpenShop", Native_OpenShop);
	CreateNative("TitanStore_InspectItem", Native_InspectItem);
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
	Inspect_Show(client, id);
	return true;
}
