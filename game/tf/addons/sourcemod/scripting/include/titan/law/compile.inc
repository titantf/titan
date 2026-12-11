// Law_CompileFilter: reads a normalised LawFilter (JSON from the snapshot) into
// a LawCompiledFilter (law/filter.inc). Run it ONCE per filter (OnPlayerLoaded /
// OnPlayerSectionUpdated), never per event. Part of the frozen law interface,
// included by <titan/law>.
#if defined _titan_law_compile_included
 #endinput
#endif
#define _titan_law_compile_included

/** `parent[key]` as an object, or null when there is no parent or no such key. The caller deletes it. */
stock static JSONObject Law_ChildObject(JSONObject parent, const char[] key)
{
	if (parent == null || !parent.HasKey(key))
	{
		return null;
	}
	return view_as<JSONObject>(parent.Get(key));
}

/** `parent[key]` as an array, or null when there is no parent or no such key. The caller deletes it. */
stock static JSONArray Law_ChildArray(JSONObject parent, const char[] key)
{
	if (parent == null || !parent.HasKey(key))
	{
		return null;
	}
	return view_as<JSONArray>(parent.Get(key));
}

/** Index of `name` in `names[1..count-1]`, 0 when it is not there (names[0] is the "none" slot). */
stock static int Law_IndexOf(const char[] name, const char[][] names, int count)
{
	for (int i = 1; i < count; i++)
	{
		if (StrEqual(name, names[i]))
		{
			return i;
		}
	}
	return 0;
}

stock static void Law_ReadIds(JSONObject parent, const char[] key, int[] out, int &count)
{
	count = 0;
	JSONArray list = Law_ChildArray(parent, key);
	if (list == null)
	{
		return;
	}
	for (int i = 0; i < list.Length && count < LAW_MAX_IDS; i++)
	{
		out[count++] = list.GetInt(i);
	}
	delete list;
}

stock static void Law_ReadIdSet(JSONObject parent, const char[] key, LawIdSet set)
{
	set.anyCount = 0;
	set.noneCount = 0;
	JSONObject obj = Law_ChildObject(parent, key);
	if (obj == null)
	{
		return;
	}
	Law_ReadIds(obj, "any", set.any, set.anyCount);
	Law_ReadIds(obj, "none", set.none, set.noneCount);
	delete obj;
}

/** Names as "|a|b|" (lower-case) for StrContains lookups. */
stock static void Law_ReadNames(JSONObject parent, const char[] key, char[] out, int maxlen, int &count)
{
	count = 0;
	strcopy(out, maxlen, "|");
	JSONArray list = Law_ChildArray(parent, key);
	if (list == null)
	{
		return;
	}
	char name[LAW_NAME_LEN];
	for (int i = 0; i < list.Length && count < LAW_MAX_NAMES; i++)
	{
		list.GetString(i, name, sizeof(name));
		Law_Lower(name);
		StrCat(out, maxlen, name);
		StrCat(out, maxlen, "|");
		count++;
	}
	delete list;
}

stock static void Law_ReadNameSet(JSONObject parent, const char[] key, LawNameSet set)
{
	set.anyCount = 0;
	set.noneCount = 0;
	JSONObject obj = Law_ChildObject(parent, key);
	if (obj == null)
	{
		return;
	}
	Law_ReadNames(obj, "any", set.any, sizeof(set.any), set.anyCount);
	Law_ReadNames(obj, "none", set.none, sizeof(set.none), set.noneCount);
	delete obj;
}

stock static LawCompare Law_ReadCompare(JSONObject obj, float &value)
{
	static const char ops[][] = { "", "eq", "gte", "lte" }; // LawCompare order
	char op[8];
	obj.GetString("op", op, sizeof(op));
	value = obj.GetFloat("value");
	if (value == 0.0)
	{
		value = float(obj.GetInt("value"));
	}
	return view_as<LawCompare>(Law_IndexOf(op, ops, sizeof(ops)));
}

/** OR of (1 << index) for every listed name found in `names` (unknown names add nothing). */
stock static int Law_ReadMask(JSONObject obj, const char[] key, const char[][] names, int count)
{
	int mask = 0;
	JSONArray list = Law_ChildArray(obj, key);
	char name[LAW_NAME_LEN];
	for (int i = 0; list != null && i < list.Length; i++)
	{
		list.GetString(i, name, sizeof(name));
		int index = Law_IndexOf(name, names, count);
		if (index != 0)
		{
			mask |= 1 << index;
		}
	}
	delete list;
	return mask;
}

/** Index of the string value of `key` in `names`, 0 when absent or unknown. */
stock static int Law_ReadChoice(JSONObject obj, const char[] key, const char[][] names, int count)
{
	if (!obj.HasKey(key))
	{
		return 0;
	}
	char name[LAW_NAME_LEN];
	obj.GetString(key, name, sizeof(name));
	return Law_IndexOf(name, names, count);
}

