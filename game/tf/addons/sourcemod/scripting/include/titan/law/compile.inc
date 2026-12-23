// Law_CompileFilter: reads a normalised LawFilter (JSON from the snapshot) into
// a LawCompiledFilter (law/filter.inc). Run it ONCE per filter (OnPlayerLoaded /
// OnPlayerSectionUpdated), never per event. Part of the frozen law interface,
// included by <titan/law>.
//
// A filter this file can't read in full (an unknown key, name or operator, a
// list or name that doesn't fit) compiles to `valid = false`, which never
// matches: a rule we can't read must not count every event (titantf/titan#776).
// Consumers report it once with Law_ReportUnread.
#if defined _titan_law_compile_included
 #endinput
#endif
#define _titan_law_compile_included

/** Why the filter being compiled can't be read ("" = read in full). */
stock char g_sLawUnread[128];

stock static void Law_Unread(const char[] what, const char[] value = "")
{
	if (g_sLawUnread[0] == '\0')
	{
		Format(g_sLawUnread, sizeof(g_sLawUnread), "%s%s%s", what, value[0] == '\0' ? "" : " ", value);
	}
}

/**
 * Log a task whose rule can't be read, once per task until the plugin reloads.
 * Call it when Law_CompileFilter returned false. `kind` is "quest", "challenge", ...
 */
stock void Law_ReportUnread(const char[] kind, const char[] id, const char[] name)
{
	static StringMap reported;
	if (reported == null)
	{
		reported = new StringMap();
	}
	char key[96];
	Format(key, sizeof(key), "%s:%s", kind, id);
	if (reported.SetValue(key, 1, false))
	{
		LogError("Rule of %s %s (%s) can't be read, it counts nothing: %s", kind, id, name, g_sLawUnread);
	}
}

/** Every key of `obj` must be in `known`: a key this version doesn't know is a rule it can't check. */
stock static void Law_CheckKeys(JSONObject obj, const char[] where, const char[][] known, int count)
{
	JSONObjectKeys keys = obj.Keys();
	char key[64];
	while (keys.ReadKey(key, sizeof(key)))
	{
		bool found = false;
		for (int i = 0; i < count && !found; i++)
		{
			found = StrEqual(key, known[i]);
		}
		if (!found)
		{
			Law_Unread(where, key);
		}
	}
	delete keys;
}

