// Config loader: configs/mvm-challenges/<map>.cfg (KeyValues). Root keys
// "pack" and "mission" name the checklist, "popfile" limits it to one
// mission's popfile, "finish" lists the signals that end the map (Machine
// Attacks: the relay that changes level); "include" loads a shared file (e.g.
// wave30-milestones) with its own pack and mission and the root's popfile; a
// "sword" block configures the ep1 pickup (sword.sp); every other block is a
// challenge. Keys of a challenge: see globals.sp and game/custom/mvm/challenges/README.md.

#define MVMC_DIR "configs/mvm-challenges"

void Config_Clear()
{
	Challenge c;
	for (int i = 0; i < g_Challenges.Length; i++)
	{
		g_Challenges.GetArray(i, c);
		delete c.seen;
	}
	g_Challenges.Clear();
	g_Deaths.Clear();
	g_bLoaded = false;
	g_iWave = 0;
	g_bSkipped = false;
	g_bFinished = false;
	g_sFinish[0] = '\0';
}

void Config_Load()
{
	Config_Clear();
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	GetMapDisplayName(map, g_sMap, sizeof(g_sMap));
	if (Config_File(g_sMap, true, ""))
	{
		g_bLoaded = g_Challenges.Length > 0;
		LogMessage("%d challenge(s) for %s", g_Challenges.Length, g_sMap);
	}
}

/** Load one file; `root` files may include another and carry the sword and the finish. */
bool Config_File(const char[] name, bool root, const char[] parentPopfile)
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "%s/%s.cfg", MVMC_DIR, name);
	if (!FileExists(path))
	{
		return false;
	}
	KeyValues kv = new KeyValues("challenges");
	if (!kv.ImportFromFile(path))
	{
		LogError("Cannot parse %s", path);
		delete kv;
		return false;
	}
	char pack[16], mission[MVMC_KEY], popfile[64], include[64];
	kv.GetString("pack", pack, sizeof(pack));
	kv.GetString("mission", mission, sizeof(mission));
	kv.GetString("popfile", popfile, sizeof(popfile), parentPopfile);
	kv.GetString("include", include, sizeof(include));
	if (root)
	{
		kv.GetString("finish", g_sFinish, sizeof(g_sFinish));
		Config_NormList(g_sFinish, sizeof(g_sFinish));
	}
	if (kv.GotoFirstSubKey())
	{
		char section[MVMC_KEY];
		do
		{
			kv.GetSectionName(section, sizeof(section));
			if (StrEqual(section, "sword"))
			{
				if (root)
				{
					Sword_Config(kv);
				}
				continue;
			}
			Config_Challenge(kv, section, pack, mission, popfile);
		}
		while (kv.GotoNextKey());
	}
	delete kv;
	if (root && include[0] != '\0')
	{
		Config_File(include, false, popfile);
	}
	return true;
}

