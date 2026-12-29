#!/usr/bin/env python3
"""Upload un fichier local vers le VPS via SFTP (paramiko).

Usage :
    VPS_PASS='...' python3 scripts/sftp_put.py <local_path> <remote_path>
"""
import os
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
        print("usage: sftp_put.py <local> <remote>", file=sys.stderr)
        return 2
    local, remote = sys.argv[1], sys.argv[2]
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(HOST, port=PORT, username=USER, password=PASS, look_for_keys=False, allow_agent=False, timeout=30)
    sftp = client.open_sftp()
    try:
        sftp.put(local, remote)
        st = sftp.stat(remote)
        print(f"OK {remote} ({st.st_size} octets)")
    finally:
        sftp.close()
        client.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
