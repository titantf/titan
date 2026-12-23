// Tests of the Auto mode of titan-hud's right side panel (#1419:
// titan-hud/auto.sp): what comes first, that only tracked things show, and that
// it stays calm. Part of test-titan-hud.sp, which includes it.

/** `bytes` > 0: a text of that many bytes that starts with the key and ends in a blank line. */
static void PushAuto(ArrayList items, const char[] key, int tier, int order, int percent = 0, bool here = true, int bytes = 10, const char[] owner = "quests")
{
	AutoItem item;
	strcopy(item.key, sizeof(item.key), key);
	strcopy(item.owner, sizeof(item.owner), owner);
	strcopy(item.text, sizeof(item.text), key);
	while (strlen(item.text) < bytes - 3)
	{
		StrCat(item.text, sizeof(item.text), "x");
	}
	StrCat(item.text, sizeof(item.text), "\n \n");
	item.tier = tier;
	item.order = order;
	item.percent = percent;
	item.here = here;
	items.PushArray(item, sizeof(item));
}

/** Rank `items` and compare the blocks they give in order; `held` is then the last redraw. Returns the pages. */
static int AssertBlocks(const char[] label, ArrayList items, ArrayList held, bool resort, const char[] expected)
{
	char keys[256];
	ArrayList blocks = new ArrayList(sizeof(PanelBlock));
	Auto_Rank(items, held, resort);
	Auto_Blocks(items, held, blocks);
	PanelBlock block;
	for (int i = 0; i < blocks.Length; i++)
	{
		blocks.GetArray(i, block, sizeof(block));
		Format(keys, sizeof(keys), "%s%s ", keys, block.key);
	}
	AssertStrEq(label, keys, expected);
	ArrayList pages = new ArrayList(sizeof(PanelPage));
	Panel_Layout(blocks, false, pages);
	int count = pages.Length;
	delete pages;
	delete blocks;
	items.Clear();
	return count;
}

void Test_AutoFromLine()
{
	PanelLine line;
	AutoItem item;
	line.order = 21;
	strcopy(line.owner, sizeof(line.owner), "missions");
	strcopy(line.text, sizeof(line.text), "M\n");
	Auto_FromLine(line, item);
	AssertStrEq("key", item.key, "missions:21");
	AssertStrEq("owner", item.owner, "missions");
	AssertStrEq("text", item.text, "M\n");
	AssertEq("the Team Contract is live", item.tier, AUTO_TIER_LIVE);
	strcopy(line.owner, sizeof(line.owner), "contracts");
	Auto_FromLine(line, item);
	AssertEq("an older plugin's tracked contract is progress", item.tier, AUTO_TIER_PROGRESS);
	AssertEq("at its place in the tracked list", item.order, 1);
	AssertTrue("it can progress here", item.here);
}

void Test_AutoRank()
{
	ArrayList items = new ArrayList(sizeof(AutoItem));
	ArrayList held = new ArrayList(ByteCountToCells(AUTO_KEY_LEN));
	PushAuto(items, "low", AUTO_TIER_PROGRESS, 0, 40);
	PushAuto(items, "far", AUTO_TIER_PROGRESS, 1, 99, false);
	PushAuto(items, "tieB", AUTO_TIER_PROGRESS, 3, 60);
	PushAuto(items, "tieA", AUTO_TIER_PROGRESS, 2, 60);
	PushAuto(items, "high", AUTO_TIER_PROGRESS, 4, 90);
	PushAuto(items, "watching", AUTO_TIER_SPECTATORS, 0);
	PushAuto(items, "supply", AUTO_TIER_LIVE, 110);
	PushAuto(items, "team", AUTO_TIER_LIVE, 20, .owner = "missions");
	AssertBlocks("live, spectators, closest to complete, then the own order", items, held, true, "team supply watching high tieA tieB low ");
	PushAuto(items, "far", AUTO_TIER_PROGRESS, 0, 95, false);
	AssertEq("tracked, but not on this map: hidden", AssertBlocks("nothing can progress here", items, held, true, ""), 0);
	AssertEq("nothing tracked: an empty panel", AssertBlocks("nothing at all", items, held, true, ""), 0);
	delete items;
	delete held;
}

void Test_AutoTrackedOnly()
{
	ArrayList items = new ArrayList(sizeof(AutoItem));
	ArrayList held = new ArrayList(ByteCountToCells(AUTO_KEY_LEN));
	PushAuto(items, "contracts:1", AUTO_TIER_PROGRESS, -1, 99, .owner = "contracts");
	PushAuto(items, "quests:1", AUTO_TIER_PROGRESS, -1, 99);
	PushAuto(items, "challenges:1", AUTO_TIER_PROGRESS, -1, 99, .owner = "challenges");
	AssertEq("untracked: no page", AssertBlocks("untracked contract, quest and challenge", items, held, true, ""), 0);
	PushAuto(items, "contracts:1", AUTO_TIER_PROGRESS, -1, 99, .owner = "contracts");
	PushAuto(items, "quests:1", AUTO_TIER_PROGRESS, -1, 99);
	PushAuto(items, "quests:2", AUTO_TIER_PROGRESS, 0, 5);
	PushAuto(items, "supply", AUTO_TIER_LIVE, 110);
	AssertBlocks("next to live and tracked ones", items, held, true, "supply quests:2 ");
	delete items;
	delete held;
}

void Test_AutoCalm()
{
	ArrayList items = new ArrayList(sizeof(AutoItem));
	ArrayList held = new ArrayList(ByteCountToCells(AUTO_KEY_LEN));
	PushAuto(items, "a", AUTO_TIER_PROGRESS, 0, 50);
	PushAuto(items, "b", AUTO_TIER_PROGRESS, 1, 40);
	AssertBlocks("closest first", items, held, true, "a b ");
	PushAuto(items, "a", AUTO_TIER_PROGRESS, 0, 50);
	PushAuto(items, "b", AUTO_TIER_PROGRESS, 1, 60);
	PushAuto(items, "c", AUTO_TIER_PROGRESS, 2, 99);
	AssertBlocks("places are held between two sorts", items, held, false, "a b c ");
	PushAuto(items, "a", AUTO_TIER_PROGRESS, 0, 50);
	PushAuto(items, "b", AUTO_TIER_PROGRESS, 1, 60);
	PushAuto(items, "c", AUTO_TIER_PROGRESS, 2, 99);
	AssertBlocks("the next sort moves them", items, held, true, "c b a ");
	delete items;
	delete held;
}

void Test_AutoPages()
{
	ArrayList items = new ArrayList(sizeof(AutoItem));
	ArrayList held = new ArrayList(ByteCountToCells(AUTO_KEY_LEN));
	PushAuto(items, "a", AUTO_TIER_PROGRESS, 0, 90, true, 100);
	PushAuto(items, "b", AUTO_TIER_PROGRESS, 1, 80, true, 100);
	AssertEq("one page while they fit", AssertBlocks("two short ones", items, held, true, "a b "), 1);
	PushAuto(items, "supply", AUTO_TIER_LIVE, 110, 0, true, 200);
	PushAuto(items, "one", AUTO_TIER_PROGRESS, 0, 20, true, 100);
	PushAuto(items, "two", AUTO_TIER_PROGRESS, 1, 10, true, 200);
	AssertEq("tracked items get their pages", AssertBlocks("all of them show", items, held, true, "supply one two "), 3);
	delete items;
	delete held;
}
