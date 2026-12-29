#!/usr/bin/env python3
"""Exécuteur SSH HPP — exécute un script bash sur le VPS (bash -s via stdin).

Usage :
    VPS_PASS='...' python3 ssh_run.py "<label>" <<'EOS'
    set -e
    echo "commandes"
    EOS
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
    label = sys.argv[1] if len(sys.argv) > 1 else "run"
    script = sys.stdin.read()
    if not script.strip():
        print("ERREUR : script vide sur stdin", file=sys.stderr)
        return 2

    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        client.connect(
            HOST,
            port=PORT,
            username=USER,
            password=PASS,
            look_for_keys=False,
            allow_agent=False,
            timeout=30,
            banner_timeout=30,
            auth_timeout=30,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"[{label}] CONNEXION ÉCHOUÉE : {exc}", file=sys.stderr)
        return 1

    try:
        stdin, stdout, stderr = client.exec_command("bash -s", timeout=600, get_pty=False)
        stdin.write(script)
        stdin.channel.shutdown_write()
        out = stdout.read().decode("utf-8", "replace")
        err = stderr.read().decode("utf-8", "replace")
        code = stdout.channel.recv_exit_status()
        if out:
            print(out)
        if err:
            print(err, file=sys.stderr)
        print(f"[{label}] exit={code}")
        return code
    finally:
        client.close()


if __name__ == "__main__":
    sys.exit(main())
