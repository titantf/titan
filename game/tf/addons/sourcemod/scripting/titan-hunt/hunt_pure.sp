// titan-hunt: the rules that need no game, tested by tests/test-titan-hunt.sp.

#define HUNT_CARDS 9
#define HUNT_WORD_LEN 12          // "outside", "red", "pickup"
#define HUNT_NEWS_ID_LEN 64
#define HUNT_NEWS_KEPT 32         // the website sends 8 at most, from the last five minutes
#define HUNT_NOWHERE -1.0         // the map has no such thing

#define HUNT_TOUCH_SIDE 48.0      // a player's half width and half a card: no reach through a wall
#define HUNT_TOUCH_UP 78.0        // feet above the floor the card floats over: a jump reaches it
#define HUNT_TOUCH_DOWN 60.0      // and below it, on stairs

#define HUNT_NEAR_OBJECTIVE 1000.0
#define HUNT_NEAR_PICKUP 350.0
#define HUNT_NEAR_SPAWN 1200.0
#define HUNT_MIDDLE 0.6           // the nearer spawn is at least this far, as a share of the other

/** TF2's own class cut-outs of the training maps, in the order of the cards. */
static const char s_Models[HUNT_CARDS][] =
{
	"models/props_training/target_scout.mdl",
	"models/props_training/target_soldier.mdl",
	"models/props_training/target_pyro.mdl",
	"models/props_training/target_demoman.mdl",
	"models/props_training/target_heavy.mdl",
	"models/props_training/target_engineer.mdl",
	"models/props_training/target_medic.mdl",
	"models/props_training/target_sniper.mdl",
	"models/props_training/target_spy.mdl",
};

/** Modes of titan-modes that play like TF2: people walk the map and a card is in nobody's way. */
static const char s_Modes[][] =
{
	"x1000", "winter", "halloween", "player-destruction", "class-wars", "randomizer", "mann-vs-mann",
};

static char s_News[HUNT_NEWS_KEPT][HUNT_NEWS_ID_LEN];
static int s_NewsNext;

/** The model of card 1..9. False for any other number. */
bool Hunt_Model(int card, char[] model, int maxlen)
{
	model[0] = '\0';
	if (card < 1 || card > HUNT_CARDS)
	{
		return false;
	}
	strcopy(model, maxlen, s_Models[card - 1]);
	return true;
}

/**
 * May a card lie here? Never in Mann vs. Machine: ranked runs are played
 * there, and a run cannot be told from a free game before it ends. Never on a
 * server that pays nothing, nor in a mode with its own rules (`mode` is the id
 * of titan-modes, "" for plain TF2).
 */
bool Hunt_ModeOk(bool mvm, bool noPay, const char[] mode)
{
	if (mvm || noPay)
	{
		return false;
	}
	if (mode[0] == '\0')
	{
		return true;
	}
	for (int i = 0; i < sizeof(s_Modes); i++)
	{
		if (StrEqual(mode, s_Modes[i]))
		{
			return true;
		}
	}
	return false;
}

/** Whose side of the map: the distances to both teams' spawns, HUNT_NOWHERE without one. */
void Hunt_Side(float red, float blu, char[] side, int maxlen)
{
	if (red < 0.0 || blu < 0.0)
	{
		strcopy(side, maxlen, "none");
		return;
	}
	float nearer = red < blu ? red : blu;
	float other = red < blu ? blu : red;
	if (nearer >= other * HUNT_MIDDLE)
	{
		strcopy(side, maxlen, "middle");
		return;
	}
	strcopy(side, maxlen, red < blu ? "red" : "blu");
}

/** What is close: an objective first, then a pack, then a spawn. Distances, HUNT_NOWHERE without one. */
void Hunt_Near(float point, float flag, float cart, float pickup, float spawn, char[] what, int maxlen)
{
	float best = HUNT_NEAR_OBJECTIVE;
	what[0] = '\0';
	if (cart >= 0.0 && cart <= best)
	{
		best = cart;
		strcopy(what, maxlen, "cart");
	}
	if (point >= 0.0 && point <= best)
	{
		best = point;
		strcopy(what, maxlen, "point");
	}
	if (flag >= 0.0 && flag <= best)
	{
		strcopy(what, maxlen, "flag");
	}
	if (what[0] != '\0')
	{
		return;
	}
	if (pickup >= 0.0 && pickup <= HUNT_NEAR_PICKUP)
	{
		strcopy(what, maxlen, "pickup");
	}
	else if (spawn >= 0.0 && spawn <= HUNT_NEAR_SPAWN)
	{
		strcopy(what, maxlen, "spawn");
	}
	else
	{
		strcopy(what, maxlen, "none");
	}
}

/** Does a player with these feet touch a card that floats over `spot`? */
bool Hunt_Touches(const float feet[3], const float spot[3])
{
	float up = feet[2] - spot[2];
	if (up > HUNT_TOUCH_UP || up < -HUNT_TOUCH_DOWN)
	{
		return false;
	}
	float x = feet[0] - spot[0];
	float y = feet[1] - spot[1];
	return x * x + y * y <= HUNT_TOUCH_SIDE * HUNT_TOUCH_SIDE;
}

/** Remember one line of news. True the first time its id is seen, false for a repeat and without an id. */
bool Hunt_NewsSee(const char[] id)
{
	if (id[0] == '\0')
	{
		return false;
	}
	for (int i = 0; i < HUNT_NEWS_KEPT; i++)
	{
		if (StrEqual(s_News[i], id))
		{
			return false;
		}
	}
	strcopy(s_News[s_NewsNext], HUNT_NEWS_ID_LEN, id);
	s_NewsNext = (s_NewsNext + 1) % HUNT_NEWS_KEPT;
	return true;
}
