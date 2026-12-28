// titan-seasonal: the pure part of the fireworks (titantf/titan#1540), shared by
// the New Year show (newyear_show.sp) and the MvM victory show
// (fireworks_victory.sp): how many bursts, shells and sounds go off when, which
// stock effects and sounds they are, and how much of it one player may be sent.
//
// The plan is written per player and per ten seconds, and NY_Due spreads it
// evenly over the ticks, so the sky never empties between two volleys. It is as
// full as the first fireworks were (#1768: 12 to 15 bursts a second, some 2500
// particles alive): about 16 bursts a second in the opening, 11 in the middle
// and 18 in the finale, and rising flares with their trails. The big ones, in
// the sky, have a plan of their own and go first: the many small ones (16 to 50
// particles for about a second) only grow while there is room, and a player has
// NY_TRAILS trails at once at most.
//
// Included by titan-seasonal.sp and by tests/test-titan-seasonal.sp
// (`bun run game:test:sm`). Needs newyear_pure.sp first.

#define NY_TICKS         8    // ticks of a show per second

enum NyShow
{
	NyShow_Full,                 // the New Year
	NyShow_Mvm,                  // the New Year in the middle of an MvM wave
	NyShow_Victory               // an MvM mission won
}

// All by show and stage (opening, steady, finale, light), per ten seconds.

/** Bursts every player is sent, the shells' they can see among them. */
static const int g_iNYBursts[3][4] =
{
	{ 160, 110, 180, 20 },
	{ 80, 60, 100, 20 },
	{ 160, 110, 180, 20 }
};

/** Of those, the big ones in the sky every player is to see, the shells' among them. */
static const int g_iNYHeavy[3][4] =
{
	{ 60, 40, 70, 5 },
	{ 25, 20, 30, 5 },
	{ 60, 40, 70, 5 }
};

/** Shells from the ground, on the whole map (every other one near RED for a victory). */
static const int g_iNYShells[3][4] =
{
	{ 80, 50, 90, 5 },
	{ 30, 20, 40, 5 },
	{ 80, 50, 90, 5 }
};

/** The table column of a stage; -1 when nothing goes up. */
static int NY_Column(NyStage stage)
{
	return stage == NyStage_Over ? -1 : view_as<int>(stage);
}

int NY_PlanBursts(NyShow show, NyStage stage)
{
	int column = NY_Column(stage);
	return column == -1 ? 0 : g_iNYBursts[view_as<int>(show)][column];
}

int NY_PlanHeavy(NyShow show, NyStage stage)
{
	int column = NY_Column(stage);
	return column == -1 ? 0 : g_iNYHeavy[view_as<int>(show)][column];
}

int NY_PlanShells(NyShow show, NyStage stage)
{
	int column = NY_Column(stage);
	return column == -1 ? 0 : g_iNYShells[view_as<int>(show)][column];
}

/** How many of `plan` things per ten seconds are due on this tick (0 or more): evenly spread. */
int NY_Due(int plan, int tick)
{
	return (tick + 1) * plan / (10 * NY_TICKS) - tick * plan / (10 * NY_TICKS);
}

#define NY_OWED_MOST     6    // bursts a player can be behind the plan

/** The bursts a player has still to get after a tick with `due` more; in the light part the shells left from the finale count for nothing. */
int NY_Owed(int owed, int due, NyStage stage)
{
	if (stage == NyStage_Light && owed < 0)
	{
		owed = 0;
	}
	owed += due;
	return owed > NY_OWED_MOST ? NY_OWED_MOST : owed;
}

/** The show is `running` now: true when that is news, once for each start and end (`told`: the last thing said). */
bool NY_IsNews(bool &told, bool running)
{
	bool news = told != running;
	told = running;
	return news;
}

/**
 * The shows are for this player: a human who is not in Low Performance Mode.
 * Outdated Titan content does not count: the shows need none of it, so give
 * them only TF2's own effects and sounds.
 * A living bot stands in for them only in an admin's `test` with none of the
 * `humans` on the server (#1768), so a test on an empty one shows all of it.
 */
bool NY_Watches(bool human, bool lowPerformance, bool alive, bool test, int humans)
{
	return human ? !lowPerformance : test && humans == 0 && alive;
}

