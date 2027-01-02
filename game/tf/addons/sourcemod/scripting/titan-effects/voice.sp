// titan-effects: class-specific voice item sounds (data extracted from legacy
// titan/item/type/{mediccry,battlecall,deathcry}.sp, whose if/else chains held
// one branch per item function and class). Row format:
//   "<category>|<item function>|<TFClassType, 0 = any>|<path format>|<variants>"
// A path format with %i / %02i takes a random variant of the day (see
// VOICE_DAY_VARIANTS) out of 1..<variants>. An item
// function that has rows but none for the player's class plays nothing (legacy
// behaviour); a function without rows plays "<dir>/<function>.mp3". Every
// Titan2.1 file that can play is in the Titan Core pack (medic cry 2037 has
// only pyro03 there).

static const char g_VoiceTable[][] =
{
	"medic|101|0|Titan2.1/Content/Items/7/101_%i.mp3|2",
	"medic|1405|0|Titan2.1/Content/Items/7/1405_0%i.mp3|4",
	"medic|749|0|Titan2.1/Content/Items/7/749.mp3|1",
	"medic|102|1|Titan2.1/Content/Items/7/102/scout0%i.mp3|2",
	"medic|102|3|Titan2.1/Content/Items/7/102/soldier.mp3|1",
	"medic|102|7|Titan2.1/Content/Items/7/102/pyro0%i.mp3|2",
	"medic|102|4|Titan2.1/Content/Items/7/102/demo.mp3|1",
	"medic|102|6|Titan2.1/Content/Items/7/102/heavy0%i.mp3|2",
	"medic|102|9|Titan2.1/Content/Items/7/102/engi.mp3|1",
	"medic|102|5|Titan2.1/Content/Items/7/102/medic.mp3|1",
	"medic|102|2|Titan2.1/Content/Items/7/102/sniper.mp3|1",
	"medic|102|8|Titan2.1/Content/Items/7/102/spy0%i.mp3|2",
	"medic|750|1|Titan2.1/Content/Items/7/750/scout0%i.wav|3",
	"medic|750|3|Titan2.1/Content/Items/7/750/soldier0%i.wav|3",
	"medic|750|7|Titan2.1/Content/Items/7/750/pyro.wav|1",
	"medic|750|4|Titan2.1/Content/Items/7/750/demo0%i.wav|3",
	"medic|750|6|Titan2.1/Content/Items/7/750/heavy0%i.wav|2",
	"medic|750|9|Titan2.1/Content/Items/7/750/engi0%i.wav|3",
	"medic|750|5|Titan2.1/Content/Items/7/750/medic0%i.wav|3",
	"medic|750|2|Titan2.1/Content/Items/7/750/sniper0%i.wav|2",
	"medic|750|8|Titan2.1/Content/Items/7/750/spy0%i.wav|3",
	"medic|751|1|Titan2.1/Content/Items/7/751/scout0%i.mp3|6",
	"medic|751|3|Titan2.1/Content/Items/7/751/soldier0%i.mp3|6",
	"medic|751|7|Titan2.1/Content/Items/7/751/pyro0%i.mp3|6",
	"medic|751|4|Titan2.1/Content/Items/7/751/demo0%i.mp3|4",
	"medic|751|6|Titan2.1/Content/Items/7/751/heavy0%i.mp3|3",
	"medic|751|9|Titan2.1/Content/Items/7/751/engi_0%i.mp3|7",
	"medic|751|5|Titan2.1/Content/Items/7/751/medic0%i.mp3|8",
	"medic|751|2|Titan2.1/Content/Items/7/751/sniper0%i.mp3|4",
	"medic|751|8|Titan2.1/Content/Items/7/751/spy0%i.mp3|5",
	"medic|752|1|Titan2.1/Content/Items/7/752/scout.mp3|1",
	"medic|752|3|Titan2.1/Content/Items/7/752/soldier.mp3|1",
	"medic|752|7|Titan2.1/Content/Items/7/752/pyro.mp3|1",
	"medic|752|4|Titan2.1/Content/Items/7/752/demo.mp3|1",
	"medic|752|9|Titan2.1/Content/Items/7/752/engie.mp3|1",
	"medic|752|5|Titan2.1/Content/Items/7/752/medic.mp3|1",
	"medic|752|2|Titan2.1/Content/Items/7/752/sniper.mp3|1",
	"medic|752|8|Titan2.1/Content/Items/7/752/spy.mp3|1",
	"medic|753|1|Titan2.1/Content/Items/7/753/scout0%i.mp3|3",
	"medic|753|3|Titan2.1/Content/Items/7/753/soldier0%i.mp3|4",
	"medic|753|7|Titan2.1/Content/Items/7/753/pyro0%i.mp3|3",
	"medic|753|4|Titan2.1/Content/Items/7/753/demo0%i.mp3|5",
	"medic|753|6|Titan2.1/Content/Items/7/753/heavy0%i.mp3|3",
	"medic|753|9|Titan2.1/Content/Items/7/753/engi0%i.mp3|6",
	"medic|753|5|Titan2.1/Content/Items/7/753/medic0%i.mp3|4",
	"medic|753|2|Titan2.1/Content/Items/7/753/sniper0%i.mp3|4",
	"medic|753|8|Titan2.1/Content/Items/7/753/spy0%i.mp3|3",
	"medic|1407|1|Titan2.1/Content/Items/7/1407/scout0%i.mp3|3",
	"medic|1407|3|Titan2.1/Content/Items/7/1407/soldier0%i.mp3|2",
	"medic|1407|7|Titan2.1/Content/Items/7/1407/pyro0%i.mp3|2",
	"medic|1407|4|Titan2.1/Content/Items/7/1407/demo0%i.mp3|2",
	"medic|1407|6|Titan2.1/Content/Items/7/1407/heavy0%i.mp3|3",
	"medic|1407|9|Titan2.1/Content/Items/7/1407/engie0%i.mp3|2",
	"medic|1407|5|Titan2.1/Content/Items/7/1407/medic0%i.mp3|2",
	"medic|1407|2|Titan2.1/Content/Items/7/1407/sniper0%i.mp3|3",
	"medic|1407|8|Titan2.1/Content/Items/7/1407/spy0%i.mp3|2",
	"medic|2037|1|Titan2.1/Content/Items/7/2037/scout0%i.mp3|3",
	"medic|2037|3|Titan2.1/Content/Items/7/2037/soldier0%i.mp3|3",
	"medic|2037|7|Titan2.1/Content/Items/7/2037/pyro03.mp3|1",
	"medic|2037|4|Titan2.1/Content/Items/7/2037/demo0%i.mp3|3",
	"medic|2037|6|Titan2.1/Content/Items/7/2037/heavy0%i.mp3|3",
	"medic|2037|9|Titan2.1/Content/Items/7/2037/engie0%i.mp3|3",
	"medic|2037|5|Titan2.1/Content/Items/7/2037/medic0%i.mp3|3",
	"medic|2037|2|Titan2.1/Content/Items/7/2037/sniper0%i.mp3|2",
	"medic|2037|8|Titan2.1/Content/Items/7/2037/spy0%i.mp3|3",
	"medic|3495|1|Titan2.1/Content/Items/7/3495/scout%i.mp3|3",
	"medic|3495|3|Titan2.1/Content/Items/7/3495/soldier%i.mp3|3",
	"medic|3495|7|Titan2.1/Content/Items/7/3495/pyro%i.mp3|3",
	"medic|3495|4|Titan2.1/Content/Items/7/3495/demo%i.mp3|3",
	"medic|3495|6|Titan2.1/Content/Items/7/3495/heavy%i.mp3|3",
	"medic|3495|9|Titan2.1/Content/Items/7/3495/engi%i.mp3|3",
	"medic|3495|5|Titan2.1/Content/Items/7/3495/med%i.mp3|3",
	"medic|3495|2|Titan2.1/Content/Items/7/3495/sniper%i.mp3|3",
	"medic|3495|8|Titan2.1/Content/Items/7/3495/spy%i.mp3|3",
	"medic|3496|1|Titan2.1/Content/Items/7/3496/scout%i.mp3|3",
	"medic|3496|3|Titan2.1/Content/Items/7/3496/soldier%i.mp3|3",
	"medic|3496|7|Titan2.1/Content/Items/7/3496/pyro1.mp3|1",
	"medic|3496|4|Titan2.1/Content/Items/7/3496/demoman%i.mp3|3",
	"medic|3496|6|Titan2.1/Content/Items/7/3496/heavy%i.mp3|3",
	"medic|3496|9|Titan2.1/Content/Items/7/3496/engineer%i.mp3|3",
	"medic|3496|5|Titan2.1/Content/Items/7/3496/medic%i.mp3|3",
	"medic|3496|2|Titan2.1/Content/Items/7/3496/sniper%i.mp3|2",
	"medic|3496|8|Titan2.1/Content/Items/7/3496/spy%i.mp3|3",
	"battle|82|0|vo/halloween_merasmus/sf14_merasmus_minigame_duckhunt_bonusducks_0%i.mp3|3",
	"battle|1776|0|vo/halloween_scream%i.mp3|8", // its own file never existed (#639)
	"battle|1400|1|Titan2.1/Content/Items/6/1400/scout0%i.mp3|4",
	"battle|1400|3|Titan2.1/Content/Items/6/1400/soldier0%i.mp3|3",
	"battle|1400|7|Titan2.1/Content/Items/6/1400/pyro0%i.mp3|2",
	"battle|1400|4|Titan2.1/Content/Items/6/1400/demo0%i.mp3|2",
	"battle|1400|6|Titan2.1/Content/Items/6/1400/heavy0%i.mp3|4",
	"battle|1400|9|Titan2.1/Content/Items/6/1400/engie0%i.mp3|4",
	"battle|1400|5|Titan2.1/Content/Items/6/1400/medic0%i.mp3|5",
	"battle|1400|2|Titan2.1/Content/Items/6/1400/sniper0%i.mp3|4",
	"battle|1400|8|Titan2.1/Content/Items/6/1400/spy0%i.mp3|3",
	"battle|1399|1|Titan2.1/Content/Items/6/1399/scout.mp3|1",
	"battle|1399|3|Titan2.1/Content/Items/6/1399/soldier.mp3|1",
	"battle|1399|7|Titan2.1/Content/Items/6/1399/pyro.mp3|1",
	"battle|1399|4|Titan2.1/Content/Items/6/1399/demo.mp3|1",
	"battle|1399|6|Titan2.1/Content/Items/6/1399/heavy.mp3|1",
	"battle|1399|9|Titan2.1/Content/Items/6/1399/engie.mp3|1",
	"battle|1399|5|Titan2.1/Content/Items/6/1399/medic.mp3|1",
	"battle|1399|2|Titan2.1/Content/Items/6/1399/sniper.mp3|1",
	"battle|1399|8|Titan2.1/Content/Items/6/1399/spy.mp3|1",
	"battle|1888|1|Titan2.1/Content/Items/6/1888/scout.mp3|1",
	"battle|1888|3|Titan2.1/Content/Items/6/1888/soldier.mp3|1",
	"battle|1888|7|Titan2.1/Content/Items/6/1888/pyro.mp3|1",
	"battle|1888|4|Titan2.1/Content/Items/6/1888/demo.mp3|1",
	"battle|1888|6|Titan2.1/Content/Items/6/1888/heavy.mp3|1",
	"battle|1888|9|Titan2.1/Content/Items/6/1888/engie.mp3|1",
	"battle|1888|5|Titan2.1/Content/Items/6/1888/medic.mp3|1",
	"battle|1888|2|Titan2.1/Content/Items/6/1888/sniper.mp3|1",
	"battle|1888|8|Titan2.1/Content/Items/6/1888/spy.mp3|1",
	"battle|1889|0|Titan2.1/Content/Items/6/1889/%i.mp3|7",
	"battle|2085|0|Titan2.1/Content/Items/6/2085/trager%02i.mp3|11",
	"death|1395|1|Titan2.1/Content/Items/15/1395/scout0%i.mp3|3",
	"death|1395|3|Titan2.1/Content/Items/15/1395/soldier0%i.mp3|4",
	"death|1395|7|Titan2.1/Content/Items/15/1395/pyro0%i.mp3|3",
	"death|1395|4|Titan2.1/Content/Items/15/1395/demo0%i.mp3|5",
	"death|1395|6|Titan2.1/Content/Items/15/1395/heavy0%i.mp3|3",
	"death|1395|9|Titan2.1/Content/Items/15/1395/engie0%i.mp3|6",
	"death|1395|5|Titan2.1/Content/Items/15/1395/medic0%i.mp3|4",
	"death|1395|2|Titan2.1/Content/Items/15/1395/sniper0%i.mp3|5",
	"death|1395|8|Titan2.1/Content/Items/15/1395/spy0%i.mp3|3",
	"death|reversed|1|Titan2.1/Content/Items/15/reversed/scout.mp3|1",
	"death|reversed|3|Titan2.1/Content/Items/15/reversed/soldier.mp3|1",
	"death|reversed|7|Titan2.1/Content/Items/15/reversed/pyro.mp3|1",
	"death|reversed|4|Titan2.1/Content/Items/15/reversed/demo.mp3|1",
	"death|reversed|6|Titan2.1/Content/Items/15/reversed/heavy.mp3|1",
	"death|reversed|9|Titan2.1/Content/Items/15/reversed/engie.mp3|1",
	"death|reversed|5|Titan2.1/Content/Items/15/reversed/medic.mp3|1",
	"death|reversed|2|Titan2.1/Content/Items/15/reversed/sniper.mp3|1",
	"death|reversed|8|Titan2.1/Content/Items/15/reversed/spy.mp3|1",
};

