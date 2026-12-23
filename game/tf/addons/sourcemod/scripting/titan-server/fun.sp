// titan-server: fun chat commands (legacy titan/command/fun.sp): hug, kiss,
// triggered, tilt, sus, melon, like, pay respects, emoji, bonk/stun/scare yourself,
// civilian, name. `!radio` belongs to titan-cosmetics (titan/radio).
// Every social command shares one 5 s cooldown per player.

#define FUN_COOLDOWN 5.0
#define FUN_REPLY_SECONDS 35.0

float g_flLastFun[MAXPLAYERS + 1];
int g_iHugTarget[MAXPLAYERS + 1];   // userid hugged last (35 s window for "hugs back")
int g_iKissTarget[MAXPLAYERS + 1];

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
	RegConsoleCmd("sm_hug", Command_Hug, "Hug a player.");
	RegConsoleCmd("sm_kiss", Command_Kiss, "Kiss a player.");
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
	RegConsoleCmd("sm_bonkme", Command_BonkMe, "sm_bonkme <time> <type 1-3>");
	RegConsoleCmd("sm_stunme", Command_StunMe, "sm_stunme <time>");
	RegConsoleCmd("sm_scareme", Command_ScareMe, "sm_scareme <time>");
	RegConsoleCmd("sm_civ", Command_Civilian, "Strip all your weapons.");
	RegConsoleCmd("sm_civilian", Command_Civilian, "Strip all your weapons.");
	RegConsoleCmd("sm_name", Command_ChangeName, "sm_name <name>");
	RegConsoleCmd("sm_myname", Command_ChangeName, "sm_name <name>");
	RegConsoleCmd("sm_changename", Command_ChangeName, "sm_name <name>");
}

void Fun_OnClientDisconnect(int client)
{
	g_flLastFun[client] = 0.0;
	g_iHugTarget[client] = 0;
	g_iKissTarget[client] = 0;
}

/** Shared cooldown; replies and returns false while it runs. */
static bool Fun_Ready(int client)
{
	float since = GetEngineTime() - g_flLastFun[client];
	if (g_flLastFun[client] > 0.0 && since < FUN_COOLDOWN)
	{
		ReplyToCommand(client, "%sYou can only do this again in %.1f seconds.", TITAN_CHAT_TAG, FUN_COOLDOWN - since);
		return false;
	}
	return true;
}

static void Fun_Used(int client)
{
	g_flLastFun[client] = GetEngineTime();
}