/** The part of a player's budget a stage may fill. */
int NY_StageBudget(int budget, NyStage stage)
{
	switch (stage)
	{
		case NyStage_Steady:
		{
			return budget * 75 / 100;
		}
		case NyStage_Opening, NyStage_Finale:
		{
			return budget;
		}
		case NyStage_Light:
		{
			return budget * 50 / 100;
		}
	}
	return 0;
}

/** Where burst number `n` in front of a player goes: up from the horizon, off their aim and away, each step somewhere else. */
void NY_Aim(int n, float &up, float &aside, float &away)
{
	static const float ups[] = { 14.0, 36.0, 22.0, 46.0, 10.0, 30.0 };
	static const float asides[] = { -40.0, 18.0, 50.0, -12.0, 32.0, -56.0, 4.0 };
	static const float aways[] = { 0.55, 0.9, 0.35, 0.75, 1.0 };
	up = ups[n % sizeof(ups)];
	aside = asides[n % sizeof(asides)];
	away = aways[n % sizeof(aways)];
}

/** How far up its climb shell number `n` bursts, 0 to 1. */
float NY_ShellHeight(int n)
{
	static const float heights[] = { 0.55, 0.95, 0.4, 0.75, 1.0, 0.65 };
	return heights[n % sizeof(heights)];
}

#define NY_BUDGET         2500 // particles of a show one player may have alive at once: the first fireworks' level (#1768)
#define NY_BUDGET_MVM     1000 // while an MvM wave runs, where the robots take their share already
#define NY_MAX_INTENSITY  2.0

/**
 * The particles of the show one player may have alive at once (0 = no
 * effects): the same however many players there are and whatever the weather
 * (#1768), less only while an MvM wave runs.
 */
int NY_Budget(NyShow show, float intensity)
{
	if (intensity <= 0.0)
	{
		return 0;
	}
	if (intensity > NY_MAX_INTENSITY)
	{
		intensity = NY_MAX_INTENSITY;
	}
	return RoundToNearest(float(show == NyShow_Mvm ? NY_BUDGET_MVM : NY_BUDGET) * intensity);
}

// A shell is a real flare (newyear_flares.sp), as the first fireworks' were:
// the game trails 300 particles a second behind it, each gone within a second,
// and there are few enough of them at once to leave the entities to the game.
#define NY_FLARES        16     // flares in the air at once, on the whole server
#define NY_TRAIL_RATE    300    // particles a second (flaregun_trail_red and _blue)
#define NY_TRAIL_SPARKS  6      // and of its sparkles
#define NY_TRAIL_FADE    1.0    // seconds until the last one is gone
#define NY_TRAILS        2      // one player has at once: each takes as much of the budget as two big bursts
#define NY_FLARE_CLIMB   1500.0 // the last part of a shell's climb, where the flare is seen
#define NY_FLARE_SPEED   2500.0 // at most, well under sv_maxvelocity (3500)
#define NY_FLIGHT_MIN    4      // ticks
#define NY_FLIGHT_MAX    6

/** The ticks a shell takes to climb `climb` units. */
int NY_Flight(float climb)
{
	int ticks = RoundToCeil(climb / NY_FLARE_SPEED * float(NY_TICKS));
	return ticks < NY_FLIGHT_MIN ? NY_FLIGHT_MIN : (ticks > NY_FLIGHT_MAX ? NY_FLIGHT_MAX : ticks);
}

/** The most particles alive behind a flare that flies `ticks` ticks. */
int NY_TrailWeight(int ticks)
{
	return NY_TRAIL_RATE * ticks / NY_TICKS + NY_TRAIL_SPARKS;
}

/** Seconds until the trail of such a flare is gone. */
float NY_TrailLife(int ticks)
{
	return float(ticks) / float(NY_TICKS) + NY_TRAIL_FADE;
}

// The stock TF2 effects of the shows. Every one ends by itself: a temp entity
// at a spot in the world cannot be stopped, so a looping system (such as the
// old fireworks' utaunt_firework_teamcolor_red: about 1180 particles, for ever)
// must never be listed here; its burst alone (red_stars3) is, in NY_KIND_OLD.
// Particles and seconds counted from TF2's own .pcf files.
#define NY_FX            30
#define NY_FX_LIFE_MAX   5.0
#define NY_FX_SMALL      32   // the most particles of a small burst once a stage's share is mostly used
#define NY_FX_TINY       16   // and of one that may still go up when it is full, inside the budget

