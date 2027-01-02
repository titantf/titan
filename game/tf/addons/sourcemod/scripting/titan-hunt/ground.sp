// titan-hunt: the cards that lie here because their holder died (#6859), nine
// at most. The website says which and for how long; where they lie is known
// here only, by the death. Each shows its time, and blinks at the end.

#define GROUND_TICK 0.1
#define GROUND_RESPAWN_SECONDS 2.0
#define GROUND_TEXT_UP 84.0        // the time, over the card
#define GROUND_TEXT_SIZE 11.0
#define GROUND_SOUND_DROP "items/gift_drop.wav"
#define GROUND_SOUND_TAKE "items/gift_pickup.wav"
#define DEATHS_KEPT 12

enum struct GroundCard
{
	bool out;
	int card;
	char drop[DROP_ID_LEN];
	char name[HUNT_NAME_LEN];
	char prop_name[32];
	float spot[3];
	float until;
	float bornAt;
	float bobNext;
	float spawnNext;
	bool rising;
	bool lit;
	int shown;                 // the second on its text
	int prop;
	int glow;
	int text;
}

enum struct HuntDeath
{
	char id[DROP_ID_LEN];
	char player[TITAN_CHAT_NAME_BYTES]; // as chat shows it
	float at[3];
	float stood[3];
	bool hasStood;
	bool placed;
	float first[3];            // where the first of its cards lies
	int step;                  // places tried around it
}

static GroundCard s_Cards[HUNT_CARDS];
static HuntDeath s_Deaths[DEATHS_KEPT];
static int s_DeathNext;
static Handle s_Tick;

bool Ground_Any()
{
	for (int i = 0; i < HUNT_CARDS; i++)
	{
		if (s_Cards[i].out)
		{
			return true;
		}
	}
	return false;
}

/** A holder died at `at`; the cards come with the answer of the website. */
void Ground_Remember(const char[] id, const char[] player, const float at[3], const float stood[3], bool hasStood)
{
	HuntDeath death;
	strcopy(death.id, sizeof(death.id), id);
	strcopy(death.player, sizeof(death.player), player);
	death.at = at;
	death.stood = stood;
	death.hasStood = hasStood;
	s_Deaths[s_DeathNext] = death;
	s_DeathNext = (s_DeathNext + 1) % DEATHS_KEPT;
}

static int Ground_FindDeath(const char[] id)
{
	for (int i = 0; i < DEATHS_KEPT; i++)
	{
		if (id[0] != '\0' && StrEqual(s_Deaths[i].id, id))
		{
			return i;
		}
	}
	return -1;
}

static int Ground_Find(const char[] drop)
{
	for (int i = 0; i < HUNT_CARDS; i++)
	{
		if (s_Cards[i].out && StrEqual(s_Cards[i].drop, drop))
		{
			return i;
		}
	}
	return -1;
}

/** The cards the website says lie here; a new one is put down and told. `known` marks those that lie here now. */
static void Ground_Read(JSONArray cards, bool known[HUNT_CARDS])
{
	char id[DROP_ID_LEN], drop[DROP_ID_LEN], name[HUNT_NAME_LEN], first[HUNT_NAME_LEN];
	int count = cards.Length;
	int fell = 0;
	int left = 0;
	int death = -1;
	for (int i = 0; i < count; i++)
	{
		JSONObject card = view_as<JSONObject>(cards.Get(i));
		card.GetString("death", id, sizeof(id));
		card.GetString("drop", drop, sizeof(drop));
		card.GetString("name", name, sizeof(name));
		int number = card.GetInt("card");
		int seconds = card.GetInt("left");
		delete card;
		int at = Ground_Find(drop);
		int from = Ground_FindDeath(id);
		// A death nobody here knows: this plugin started again. It goes back into play by itself.
		if (at == -1 && from != -1 && seconds > 0 && !Drop_IsOver(drop))
		{
			TitanAPI_SanitizeRemoteText(name, sizeof(name));
			at = Ground_Add(number, drop, name, seconds, from);
			if (at != -1)
			{
				if (fell++ == 0)
				{
					strcopy(first, sizeof(first), name);
				}
				death = from;
				left = seconds;
			}
		}
		if (at != -1)
		{
			known[at] = true;
		}
	}
	if (fell == 0)
	{
		return;
	}
	char time[24];
	Drop_Words(left, time, sizeof(time));
	if (fell == 1)
	{
		Titan_PrintPlainAll("%s dropped the %s%s%s! Anyone can pick it up for %s.", s_Deaths[death].player, TITAN_COLOR_GOLD, first, TITAN_COLOR_DEFAULT, time);
	}
	else
	{
		Titan_PrintPlainAll("%s dropped %s%d Hunt Cards%s! Anyone can pick them up for %s.", s_Deaths[death].player, TITAN_COLOR_GOLD, fell, TITAN_COLOR_DEFAULT, time);
	}
	PrecacheSound(GROUND_SOUND_DROP, true);
	EmitSoundToAll(GROUND_SOUND_DROP);
}

