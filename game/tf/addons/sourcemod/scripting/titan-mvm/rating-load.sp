// titan-mvm: what the loaded mission file holds (#1483). Each wave's robots, giants and tanks with
// their health, and the seconds they need to spawn, summed up for the website, which works out the
// star times from them (packages/game-contract, mvm-estimate.ts). Without a file that can be read
// nothing is sent: the website's own list and recorded clears make the star times.
//
// The file is read as TF2 reads it: KeyValues with "#base" files, also from inside its packages.
// Robots and whole groups take what they do not say themselves from their "Template". Support
// robots are not counted, they come until the wave is won. Read once per mission.
//
// A wave can say nothing of its length, as when a script ends it (Load_Readable): it is sent as all
// zeros and only it has no star times. Missions that say it of no wave are not sent, nor is the
// Machine Attacks story, where robots come as the team moves on.
//
// Log line (grep "rating:"):
//   rating: read <file>: <n> waves, <r> robots, <g> giants, <t> tanks, <h> health, <s> s to spawn
//   rating: <file> does not say how long wave <n>[, <n>] takes, no star times for it
//   rating: <file> does not say how long it takes, no star times from it
//   rating: <file> is Machine Attacks, its star times come from the website's list and the ranked clears
//   rating: <file> has more waves than the website takes (<n>), no star times from it

#define LOAD_DEPTH 8      // templates of templates
#define LOAD_EVENT_WAVES 16 // most waves in an event: one has room for 8 KB, and a wave takes 110 bytes

/** A robot as its section or template has it. */
enum struct LoadBot
{
	int health;           // 0 not said
	char class[32];
	bool giant;           // Attributes MiniBoss
	char template[64];
}

static char s_sLoadFile[PLATFORM_MAX_PATH];  // the file s_hLoadWaves is of, "" none
static JSONArray s_hLoadWaves;               // null when it could not be read
static StringMap s_hLoadBots;                // name -> LoadBot
static StringMap s_hLoadGroups;              // name -> LoadSpawn, templates of whole groups

void Load_OnMapStart()
{
	s_sLoadFile[0] = '\0';
	delete s_hLoadWaves;
	delete g_hLoadLeft;
}

/** Adds "load" to a request or an event: the mission, and the scaling for `team` defenders. */
void Load_AddTo(JSONObject payload, int team)
{
	Load_Read();
	if (s_hLoadWaves == null)
	{
		return;
	}
	JSONObject load = new JSONObject();
	bool scaled = Scale_Active();
	float aot = g_iScaleAot > 0 ? ScaleAot_Health(team, g_iScaleTier) : 1.0; // robots only, no tanks (#6343)
	load.SetInt("healthPercent", scaled ? RoundToNearest(Scale_Health(team) * 100.0) : RoundToNearest(aot * 100.0));
	load.SetInt("keepPercent", scaled && Scale_CountOn() ? Scale_KeepPercent(team, g_cvScaleCount.FloatValue) : 100);
	load.SetInt("tankPercent", scaled ? RoundToNearest(Scale_X1000Tank() * 100.0) : RoundToNearest(100.0 / aot));
	load.Set("waves", s_hLoadWaves);
	payload.Set("load", load);
	delete load;
}

/**
 * The same for an event. A long mission is left out, as the website refuses an event that is too large:
 * it then takes what the last question for star times told it of the mission.
 */
void Load_AddToEvent(JSONObject payload, int team)
{
	Load_Read();
	if (s_hLoadWaves != null && s_hLoadWaves.Length <= LOAD_EVENT_WAVES)
	{
		Load_AddTo(payload, team);
	}
}

/** Adds "mods": what changes a run (mvm-estimate.ts has their names). */
void Load_AddMods(JSONObject payload)
{
	static const char names[][] = { "glass", "gravity", "bloodlust", "hardcore", "norespawns" }; // MODS_*
	JSONArray mods = new JSONArray();
	for (int mod = 0; mod < sizeof(names); mod++)
	{
		if (Mods_BitOn(g_iMods, mod))
		{
			mods.PushString(names[mod]);
		}
	}
	if (Fast_Counts())
	{
		mods.PushString("fast");
	}
	if (g_bChaosOn)
	{
		mods.PushString("chaos");
	}
	payload.Set("mods", mods);
	delete mods;
}

/** Everything of Load_AddMods in one number, to see a change. */
int Load_ModBits()
{
	return g_iMods | (view_as<int>(Fast_Counts()) << 16) | (view_as<int>(g_bChaosOn) << 17);
}

/** Reads the loaded mission's file, once. */
void Load_Read()
{
	char path[PLATFORM_MAX_PATH];
	Mvm_PopPath(path, sizeof(path));
	if (path[0] == '\0' || StrEqual(path, s_sLoadFile))
	{
		return;
	}
	strcopy(s_sLoadFile, sizeof(s_sLoadFile), path);
	delete s_hLoadWaves;
	delete g_hLoadLeft;
	KeyValues kv = new KeyValues("Population");
	if (!kv.ImportFromFile(path))
	{
		LogMessage("rating: can not read %s, no star times from the mission itself", path);
		delete kv;
		return;
	}
	s_hLoadBots = new StringMap();
	s_hLoadGroups = new StringMap();
	Load_Templates(kv, false);
	Load_Templates(kv, true);
	Load_Waves(kv, path);
	delete s_hLoadBots;
	delete s_hLoadGroups;
	delete kv;
}

