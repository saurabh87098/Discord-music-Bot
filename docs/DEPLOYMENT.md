# 🚀 Phoenix — VPS & Local Deployment Guide

This guide details running and testing the bot locally, as well as step-by-step instructions for hosting it in production on a Virtual Private Server (VPS).

---

## 1. Local Testing & Execution

### Environment Setup

1. Copy the environment template:
   ```bash
   cp .env.example .env
   ```
2. Fill in **all required credentials** in your `.env` file:
   - `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`
   - `DATABASE_URL` (local PostgreSQL instance)
   - `REDIS_HOST` (e.g. `localhost` or `127.0.0.1`)

### Run PostgreSQL & Redis Locally

If you do not have PostgreSQL and Redis installed on your host machine, spin them up using the dev compose configurations:

```bash
docker compose up postgres redis -d
```

### Sync Database Schema

Deploy tables and generate the local Prisma Client:

```bash
npx prisma db push
npm run db:generate
```

### Run Unit Tests

Execute the Jest unit testing suite:

```bash
npm test
```

### Run Bot Locally

- **Standard Mode (Single Shard)**:
  ```bash
  npm run dev
  ```
- **Sharded Mode (Process Clustering)**:
  ```bash
  npm run dev:sharded
  ```

---

## 2. Production Deployment on a VPS

This setup guides you through deploying Phoenix on a Linux VPS (Ubuntu 22.04 LTS / 24.04 LTS).

### Prerequisites

Connect to your VPS via SSH and install required utilities:

```bash
# Update packages
sudo apt update && sudo apt upgrade -y

# Install Docker & Docker Compose
sudo apt install -y docker.io docker-compose-v2 git
sudo systemctl enable --now docker
```

---

### Option A: Docker Compose Deployment (Recommended)

This is the easiest and most isolated production setup, running database, Redis, Lavalink, and the bot automatically.

1. **Clone the repository on the VPS**:

   ```bash
   git clone https://github.com/yourusername/phoenix-bot.git /opt/phoenix
   cd /opt/phoenix
   ```

2. **Configure production environment variables**:
   Create a `.env` file in `/opt/phoenix`:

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

3. **Launch the stack in detached mode**:

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.production.yml up --build -d
   ```

4. **Verify services state**:
   ```bash
   docker compose ps
   docker compose logs -f phoenix
   ```

---

### Option B: PM2 Deployment (Bare-metal Node.js)

If you prefer to run database and caching directly on the host VPS system instead of Docker:

1. **Install Node.js 20 and PM2**:

   ```bash
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt install -y nodejs
   sudo npm install -g pm2
   ```

2. **Install PostgreSQL & Redis on VPS**:

   ```bash
   sudo apt install -y postgresql redis-server
   sudo systemctl enable --now postgresql redis-server
   ```

3. **Install dependencies and build source**:

   ```bash
   npm ci
   npx prisma db push
   npm run build
   ```

4. **Start the sharded launcher under PM2**:
   ```bash
   pm2 start dist/launcher.js --name "phoenix-bot"
   pm2 save
   pm2 startup
   ```

---

## 3. Reverse Proxy & SSL Setup for Dashboard

To securely access the `/metrics` API and real-time Socket.io websocket gateway from the dashboard, set up Nginx as a reverse proxy:

1. **Install Nginx & Certbot**:

   ```bash
   sudo apt install -y nginx certbot python3-certbot-nginx
   ```

2. **Configure Nginx Site**:
   Create `/etc/nginx/sites-available/phoenix` with:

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

   Enable config and reload Nginx:

   ```bash
   sudo ln -s /etc/nginx/sites-available/phoenix /etc/nginx/sites-enabled/
   sudo systemctl reload nginx
   ```

3. **Acquire SSL certificate**:
   ```bash
   sudo certbot --nginx -d dashboard.yourdomain.com
   ```