/**
 * Item sounds that are on FastDL but not yet in the Titan Core pack (so not in
 * configs/titan/content-defaults.txt): the meme Medic Calls and Battle Cries
 * of #1267 and #1341 (game/custom/meme-sounds/CREDITS.md) and the Christmas
 * spawn and dispenser music of #305 and #932 (game/custom/christmas-music/CREDITS.md)
 * and the mention sounds of #2013 (game/custom/mention-sounds/CREDITS.md),
 * and the louder copies of #2811 (game/custom/louder-sounds/CREDITS.md),
 * and the 44.1 kHz copies of #5037 (game/custom/sounds-44k/CREDITS.md).
 * Clients fetch them from sv_downloadurl on join; the server needs no copy.
 * worn.sp offers those that are used here (#1690).
 * Drop a line once the Core pack carries the file.
 */
static const char g_FastDlSounds[][] =
{
	"sound/Titan2.1/Content/Items/7/meme_huh_cat.mp3",
	"sound/Titan2.1/Content/Items/7/meme_roblox_oof.mp3",
	"sound/Titan2.1/Content/Items/7/meme_bruh_classic.mp3",
	"sound/Titan2.1/Content/Items/7/meme_vine_boom.mp3",
	"sound/Titan2.1/Content/Items/7/meme_emotional_damage.mp3",
	"sound/Titan2.1/Content/Items/7/meme_emergency_meeting.mp3",
	"sound/Titan2.1/Content/Items/6/meme_mlg_airhorn.mp3",
	"sound/Titan2.1/Content/Items/6/meme_yeet_vine.mp3",
	"sound/Titan2.1/Content/Items/6/meme_cheems_bonk.mp3",
	"sound/Titan2.1/Content/Items/6/meme_metal_pipe.mp3",
	"sound/Titan2.1/Content/Items/6/meme_fbi_open_up.mp3",
	"sound/Titan2.1/Content/Items/6/meme_taco_bell.mp3",
	"sound/Titan2.1/Content/Items/6/meme_fart_reverb.mp3",
	"sound/Titan2.1/Content/Items/6/meme_anime_wow.mp3",
	"sound/Titan2.1/Content/Items/78/xmas_jingle_bells.mp3",
	"sound/Titan2.1/Content/Items/22/xmas_jingle_bells.mp3",
	"sound/Titan2.1/Content/Items/78/xmas_deck_the_halls.mp3",
	"sound/Titan2.1/Content/Items/78/xmas_we_wish_you.mp3",
	"sound/Titan2.1/Content/Items/78/xmas_joy_to_the_world.mp3",
	"sound/Titan2.1/Content/Items/78/xmas_silent_night.mp3",
	"sound/Titan2.1/Content/Items/78/xmas_o_christmas_tree.mp3",
	"sound/Titan2.1/Content/Items/78/xmas_first_noel.mp3",
	"sound/Titan2.1/Content/Items/78/xmas_god_rest_ye.mp3",
	"sound/Titan2.1/Content/Items/107/free_titan.mp3",
	"sound/Titan2.1/Content/Items/107/free_skype.mp3",
	"sound/Titan2.1/Content/Items/107/free_teams.mp3",
	"sound/Titan2.1/Content/Items/107/free_discord.mp3",
	"sound/Titan2.1/Content/Items/107/free_whatsapp.mp3",
	"sound/Titan2.1/Content/Items/107/free_telegram.mp3",
	"sound/Titan2.1/Content/Items/107/free_slack.mp3",
	"sound/Titan2.1/Content/Items/107/free_msn.mp3",
	"sound/Titan2.1/Content/Items/107/free_icq.mp3",
	"sound/Titan2.1/Content/Items/107/free_steam.mp3",
	"sound/Titan2.1/Content/Items/107/wood_knock.mp3",
	"sound/Titan2.1/Content/Items/107/water_drop.mp3",
	"sound/Titan2.1/Content/Items/107/marimba.mp3",
	"sound/Titan2.1/Content/Items/107/arcade_coin.mp3",
	"sound/Titan2.1/Content/Items/107/music_box.mp3",
	"sound/Titan2.1/Content/Items/107/sonar.mp3",
	"sound/Titan2.1/Content/Items/107/crystal_glasses.mp3",
	"sound/Titan2.1/Content/Items/107/golden_fanfare.mp3",
	"sound/Titan2.1/Content/Items/6/83_loud.mp3",
	"sound/Titan2.1/Content/Items/6/744_loud.mp3",
	"sound/Titan2.1/Content/Items/6/745_loud.mp3",
	"sound/Titan2.1/Content/Items/6/747_loud.mp3",
	"sound/Titan2.1/Content/Items/6/821_loud.mp3",
	"sound/Titan2.1/Content/Items/6/822_loud.mp3",
	"sound/Titan2.1/Content/Items/6/1795_loud.mp3",
	"sound/Titan2.1/Content/Items/6/1894_loud.mp3",
	"sound/Titan2.1/Content/Items/6/1906_loud.mp3",
	"sound/Titan2.1/Content/Items/6/1907_loud.mp3",
	"sound/Titan2.1/Content/Items/6/2084_loud.mp3",
	"sound/Titan2.1/Content/Items/7/1406_loud.mp3",
	"sound/Titan2.1/Content/Items/6/2741_44k.mp3",
	"sound/Titan2.1/Content/Items/9/1418_44k.mp3",
	"sound/Titan2.1/Content/Items/9/1887_44k.mp3",
};

