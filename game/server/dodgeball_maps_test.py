#!/usr/bin/env python3
"""dodgeball_maps.py on made up plugins that have only the code it corrects.

    python3 game/server/dodgeball_maps_test.py
"""
import os, struct, tempfile, unittest, zlib

import dodgeball_maps as dm

CHECK = [138, 0, 4, dm.PUSH_ADR, -64, dm.SYSREQ_N, 41, 3, dm.ZERO_ALT, dm.EQ, 44, 64, 48]
# Fort Wars: strncmp(map, "fw_", 3) == 0.
FORT = [44, -128, dm.PUSH2_C, 0, 3, dm.PUSH_ADR, -128, dm.PUSH_C, 4, dm.SYSREQ_N, 154, 4, dm.ZERO_ALT, dm.EQ,
        44, 128, 48, 46]
# MGE: SetFailState("Map not supported. MGEMod disabled.").
MGE_TEXT = b"Map not supported. MGEMod disabled."
MGE = [dm.BREAK, dm.PUSH_C, 4, dm.SYSREQ_N, 71, 1, dm.BREAK, dm.PUSH_C, 0, dm.JUMP, 64, 48]
# Freak Fortress's OnRevivePlayer: GetEntPropEnt(medigun, Prop_Send, "m_hHealingTarget"), then the check of what it healed.
REVIVE = [dm.PUSH_C, 4, *[dm.BREAK] * 28, dm.LOAD_S_PRI, -12, dm.CONST_ALT, -1, dm.EQ, dm.JZER, 151584, dm.BREAK, 48, 46]
# The same plugin's ChangeDifficulty: ShowGameText(client, "ico_notify_on_fire", 0, text) in the loop over the players.
POPUP = [dm.ZERO_PRI, dm.PUSH_PRI, dm.CONST_PRI, 21, dm.PUSH_PRI, dm.LOAD_S_PRI, 12, dm.PUSH_PRI, dm.PUSH_C, 4, dm.CALL, 199860, 48, 46]
BLITZKRIEG = b"m_hHealingTarget\0ico_notify_on_fire"
# Epic Scout: RazorbackRef[client] == -1 && !ClassSwap[client] && BodyRef[client] == -1 && WeapRef[client] != -1.
HOOKS = [dm.BREAK, dm.CONST_PRI, dm.RAZORBACK, *dm.INDEX, dm.CONST_ALT, -1, dm.EQ, dm.JZER, 1, dm.CONST_PRI, 10140, *dm.INDEX,
         dm.JNZ, 1, dm.CONST_PRI, 8916, *dm.INDEX, dm.CONST_ALT, -1, dm.EQ, dm.JZER, 1, dm.CONST_PRI, 9324, *dm.INDEX,
         dm.CONST_ALT, -1, dm.NEQ, dm.JZER, 1, dm.BREAK, 48, 46]
# Gray Mann: the end of OnBombDropped with the text, then OnBombReturn: ReactConceptEnemy(GetClientTeam(activator), text).
BOMB_OLD, BOMB_NEW = dm.CHECKS[5][4:]


def bomb(cells):
    return [dm.CONST_PRI, 4, *[dm.BREAK] * 60, dm.CONST_PRI, 28, dm.PUSH_PRI, *cells, dm.PUSH_C, 2, dm.CALL, 119760,
            dm.BREAK, dm.ZERO_PRI, 48, 46, dm.BREAK, dm.BREAK]


# VS Saxton Hale: runners left and dead, 151 cells before the text.
_, _, _, _, HALE_OLD, HALE_NEW = dm.CHECKS[3]


def hale(cells):
    return [dm.BREAK, dm.PUSH_C, 0, dm.BREAK, *cells, dm.BREAK, dm.PUSH5_C] + [dm.BREAK] * 129 + [4] + [dm.BREAK] * 8


def plugin(cells, packed=1, text=b"tfdb_"):
    names = b".code\0.data\0"
    code = struct.pack("<IBBHII", 4 * len(cells), 4, 13, 0, 0, 16) + struct.pack(f"<{len(cells)}i", *cells)
    data = struct.pack("<III", 12, 64, 12) + b"abc\0" + text + bytes(8 - len(text) % 4)
    at = 24 + 24
    start = at + len(names)
    table = struct.pack("<6I", 0, start, len(code), 6, start + len(code), len(data))
    body = code + data
    size = start + len(body)
    body = zlib.compress(body) if packed else body
    return struct.pack(dm.HEAD, dm.MAGIC, 0x0101, packed, start + len(body), size, 2, at, start) + table + names + body