/** Hug / kiss: "*hugs X*" or "*hugs X back*" when X did it to us in the last 35 s. */
static void Fun_Affection(int client, int args, bool hug, const char[] verb, const char[] usage)
{
	if (!Server_IsHuman(client) || !Fun_Ready(client))
	{
		return;
	}
	if (args != 1)
	{
		ReplyToCommand(client, "%sUsage: %s", TITAN_CHAT_TAG, usage);
		return;
	}
	char arg[MAX_NAME_LENGTH];
	GetCmdArg(1, arg, sizeof(arg));
	int target = FindTarget(client, arg, false, false);
	if (target == -1)
	{
		return;
	}
	if (target == client)
	{
		ReplyToCommand(client, "%sYou can't %s yourself.", TITAN_CHAT_TAG, verb);
		return;
	}
	char name[MAX_NAME_LENGTH];
	Titan_CleanClientName(target, name, sizeof(name));
	int theirs = hug ? g_iHugTarget[target] : g_iKissTarget[target];
	bool back = theirs != 0 && theirs == GetClientUserId(client);
	FakeClientCommand(client, "say *%s %s%s*", hug ? "hugs" : "kisses", name, back ? " back" : "");
	if (hug)
	{
		g_iHugTarget[client] = GetClientUserId(target);
	}
	else
	{
		g_iKissTarget[client] = GetClientUserId(target);
	}
	DataPack pack;
	CreateDataTimer(FUN_REPLY_SECONDS, Timer_FunForget, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(hug);
	Fun_Used(client);
}

public Action Timer_FunForget(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	bool hug = view_as<bool>(pack.ReadCell());
	if (client > 0)
	{
		if (hug)
		{
			g_iHugTarget[client] = 0;
		}
		else
		{
			g_iKissTarget[client] = 0;
		}
	}
	return Plugin_Stop;
}

public Action Command_Hug(int client, int args)
{
	Fun_Affection(client, args, true, "hug", "!hug <target>");
	return Plugin_Handled;
}

public Action Command_Kiss(int client, int args)
{
	Fun_Affection(client, args, false, "kiss", "!kiss <target>");
	return Plugin_Handled;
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
	PrintToChatAll("%s\x079ACD32 %s a melon.", name, g_sMelonVerbs[GetRandomInt(0, sizeof(g_sMelonVerbs) - 1)]);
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
	PrintToChatAll("%s\x071E90FF %s the like button.", name, g_sLikeVerbs[GetRandomInt(0, sizeof(g_sLikeVerbs) - 1)]);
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
		PrintToChatAll("%s\x07C8CBC2 paid their respects.", name);
	}
	else
	{
		PrintToChatAll("%s\x07C8CBC2 pressed F to pay respects.", name);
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
	if (Server_IsHuman(client))
	{
		FakeClientCommand(client, "say %s", g_sEmojis[GetRandomInt(0, sizeof(g_sEmojis) - 1)]);
	}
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

public Action Command_BonkMe(int client, int args)
{
	float seconds;
	if (args != 2 || !Fun_ReadSeconds(1, seconds))
	{
		ReplyToCommand(client, "%sUsage: sm_bonkme <time> <type 1-3>", TITAN_CHAT_TAG);
		return Plugin_Handled;
	}
	if (!Server_IsHuman(client) || !IsPlayerAlive(client))
	{
		return Plugin_Handled;
	}
	char type[8];
	GetCmdArg(2, type, sizeof(type));
	int flags = TF_STUNFLAGS_BIGBONK;
	switch (StringToInt(type))
	{
		case 1: flags = TF_STUNFLAGS_SMALLBONK;
		case 2: flags = TF_STUNFLAGS_NORMALBONK;
	}
	ReplyToCommand(client, "%sYou have been bonked for %.0f seconds!", TITAN_CHAT_TAG, seconds);
	TF2_StunPlayer(client, seconds, 0.0, flags, 0);
	return Plugin_Handled;
}

public Action Command_StunMe(int client, int args)
{
	float seconds;
	if (args != 1 || !Fun_ReadSeconds(1, seconds))
	{
		ReplyToCommand(client, "%sUsage: sm_stunme <time>", TITAN_CHAT_TAG);
		return Plugin_Handled;
	}
	if (Server_IsHuman(client) && IsPlayerAlive(client))
	{
		ReplyToCommand(client, "%sYou have been stunned for %.0f seconds!", TITAN_CHAT_TAG, seconds);
		TF2_StunPlayer(client, seconds, _, TF_STUNFLAGS_LOSERSTATE, 0);
	}
	return Plugin_Handled;
}

public Action Command_ScareMe(int client, int args)
{
	float seconds;
	if (args != 1 || !Fun_ReadSeconds(1, seconds))
	{
		ReplyToCommand(client, "%sUsage: sm_scareme <time>", TITAN_CHAT_TAG);
		return Plugin_Handled;
	}
	if (Server_IsHuman(client) && IsPlayerAlive(client))
	{
		ReplyToCommand(client, "%sYou have been scared for %.0f seconds!", TITAN_CHAT_TAG, seconds);
		TF2_StunPlayer(client, seconds, _, TF_STUNFLAGS_GHOSTSCARE, 0);
	}
	return Plugin_Handled;
}

public Action Command_Civilian(int client, int args)
{
	if (Server_IsHuman(client) && IsPlayerAlive(client))
	{
		TF2_RemoveAllWeapons(client);
		ReplyToCommand(client, "%sStripped all weapons.", TITAN_CHAT_TAG);
	}
	return Plugin_Handled;
}

public Action Command_ChangeName(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args < 1)
	{
		ReplyToCommand(client, "%sUsage: sm_name <name>", TITAN_CHAT_TAG);
		return Plugin_Handled;
	}
	char name[MAX_NAME_LENGTH];
	GetCmdArgString(name, sizeof(name));
	StripQuotes(name);
	TrimString(name);
	if (name[0] == '\0')
	{
		ReplyToCommand(client, "%sYou cannot leave your name empty.", TITAN_CHAT_TAG);
		return Plugin_Handled;
	}
	SetClientName(client, name);
	ReplyToCommand(client, "%sUpdated your name.", TITAN_CHAT_TAG);
	return Plugin_Handled;
}