/** String `index` of `list` into `out` (LAW_NAME_LEN); a longer one can't be compared. */
stock static void Law_ReadName(JSONArray list, int index, char[] out, int maxlen)
{
	char text[256];
	if (!list.GetString(index, text, sizeof(text)) || text[0] == '\0')
	{
		Law_Unread("empty name");
		text[0] = '\0';
	}
	if (strlen(text) >= maxlen)
	{
		Law_Unread("too long name", text);
	}
	strcopy(out, maxlen, text);
}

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
	if (list.Length > LAW_MAX_IDS)
	{
		Law_Unread("too many ids in", key);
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
	for (int i = 0; i < list.Length; i++)
	{
		Law_ReadName(list, i, name, sizeof(name));
		if (strlen(out) + strlen(name) + 2 > maxlen)
		{
			Law_Unread("too many names in", key);
			break;
		}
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
	int index = Law_IndexOf(op, ops, sizeof(ops));
	if (index == 0)
	{
		Law_Unread("unknown comparison", op);
	}
	return view_as<LawCompare>(index);
}

/** OR of (1 << index) for every listed name of `names`. */
stock static int Law_ReadMask(JSONObject obj, const char[] key, const char[][] names, int count)
{
	int mask = 0;
	JSONArray list = Law_ChildArray(obj, key);
	char name[LAW_NAME_LEN];
	for (int i = 0; list != null && i < list.Length; i++)
	{
		list.GetString(i, name, sizeof(name));
		int index = Law_IndexOf(name, names, count);
		if (index == 0)
		{
			Law_Unread("unknown name", name);
			continue;
		}
		mask |= 1 << index;
	}
	delete list;
	return mask;
}

/** Index of the string value of `key` in `names`, 0 when absent. */
stock static int Law_ReadChoice(JSONObject obj, const char[] key, const char[][] names, int count)
{
	if (!obj.HasKey(key))
	{
		return 0;
	}
	char name[LAW_NAME_LEN];
	obj.GetString(key, name, sizeof(name));
	int index = Law_IndexOf(name, names, count);
	if (index == 0)
	{
		Law_Unread("unknown name", name);
	}
	return index;
}

/** Copy `text` into slot `slot` of `slots` (LAW_NAME_LEN cells each). */
stock static void Law_WriteSlot(char[] slots, int slot, const char[] text)
{
	if (strlen(text) >= LAW_NAME_LEN)
	{
		Law_Unread("too long name", text);
	}
	strcopy(slots[slot * LAW_NAME_LEN], LAW_NAME_LEN, text);
}

/** One `{ value, match, caseSensitive }` name rule of the target side. The caller deletes `rule`. */
stock static void Law_AddNameRule(JSONObject rule, LawPlayerFilter p)
{
	if (rule == null)
	{
		Law_Unread("a target name rule is not an object");
		return;
	}
	if (p.nameCount >= LAW_MAX_NAMES)
	{
		Law_Unread("too many target names");
		return;
	}
	char text[256];
	rule.GetString("value", text, sizeof(text));
	Law_WriteSlot(p.names, p.nameCount, text);
	rule.GetString("match", text, sizeof(text));
	p.nameFlags[p.nameCount++] = (StrEqual(text, "contains") ? 1 : 0)
		| (rule.HasKey("caseSensitive") && rule.GetBool("caseSensitive") ? 2 : 0);
}

stock static void Law_ReadNameRules(JSONObject obj, LawPlayerFilter p)
{
	if (obj.HasKey("name"))
	{
		JSONObject one = Law_ChildObject(obj, "name");
		Law_AddNameRule(one, p);
		delete one;
	}
	JSONArray list = Law_ChildArray(obj, "names");
	for (int i = 0; list != null && i < list.Length; i++)
	{
		JSONObject rule = view_as<JSONObject>(list.Get(i));
		Law_AddNameRule(rule, p);
		delete rule;
	}
	delete list;
}

stock static void Law_ReadPlayer(JSONObject filter, const char[] key, LawPlayerFilter p)
{
	static const char classes[][] = { "", "scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer" }; // TFClassType order
	static const char teams[][] = { "", "spectator", "red", "blue" };                                                              // team index
	static const char states[][] = { "", "alive", "dead" };
	static const char kinds[][] = { "", "robot", "human" };
	static const char known[][] = { "classes", "conditions", "state", "teams", "weaponClasses", "weapons", "distance", "kind", "giant", "name", "names", "self", "sameTeam" };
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
	p.giant = 0;
	p.allowSelf = false;
	p.sameTeam = false;
	p.distanceOp = LawCompare_None;
	p.distance = 0.0;
	p.nameCount = 0;
	if (filter == null || !filter.HasKey(key))
	{
		return;
	}
	JSONObject obj = Law_ChildObject(filter, key);
	if (obj == null)
	{
		Law_Unread("empty", key);
		return;
	}
	Law_CheckKeys(obj, key, known, sizeof(known));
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
	if (obj.HasKey("giant"))
	{
		p.giant = obj.GetBool("giant") ? 1 : 2;
	}
	p.allowSelf = obj.HasKey("self") && obj.GetBool("self");
	p.sameTeam = obj.HasKey("sameTeam") && obj.GetBool("sameTeam");
	JSONObject cmp = Law_ChildObject(obj, "distance");
	if (cmp != null)
	{
		p.distanceOp = Law_ReadCompare(cmp, p.distance);
		delete cmp;
	}
	Law_ReadNameRules(obj, p);
	delete obj;
}

stock static void Law_ReadMaps(JSONObject maps, const char[] key, char[] patterns, int[] flags, int[] waves, int &count)
{
	count = 0;
	JSONArray list = Law_ChildArray(maps, key);
	for (int i = 0; list != null && i < list.Length; i++)
	{
		JSONObject rule = view_as<JSONObject>(list.Get(i));
		if (rule == null || count >= LAW_MAX_NAMES)
		{
			Law_Unread("too many maps in", key);
			delete rule;
			break;
		}
		char pattern[256];
		rule.GetString("pattern", pattern, sizeof(pattern));
		Law_WriteSlot(patterns, count, pattern);
		char match[16];
		rule.GetString("match", match, sizeof(match));
		flags[count] = (StrEqual(match, "contains") ? 1 : 0) | (rule.GetBool("caseSensitive") ? 2 : 0);
		waves[count] = rule.HasKey("wave") ? rule.GetInt("wave") : -1;
		count++;
		delete rule;
	}
	delete list;
}

stock static void Law_ReadPlacement(JSONObject filter, LawCompiledFilter out)
{
	static const char scopes[][] = { "", "all", "my", "other" }; // LAW_PLACEMENT_* order
	out.placementScope = LAW_PLACEMENT_NONE;
	out.placementAlive = 0;
	JSONObject obj = Law_ChildObject(filter, "placement");
	if (obj == null)
	{
		return;
	}
	out.placementScope = Law_ReadChoice(obj, "scope", scopes, sizeof(scopes));
	out.placementAlive = obj.GetInt("alive");
	delete obj;
}

/** `crit`: critical hits only. The server sends it as true or not at all. */
stock static bool Law_ReadCrit(JSONObject filter)
{
	if (filter == null || !filter.HasKey("crit"))
	{
		return false;
	}
	if (!filter.GetBool("crit"))
	{
		Law_Unread("crit is not true");
	}
	return true;
}

/** `maxDuration` in seconds, 0 when the filter has none. */
stock static int Law_ReadMaxDuration(JSONObject filter)
{
	if (filter == null || !filter.HasKey("maxDuration"))
	{
		return 0;
	}
	int seconds = filter.GetInt("maxDuration");
	if (seconds <= 0)
	{
		Law_Unread("maxDuration is not a number of seconds");
	}
	return seconds;
}

/**
 * Compile a normalised LawFilter (JSON from the snapshot). `filter` stays owned
 * by the caller. False (and `out.valid` false, so it never matches) without a
 * filter or with one that can't be read in full.
 */
stock bool Law_CompileFilter(JSONObject filter, LawCompiledFilter out)
{
	static const char known[][] = { "v", "counts", "crit", "damageTypes", "gamemodes", "killTypes", "maps", "maxDuration", "placement", "self", "startTimer", "streak", "target", "timer" };
	g_sLawUnread[0] = '\0';
	out.valid = false;
	if (filter == null)
	{
		Law_Unread("no rule was sent");
	}
	else
	{
		Law_CheckKeys(filter, "unknown part", known, sizeof(known));
	}
	Law_ReadPlayer(filter, "self", out.self);
	Law_ReadPlayer(filter, "target", out.target);
	Law_ReadIdSet(filter, "killTypes", out.killTypes);
	Law_ReadIdSet(filter, "damageTypes", out.damageTypes);
	Law_ReadNameSet(filter, "gamemodes", out.gamemodes);
	out.crit = Law_ReadCrit(filter);
	out.maxDuration = Law_ReadMaxDuration(filter);
	Law_ReadPlacement(filter, out);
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
	out.valid = g_sLawUnread[0] == '\0';
	return out.valid;
}
