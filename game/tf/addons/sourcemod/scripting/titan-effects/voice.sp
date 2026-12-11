// titan-effects: class-specific voice item sounds (data extracted from legacy
// titan/item/type/{mediccry,battlecall,deathcry}.sp, whose if/else chains held
// one branch per item function and class). Row format:
//   "<category>|<item function>|<TFClassType, 0 = any>|<path format>|<variants>"
// A path format with %i / %02i takes a random variant 1..<variants>. An item
// function that has rows but none for the player's class plays nothing (legacy
// behaviour); a function without rows plays "<dir>/<function>.mp3".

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
	"medic|2037|7|Titan2.1/Content/Items/7/2037/pyro0%i.mp3|3",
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
};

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
		int pick = variants > 1 ? GetRandomInt(1, variants) : 1;
		// Legacy quirk kept: the sniper's 2nd death cry variant is re-rolled to 3..5.
		if (StrEqual(category, "death") && class == TFClass_Sniper && pick == 2)
		{
			pick = GetRandomInt(3, 5);
		}
		Format(out, maxlen, parts[3], pick);
		return true;
	}
	if (known)
	{
		return false;
	}
	Format(out, maxlen, fallbackFormat, itemFunction);
	return true;
}
