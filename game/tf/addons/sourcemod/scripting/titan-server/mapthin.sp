// titan-server: maps with so many entities that the players no longer fit (titantf/titan#6335).
//
// SlideRace builds each of its 147 traps from up to 5 explosions with the same name. It loads with
// 1,809 of the engine's 2,048 slots in use, and the first players fill the rest: the server stops
// with "ED_Alloc: no free edicts". Explosions with one name go off together, so on such a map one
// explosion per name does the work of the group: in its middle, with the damage of all of them.

#define MAPTHIN_ENTRIES 1800 // maps with fewer entities stay as they are
#define MAPTHIN_NEAR 256.0 // explosions of one name farther apart than this stay apart
#define MAPTHIN_RADIUS 2.5 // the game's own reach of an explosion: 2.5 units for each point of damage

enum struct MapThinGroup
{
	int entry;
	int count;
	int damage;
	int radius;
	float first[3];
	float sum[3];
}

void MapThin_OnMapInit(const char[] map)
{
	int entries = EntityLump.Length();
	if (entries < MAPTHIN_ENTRIES)
	{
		return;
	}
	StringMap names = new StringMap();
	ArrayList groups = new ArrayList(sizeof(MapThinGroup));
	ArrayList spare = new ArrayList();
	for (int i = 0; i < entries; i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		if (MapThin_Joins(entry, i, names, groups))
		{
			spare.Push(i);
		}
		delete entry;
	}
	MapThinGroup group;
	for (int i = 0; i < groups.Length; i++)
	{
		groups.GetArray(i, group);
		if (group.count > 1)
		{
			MapThin_Merge(group);
		}
	}
	for (int i = spare.Length - 1; i >= 0; i--)
	{
		EntityLump.Erase(spare.Get(i));
	}
	if (spare.Length > 0)
	{
		LogMessage("Map entities: %s has %d, %d explosions joined with the one of the same name to leave room for players", map, entries, spare.Length);
	}
	delete names;
	delete groups;
	delete spare;
}

/** True for an explosion that an earlier one of the same name takes over. */
static bool MapThin_Joins(EntityLumpEntry entry, int index, StringMap names, ArrayList groups)
{
	char name[128], value[64];
	if (entry.GetNextKey("classname", value, sizeof(value)) == -1 || !StrEqual(value, "env_explosion", false)
		|| entry.GetNextKey("targetname", name, sizeof(name)) == -1 || name[0] == '\0'
		|| entry.FindKey("parentname") != -1
		|| entry.GetNextKey("origin", value, sizeof(value)) == -1)
	{
		return false;
	}
	char parts[3][16];
	if (ExplodeString(value, " ", parts, sizeof(parts), sizeof(parts[])) != 3)
	{
		return false;
	}
	float origin[3];
	for (int i = 0; i < 3; i++)
	{
		origin[i] = StringToFloat(parts[i]);
	}
	int damage = entry.GetNextKey("iMagnitude", value, sizeof(value)) == -1 ? 0 : StringToInt(value);
	int radius = entry.GetNextKey("iRadiusOverride", value, sizeof(value)) == -1 ? 0 : StringToInt(value);
	if (radius <= 0)
	{
		radius = RoundToCeil(float(damage) * MAPTHIN_RADIUS);
	}

	MapThinGroup group;
	int at;
	if (!names.GetValue(name, at))
	{
		group.entry = index;
		group.count = 1;
		group.damage = damage;
		group.radius = radius;
		group.first = origin;
		group.sum = origin;
		names.SetValue(name, groups.PushArray(group));
		return false;
	}
	groups.GetArray(at, group);
	if (GetVectorDistance(group.first, origin) > MAPTHIN_NEAR)
	{
		return false;
	}
	group.count++;
	group.damage += damage;
	group.radius = radius > group.radius ? radius : group.radius;
	AddVectors(group.sum, origin, group.sum);
	groups.SetArray(at, group);
	return true;
}

/** The first explosion of a group gets the group's middle, damage and reach. */
static void MapThin_Merge(MapThinGroup group)
{
	char value[64];
	EntityLumpEntry entry = EntityLump.Get(group.entry);
	ScaleVector(group.sum, 1.0 / float(group.count));
	FormatEx(value, sizeof(value), "%.1f %.1f %.1f", group.sum[0], group.sum[1], group.sum[2]);
	MapThin_Set(entry, "origin", value);
	IntToString(group.damage, value, sizeof(value));
	MapThin_Set(entry, "iMagnitude", value);
	IntToString(group.radius, value, sizeof(value));
	MapThin_Set(entry, "iRadiusOverride", value);
	delete entry;
}

static void MapThin_Set(EntityLumpEntry entry, const char[] key, const char[] value)
{
	int at = entry.FindKey(key);
	if (at == -1)
	{
		entry.Append(key, value);
		return;
	}
	entry.Update(at, NULL_STRING, value);
}