void Config_Challenge(KeyValues kv, const char[] id, const char[] pack, const char[] mission, const char[] popfile)
{
	Challenge c;
	strcopy(c.id, sizeof(c.id), id);
	strcopy(c.pack, sizeof(c.pack), pack);
	strcopy(c.mission, sizeof(c.mission), mission);
	kv.GetString("popfile", c.popfile, sizeof(c.popfile), popfile);
	kv.GetString("name", c.name, sizeof(c.name), id);
	kv.GetString("desc", c.desc, sizeof(c.desc));
	c.win = kv.GetNum("win") != 0;
	c.normal = kv.GetNum("normal") != 0;
	kv.GetString("start", c.start, sizeof(c.start));
	kv.GetString("goal", c.goal, sizeof(c.goal));
	kv.GetString("fail", c.fail, sizeof(c.fail));
	kv.GetString("skip", c.skip, sizeof(c.skip));
	kv.GetString("need", c.need, sizeof(c.need));
	Config_Norm(c.start, sizeof(c.start));
	Config_NormList(c.goal, sizeof(c.goal));
	Config_NormList(c.fail, sizeof(c.fail));
	Config_Norm(c.skip, sizeof(c.skip));
	Config_NormList(c.need, sizeof(c.need));
	c.count = kv.GetNum("count", 1);
	c.within = kv.GetFloat("within");
	c.lives = kv.GetNum("lives");
	c.wave = kv.GetNum("wave");
	c.streak = kv.GetNum("streak");
	c.everyone = kv.GetNum("everyone") != 0;
	c.hasArea = Config_Area(kv, c.area);
	c.activators = kv.GetNum("activators");
	c.retry = kv.GetNum("retry") != 0;
	kv.GetString("robot", c.robot, sizeof(c.robot));
	kv.GetString("icon", c.icon, sizeof(c.icon));
	kv.GetString("items", c.items, sizeof(c.items));
	kv.GetString("weapon", c.weapon, sizeof(c.weapon));
	c.melee = kv.GetNum("melee") != 0;
	c.crit = kv.GetNum("crit") != 0;
	c.headshot = kv.GetNum("headshot") != 0;
	c.giant = kv.GetNum("giant") != 0;
	c.ordinal = kv.GetNum("ordinal");
	c.distinct = kv.GetNum("distinct") != 0;
	c.once = kv.GetNum("once") != 0;
	c.fromstart = kv.GetNum("fromstart") != 0;
	if (c.pack[0] == '\0' || c.mission[0] == '\0' || (c.goal[0] == '\0' && !Config_IsKill(c) && c.streak <= 0))
	{
		LogError("Challenge %s in %s has no pack, mission or goal; skipped", id, g_sMap);
		return;
	}
	if (c.count < 1)
	{
		c.count = 1;
	}
	c.seen = new StringMap();
	c.armed = c.start[0] == '\0';
	c.armedAt = GetGameTime();
	Spots_Config(kv, g_Challenges.PushArray(c), id);
}

/** "area": "x1 y1 z1 x2 y2 z2", the box of a finish area. */
bool Config_Area(KeyValues kv, float area[6])
{
	char text[96], parts[7][16];
	kv.GetString("area", text, sizeof(text));
	if (text[0] == '\0')
	{
		return false;
	}
	if (ExplodeString(text, " ", parts, sizeof(parts), sizeof(parts[])) != 6)
	{
		LogError("Area \"%s\" on %s is not six numbers", text, g_sMap);
		return false;
	}
	for (int i = 0; i < 6; i++)
	{
		area[i] = StringToFloat(parts[i]);
	}
	return true;
}

/** A challenge whose goal is a robot death matching its kill filter. */
bool Config_IsKill(Challenge c)
{
	return c.goal[0] == '\0' && (c.robot[0] != '\0' || c.icon[0] != '\0' || c.giant);
}

/** Output keys without a hammer id match any: `class:name.Output` -> `class:name#*.Output`. */
void Config_Norm(char[] sig, int maxlen)
{
	if (sig[0] == '\0' || StrContains(sig, ":") == -1 || StrContains(sig, "#") != -1 || Sig_IsSpecial(sig))
	{
		return;
	}
	int dot = FindCharInString(sig, '.', true);
	if (dot == -1)
	{
		return;
	}
	char head[MVMC_SIG], tail[MVMC_SIG];
	strcopy(head, dot + 1 < sizeof(head) ? dot + 1 : sizeof(head), sig);
	strcopy(tail, sizeof(tail), sig[dot]);
	Format(sig, maxlen, "%s#*%s", head, tail);
}

void Config_NormList(char[] list, int maxlen)
{
	if (list[0] == '\0')
	{
		return;
	}
	char parts[MVMC_MAX_NEED][MVMC_SIG];
	int n = ExplodeString(list, "|", parts, sizeof(parts), sizeof(parts[]));
	list[0] = '\0';
	for (int i = 0; i < n; i++)
	{
		TrimString(parts[i]);
		Config_Norm(parts[i], sizeof(parts[]));
		Format(list, maxlen, "%s%s%s", list, i > 0 ? "|" : "", parts[i]);
	}
}
