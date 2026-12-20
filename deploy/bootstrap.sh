#!/bin/bash
# Hetzner cloud-init user-data (Ubuntu 24.04). Paste your public key into SSH_KEY and the GitHub owner into OWNER.
set -euo pipefail
SSH_KEY="ssh-ed25519 AAAA... you@laptop"
OWNER="your-github-login"

apt-get update && apt-get install -y ufw fail2ban unattended-upgrades docker.io docker-compose-v2 rsync
id deploy >/dev/null 2>&1 || useradd -m -s /bin/bash -G docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
echo "$SSH_KEY" > /home/deploy/.ssh/authorized_keys && chown deploy:deploy /home/deploy/.ssh/authorized_keys

printf 'PasswordAuthentication no\nPermitRootLogin no\n' > /etc/ssh/sshd_config.d/99-harden.conf
systemctl reload ssh

ufw default deny incoming && ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable

install -d -o deploy -g deploy /srv/rplace/data
echo "GHCR_OWNER=$OWNER" > /srv/rplace/.env
curl -fsSL "https://raw.githubusercontent.com/$OWNER/rplace/main/docker-compose.prod.yml" -o /srv/rplace/docker-compose.prod.yml
curl -fsSL "https://raw.githubusercontent.com/$OWNER/rplace/main/deploy/update.sh" -o /srv/rplace/update.sh && chmod +x /srv/rplace/update.sh
chown -R deploy:deploy /srv/rplace
echo '* * * * * deploy /srv/rplace/update.sh >> /var/log/rplace-update.log 2>&1' > /etc/cron.d/rplace
