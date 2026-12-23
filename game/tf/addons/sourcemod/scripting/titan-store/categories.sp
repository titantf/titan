// titan-store: the Browse Shop categories (#1322). They are the website
// shop's categories (@hype/contracts/shop-categories), in the site's order and
// with the names the site shows, sent on page 0 of `GET /catalog`; an item is
// in a category when its type is the category's type, as on the site. A new
// category on the site so shows up here with no plugin change. The built-in
// list (the site's list when this was written) serves until the API has sent
// one: a degraded start with no cached catalog page.

#define CATEGORY_LEN 48

enum struct ShopCategory
{
	char type[CATEGORY_LEN];   // stored item type ("Battle Call")
	char label[CATEGORY_LEN];  // name players see ("Battle Cry")
}

static ArrayList s_Categories;   // ShopCategory
static bool s_bFromApi;          // false while the built-in list serves

// Built-in list: types, and the names players see ("" = the type); the two
// arrays have one entry per category, in the same order.
static const char s_BuiltinTypes[][] =
{
	"Miscellaneous", "Passive", "Consumable", "Battle Call", "Death Cry",
	"Medic Cry", "Name Tag", "Limited Name Tag", "Signature Name Tag",
	"Chat Dye", "Name Dye", "Ubercharge Reaction", "Taunt Reaction",
	"Charge Reaction", "Emote", "REM", "Trail", "Dispenser Theme", "Spawn Music", "Upgrade Station Music", "Weapon",
	"Trading Card", "Chest", "Battle Pass", "Badge", "Event Coin", "Trash",
	"Prefix Divider", "Hud Title", "Join Message", "Join Team Message",
	"Leave Message", "Death Card", "Spectator Tag", "Dead Tag", "Chat Bubble",
	"Gravestone Message", "Death Ragdoll"
};
static const char s_BuiltinLabels[][] =
{
	"", "", "", "Battle Cry", "",
	"Medic Call", "", "", "",
	"Chat Paint", "Name Paint", "Ubercharge Music", "Taunt Music",
	"", "", "", "", "Dispenser Music", "", "", "",
	"", "", "", "", "", "",
	"", "", "", "",
	"", "", "", "", "",
	"", ""
};

static void Categories_Push(ArrayList list, const char[] type, const char[] label)
{
	ShopCategory cat;
	strcopy(cat.type, sizeof(cat.type), type);
	if (label[0] != '\0')
	{
		strcopy(cat.label, sizeof(cat.label), label);
	}
	else
	{
		strcopy(cat.label, sizeof(cat.label), type);
	}
	list.PushArray(cat);
}

void Categories_Init()
{
	if (s_Categories != null)
	{
		return;
	}
	s_Categories = new ArrayList(sizeof(ShopCategory));
	for (int i = 0; i < sizeof(s_BuiltinTypes); i++)
	{
		Categories_Push(s_Categories, s_BuiltinTypes[i], s_BuiltinLabels[i]);
	}
	RegServerCmd("sm_shop_categories", Command_ShopCategories, "List the Browse Shop categories and their item counts");
}

/** Server console: the Browse Shop as players see it, with item counts. */
public Action Command_ShopCategories(int args)
{
	PrintToServer("[titan-store] Browse Shop: %d categories (%s), %d catalog items",
		Categories_Count(), s_bFromApi ? "from the API" : "built-in list", Catalog_Count());
	ShopCategory cat;
	CatalogItem item;
	for (int i = 0; i < Categories_Count(); i++)
	{
		s_Categories.GetArray(i, cat);
		int items;
		for (int j = 0; j < Catalog_Count(); j++)
		{
			Catalog_GetAt(j, item);
			if (StrEqual(item.type, cat.type))
			{
				items++;
			}
		}
		PrintToServer("  %2d. %s [%s]: %d", i + 1, cat.label, cat.type, items);
	}
	return Plugin_Handled;
}

int Categories_Count()
{
	return s_Categories == null ? 0 : s_Categories.Length;
}

void Categories_GetAt(int index, ShopCategory cat)
{
	s_Categories.GetArray(index, cat);
}

/** The category of type `type`; false when the shop has none. */
bool Categories_Find(const char[] type, ShopCategory cat)
{
	for (int i = 0; i < Categories_Count(); i++)
	{
		s_Categories.GetArray(i, cat);
		if (StrEqual(cat.type, type))
		{
			return true;
		}
	}
	return false;
}

/** Page 0 of `GET /catalog`: `categories` [{ t, n? }] replaces the list. */
void Categories_Read(JSONArray json)
{
	ArrayList list = new ArrayList(sizeof(ShopCategory));
	char type[CATEGORY_LEN], label[CATEGORY_LEN];
	for (int i = 0; i < json.Length; i++)
	{
		JSONObject entry = view_as<JSONObject>(json.Get(i));
		type[0] = '\0';
		label[0] = '\0';
		entry.GetString("t", type, sizeof(type));
		if (entry.HasKey("n"))
		{
			entry.GetString("n", label, sizeof(label));
		}
		delete entry;
		if (type[0] != '\0')
		{
			Categories_Push(list, type, label);
		}
	}
	if (list.Length == 0)
	{
		delete list; // keep the list we have rather than an empty Browse Shop
		return;
	}
	if (!s_bFromApi || list.Length != s_Categories.Length)
	{
		LogMessage("Browse Shop: %d categories from the API", list.Length);
	}
	s_bFromApi = true;
	delete s_Categories;
	s_Categories = list;
}