/** The robots under "Templates", or the groups there, which need the robots first. */
static void Load_Templates(KeyValues kv, bool groups)
{
	char name[64];
	if (!kv.GotoFirstSubKey())
	{
		return;
	}
	do
	{
		kv.GetSectionName(name, sizeof(name));
		if (!StrEqual(name, "Templates", false) || !kv.GotoFirstSubKey())
		{
			continue;
		}
		do
		{
			kv.GetSectionName(name, sizeof(name));
			Load_Lower(name);
			if (groups)
			{
				LoadSpawn spawn;
				Load_Spawn(kv, spawn, 0);
				if (spawn.units.Count() > 0.0)
				{
					s_hLoadGroups.SetArray(name, spawn, sizeof(spawn));
				}
			}
			else
			{
				LoadBot bot;
				Load_Bot(kv, bot);
				s_hLoadBots.SetArray(name, bot, sizeof(bot), false);
			}
		}
		while (kv.GotoNextKey());
		kv.GoBack();
	}
	while (kv.GotoNextKey());
	kv.GoBack();
}

static void Load_Waves(KeyValues kv, const char[] path)
{
	char name[64], missing[96];
	if (!kv.GotoFirstSubKey())
	{
		return;
	}
	JSONArray waves = new JSONArray();
	ArrayList left = new ArrayList(sizeof(LoadLeft));
	LoadUnits all;
	int seconds, unknown;
	do
	{
		kv.GetSectionName(name, sizeof(name));
		if (!StrEqual(name, "Wave", false))
		{
			continue;
		}
		ArrayList spawns = new ArrayList(sizeof(LoadSpawn));
		if (kv.GotoFirstSubKey())
		{
			do
			{
				kv.GetSectionName(name, sizeof(name));
				LoadSpawn spawn;
				if (!StrEqual(name, "WaveSpawn", false))
				{
					continue;
				}
				Load_Spawn(kv, spawn, 0);
				spawns.PushArray(spawn); // also one without robots: others wait for it (#6763)
			}
			while (kv.GotoNextKey());
			kv.GoBack();
		}
		LoadUnits sum;
		Load_WaveUnits(spawns, sum);
		int last = Load_WaveSeconds(spawns);
		delete spawns;
		LoadLeft hold;
		hold.known = Load_Known(sum, last);
		hold.seconds = last;
		hold.giants = sum.giants;
		hold.tanks = sum.tanks;
		hold.tankHealth = sum.tankHealth;
		left.PushArray(hold);
		if (!hold.known)
		{
			unknown++;
			Format(missing, sizeof(missing), "%s%s%d", missing, missing[0] == '\0' ? "" : ", ", waves.Length + 1);
		}
		JSONObject wave = new JSONObject();
		wave.SetInt("robots", Load_Whole(sum.robots));
		wave.SetInt("health", Load_Whole(sum.health));
		wave.SetInt("giants", Load_Whole(sum.giants));
		wave.SetInt("giantHealth", Load_Whole(sum.giantHealth));
		wave.SetInt("tanks", Load_Whole(sum.tanks));
		wave.SetInt("tankHealth", Load_Whole(sum.tankHealth));
		wave.SetInt("spawnSec", last);
		waves.Push(wave);
		delete wave;
		all.Add(sum, 1.0);
		seconds += last;
	}
	while (kv.GotoNextKey());
	kv.GoBack();
	Load_BusterMissions(kv, left);
	if (Mvm_MapContains("mvm_ma_"))
	{
		delete left; // robots come as the team moves on
	}
	g_hLoadLeft = left;
	int count = waves.Length;
	LogMessage("rating: read %s: %d waves, %d robots, %d giants, %d tanks, %d health, %d s to spawn", path, count, Load_Whole(all.robots),
		Load_Whole(all.giants), Load_Whole(all.tanks), Load_Whole(all.health + all.giantHealth + all.tankHealth), seconds);
	if (count > TIMES_WAVES)
	{
		LogMessage("rating: %s has more waves than the website takes (%d), no star times from it", path, count);
	}
	else if (Mvm_MapContains("mvm_ma_"))
	{
		LogMessage("rating: %s is Machine Attacks, its star times come from the website's list and the ranked clears", path);
	}
	else if (unknown == count)
	{
		LogMessage("rating: %s does not say how long it takes, no star times from it", path);
	}
	else
	{
		if (unknown > 0)
		{
			LogMessage("rating: %s does not say how long wave %s takes, no star times for it", path, missing);
		}
		s_hLoadWaves = waves;
		return;
	}
	delete waves;
}

static void Load_Lower(char[] text)
{
	for (int i = 0; text[i] != '\0'; i++)
	{
		text[i] = CharToLower(text[i]);
	}
}

static void Load_Name(KeyValues kv, const char[] key, char[] out, int maxlen)
{
	kv.GetString(key, out, maxlen, out);
	Load_Lower(out);
}