stock static void Law_ReadPlayer(JSONObject filter, const char[] key, LawPlayerFilter p)
{
	static const char classes[][] = { "", "scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer" }; // TFClassType order
	static const char teams[][] = { "", "spectator", "red", "blue" };                                                              // team index
	static const char states[][] = { "", "alive", "dead" };
	static const char kinds[][] = { "", "robot", "human" };
	p.present = false;
	p.classMask = 0;
	p.teamMask = 0;
	p.state = 0;
	p.condAllCount = 0;
	p.condNoneCount = 0;
	p.weapons.anyCount = 0;
	p.weapons.noneCount = 0;
	p.weaponClasses.anyCount = 0;
	p.weaponClasses.noneCount = 0;
	p.kind = 0;
	p.allowSelf = false;
	p.sameTeam = false;
	p.distanceOp = LawCompare_None;
	p.distance = 0.0;
	JSONObject obj = Law_ChildObject(filter, key);
	if (obj == null)
	{
		return;
	}
	p.present = true;
	p.classMask = Law_ReadMask(obj, "classes", classes, sizeof(classes));
	p.teamMask = Law_ReadMask(obj, "teams", teams, sizeof(teams));
	p.state = Law_ReadChoice(obj, "state", states, sizeof(states));
	JSONObject conds = Law_ChildObject(obj, "conditions");
	Law_ReadIds(conds, "all", p.condAll, p.condAllCount);
	Law_ReadIds(conds, "none", p.condNone, p.condNoneCount);
	delete conds;
	Law_ReadIdSet(obj, "weapons", p.weapons);
	Law_ReadNameSet(obj, "weaponClasses", p.weaponClasses);
	p.kind = Law_ReadChoice(obj, "kind", kinds, sizeof(kinds));
	p.allowSelf = obj.HasKey("self") && obj.GetBool("self");
	p.sameTeam = obj.HasKey("sameTeam") && obj.GetBool("sameTeam");
	JSONObject cmp = Law_ChildObject(obj, "distance");
	if (cmp != null)
	{
		p.distanceOp = Law_ReadCompare(cmp, p.distance);
		delete cmp;
	}
	delete obj;
}

stock static void Law_ReadMaps(JSONObject maps, const char[] key, char[] patterns, int[] flags, int[] waves, int &count)
{
	count = 0;
	JSONArray list = Law_ChildArray(maps, key);
	for (int i = 0; list != null && i < list.Length && count < LAW_MAX_NAMES; i++)
	{
		JSONObject rule = view_as<JSONObject>(list.Get(i));
		if (rule == null)
		{
			continue;
		}
		char pattern[LAW_NAME_LEN];
		rule.GetString("pattern", pattern, sizeof(pattern));
		for (int c = 0; c < LAW_NAME_LEN; c++)
		{
			patterns[count * LAW_NAME_LEN + c] = pattern[c];
		}
		char match[16];
		rule.GetString("match", match, sizeof(match));
		flags[count] = (StrEqual(match, "contains") ? 1 : 0) | (rule.GetBool("caseSensitive") ? 2 : 0);
		waves[count] = rule.HasKey("wave") ? rule.GetInt("wave") : -1;
		count++;
		delete rule;
	}
	delete list;
}

/** Compile a normalised LawFilter (JSON from the snapshot). `filter` stays owned by the caller. */
stock bool Law_CompileFilter(JSONObject filter, LawCompiledFilter out)
{
	out.valid = filter != null;
	Law_ReadPlayer(filter, "self", out.self);
	Law_ReadPlayer(filter, "target", out.target);
	Law_ReadIdSet(filter, "killTypes", out.killTypes);
	Law_ReadIdSet(filter, "damageTypes", out.damageTypes);
	Law_ReadNameSet(filter, "gamemodes", out.gamemodes);
	out.mapAnyCount = 0;
	out.mapNoneCount = 0;
	for (int i = 0; i < 10; i++)
	{
		out.countOp[i] = LawCompare_None;
		out.countValue[i] = 0;
	}
	if (filter == null)
	{
		return false;
	}
	JSONObject maps = Law_ChildObject(filter, "maps");
	Law_ReadMaps(maps, "any", out.mapAny, out.mapAnyFlags, out.mapAnyWave, out.mapAnyCount);
	Law_ReadMaps(maps, "none", out.mapNone, out.mapNoneFlags, out.mapNoneWave, out.mapNoneCount);
	delete maps;
	static const char keys[][] = { "team", "teamAlive", "enemyTeam", "enemyTeamAlive", "red", "redAlive", "blue", "blueAlive", "total", "totalAlive" };
	JSONObject counts = Law_ChildObject(filter, "counts");
	for (int i = 0; counts != null && i < sizeof(keys); i++)
	{
		JSONObject cmp = Law_ChildObject(counts, keys[i]);
		if (cmp != null)
		{
			float value;
			out.countOp[i] = Law_ReadCompare(cmp, value);
			out.countValue[i] = RoundToFloor(value);
			delete cmp;
		}
	}
	delete counts;
	return true;
}
