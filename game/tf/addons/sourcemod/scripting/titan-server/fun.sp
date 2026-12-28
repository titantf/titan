// titan-server: fun chat commands (legacy titan/command/fun.sp): hug and kiss
// (fun-affection.sp), triggered, tilt, sus, melon, like, pay respects, emoji, bonk/stun/scare yourself,
// civilian, name. `!radio` belongs to titan-cosmetics (titan/radio).
// Every social command shares one 5 s cooldown per player.

#define FUN_COOLDOWN 5.0
#define FUN_REPLY_SECONDS 35.0

float g_flLastFun[MAXPLAYERS + 1];
// GetEngineTime() until which the hug [of][to] can be answered with "hugs back"; 0: none.
float g_flAffectionUntil[2][MAXPLAYERS + 1][MAXPLAYERS + 1];   // 0 kiss, 1 hug

static const char g_sMelonVerbs[][] = { "slapped", "threw", "chopped", "hugged", "kicked", "dropped", "shot", "pet", "punched", "ate", "licked", "smashed", "squeezed" };
static const char g_sLikeVerbs[][] = { "smashed", "dropped", "hit", "slapped", "punched", "dropped" };
static const char g_sEmojis[][] =
{
	"( 0 _ 0 )",
	"( ° ‿‿ ° )",
	"( ͠° ͟ʖ ͡°)",
	"( ͡° ʖ̯ ͡°)",
	"( ͡° ͜ʖ ͡°)",
	"( ͡° ͜ʖ ͡°)_/¯",
	"( ͡° ͜ʖ ͡°)ﾉ⌐■-■",
	"( ͡° ᴥ ͡°)",
	"( ͡°( ͡° ͜ʖ( ͡° ͜ʖ ͡°)ʖ ͡°) ͡°)",
	"( •͡˘ _•͡˘)ノð",
	"( ｀皿´)｡ﾐ/",
	"(-(-_-(-_(-_(-_-)_-)-_-)_-)_-)-)",
	"(/¯◡ ‿ ◡)/¯ ~ ┻━┻",
	"(˵ ͡° ͜ʖ ͡°˵)",
	"(̿▀̿ ̿Ĺ̯̿̿▀̿ ̿)̄",
	"(̿▀̿‿ ̿▀̿ ̿)",
	"(͠≖ ͜ʖ͠≖)",
	"(҂◡_◡) ᕤ",
	"(ง •̀_•́)ง",
	"(ღ˘⌣˘ღ)",
	"(≧◡≦)",
	"(≧︿≦)",
	"(⊙＿⊙')",
	"(⌐ ͡■ ͜ʖ ͡■)",
	"(⌐■_■)",
	"(─‿‿─)",
	"(╥﹏╥)",
	"(╯°□°)╯︵ ʞooqǝɔɐɟ",
	"(╯°□°)╯︵ ┬─┬",
	"(╯°□°)╯︵ ┻━┻ ︵ ╯(°□° ╯)",
	"(╯͡° ͜ʖ ͡° ）╯︵ ┻━┻",
	"(◔_◔)",
	"(◕ᴥ◕ʋ)",
	"(◡‿◡✿)",
	"(✖╭╮✖)",
	"(✿ ♥‿♥)",
	"(✿◠‿◠)",
	"(✿◠‿◠)",
	"(っ´ω`c)♡",
	"(っˆڡˆς)",
	"(づ｡◕‿‿◕｡)づ",
	"(づ￣ ³￣)づ",
	"(ノ ͡° ͜ʖ ͡°ノ) ︵ ( ͜。 ͡ʖ ͜。)",
	"(ノ ゜Д゜)ノ ︵ ǝןqɐʇ ɐ ǝʞıן ʇxǝʇ dıןɟ",
	"(ノಠ益ಠ)ノ彡┻━┻",
	"(ㆆ _ ㆆ)",
	"(︶︹︶)",
	"(－‸ლ)",
	"(｡◕‿‿◕｡)",
	"(｡♥‿♥｡)",
	"(ﾉ◕ヮ◕)ﾉ*:・ﾟ✧",
	"(ﾉ☉ヮ⚆)ﾉ ⌒*:･ﾟ✧",
	"(￣。￣)",
	"._.)/\\(._.",
	"<(^_^)>",
	"L(° O °L)",
	"Yᵒᵘ Oᶰˡʸ Lᶤᵛᵉ Oᶰᶜᵉ",
	"[̲̅$̲̅(̲̅5̲̅)̲̅$̲̅]",
	"\\( ﾟヮﾟ)/",
	"\\(^-^)/",
	"\\(°Ω°)/",
	"¯\\(°_o)/¯",
	"¯\\_( ͡° ͜ʖ ͡°)_/¯",
	"¯\\_(ツ)_/¯",
	"ʕ·͡ᴥ·ʔ",
	"ʕ♥ᴥ♥ʔ",
	"ʕっ•ᴥ•ʔっ",
	"ʕノ•ᴥ•ʔノ ︵ ┻━┻",
	"ψ(｀∇´)ψ",
	"вєωαяє, ι αм ƒαη¢у!",
	"ԅ(≖‿≖ԅ)",
	"٩( ๑╹ ꇴ╹)۶",
	"٩(^‿^)۶",
	"ಠ_ಠ",
	"ಡ_ಡ",
	"༼ つ ╹ ╹ ༽つ",
	"༼ つ ◕_◕ ༽つ",
	"ᕕ( ᐛ )ᕗ",
	"ᕙ( ͡° ͜ʖ ͡°)ᕗ",
	"ᕙ(`▽´)ᕗ",
	"ᕙ(⇀‸↼‶)ᕗ",
	"ᕦ( ͡° ͜ʖ ͡°)ᕤ",
	"•`_´•",
	"•͡˘㇁•͡˘",
	"※\\(^o^)/※",
	"⊂(◉‿◉)つ",
	"┐(￣ー￣)┌",
	"┬──┬ ノ(ò_óノ)",
	"┻━┻ ︵ヽ(`Д´)ﾉ︵ ┻━┻",
	"◕_◕",
	"☉ ‿ ⚆",
	"☜(⌒▽⌒)☞",
	"♥‿♥",
	"ヽ(^o^ヽ)",
	"ヽ(｀Д´)ﾉ",
	"ヽ༼ຈل͜ຈ༽ﾉ",
	"꒰ ꒡⌓꒡꒱",
	"︻╦╤─",
	"＼(＾O＾)／"
};