#define NY_KIND_BIG      0    // hundreds of units wide: far off and high up
#define NY_KIND_MID      1
#define NY_KIND_SPARK    2    // small and short: most of the show, the countdown, tight rooms
#define NY_KIND_OLD      3    // the bursts of the first fireworks (#1328)
#define NY_KIND_GLOW     4    // the flash in the middle of one of those
#define NY_KIND_CONFETTI 5    // with balloons: spawn doors and objectives
#define NY_KIND_RAIN     6    // confetti around a player, and on a kill

static const char g_sNYFx[NY_FX][] =
{
	"eb_tp_normal_bits",                  // a blue and purple ball
	"merasmus_tp_bits",                   // a green ball
	"green_wof_sparks",                   // sparks that rain down
	"drg_cow_explosioncore_normal",       // a red flash with sparks
	"drg_cow_explosioncore_normal_blue",
	"mini_fireworks",                     // blue stars trailing gold and magenta
	"powerup_supernova_explode_red_spikes",  // a ring
	"powerup_supernova_explode_blue_spikes",
	"tada_sparkleburst",                  // a twinkling ball
	"utaunt_arcane_green_sparkle_start",  // a ring of twinkles
	"utaunt_arcane_purple_sparkle_start",
	"drg_cow_explosion_sparks",           // red
	"drg_cow_explosion_sparks_blue",
	"mvm_cash_explosion_embers",          // orange
	"wrenchmotron_teleport_sparks",       // white
	"taunt_pyro_balloon_explosion_stars", // gold
	"taunt_conga_fireworks01",            // orange to green, with a flash
	"taunt_conga_fireworks02",
	"utaunt_firework_red_stars3",
	"utaunt_firework_blue_stars3",
	"ExplosionCore_MidAir_Flare",         // an orange burst
	"bday_confetti",
	"achieved",                           // the star of an achievement, with mini_fireworks
	"lowV_impactglow",
	"bday_confetti",
	"finishline_confetti",
	"bday_confetti_colors",
	"tr_bday_confetti_colors",
	"taunt_conga_confetti01",
	"taunt_conga_confetti02"
};

static const int g_iNYFxKind[NY_FX] =
{
	NY_KIND_BIG, NY_KIND_BIG, NY_KIND_BIG, NY_KIND_BIG, NY_KIND_BIG,
	NY_KIND_MID, NY_KIND_MID, NY_KIND_MID, NY_KIND_MID, NY_KIND_MID, NY_KIND_MID,
	NY_KIND_SPARK, NY_KIND_SPARK, NY_KIND_SPARK, NY_KIND_SPARK, NY_KIND_SPARK, NY_KIND_SPARK, NY_KIND_SPARK,
	NY_KIND_OLD, NY_KIND_OLD, NY_KIND_OLD, NY_KIND_OLD, NY_KIND_OLD,
	NY_KIND_GLOW,
	NY_KIND_CONFETTI, NY_KIND_CONFETTI,
	NY_KIND_RAIN, NY_KIND_RAIN, NY_KIND_RAIN, NY_KIND_RAIN
};

/** Particles one of them has alive. */
static const int g_iNYFxWeight[NY_FX] =
{
	120, 120, 101, 92, 92,
	211, 100, 100, 64, 30, 30,
	50, 50, 40, 32, 32, 16, 16,
	240, 240, 98, 100, 212,
	3,
	100, 100,
	32, 32, 16, 16
};

/** Seconds until its last particle is gone. */
static const float g_flNYFxLife[NY_FX] =
{
	2.5, 1.5, 3.0, 1.2, 1.2,
	3.6, 1.0, 1.0, 1.8, 3.0, 3.0,
	1.3, 1.3, 1.1, 1.0, 1.2, 1.5, 1.5,
	3.6, 3.6, 2.5, 5.0, 4.0,
	0.5,
	5.0, 5.0,
	3.0, 5.0, 4.0, 4.0
};

void NY_FxName(int fx, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sNYFx[fx]);
}

int NY_FxKind(int fx)
{
	return g_iNYFxKind[fx];
}

int NY_FxWeight(int fx)
{
	return g_iNYFxWeight[fx];
}

float NY_FxLife(int fx)
{
	return g_flNYFxLife[fx];
}

/** The kinds of the big bursts by turns: both shows' together. */
int NY_BigKind(int turn)
{
	static const int kinds[] = { NY_KIND_BIG, NY_KIND_OLD, NY_KIND_BIG, NY_KIND_MID };
	return kinds[turn % sizeof(kinds)];
}