/**
 * How many variants of a table row play on one day (#1690). TF2 fetches the
 * files of a join one by one, and the rows with 3 to 11 variants made up a
 * third of the item files. The variants move on every day (UTC), so a player
 * who comes back collects and hears all of them.
 */
#define VOICE_DAY_VARIANTS 2

static int s_iVoiceDay;
/** The files ("sound/...") of the variants that do not play today. */
static StringMap s_VoiceResting;

/** The sniper's 2nd death cry variant never plays (legacy) and is not in the pack. */
static bool Voice_SkipsSecond(const char[] category, int rowClass, int variants)
{
	return variants > 1 && rowClass == view_as<int>(TFClass_Sniper) && StrEqual(category, "death");
}

/** How many variants of a row play today: all of a sound of the game itself, which nobody downloads. */
static int Voice_Choices(const char[] format, int playable)
{
	return playable > VOICE_DAY_VARIANTS && strncmp(format, "Titan2.1/", 9) == 0 ? VOICE_DAY_VARIANTS : playable;
}

/** The `nth` (from 0) variant of a row on a day. */
int Voice_DayVariant(int variants, bool skipsSecond, int day, int nth)
{
	int playable = skipsSecond ? variants - 1 : variants;
	int pick = (day * VOICE_DAY_VARIANTS + nth) % playable + 1;
	return skipsSecond && pick >= 2 ? pick + 1 : pick;
}