/** The answer to a death: these cards fell. */
void Ground_Put(JSONArray cards)
{
	bool known[HUNT_CARDS];
	Ground_Read(cards, known);
}

/** What the website says lies here, asked at `askedAt`: a card it no longer has is gone. */
void Ground_Sync(JSONArray cards, float askedAt)
{
	bool known[HUNT_CARDS];
	Ground_Read(cards, known);
	for (int i = 0; i < HUNT_CARDS; i++)
	{
		if (s_Cards[i].out && !known[i] && s_Cards[i].bornAt < askedAt)
		{
			LogMessage("[hunt] %s is not on the ground any more", s_Cards[i].name);
			Ground_End(i);
		}
	}
}

static int Ground_Add(int number, const char[] drop, const char[] name, int seconds, int death)
{
	int at = -1;
	for (int i = 0; i < HUNT_CARDS && at == -1; i++)
	{
		if (!s_Cards[i].out)
		{
			at = i;
		}
	}
	if (at == -1)
	{
		return -1;
	}
	GroundCard card;
	card.out = true;
	card.card = number;
	strcopy(card.drop, sizeof(card.drop), drop);
	strcopy(card.name, sizeof(card.name), name);
	FormatEx(card.prop_name, sizeof(card.prop_name), "titan_hunt_drop_%d", at);
	card.bornAt = GetEngineTime();
	card.until = card.bornAt + float(seconds);
	card.lit = true;
	card.shown = -1;
	card.prop = INVALID_ENT_REFERENCE;
	card.glow = INVALID_ENT_REFERENCE;
	card.text = INVALID_ENT_REFERENCE;
	Ground_Spot(death, card.spot);
	s_Cards[at] = card;
	Ground_Spawn(at);
	LogMessage("[hunt] %s fell at %.0f %.0f %.0f, %d seconds to take it", name, card.spot[0], card.spot[1], card.spot[2], seconds);
	if (s_Tick == null)
	{
		s_Tick = CreateTimer(GROUND_TICK, Ground_Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	return at;
}

/** The first card lies where the player fell, the others around it. */
static void Ground_Spot(int death, float spot[3])
{
	if (!s_Deaths[death].placed)
	{
		Place_Learn();
		Place_First(s_Deaths[death].at, s_Deaths[death].stood, s_Deaths[death].hasStood, spot);
		s_Deaths[death].placed = true;
		s_Deaths[death].first = spot;
		return;
	}
	float first[3];
	first = s_Deaths[death].first;
	int step = s_Deaths[death].step;
	Place_Next(first, step, spot);
	s_Deaths[death].step = step;
}

static void Ground_Spawn(int i)
{
	float now = GetEngineTime();
	s_Cards[i].spawnNext = now + GROUND_RESPAWN_SECONDS;
	Ground_Hide(i);
	int prop = Prop_Make(s_Cards[i].card, s_Cards[i].spot, s_Cards[i].prop_name);
	if (prop == INVALID_ENT_REFERENCE)
	{
		return;
	}
	s_Cards[i].prop = prop;
	s_Cards[i].glow = Prop_Glow(s_Cards[i].prop_name);
	s_Cards[i].bobNext = 0.0;
	s_Cards[i].lit = true;
	float at[3];
	at = s_Cards[i].spot;
	at[2] += GROUND_TEXT_UP;
	static const int gold[4] = { 224, 218, 102, 255 };
	int left = RoundToCeil(s_Cards[i].until - now);
	char clock[16];
	Drop_Clock(left, clock, sizeof(clock));
	int text = Titan_CreateWorldTextAt(at, clock, GROUND_TEXT_SIZE, gold);
	s_Cards[i].text = text > 0 ? EntIndexToEntRef(text) : INVALID_ENT_REFERENCE;
	s_Cards[i].shown = left;
}

public Action Ground_Tick(Handle timer)
{
	float now = GetEngineTime();
	int late = 0;
	char name[HUNT_NAME_LEN];
	for (int i = 0; i < HUNT_CARDS; i++)
	{
		if (!s_Cards[i].out)
		{
			continue;
		}
		if (now >= s_Cards[i].until)
		{
			late++;
			strcopy(name, sizeof(name), s_Cards[i].name);
			LogMessage("[hunt] Nobody took %s in time", name);
			Ground_End(i);
			continue;
		}
		Ground_Show(i, now);
	}
	if (late == 1)
	{
		Titan_PrintPlainAll("Nobody took the %s%s%s. It goes back into play.", TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT);
	}
	else if (late > 1)
	{
		Titan_PrintPlainAll("Nobody took %s%d Hunt Cards%s. They go back into play.", TITAN_COLOR_GOLD, late, TITAN_COLOR_DEFAULT);
	}
	if (!Ground_Any())
	{
		s_Tick = null;
		return Plugin_Stop;
	}
	Claim_Check(now);
	return Plugin_Continue;
}

/** Its float, its time, and the blinking at the end. A new round clears the map: then it comes back. */
static void Ground_Show(int i, float now)
{
	int prop = EntRefToEntIndex(s_Cards[i].prop);
	if (prop == INVALID_ENT_REFERENCE)
	{
		if (now >= s_Cards[i].spawnNext)
		{
			Ground_Spawn(i);
		}
		return;
	}
	if (now >= s_Cards[i].bobNext)
	{
		s_Cards[i].bobNext = now + HUNT_BOB_SECONDS;
		s_Cards[i].rising = !s_Cards[i].rising;
		Prop_Bob(prop, s_Cards[i].spot, s_Cards[i].rising);
	}
	float left = s_Cards[i].until - now;
	int seconds = RoundToCeil(left);
	int text = EntRefToEntIndex(s_Cards[i].text);
	if (seconds != s_Cards[i].shown && text != INVALID_ENT_REFERENCE)
	{
		char clock[16];
		Drop_Clock(seconds, clock, sizeof(clock));
		Titan_SetWorldTextMessage(text, clock);
		s_Cards[i].shown = seconds;
	}
	bool lit = Drop_Lit(left);
	if (lit != s_Cards[i].lit)
	{
		s_Cards[i].lit = lit;
		AcceptEntityInput(prop, lit ? "TurnOn" : "TurnOff");
		int glow = EntRefToEntIndex(s_Cards[i].glow);
		if (glow != INVALID_ENT_REFERENCE)
		{
			AcceptEntityInput(glow, lit ? "Enable" : "Disable");
		}
	}
}

/** The card a player with these feet touches, by its drop and name. */
bool Ground_Touched(const float feet[3], char[] drop, int dropLen, char[] name, int nameLen)
{
	for (int i = 0; i < HUNT_CARDS; i++)
	{
		if (s_Cards[i].out && Hunt_Touches(feet, s_Cards[i].spot))
		{
			strcopy(drop, dropLen, s_Cards[i].drop);
			strcopy(name, nameLen, s_Cards[i].name);
			return true;
		}
	}
	return false;
}

/** Somebody has it, here or already before. `client` is 0 when it was nobody here. */
void Ground_Taken(const char[] drop, const char[] name, int client)
{
	int at = Ground_Find(drop);
	if (at != -1)
	{
		Ground_End(at);
	}
	else
	{
		Drop_SetOver(drop);
	}
	if (client < 1)
	{
		return;
	}
	LogMessage("[hunt] %L picked up %s", client, name);
	char player[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, player, sizeof(player));
	Titan_PrintPlainAll("%s picked up the %s%s%s!", player, TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT);
	PrecacheSound(GROUND_SOUND_TAKE, true);
	EmitSoundToAll(GROUND_SOUND_TAKE);
}

static void Ground_Hide(int i)
{
	Prop_Remove(s_Cards[i].glow);
	Prop_Remove(s_Cards[i].text);
	Prop_Remove(s_Cards[i].prop);
}

/** Off the map, and an older answer does not bring it back. */
static void Ground_End(int i)
{
	Drop_SetOver(s_Cards[i].drop);
	Ground_Hide(i);
	s_Cards[i].out = false;
}

/** Take them all off; the next answer of the website brings them back. */
void Ground_RemoveAll()
{
	for (int i = 0; i < HUNT_CARDS; i++)
	{
		if (s_Cards[i].out)
		{
			Ground_Hide(i);
			s_Cards[i].out = false;
		}
	}
}

/** The map takes its entities and the timer along, and the deaths on it are over. */
void Ground_MapEnd()
{
	s_Tick = null;
	for (int i = 0; i < HUNT_CARDS; i++)
	{
		s_Cards[i].out = false;
	}
	for (int i = 0; i < DEATHS_KEPT; i++)
	{
		s_Deaths[i].id[0] = '\0';
	}
}
