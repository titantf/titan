// titan-server: which sound a map's sound entity gets, for mapsounds.sp (titantf/titan#5370, titantf/titan#5371,
// titantf/titan#5377, titantf/titan#5378), tested by
// tests/test-titan-server-mapsounds.sp.

/** Map, a sound that it names and nobody has, and the one that plays instead: the game's own, or one that the map packs. */
static const char MAPSOUNDS_LIST[][][] =
{
	{ "slender_badlands_survive_v3", "windgrinbot/panic1.mp3", "vo/halloween_boss/knight_laugh01.mp3" },
	{ "slender_egyptmansion_a3", "slender/zombi_ambience10.wav", "music/hl2_song29.mp3" },
	{ "szf_cavestory_reloaded_12", "cave story/cave_story_ost_~moonsong~_extended_version.mp3", "music/hl2_song10.mp3" },
	{ "szf_cavestory_reloaded_12", "cave story/empires_mod_-_blitzkreig_of_northern_faction.wav", "music/hl2_song14.mp3" },
	{ "szf_cavestory_reloaded_12", "cave story/cave_story_soundtrack__opening_theme.wav", "music/hl2_song33.mp3" },
	{ "szf_cavestory_reloaded_12", "cave story/cave_story_ost_extended_-_mischievous_robot.wav", "music/hl2_song16.mp3" },
	{ "szf_cavestory_reloaded_12", "cave story/terraria_o.s.t._—_11._boss__2.wav", "music/hl2_song4.mp3" },
	{ "szf_cavestory_reloaded_12", "cave story/sonic_2_music__final_boss_[extended].wav", "music/hl2_song3.mp3" },
	{ "szf_bossrush_b4a", "#szf_turtle_attack/remake/two steps from hell - archangel.mp3", "#szf_turtle_attack/remake/globus - europa (instrumental version).mp3" },
	{ "szf_bossrush_b4a", "#szf_turtle_attack/remake/the tempest - pendulum live at brixton academy (dvd).mp3", "#szf_turtle_attack/remake/freedom planet official soundtrack 12 major boss battle.mp3" },
	{ "szf_cityhunter_b3_jugfix2", "left4fortress/zincoming_mob.wav", "misc/halloween/spell_skeleton_horde_rise.wav" },
	{ "szf_expedition_c2", "left4fortress/skinonourteeth.mp3", "music/hl2_song20_submix0.mp3" },
	{ "szf_hellcastle_b5a", "szf_hellcastle/sound/underworld/halloween_haunted1.wav", "vo/halloween_haunted1.mp3" },
	{ "szf_normandy_v6", "freak_fortress_2/meem/meem_low.wav", "vo/medic_laughshort01.mp3" },
};

/** True for a sound that this map names and nobody has; `other` is the one it gets. */
bool MapSounds_Find(const char[] map, const char[] sound, char[] other, int maxlen)
{
	for (int i = 0; i < sizeof(MAPSOUNDS_LIST); i++)
	{
		if (StrEqual(map, MAPSOUNDS_LIST[i][0], false) && StrEqual(sound, MAPSOUNDS_LIST[i][1], false))
		{
			strcopy(other, maxlen, MAPSOUNDS_LIST[i][2]);
			return true;
		}
	}
	return false;
}

/**
 * True for a voice line as a wav. Older maps name the lines so; the game has almost all of them as mp3 only.
 * `mp3` is the same line with that ending.
 */
bool MapSounds_Voice(const char[] sound, char[] mp3, int maxlen)
{
	int dot = strlen(sound) - 4;
	if (dot < 4 || strncmp(sound, "vo/", 3, false) != 0 || !StrEqual(sound[dot], ".wav", false) || strlen(sound) >= maxlen)
	{
		return false;
	}
	strcopy(mp3, maxlen, sound);
	strcopy(mp3[dot], maxlen - dot, ".mp3");
	return true;
}
