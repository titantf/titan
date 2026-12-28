// titan-players: who the spawn room protects, as pure rules (#171). A player who
// has done nothing since the spawn, or is AFK, takes no damage in the spawn room;
// any key or a turn of the view ends it, so nobody fights while protected.
// Used by spawn_protect.sp, tested by tests/test-titan-players.sp. And what counts as
// input in spectator, for spec_afk.sp (#3174).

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

/** A chat line, not a command such as `!afk`. */
bool SpecAfk_IsChat(const char[] text)
{
	return text[0] != '\0' && text[0] != '!' && text[0] != '/';
}
