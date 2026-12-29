#!/usr/bin/env python3
"""Télécharge un fichier ou un dossier depuis le VPS via SFTP (paramiko).

Usage :
    VPS_PASS='...' python3 scripts/sftp_get.py <remote_path> <local_path>
"""
import os
import stat
import sys

import paramiko

HOST = "95.111.226.63"
PORT = 22
USER = "aenews"
PASS = os.environ.get("VPS_PASS", "")

if not PASS:
    print("ERREUR : variable VPS_PASS manquante", file=sys.stderr)
    sys.exit(2)


def main() -> int:
    if len(sys.argv) != 3:
        print("usage: sftp_get.py <remote> <local>", file=sys.stderr)
        return 2
    remote, local = sys.argv[1], sys.argv[2]
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(HOST, port=PORT, username=USER, password=PASS, look_for_keys=False, allow_agent=False, timeout=30)
    sftp = client.open_sftp()

    def get(remote_path: str, local_path: str) -> None:
        st = sftp.stat(remote_path)
        if stat.S_ISDIR(st.st_mode):
            os.makedirs(local_path, exist_ok=True)
            for entry in sftp.listdir_attr(remote_path):
                get(remote_path.rstrip("/") + "/" + entry.filename, os.path.join(local_path, entry.filename))
        else:
            os.makedirs(os.path.dirname(local_path) or ".", exist_ok=True)
            sftp.get(remote_path, local_path)
            print("OK", remote_path)

    try:
        get(remote, local)
    finally:
        sftp.close()
        client.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
