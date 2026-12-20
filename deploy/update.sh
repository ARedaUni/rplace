#!/bin/sh
# Cron on the server: pull new images and restart only what changed.
cd /srv/rplace && docker compose -f docker-compose.prod.yml pull -q && docker compose -f docker-compose.prod.yml up -d
