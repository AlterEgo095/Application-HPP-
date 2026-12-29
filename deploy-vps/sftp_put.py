#!/usr/bin/env python3
"""Upload SFTP d'un fichier vers le VPS."""
import os
import sys
import warnings

import paramiko

warnings.filterwarnings("ignore")

HOST = "95.111.226.63"
PORT = 22
USER = "aenews"
PASS = os.environ.get("VPS_PASS", "")


def main() -> int:
    local, remote = sys.argv[1], sys.argv[2]
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(HOST, port=PORT, username=USER, password=PASS, look_for_keys=False, allow_agent=False, timeout=30)
    sftp = client.open_sftp()
    sftp.put(local, remote)
    st = sftp.stat(remote)
    print(f"upload OK : {remote} ({st.st_size} octets)")
    sftp.close()
    client.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
