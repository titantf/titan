// titan-mvm: the pure parts of the mission reader (#1483): what a group of robots (a WaveSpawn of
// the mission file) holds, when the last one of it can be out, and the sums of a wave. Included by
// titan-mvm.sp and by tests/test-titan-mvm-load.sp on its own. Needs <sourcemod>.
// Also what the waves still to come hold, for the goal contracts of titan-missions (#4444).

#include <titan/mission-left>

// Above these a wave is not one of robots to shoot but of a script: nothing says how long it takes.
#define LOAD_SECONDS_MAX 3600
#define LOAD_UNITS_MAX 2500.0
#define LOAD_HEALTH_READ 8000000.0 // an hour of shooting for six
#define LOAD_HEALTH_MAX 2000000000.0
#define LOAD_ROBOT_HEALTH 200      // a robot without health and class
#define LOAD_TANK_HEALTH 20000.0
#define LOAD_WAVE_BREAK 30         // seconds between two waves, at least
#define LOAD_BUSTER_REST 30.0      // and between two Sentry Busters: a sentry has to earn the next one

/** What spawns together: robots, giants and tanks with their health, "RandomChoice" as its average. */
enum struct LoadUnits
{
	float robots;
	float health;
	float giants;
	float giantHealth;
	float tanks;
	float tankHealth;

	void Add(LoadUnits other, float times)
	{
		this.robots += other.robots * times;
		this.health += other.health * times;
		this.giants += other.giants * times;
		this.giantHealth += other.giantHealth * times;
		this.tanks += other.tanks * times;
		this.tankHealth += other.tankHealth * times;
	}

	float Count()
	{
		return this.robots + this.giants + this.tanks;
	}

	void Clear()
	{
		this.robots = 0.0;
		this.health = 0.0;
		this.giants = 0.0;
		this.giantHealth = 0.0;
		this.tanks = 0.0;
		this.tankHealth = 0.0;
	}
}

/** One WaveSpawn. The names are in lower case. */
enum struct LoadSpawn
{
	char name[64];
	char afterDead[64];     // WaitForAllDead
	char afterSpawned[64];  // WaitForAllSpawned
	int total;              // TotalCount
	int together;           // SpawnCount
	float before;           // WaitBeforeStarting
	float between;          // WaitBetweenSpawns
	bool support;           // comes until the wave ends: never counted
	LoadUnits units;        // one of each that spawns together
}

/** What a wave holds that a goal contract can ask for. */
enum struct LoadLeft
{
	bool known;             // Load_Known
	int seconds;            // Load_WaveSeconds
	float giants;
	float tanks;
	float tankHealth;
	int busters;

	float Of(int what)
	{
		switch (what)
		{
			case TITAN_LEFT_GIANTS: return this.giants;
			case TITAN_LEFT_TANKS: return this.tanks;
			case TITAN_LEFT_TANK_HEALTH: return this.tankHealth;
		}
		return float(this.busters);
	}
}

/** The health of a robot that has none of its own, by its class ("Heavyweapons"). */
int Load_ClassHealth(const char[] class)
{
	static const char names[][] = { "scout", "pyro", "demoman", "heavy", "engineer", "medic", "sniper", "spy" };
	static const int health[] = { 125, 175, 175, 300, 125, 150, 125, 125 };
	for (int i = 0; i < sizeof(names); i++)
	{
		if (strncmp(class, names[i], strlen(names[i]), false) == 0)
		{
			return health[i];
		}
	}
	return LOAD_ROBOT_HEALTH;
}

/** Seconds from the start of a group to its last robot. */
float Load_SpawnSeconds(int total, int together, float before, float between)
{
	int groups = together > 1 ? (total + together - 1) / together : total;
	return before + (groups > 1 ? float(groups - 1) * between : 0.0);
}

/**
 * Seconds until the last robot of a wave can be out when each one dies at once, -1 when groups wait for each other.
 * A group without robots only waits (#6763): TF2 waits its WaitBeforeStarting, and the wave does not end before.
 */
