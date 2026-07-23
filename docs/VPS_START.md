# 🌐 VPS Production Deployment Guide

This guide explains how to deploy and host the Phoenix Discord music bot on a Virtual Private Server (VPS) running Ubuntu (22.04 LTS / 24.04 LTS).

---

## 1. Prepare the VPS Server

Log in to your VPS via SSH and install Docker, Docker Compose, Git, and package updates:

```bash
# Update Ubuntu system dependencies
sudo apt update && sudo apt upgrade -y

# Install Docker & Compose CLI
sudo apt install -y docker.io docker-compose-v2 git
sudo systemctl enable --now docker
```

---

## 2. Option A: Docker Compose Deployment (Recommended)

Using Docker Compose isolates all services (PostgreSQL, Redis, Lavalink, and the Bot process) in their own containers.

1. **Clone the repository on the VPS**:

   ```bash
   git clone https://github.com/yourusername/phoenix-bot.git /opt/phoenix
   cd /opt/phoenix
   ```

2. **Configure production environment variables**:
   Create a production `.env` file inside `/opt/phoenix`:

   ```env
   NODE_ENV=production
   DISCORD_TOKEN=your_secure_discord_bot_token
   DISCORD_CLIENT_ID=your_discord_application_client_id
   DATABASE_URL=postgresql://phoenix:secure_db_pass@postgres:5432/phoenix_db?schema=public
   POSTGRES_USER=phoenix
   POSTGRES_PASSWORD=secure_db_pass
   POSTGRES_DB=phoenix_db
   REDIS_PASSWORD=secure_redis_pass
   LAVALINK_PASSWORD=secure_lavalink_pass
   PORT=3000
   ```

3. **Launch the production container cluster**:

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.production.yml up --build -d
   ```
   - _Note: `docker-compose.production.yml` applies strict CPU/Memory resource constraints and configures log rotation limits._

4. **Verify container services are active**:
   ```bash
   docker compose ps
   docker compose logs -f phoenix
   ```

---

## 3. Option B: PM2 Deployment (Bare-metal Node.js)

Use PM2 process manager if you want to run database and caching directly on the host VPS instead of inside Docker.

1. **Install Node.js 20 and PM2**:

   ```bash
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt install -y nodejs
   sudo npm install -g pm2
   ```

2. **Install PostgreSQL & Redis databases**:

   ```bash
   sudo apt install -y postgresql redis-server
   sudo systemctl enable --now postgresql redis-server
   ```

3. **Clone and install dependencies**:

   ```bash
   git clone https://github.com/yourusername/phoenix-bot.git /opt/phoenix
   cd /opt/phoenix
   npm ci
   ```

4. **Synchronize DB tables and compile TypeScript**:

   ```bash
   npx prisma db push
   npm run build
   ```

5. **Bootstrap PM2 sharded process manager**:
   ```bash
   pm2 start dist/launcher.js --name "phoenix-bot"
   pm2 save
   pm2 startup
   ```

---

## 4. Setup Nginx Reverse Proxy & SSL

To securely access the Web Dashboard UI and metrics API endpoints outside the VPS local loop:

1. **Install Nginx & Certbot**:

   ```bash
   sudo apt install -y nginx certbot python3-certbot-nginx
   ```

2. **Configure Nginx virtual host mapping**:
   Create a server block config file `/etc/nginx/sites-available/phoenix`:

   ```nginx
   server {
       listen 80;
       server_name dashboard.yourdomain.com;

       location / {
           proxy_pass http://localhost:3000;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection "upgrade";
           proxy_set_header Host $host;
           proxy_cache_bypass $http_upgrade;
       }
   }
   ```

   Activate the configuration and reload Nginx:

   ```bash
   sudo ln -s /etc/nginx/sites-available/phoenix /etc/nginx/sites-enabled/
   sudo systemctl reload nginx
   ```

3. **Request a free Let's Encrypt SSL certificate**:
   ```bash
   sudo certbot --nginx -d dashboard.yourdomain.com
   ```