class DodgeballMaps(unittest.TestCase):
    def run_on(self, raw):
        with tempfile.TemporaryDirectory() as folder:
            old, new = os.path.join(folder, "old"), os.path.join(folder, "new")
            with open(old, "wb") as f:
                f.write(raw)
            code = dm.main(old, new)
            if not os.path.exists(new):
                return code, None
            with open(new, "rb") as f:
                return code, f.read()

    def test_changes_only_the_check(self):
        for packed in (0, 1):
            raw = plugin(CHECK, packed)
            code, new = self.run_on(raw)
            self.assertEqual(code, 0)
            before, after = dm.unpack(raw), dm.unpack(new)
            self.assertEqual(len(before), len(after))
            self.assertEqual(struct.unpack_from("<I", new, 7)[0], len(new))
            wanted = CHECK[:8] + [dm.ADD_C, 1] + CHECK[10:]
            self.assertEqual(after[24:], dm.unpack(plugin(wanted, packed))[24:])

    def test_fort_wars_works_on_every_map(self):
        code, new = self.run_on(plugin(FORT, text=b"fw_"))
        self.assertEqual(code, 0)
        self.assertEqual(dm.unpack(new)[24:], dm.unpack(plugin(FORT[:4] + [0] + FORT[5:], text=b"fw_"))[24:])
        self.assertEqual(self.run_on(new), (3, None))
        self.assertEqual(self.run_on(plugin(FORT[:4] + [2] + FORT[5:], text=b"fw_")), (1, None))

    def test_mge_logs_instead_of_an_error(self):
        code, new = self.run_on(plugin(MGE, text=MGE_TEXT))
        self.assertEqual(code, 0)
        self.assertEqual(dm.unpack(new)[24:], dm.unpack(plugin(MGE[:4] + [69] + MGE[5:], text=MGE_TEXT))[24:])
        self.assertEqual(self.run_on(new), (3, None))
        self.assertEqual(self.run_on(plugin(MGE[:4] + [70] + MGE[5:], text=MGE_TEXT)), (1, None))

    def test_hale_counts_the_runners(self):
        text = b"V I C T O R Y!\n"
        self.assertEqual(len(HALE_OLD), len(HALE_NEW))
        code, new = self.run_on(plugin(hale(HALE_OLD), text=text))
        self.assertEqual(code, 0)
        self.assertEqual(dm.unpack(new)[24:], dm.unpack(plugin(hale(HALE_NEW), text=text))[24:])
        self.assertEqual(self.run_on(new), (3, None))
        self.assertEqual(self.run_on(plugin(hale(HALE_OLD[:7] + (61864,) + HALE_OLD[8:]), text=text)), (1, None))

    def test_blitzkrieg_counts_revives_and_tells_the_players(self):
        code, new = self.run_on(plugin(REVIVE + POPUP, text=BLITZKRIEG))
        self.assertEqual(code, 0)
        at = REVIVE.index(dm.EQ)
        revive, popup = REVIVE[:at] + [dm.NEQ] + REVIVE[at + 1:], POPUP[:6] + [-40] + POPUP[7:]
        wanted = dm.unpack(plugin(revive + popup, text=BLITZKRIEG))[24:]
        self.assertEqual(dm.unpack(new)[24:], wanted)
        self.assertEqual(self.run_on(new), (3, None))
        # A server has the plugin with the first change only.
        code, new = self.run_on(plugin(revive + POPUP, text=BLITZKRIEG))
        self.assertEqual((code, dm.unpack(new)[24:]), (0, wanted))
        self.assertEqual(self.run_on(plugin(REVIVE[:at - 1] + [0] + REVIVE[at:] + POPUP, text=BLITZKRIEG)), (1, None))
        self.assertEqual(self.run_on(plugin(REVIVE + POPUP[:6] + [16] + POPUP[7:], text=BLITZKRIEG)), (1, None))
        self.assertEqual(self.run_on(plugin(REVIVE, text=BLITZKRIEG)), (1, None))

    def test_epic_scouts_hook_comes_off(self):
        text = b"special_razorback_shield"
        at = len(HOOKS) - 7
        self.assertEqual(HOOKS[at:at + 2], [-1, dm.NEQ])
        off = HOOKS[:at] + [0] + HOOKS[at + 1:]
        code, new = self.run_on(plugin(HOOKS * 2, text=text))
        self.assertEqual(code, 0)
        self.assertEqual(dm.unpack(new)[24:], dm.unpack(plugin(off * 2, text=text))[24:])
        self.assertEqual(self.run_on(new), (3, None))
        self.assertEqual(self.run_on(plugin(HOOKS, text=text)), (1, None))
        self.assertEqual(self.run_on(plugin(HOOKS + off[:at] + [5] + off[at + 1:], text=text)), (1, None))

    def test_a_bomb_that_returns_asks_for_no_player(self):
        text = b"TLK_MVM_BOMB_DROPPED"
        self.assertEqual(len(BOMB_OLD), len(BOMB_NEW))
        code, new = self.run_on(plugin(bomb(BOMB_OLD), text=text))
        self.assertEqual(code, 0)
        self.assertEqual(dm.unpack(new)[24:], dm.unpack(plugin(bomb(BOMB_NEW), text=text))[24:])
        self.assertEqual(self.run_on(new), (3, None))
        self.assertEqual(self.run_on(plugin(bomb(BOMB_OLD[:4] + (39,) + BOMB_OLD[5:]), text=text)), (1, None))

    def test_a_second_time_does_nothing(self):
        _, new = self.run_on(plugin(CHECK))
        self.assertEqual(self.run_on(new), (3, None))

    def test_another_plugin_is_left_alone(self):
        self.assertEqual(self.run_on(plugin([138, 0, 4, 48, 0, 0, 0, 0, 0, 0, 0, 0])), (1, None))
        self.assertEqual(self.run_on(plugin(CHECK[:8] + [11, 1] + CHECK[10:])), (1, None))
        self.assertEqual(self.run_on(b"no plugin, but long enough for a head"), (1, None))


if __name__ == "__main__":
    unittest.main()