int Load_WaveSeconds(ArrayList spawns)
{
	int count = spawns.Length;
	float[] end = new float[count + 1];
	LoadSpawn spawn, other;
	bool moved = true;
	// Groups wait for others, also for later ones in the file: go over them until nothing moves.
	for (int pass = 0; moved && pass <= count; pass++)
	{
		moved = false;
		for (int i = 0; i < count; i++)
		{
			spawns.GetArray(i, spawn);
			float start = 0.0;
			for (int j = 0; j < count; j++)
			{
				if (j == i || end[j] <= start || (spawn.afterDead[0] == '\0' && spawn.afterSpawned[0] == '\0'))
				{
					continue;
				}
				spawns.GetArray(j, other);
				if (other.name[0] != '\0' && (StrEqual(other.name, spawn.afterDead) || StrEqual(other.name, spawn.afterSpawned)))
				{
					start = end[j];
				}
			}
			int total = spawn.units.Count() > 0.0 ? spawn.total : 0;
			float done = start + Load_SpawnSeconds(total, spawn.together, spawn.before, spawn.between);
			if (done != end[i])
			{
				end[i] = done;
				moved = true;
			}
		}
	}
	if (moved)
	{
		return -1;
	}
	float last = 0.0;
	for (int i = 0; i < count; i++)
	{
		spawns.GetArray(i, spawn);
		if (!spawn.support && end[i] > last)
		{
			last = end[i];
		}
	}
	return RoundToCeil(last);
}

/** Everything of a wave that has to die, without support robots. */
void Load_WaveUnits(ArrayList spawns, LoadUnits sum)
{
	LoadSpawn spawn;
	for (int i = 0; i < spawns.Length; i++)
	{
		spawns.GetArray(i, spawn);
		float each = spawn.units.Count();
		if (!spawn.support && spawn.total > 0 && each > 0.0)
		{
			// TotalCount is all robots of the group, whatever share of them is a giant.
			sum.Add(spawn.units, float(spawn.total) / each);
		}
	}
}

/** The mission file says how long a wave takes: it has robots, not an endless number, and all of them come. */
bool Load_Readable(LoadUnits sum, int seconds)
{
	float count = sum.Count();
	return seconds >= 0 && seconds <= LOAD_SECONDS_MAX && count > 0.0 && count <= LOAD_UNITS_MAX
		&& sum.health + sum.giantHealth + sum.tankHealth <= LOAD_HEALTH_READ;
}

/** The same. A wave it is not said of is sent as all zeros: the website gives only that wave no star times. */
bool Load_Known(LoadUnits sum, int &seconds)
{
	if (Load_Readable(sum, seconds))
	{
		return true;
	}
	sum.Clear();
	seconds = 0;
	return false;
}

/**
 * Sentry Busters that can come in a wave of `seconds`, from a "Mission" section of the file: from wave
 * `begin` on for `waves` waves (0 all), the first after `initial` seconds, the next `cooldown` later.
 */
int Load_Busters(int wave, int begin, int waves, float initial, float cooldown, int seconds)
{
	if (wave < begin || (waves > 0 && wave >= begin + waves) || seconds <= 0 || float(seconds) < initial)
	{
		return 0;
	}
	float rest = cooldown < LOAD_BUSTER_REST ? LOAD_BUSTER_REST : cooldown;
	return 1 + RoundToFloor((float(seconds) - initial) / rest);
}

/**
 * How many of `what` (TITAN_LEFT_*) the waves (LoadLeft) from wave `from` on hold, as far as all their
 * robots can be out within `seconds`. A wave whose length is not known ends the count.
 */
float Load_Left(ArrayList waves, int from, int what, int seconds)
{
	LoadLeft wave;
	float sum = 0.0;
	int used = 0;
	for (int i = from < 1 ? 0 : from - 1; i < waves.Length; i++)
	{
		waves.GetArray(i, wave);
		used += wave.seconds;
		if (!wave.known || used > seconds)
		{
			break;
		}
		sum += wave.Of(what);
		used += LOAD_WAVE_BREAK;
	}
	return sum;
}

/** A sum as a whole number that fits a cell. */
int Load_Whole(float value)
{
	return value >= LOAD_HEALTH_MAX ? RoundToFloor(LOAD_HEALTH_MAX) : RoundToNearest(value);
}
