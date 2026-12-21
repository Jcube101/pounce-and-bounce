#!/bin/bash
# Mac: double-click. Runs the quiz on this laptop for phones on the same Wi-Fi or hotspot.
cd "$(dirname "$0")" && exec python3 server.py --lan