/** One effect of `kind` with at most `room` particles, by `roll` (0 or more); -1 when none fits. */
int NY_PickFx(int kind, int room, int roll)
{
	int fits[NY_FX];
	int count = 0;
	for (int fx = 0; fx < NY_FX; fx++)
	{
		if (g_iNYFxKind[fx] == kind && g_iNYFxWeight[fx] <= room)
		{
			fits[count++] = fx;
		}
	}
	return count == 0 ? -1 : fits[roll % count];
}

#define NY_ROOM_BIG      95   // percent of the stage's share a big effect may fill: the rest is for tiny ones
#define NY_ROOM_CONFETTI 85   // and confetti
#define NY_ROOM_SMALL    35   // past this much only the smaller sparks: the room is for the big ones
#define NY_ROOM_TINY     50   // and past this much only the tiny ones

/**
 * The effect for a burst of `kind` for a player with `load` particles alive,
 * in a stage that may fill `share` of their `budget`; -1 when none fits. A big
 * one that does not fit becomes another big one, else a spark, and there is a
 * tiny one up to the budget itself, so a burst is nearly never left out.
 */
int NY_PickBurst(int kind, int load, int budget, int share, int roll)
{
	if (kind >= NY_KIND_CONFETTI)
	{
		int space = share * NY_ROOM_CONFETTI / 100 - load;
		int paper = NY_PickFx(kind, space, roll);
		return paper == -1 ? NY_PickFx(NY_KIND_RAIN, space, roll) : paper;
	}
	int room = share * NY_ROOM_BIG / 100 - load;
	int fx = kind == NY_KIND_SPARK ? -1 : NY_PickFx(kind, room, roll);
	if (fx == -1 && kind != NY_KIND_SPARK)
	{
		fx = NY_PickFx(NY_KIND_BIG, room, roll);
	}
	if (fx != -1)
	{
		return fx;
	}
	room = share - load;
	if (load > share * NY_ROOM_SMALL / 100 && room > NY_FX_SMALL)
	{
		room = NY_FX_SMALL;
	}
	if (load > share * NY_ROOM_TINY / 100 && room > NY_FX_TINY)
	{
		room = NY_FX_TINY;
	}
	fx = NY_PickFx(NY_KIND_SPARK, room, roll);
	if (fx != -1)
	{
		return fx;
	}
	room = budget - load;
	return NY_PickFx(NY_KIND_SPARK, room < NY_FX_TINY ? room : NY_FX_TINY, roll);
}

/** Effects alive at `now`, from the times they end. */
int NY_Alive(const float[] ends, int size, float now)
{
	int alive = 0;
	for (int i = 0; i < size; i++)
	{
		if (ends[i] > now)
		{
			alive++;
		}
	}
	return alive;
}

/** Particles alive at `now`. */
int NY_Load(const float[] ends, const int[] weights, int size, float now)
{
	int load = 0;
	for (int i = 0; i < size; i++)
	{
		if (ends[i] > now)
		{
			load += weights[i];
		}
	}
	return load;
}

/** Books an effect in a player's budget; false, and nothing booked, when it does not fit. */
bool NY_Take(float[] ends, int[] weights, int size, float now, int weight, float life, int budget)
{
	if (NY_Load(ends, weights, size, now) + weight > budget)
	{
		return false;
	}
	for (int i = 0; i < size; i++)
	{
		if (ends[i] <= now)
		{
			ends[i] = now + life;
			weights[i] = weight;
			return true;
		}
	}
	return false;
}

#define NY_HUD_WAIT_MOST 10   // seconds another text can keep the New Year's line away

/**
 * A HUD text at `x`, `y` stands where the New Year's line does: centred, and near enough to
 * TITAN_HUD_NEWS_Y that two lines of one reach the other. What starts at TITAN_HUD_TOP_Y ends over
 * it, and TITAN_HUD_TANK_Y is under it.
 */
bool NY_HudCovers(float x, float y)
{
	return x == -1.0 && y > TITAN_HUD_NEWS_Y - 0.07 && y < TITAN_HUD_TANK_Y - 0.005;
}

/** The seconds the line stays away for a text that shows for `shows` seconds. */
int NY_HudWait(float shows)
{
	if (shows >= float(NY_HUD_WAIT_MOST))
	{
		return NY_HUD_WAIT_MOST;
	}
	return shows > 0.0 ? RoundToCeil(shows) : 0;
}