void Fun_Init()
{
	RegConsoleCmd("sm_hug", Command_Hug, "Hug a player: sm_hug [player]");
	RegConsoleCmd("sm_kiss", Command_Kiss, "Kiss a player: sm_kiss [player]");
	RegConsoleCmd("sm_triggered", Command_Triggered, "Announce that you are triggered.");
	RegConsoleCmd("sm_tilt", Command_Tilted, "Announce that you are tilted.");
	RegConsoleCmd("sm_sus", Command_Sus, "Call a player suspicious, or yourself: sm_sus [player]");
	RegConsoleCmd("sm_melon", Command_Melon, "Splash a melon.");
	RegConsoleCmd("sm_water", Command_Melon, "Splash a melon.");
	RegConsoleCmd("sm_watermelon", Command_Melon, "Splash a melon.");
	RegConsoleCmd("sm_splash", Command_Melon, "Splash a melon.");
	RegConsoleCmd("sm_like", Command_Like, "Smash the like button.");
	RegConsoleCmd("sm_liked", Command_Like, "Smash the like button.");
	RegConsoleCmd("sm_likes", Command_Like, "Smash the like button.");
	RegConsoleCmd("sm_pay", Command_PayRespect, "Press F to pay respects.");
	RegConsoleCmd("sm_res", Command_PayRespect, "Press F to pay respects.");
	RegConsoleCmd("sm_resp", Command_PayRespect, "Press F to pay respects.");
	RegConsoleCmd("sm_respect", Command_PayRespect, "Press F to pay respects.");
	RegConsoleCmd("sm_pr", Command_PayRespect, "Press F to pay respects.");
	RegConsoleCmd("sm_payrespect", Command_PayRespect, "Press F to pay respects.");
	RegConsoleCmd("sm_emo", Command_Emoji, "Say a random emoticon.");
	RegConsoleCmd("sm_emoj", Command_Emoji, "Say a random emoticon.");
	RegConsoleCmd("sm_emoji", Command_Emoji, "Say a random emoticon.");
	RegConsoleCmd("sm_lenny", Command_Emoji, "Say a random emoticon.");
	RegConsoleCmd("sm_bonkme", Command_BonkMe, "Bonk yourself: sm_bonkme <seconds> <type 1-3>");
	RegConsoleCmd("sm_stunme", Command_StunMe, "Stun yourself: sm_stunme <seconds>");
	RegConsoleCmd("sm_scareme", Command_ScareMe, "Scare yourself: sm_scareme <seconds>");
	RegConsoleCmd("sm_civ", Command_Civilian, "Strip all your weapons.");
	RegConsoleCmd("sm_civilian", Command_Civilian, "Strip all your weapons.");
	RegConsoleCmd("sm_name", Command_ChangeName, "Change your name in the game: sm_name <name>");
	RegConsoleCmd("sm_myname", Command_ChangeName, "Change your name in the game: sm_name <name>");
	RegConsoleCmd("sm_changename", Command_ChangeName, "Change your name in the game: sm_name <name>");
}

