#!/bin/bash
set -e
# TODO: Log rotation, check logrotate
if ! [ -d "/var/log/nodeserver" ]; then
  echo "Creating /var/log/nodeserver/"
  mkdir /var/log/nodeserver/
fi

# Check for updates
dnf -y update

# Must match port used in express
nft add table ip filter
nft add chain ip filter input { type filter hook input priority 0 \; }
nft add rule ip filter input tcp dport 8080 ct state new accept

current_date_time=$(date)
echo "Current date and time: $current_date_time"

export HOME=/home/ec2-user

# Node >= 25 Linux binaries need libatomic
dnf install -y libatomic

curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.4/install.sh | bash
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"

nvm install v26.14.0
nvm use v26.14.0
npm install -g npm@12.0.2 
nvm -v
node -v
npm -v
