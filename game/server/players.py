#!/usr/bin/env python3
"""Humans on a titan TF2 server, from the public server query (A2S_INFO). Usage: players.py [host|local] [port]
"players.py map [host|local] [port]" prints the map it runs instead (tf2-update.sh: an MvM run gets more time).
"players.py address" prints the address it asks instead (setup.sh keeps that one free of RCON bans).
Prints the number of human players (players minus bots), or nothing with exit 1 when the server
does not answer. Needs no password: titan-server blanks rcon_password every minute, so the
setup and update scripts cannot count players over RCON."""
import socket
import struct
import sys

Q = b"\xff\xff\xff\xffTSource Engine Query\x00"


def cstr(b, i):
    j = b.index(b"\x00", i)
    return j + 1


def local_ip():
    """This machine's own network address. TF2 ignores A2S queries sent to 127.0.0.1."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # no packet is sent; this only picks the outgoing address
        return s.getsockname()[0]
    finally:
        s.close()


def info(host=None, port=27015, timeout=3):
    """(human players, map) of the server, or None when it does not answer."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.settimeout(timeout)
    try:
        host = host or local_ip()
        s.sendto(Q, (host, port))
        data, _ = s.recvfrom(1400)
        if data[4:5] == b"A":  # challenge: ask again with it
            s.sendto(Q + data[5:9], (host, port))
            data, _ = s.recvfrom(1400)
        if data[4:5] != b"I":
            return None
        start = cstr(data, 6)  # header + protocol byte, then the name
        i = cstr(data, start)
        level = data[start:i - 1].decode("utf-8", "replace")
        for _ in range(2):  # folder, game
            i = cstr(data, i)
        i += 2  # app id
        players, _max, bots = struct.unpack("<BBB", data[i:i + 3])
    except (OSError, ValueError, struct.error):
        return None
    finally:
        s.close()
    return max(players - bots, 0), level


def humans(host=None, port=27015, timeout=3):
    """Human players on the server, or None when it does not answer. Also used by plugin-pull.py (#1170)."""
    got = info(host, port, timeout)
    return None if got is None else got[0]


def main():
    if sys.argv[1:] == ["address"]:
        print(local_ip())
        return 0
    args = sys.argv[1:]
    want_map = args[:1] == ["map"]
    if want_map:
        args = args[1:]
    host = args[0] if args and args[0] != "local" else None
    port = int(args[1]) if len(args) > 1 else 27015
    got = info(host, port)
    if got is None:
        return 1
    print(got[1] if want_map else got[0])
    return 0


if __name__ == "__main__":
    sys.exit(main())
