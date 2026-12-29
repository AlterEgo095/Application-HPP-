#!/bin/bash
# Wrapper SSH HPP — injecte VPS_PASS et délègue à ssh_run.py (script bash sur stdin)
export VPS_PASS='VR0KdM5UEGhPZEq6mMlq3F0omtbOVm'
exec python3 /home/z/my-project/deploy-vps/ssh_run.py "$@"