void Fun_OnClientDisconnect(int client)
{
	g_flLastFun[client] = 0.0;
	for (int kind = 0; kind < sizeof(g_flAffectionUntil); kind++)
	{
		for (int other = 0; other <= MAXPLAYERS; other++)
		{
			g_flAffectionUntil[kind][client][other] = 0.0;
			g_flAffectionUntil[kind][other][client] = 0.0;
		}
	}
}

/** Shared cooldown; replies and returns false while it runs. */
bool Fun_Ready(int client)
{
	float since = GetEngineTime() - g_flLastFun[client];
	if (g_flLastFun[client] > 0.0 && since < FUN_COOLDOWN)
	{
		// Not ReplyToCommand: from the !hug menu that prints to the console.
		Titan_PrintToChat(client, "You can only do this again in %.1f seconds.", FUN_COOLDOWN - since);
		return false;
	}
	return true;
}

void Fun_Used(int client)
{
	g_flLastFun[client] = GetEngineTime();
}

static void Fun_SayLine(int client, const char[] line)
{
	if (Server_IsHuman(client) && Fun_Ready(client))
	{
		FakeClientCommand(client, "say %s", line);
		Fun_Used(client);
	}
}

public Action Command_Triggered(int client, int args)
{
	Fun_SayLine(client, "*TRIGGERRRRRRRRRRRRRRRRED*");
	return Plugin_Handled;
}

public Action Command_Tilted(int client, int args)
{
	Fun_SayLine(client, "*tilted*");
	return Plugin_Handled;
}

/** `!sus [player]`: "<name> thinks <target> is sus." (#143), yourself without a target. */
public Action Command_Sus(int client, int args)
{
	if (!Server_IsHuman(client) || !Fun_Ready(client))
	{
		return Plugin_Handled;
	}
	int target = client;
	if (args > 0)
	{
		char arg[MAX_NAME_LENGTH];
		GetCmdArg(1, arg, sizeof(arg));
		target = FindTarget(client, arg, false, false);
		if (target == -1)
		{
			return Plugin_Handled;
		}
	}
	char name[MAX_NAME_LENGTH * 4];
	TitanChat_StyledName(client, name, sizeof(name), "\x07FF4040");
	if (target == client)
	{
		Titan_PrintNamed(0, "%s\x07FF4040 is acting kinda sus.", name);
	}
	else
	{
		char other[MAX_NAME_LENGTH * 4];
		TitanChat_StyledName(target, other, sizeof(other), "\x07FF4040");
		Titan_PrintNamed(0, "%s\x07FF4040 thinks %s\x07FF4040 is sus.", name, other);
	}
	Fun_Used(client);
	return Plugin_Handled;
}

public Action Command_Melon(int client, int args)
{
	if (!Server_IsHuman(client) || !Fun_Ready(client))
	{
		return Plugin_Handled;
	}
	char sound[PLATFORM_MAX_PATH];
	FormatEx(sound, sizeof(sound), "physics/flesh/flesh_squishy_impact_hard%d.wav", GetRandomInt(2, 4));
	PrecacheSound(sound);
	EmitSoundToAll(sound, _, _, _, _, _, GetRandomInt(50, 200));
	char name[MAX_NAME_LENGTH * 4];
	TitanChat_StyledName(client, name, sizeof(name), "\x079ACD32");
	Titan_PrintNamed(0, "%s\x079ACD32 %s a melon.", name, g_sMelonVerbs[GetRandomInt(0, sizeof(g_sMelonVerbs) - 1)]);
	Fun_Used(client);
	return Plugin_Handled;
}

public Action Command_Like(int client, int args)
{
	if (!Server_IsHuman(client) || !Fun_Ready(client))
	{
		return Plugin_Handled;
	}
	char name[MAX_NAME_LENGTH * 4];
	TitanChat_StyledName(client, name, sizeof(name), "\x071E90FF");
	Titan_PrintNamed(0, "%s\x071E90FF %s the like button.", name, g_sLikeVerbs[GetRandomInt(0, sizeof(g_sLikeVerbs) - 1)]);
	Fun_Used(client);
	return Plugin_Handled;
}

public Action Command_PayRespect(int client, int args)
{
	if (!Server_IsHuman(client) || !Fun_Ready(client))
	{
		return Plugin_Handled;
	}
	char name[MAX_NAME_LENGTH * 4];
	TitanChat_StyledName(client, name, sizeof(name), "\x07C8CBC2");
	if (GetRandomInt(0, 1) == 0)
	{
		Titan_PrintNamed(0, "%s\x07C8CBC2 paid their respects.", name);
	}
	else
	{
		Titan_PrintNamed(0, "%s\x07C8CBC2 pressed F to pay respects.", name);
	}
	char sound[PLATFORM_MAX_PATH];
	FormatEx(sound, sizeof(sound), "player/taunt_v0%d.wav", GetRandomInt(1, 7));
	PrecacheSound(sound);
	EmitSoundToAll(sound);
	Fun_Used(client);
	return Plugin_Handled;
}

