// titan-players: who the spawn room protects, as pure rules (#171). A player who
// has done nothing since the spawn, or is AFK, takes no damage in the spawn room;
// any key or a turn of the view ends it, so nobody fights while protected.
// Used by spawn_protect.sp, tested by tests/test-titan-players.sp. And what counts as
// input in spectator, for spec_afk.sp (#3174), and the arena maps for arena_afk.sp.

/**
 * May this player be protected now?
 *
 * @param inRoom    Stands in a spawn room.
 * @param normal    Normal game mode, on a map with protection.
 * @param autoplay  The server plays for them (#1417), so they fight.
 * @param attack    An attack key is down.
 * @param away      Marked AFK.
 * @param input     Pressed a key or turned the view since the spawn.
 */
bool SpawnProtect_May(bool inRoom, bool normal, bool autoplay, bool attack, bool away, bool input)
{
	return inRoom && normal && !autoplay && !attack && (away || !input);
}

/**
 * Does this input end the protection? A player AFK by hand (`!afk`) may bump the
 * mouse or close a menu: only a move or a shot brings them back, and a shot ends it at once.
 */
bool SpawnProtect_Ends(bool anyInput, bool attack, bool manualAfk)
{
	return attack || (anyInput && !manualAfk);
}

/** No input for longer than the server allows. 0 or less turns it off. */
bool SpecAfk_IsDue(float quiet, float allowed)
{
	return allowed > 0.0 && quiet > allowed;
}

/** A key that goes down or up, or the mouse. A key that only stays down is no input, as for idlesystem. */
bool SpecAfk_IsInput(int buttons, int before, bool mouse)
{
	return mouse || buttons != before;
}

/**
 * Does a spectator command (a click, a vote, a chat line) bring this player back at once (#4064)? An arena mode
 * put them in spectator, or they went there AFK. After `!afk` only a minute without input and then one does.
 */
bool SpecAfk_Returns(bool spectated, bool away, bool manual)
{
	return spectated && away && !manual;
}

/**
 * One life a round, on an arena map of a mode that has other maps too. An AFK player takes no damage in the
 * spawn room and these maps have no round time, so the round would wait for them. Not on every arena map: an
 * idle server keeps its AFK players.
 *
 * @param arena   The map plays by TF2's arena rules.
 * @param mode    `sm_servertype`.
 */
bool ArenaAfk_OneLife(bool arena, const char[] mode)
{
	return arena && (StrContains(mode, "Class Wars", false) != -1 || StrContains(mode, "Minigames", false) != -1
		|| StrContains(mode, "MW2", false) != -1);
}

/**
 * The player's own hand, sent as a command and never as a key: a click of a dead player or a spectator (`spec_next`),
 * a menu pick, a voice line. Not `jointeam` and `joinclass`: plugins send those for a player.
 */
bool SpecAfk_Holds(const char[] command)
{
	return strncmp(command, "spec_", 5, false) == 0 || StrEqual(command, "menuselect", false)
		|| StrEqual(command, "voicemenu", false);
}

/** A chat line, not a command such as `!afk`. */
bool SpecAfk_IsChat(const char[] text)
{
	return text[0] != '\0' && text[0] != '!' && text[0] != '/';
}