/** Sets the day whose variants play, until the next map. */
void Voice_SetDay(int day)
{
	s_iVoiceDay = day;
	delete s_VoiceResting;
	s_VoiceResting = new StringMap();
	char path[PLATFORM_MAX_PATH], parts[5][PLATFORM_MAX_PATH];
	for (int i = 0; i < sizeof(g_VoiceTable); i++)
	{
		if (ExplodeString(g_VoiceTable[i], "|", parts, sizeof(parts), sizeof(parts[])) != 5)
		{
			continue;
		}
		int variants = StringToInt(parts[4]);
		bool skips = Voice_SkipsSecond(parts[0], StringToInt(parts[2]), variants);
		int playable = skips ? variants - 1 : variants;
		for (int nth = Voice_Choices(parts[3], playable); nth < playable; nth++)
		{
			Format(path, sizeof(path), parts[3], Voice_DayVariant(variants, skips, day, nth));
			Format(path, sizeof(path), "sound/%s", path);
			s_VoiceResting.SetValue(path, true);
		}
	}
}

/** True for a variant ("sound/...") that does not play today, so nobody has to download it now. */
bool Voice_IsResting(const char[] path)
{
	bool resting;
	return s_VoiceResting != null && s_VoiceResting.GetValue(path, resting);
}

