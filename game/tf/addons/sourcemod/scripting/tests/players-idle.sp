// Tests of titan-players/idle_pure.sp: who the spawn room protects (#171), and what counts as input in
// spectator (#3174). Part of test-titan-players.sp.

void Idle_RunTests()
{
	Tests_Run("SpawnProtect_May", Test_SpawnProtectMay);
	Tests_Run("SpawnProtect_Ends", Test_SpawnProtectEnds);
	Tests_Run("AFK in spectator (#3174)", Test_SpecAfk);
	Tests_Run("ArenaAfk_OneLife", Test_ArenaAfkOneLife);
}

void Test_ArenaAfkOneLife()
{
	AssertTrue("Car Fall, Tank War, Nuketown", ArenaAfk_OneLife(true, "Minigames"));
	AssertTrue("Class Wars", ArenaAfk_OneLife(true, "Class Wars"));
	AssertTrue("MW2 Highrise", ArenaAfk_OneLife(true, "MW2"));
	AssertFalse("a minigame where players come back", ArenaAfk_OneLife(false, "Minigames"));
	AssertFalse("an arena map on an idle server", ArenaAfk_OneLife(true, "Idle"));
	AssertFalse("no mode", ArenaAfk_OneLife(true, ""));
}

void Test_SpecAfk()
{
	AssertFalse("watched for a minute", SpecAfk_IsDue(60.0, 60.0));
	AssertTrue("a second later", SpecAfk_IsDue(61.0, 60.0));
	AssertFalse("turned off", SpecAfk_IsDue(900.0, 0.0));
	AssertFalse("no key, no mouse", SpecAfk_IsInput(0, 0, false));
	AssertFalse("a key that something lies on", SpecAfk_IsInput(IN_FORWARD, IN_FORWARD, false));
	AssertTrue("a key goes down", SpecAfk_IsInput(IN_JUMP, 0, false));
	AssertTrue("a key comes up", SpecAfk_IsInput(0, IN_JUMP, false));
	AssertTrue("the mouse", SpecAfk_IsInput(0, 0, true));
	AssertTrue("a chat line", SpecAfk_IsChat("gg"));
	AssertFalse("!afk switches by itself", SpecAfk_IsChat("!afk"));
	AssertFalse("/afk too", SpecAfk_IsChat("/afk"));
	AssertFalse("nothing", SpecAfk_IsChat(""));
	AssertTrue("sits out an arena round and clicks", SpecAfk_Returns(true, true, false));
	AssertFalse("not AFK", SpecAfk_Returns(true, false, false));
	AssertFalse("!afk by hand", SpecAfk_Returns(true, true, true));
	AssertFalse("still on a team", SpecAfk_Returns(false, true, false));
	AssertTrue("dead and clicks to the next player", SpecAfk_Holds("spec_next"));
	AssertTrue("picks in a menu", SpecAfk_Holds("menuselect"));
	AssertTrue("a voice line", SpecAfk_Holds("voicemenu"));
	AssertFalse("a plugin may put them on a team", SpecAfk_Holds("jointeam"));
	AssertFalse("idlesystem hears chat by itself", SpecAfk_Holds("say"));
}

void Test_SpawnProtectMay()
{
	AssertTrue("just spawned, no input", SpawnProtect_May(true, true, false, false, false, false));
	AssertFalse("moved since the spawn", SpawnProtect_May(true, true, false, false, false, true));
	AssertTrue("moved, then went AFK", SpawnProtect_May(true, true, false, false, true, true));
	AssertFalse("AFK outside the spawn room", SpawnProtect_May(false, true, false, false, true, false));
	AssertFalse("arena mode or achievement map", SpawnProtect_May(true, false, false, false, true, false));
	AssertFalse("the server plays for them", SpawnProtect_May(true, true, true, false, true, false));
	AssertFalse("AFK with the attack key held", SpawnProtect_May(true, true, false, true, true, false));
}

void Test_SpawnProtectEnds()
{
	AssertFalse("nothing pressed", SpawnProtect_Ends(false, false, false));
	AssertTrue("first key or turn", SpawnProtect_Ends(true, false, false));
	AssertTrue("shot", SpawnProtect_Ends(true, true, false));
	AssertFalse("!afk and the mouse was bumped", SpawnProtect_Ends(true, false, true));
	AssertTrue("!afk and a shot", SpawnProtect_Ends(true, true, true));
}