/** A WaveSpawn, or a template of one, at the kv's position: what it says replaces what its template says. */
static void Load_Spawn(KeyValues kv, LoadSpawn spawn, int depth)
{
	char template[64], text[16];
	Load_Name(kv, "Template", template, sizeof(template));
	if (template[0] != '\0' && depth < LOAD_DEPTH)
	{
		s_hLoadGroups.GetArray(template, spawn, sizeof(spawn));
	}
	Load_Name(kv, "Name", spawn.name, sizeof(spawn.name));
	Load_Name(kv, "WaitForAllDead", spawn.afterDead, sizeof(spawn.afterDead));
	Load_Name(kv, "WaitForAllSpawned", spawn.afterSpawned, sizeof(spawn.afterSpawned));
	spawn.total = kv.GetNum("TotalCount", spawn.total);
	spawn.together = kv.GetNum("SpawnCount", spawn.together);
	spawn.before = kv.GetFloat("WaitBeforeStarting", spawn.before);
	spawn.between = kv.GetFloat("WaitBetweenSpawnsAfterDeath", spawn.between);
	spawn.between = kv.GetFloat("WaitBetweenSpawns", spawn.between);
	kv.GetString("Support", text, sizeof(text));
	spawn.support = spawn.support || text[0] != '\0';
	LoadUnits units;
	Load_Units(kv, units, 1.0, false, 0);
	if (units.Count() > 0.0)
	{
		spawn.units = units;
	}
}

/** Adds what the sections at the kv's position spawn, `times` times. `choice`: only one of them comes. */
static void Load_Units(KeyValues kv, LoadUnits sum, float times, bool choice, int depth)
{
	char name[32];
	if (depth > LOAD_DEPTH || !kv.GotoFirstSubKey())
	{
		return;
	}
	if (choice)
	{
		int choices = 1;
		while (kv.GotoNextKey())
		{
			choices++;
		}
		kv.GoBack();
		kv.GotoFirstSubKey();
		times /= float(choices);
	}
	do
	{
		kv.GetSectionName(name, sizeof(name));
		if (StrEqual(name, "TFBot", false))
		{
			LoadBot bot;
			Load_Bot(kv, bot);
			Load_Resolve(bot);
			if (bot.giant)
			{
				sum.giants += times;
				sum.giantHealth += float(bot.health) * times;
			}
			else
			{
				sum.robots += times;
				sum.health += float(bot.health) * times;
			}
		}
		else if (StrEqual(name, "Tank", false))
		{
			sum.tanks += times;
			sum.tankHealth += kv.GetFloat("Health", LOAD_TANK_HEALTH) * times;
		}
		else if (StrEqual(name, "Squad", false))
		{
			Load_Units(kv, sum, times, false, depth + 1);
		}
		else if (StrEqual(name, "Mob", false))
		{
			int count = kv.GetNum("Count", 1);
			Load_Units(kv, sum, times * float(count < 1 ? 1 : count), false, depth + 1);
		}
		else if (StrEqual(name, "RandomChoice", false))
		{
			Load_Units(kv, sum, times, true, depth + 1);
		}
	}
	while (kv.GotoNextKey());
	kv.GoBack();
}

/** A robot's own words. "Attributes" may be there more than once, so its keys are gone over one by one. */
static void Load_Bot(KeyValues kv, LoadBot bot)
{
	char key[32], value[64];
	if (!kv.GotoFirstSubKey(false))
	{
		return;
	}
	do
	{
		kv.GetSectionName(key, sizeof(key));
		if (kv.GetDataType(NULL_STRING) == KvData_None)
		{
			continue; // a section
		}
		kv.GetString(NULL_STRING, value, sizeof(value));
		if (StrEqual(key, "Health", false))
		{
			bot.health = StringToInt(value);
		}
		else if (StrEqual(key, "Class", false))
		{
			strcopy(bot.class, sizeof(bot.class), value);
		}
		else if (StrEqual(key, "Template", false))
		{
			Load_Lower(value);
			strcopy(bot.template, sizeof(bot.template), value);
		}
		else if (StrEqual(key, "Attributes", false) && StrEqual(value, "MiniBoss", false))
		{
			bot.giant = true;
		}
	}
	while (kv.GotoNextKey(false));
	kv.GoBack();
}

/** Fills in what a robot takes from its templates, and the health of its class. */
static void Load_Resolve(LoadBot bot)
{
	LoadBot from;
	for (int depth = 0; depth < LOAD_DEPTH && bot.template[0] != '\0'; depth++)
	{
		if (!s_hLoadBots.GetArray(bot.template, from, sizeof(from)))
		{
			break;
		}
		if (bot.health <= 0)
		{
			bot.health = from.health;
		}
		if (bot.class[0] == '\0')
		{
			strcopy(bot.class, sizeof(bot.class), from.class);
		}
		bot.giant = bot.giant || from.giant;
		strcopy(bot.template, sizeof(bot.template), from.template);
	}
	if (bot.health <= 0)
	{
		bot.health = Load_ClassHealth(bot.class);
	}
}