/** True for a file ("sound/...") that is on FastDL, but not in the Titan Core pack. */
bool Voice_IsFastDl(const char[] path)
{
	for (int i = 0; i < sizeof(g_FastDlSounds); i++)
	{
		if (StrEqual(path, g_FastDlSounds[i]))
		{
			return true;
		}
	}
	return false;
}

/** Map start: pick the variants of today. worn.sp offers the files, so a first join does not wait for all of them (#1690). */
stock void Voice_OnMapStart()
{
	Voice_SetDay(GetTime() / 86400);
}

/** Item functions are ids/names; never let one escape the sound directory. */
stock bool Voice_IsSafeName(const char[] name)
{
	int len = strlen(name);
	if (len == 0 || len > 64)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = name[i];
		if (!(IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '-'))
		{
			return false;
		}
	}
	return true;
}

/**
 * Taunt Music "Explosion": a blast (Reactions_OnTaunt), not a track. It has no
 * sound file of its own (#2277).
 */
#define TAUNT_EXPLOSION "143"

stock bool Voice_IsTauntBlast(const char[] category, const char[] itemFunction)
{
	return StrEqual(category, "taunt") && StrEqual(itemFunction, TAUNT_EXPLOSION);
}

/**
 * Taunt Music for the Disco Fever: item functions 1424 (Aurea Carmina) to
 * 1427. Any other track is for the Shred Alert.
 */