public Action Command_Emoji(int client, int args)
{
	Fun_SayLine(client, g_sEmojis[GetRandomInt(0, sizeof(g_sEmojis) - 1)]);
	return Plugin_Handled;
}

/** Seconds argument of the self-stun commands (digits only, legacy IsDigitsOnly). */
static bool Fun_ReadSeconds(int arg, float &seconds)
{
	char text[16];
	GetCmdArg(arg, text, sizeof(text));
	int len = strlen(text);
	if (len == 0)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		if (!IsCharNumeric(text[i]))
		{
			return false;
		}
	}
	seconds = StringToFloat(text);
	return true;
}

/** The self-stun commands and !civ need a living player; replies and returns false for a dead one. */
static bool Fun_Alive(int client)
{
	if (!Server_IsHuman(client))
	{
		return false;
	}
	if (!IsPlayerAlive(client))
	{
		ReplyToCommand(client, "%sYou can only do this while you are alive.", TITAN_TAG_PLAIN);
		return false;
	}
	return true;
}

public Action Command_BonkMe(int client, int args)
{
	float seconds;
	char type[8];
	GetCmdArg(2, type, sizeof(type));
	if (args != 2 || !Fun_ReadSeconds(1, seconds) || type[1] != '\0' || type[0] < '1' || type[0] > '3')
	{
		ReplyToCommand(client, "%sType the seconds and a bonk from 1 (small) to 3 (big), like: !bonkme 5 1", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (!Fun_Alive(client))
	{
		return Plugin_Handled;
	}
	int flags = TF_STUNFLAGS_BIGBONK;
	switch (StringToInt(type))
	{
		case 1: flags = TF_STUNFLAGS_SMALLBONK;
		case 2: flags = TF_STUNFLAGS_NORMALBONK;
	}
	ReplyToCommand(client, "%sYou have been bonked for %.0f %s!", TITAN_TAG_PLAIN, seconds, seconds == 1.0 ? "second" : "seconds");
	TF2_StunPlayer(client, seconds, 0.0, flags, 0);
	return Plugin_Handled;
}

public Action Command_StunMe(int client, int args)
{
	float seconds;
	if (args != 1 || !Fun_ReadSeconds(1, seconds))
	{
		ReplyToCommand(client, "%sType the seconds, like: !stunme 5", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (Fun_Alive(client))
	{
		ReplyToCommand(client, "%sYou have been stunned for %.0f %s!", TITAN_TAG_PLAIN, seconds, seconds == 1.0 ? "second" : "seconds");
		TF2_StunPlayer(client, seconds, _, TF_STUNFLAGS_LOSERSTATE, 0);
	}
	return Plugin_Handled;
}

public Action Command_ScareMe(int client, int args)
{
	float seconds;
	if (args != 1 || !Fun_ReadSeconds(1, seconds))
	{
		ReplyToCommand(client, "%sType the seconds, like: !scareme 5", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (Fun_Alive(client))
	{
		ReplyToCommand(client, "%sYou have been scared for %.0f %s!", TITAN_TAG_PLAIN, seconds, seconds == 1.0 ? "second" : "seconds");
		TF2_StunPlayer(client, seconds, _, TF_STUNFLAGS_GHOSTSCARE, 0);
	}
	return Plugin_Handled;
}

public Action Command_Civilian(int client, int args)
{
	if (Fun_Alive(client))
	{
		TF2_RemoveAllWeapons(client);
		ReplyToCommand(client, "%sStripped all weapons.", TITAN_TAG_PLAIN);
	}
	return Plugin_Handled;
}

/** Gagged by staff or a vote: a new name is a chat line for everyone too. */
static bool Fun_Gagged(int client)
{
	return GetFeatureStatus(FeatureType_Native, "BaseComm_IsClientGagged") == FeatureStatus_Available
		&& BaseComm_IsClientGagged(client);
}

public Action Command_ChangeName(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args < 1)
	{
		ReplyToCommand(client, "%sType the new name, like: !name Engineer Gaming", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char name[MAX_NAME_LENGTH];
	GetCmdArgString(name, sizeof(name));
	StripQuotes(name);
	TrimString(name);
	if (name[0] == '\0')
	{
		ReplyToCommand(client, "%sYou cannot leave your name empty.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (Fun_Gagged(client))
	{
		ReplyToCommand(client, "%sYou cannot change your name while you are gagged.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (!Fun_Ready(client)) // everyone reads the change (#3944)
	{
		return Plugin_Handled;
	}
	SetClientName(client, name);
	Fun_Used(client);
	ReplyToCommand(client, "%sUpdated your name.", TITAN_TAG_PLAIN);
	return Plugin_Handled;
}
