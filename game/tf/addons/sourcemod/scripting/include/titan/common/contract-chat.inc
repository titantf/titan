// The chat lines of contracts, in one set of colours (titantf/titan#6841): the name of the
// contract in gold, what the player gained and "complete" in green, the rest in white.
//
//   Fresh Start  +1  (1/3)                  Titan_ContractChatLine
//   Fresh Start  +1  Complete!
//   Campaign Contract complete: Fresh Start Titan_ContractChatDone
//   ... completed the daily contract Get 20 kills     TITAN_CONTRACT_NAME in the format
//
// The progress hint (titan/common/contract-hint.inc) has no colours: the game draws it in one.
#if defined _titan_common_contract_chat_included
 #endinput
#endif
#define _titan_common_contract_chat_included

#include <titan/common/number>
#include <titan/common/chat>

/** The name of a contract inside a chat format; the text after it is white again. */
#define TITAN_CONTRACT_NAME TITAN_COLOR_GOLD ... "%s" ... TITAN_COLOR_DEFAULT

/** What one contract gained and where it stands: "<name>  +<gained>  (<current>/<goal>)", or "Complete!" at the goal. */
stock void Titan_ContractChatLine(char[] out, int maxlen, const char[] name, int gained, int current, int goal)
{
	char added[16], have[16], need[16];
	Titan_FormatNumber(gained, added, sizeof(added));
	if (goal > 0 && current >= goal)
	{
		FormatEx(out, maxlen, TITAN_COLOR_GOLD ... "%s  " ... TITAN_COLOR_GOOD ... "+%s  Complete!", name, added);
		return;
	}
	Titan_FormatNumber(current, have, sizeof(have));
	Titan_FormatNumber(goal, need, sizeof(need));
	FormatEx(out, maxlen, TITAN_COLOR_GOLD ... "%s  " ... TITAN_COLOR_GOOD ... "+%s  " ... TITAN_COLOR_DEFAULT ... "(%s/%s)", name, added, have, need);
}

/** "<label> complete: <name>"; the text after it is white again. */
stock void Titan_ContractChatDone(char[] out, int maxlen, const char[] label, const char[] name)
{
	FormatEx(out, maxlen, TITAN_COLOR_GOOD ... "%s complete: " ... TITAN_CONTRACT_NAME, label, name);
}