stock bool Voice_IsDiscoTaunt(const char[] itemFunction)
{
	int id = StringToInt(itemFunction);
	return id >= 1424 && id <= 1427;
}

/**
 * Resolve the sound of a voice item for a class. `category` is "medic",
 * "battle" or "death"; `fallbackFormat` gets the function for items without
 * table rows. Returns false when nothing should play.
 */
bool Voice_Resolve(const char[] category, const char[] itemFunction, TFClassType class, const char[] fallbackFormat, char[] out, int maxlen)
{
	out[0] = '\0';
	if (!Voice_IsSafeName(itemFunction))
	{
		return false;
	}
	bool known = false;
	char parts[5][PLATFORM_MAX_PATH];
	for (int i = 0; i < sizeof(g_VoiceTable); i++)
	{
		if (ExplodeString(g_VoiceTable[i], "|", parts, sizeof(parts), sizeof(parts[])) != 5
			|| !StrEqual(parts[0], category) || !StrEqual(parts[1], itemFunction))
		{
			continue;
		}
		known = true;
		int rowClass = StringToInt(parts[2]);
		if (rowClass != 0 && rowClass != view_as<int>(class))
		{
			continue;
		}
		int variants = StringToInt(parts[4]);
		bool skips = Voice_SkipsSecond(category, rowClass, variants);
		int choices = Voice_Choices(parts[3], skips ? variants - 1 : variants);
		int nth = choices > 1 ? GetRandomInt(0, choices - 1) : 0;
		Format(out, maxlen, parts[3], Voice_DayVariant(variants, skips, s_iVoiceDay, nth));
		return true;
	}
	if (known)
	{
		return false;
	}
	Format(out, maxlen, fallbackFormat, itemFunction);
	return true;
}

/**
 * Adds every file a voice item can play to `files`, as paths under tf/
 * ("sound/..."): all classes and variants of its table rows, or its one file
 * when it has no rows. Same rules as Voice_Resolve.
 */
void Voice_Files(const char[] category, const char[] itemFunction, const char[] fallbackFormat, ArrayList files)
{
	if (!Voice_IsSafeName(itemFunction) || Voice_IsTauntBlast(category, itemFunction))
	{
		return;
	}
	char key[96], path[PLATFORM_MAX_PATH], parts[5][PLATFORM_MAX_PATH];
	int len = FormatEx(key, sizeof(key), "%s|%s|", category, itemFunction);
	bool known = false;
	for (int i = 0; i < sizeof(g_VoiceTable); i++)
	{
		if (strncmp(g_VoiceTable[i], key, len) != 0
			|| ExplodeString(g_VoiceTable[i], "|", parts, sizeof(parts), sizeof(parts[])) != 5)
		{
			continue;
		}
		known = true;
		int variants = StringToInt(parts[4]);
		bool skips = Voice_SkipsSecond(category, StringToInt(parts[2]), variants);
		for (int pick = 1; pick <= variants; pick++)
		{
			if (skips && pick == 2)
			{
				continue;
			}
			Format(path, sizeof(path), parts[3], pick);
			Format(path, sizeof(path), "sound/%s", path);
			files.PushString(path);
		}
	}
	if (!known)
	{
		Format(path, sizeof(path), fallbackFormat, itemFunction);
		Format(path, sizeof(path), "sound/%s", path);
		files.PushString(path);
	}
}
