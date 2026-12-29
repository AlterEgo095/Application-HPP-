#!/usr/bin/env python3
"""Télécharge un fichier du VPS HPP via SFTP (complément de sftp_put.py).

Usage :
    VPS_PASS='...' python3 sftp_get.py <chemin_distant> <chemin_local>
"""
import os
import sys
import warnings

import paramiko

warnings.filterwarnings("ignore")

HOST = "95.111.226.63"
PORT = 22
USER = "aenews"
PASS = os.environ.get("VPS_PASS", "")

if not PASS:
    print("ERREUR : variable VPS_PASS manquante", file=sys.stderr)
    sys.exit(2)


def main() -> int:
    if len(sys.argv) != 3:
        print("Usage: sftp_get.py <remote> <local>", file=sys.stderr)
        return 2
    remote, local = sys.argv[1], sys.argv[2]
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(HOST, port=PORT, username=USER, password=PASS, timeout=30)
    try:
        sftp = client.open_sftp()
        sftp.get(remote, local)
        sftp.close()
        size = os.path.getsize(local)
        print(f"OK: {remote} -> {local} ({size} octets)")
    finally:
        client.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
