# MassLink MaaS

[简体中文](README.md) · English

MassLink is a self-hosted operations console for teams evaluating model and agent APIs, diagnosing service problems, and allocating inference costs. Connect an endpoint, run a repeatable test, and follow the request from its response and token counts to the organization, project, and user charged for it. Evaluation teams can hand off per-request reports, and operations teams can reconcile usage and generate monthly bills.

![MassLink dashboard with built-in demo data](assets/dashboard.png)

| What you want to do | What MassLink provides |
| --- | --- |
| Diagnose an API | Test basic responses, SSE streaming, JSON output, stability, and compatibility. Assert expected text or latency and export Markdown reports with upstream request IDs. |
| Monitor a service | See request trends, success rates, P95 latency, and usage against configured limits. Schedule probes for selected services. |
| Track usage and cost | Ingest idempotent usage events, apply effective-dated rates, resolve exceptions, and produce monthly and supplemental invoices. Export cost allocations to CSV. |

Adapters cover OpenAI-compatible endpoints, Alibaba Cloud Model Studio, Anthropic Messages, Gemini, A2A JSON-RPC, and MCP Streamable HTTP. Demo and live activity use separate ledgers. Each instance uses one operator account. Organizations, projects, and users are usage attribution fields. [Protocol notes and supported capabilities (Chinese)](docs/协议对比.md)

## Try it locally

Install Node.js 24 or later, then run the commands below. Open the [local console](http://127.0.0.1:5173/) to explore the seeded demo workspace, run a demo test, and generate a sample bill.

```sh
git clone https://github.com/Alice-Marx/MassLink-MaaS.git
cd MassLink-MaaS
npm ci
npm run dev
```

## Deploy to your server

This guide uses **Ubuntu Linux, Docker Engine, and Nginx on the same host**. Replace `maas.example.com` everywhere with your domain. For an existing site with a path such as `/MassLinkMaaS/`, see [subpath deployment (Chinese)](deploy/README.md#在已有域名下使用子路径).

### 1. Prepare the server and DNS

Add a DNS A record for the server's public IPv4 address and allow inbound TCP 80 and 443. Nginx proxies to the app on loopback port `5173`.

Connect over SSH with your own username and IP address. Run the remaining commands on the server.

```sh
ssh deploy@203.0.113.10
```

Install the prerequisites and check that Docker is running. [Install Docker Engine on Ubuntu](https://docs.docker.com/engine/install/ubuntu/)

```sh
sudo apt update
sudo apt install -y git nginx curl openssl certbot python3-certbot-nginx
docker version
```

### 2. Clone the repository and create the operator account

Run these commands on your server. The username is `operator`. The first command block writes a generated password to the restricted file `data/operator-auth`, in `username:password` format.

```sh
git clone https://github.com/Alice-Marx/MassLink-MaaS.git
cd MassLink-MaaS
umask 077
mkdir -p data
if [ ! -f data/operator-auth ]; then
  printf 'operator:%s\n' "$(openssl rand -hex 24)" > data/operator-auth
fi

cat > .env <<'EOF'
MASSLINK_PUBLIC_HOST=maas.example.com
MASSLINK_BASE_PATH=/
MASSLINK_BIND=127.0.0.1
MASSLINK_PORT=5173
MASSLINK_AUTH_PROXY=127.0.0.1
MASSLINK_AUTH_FILE=/state/operator-auth
MASSLINK_DB=/state/masslink.sqlite
EOF
```

`MASSLINK_PUBLIC_HOST` must match the hostname in the browser. The container's `/state` directory is the host's `data/` directory. It holds the database, operator credentials, and the master key for API keys saved through the console. [Environment variable reference](.env.example)

### 3. Build and start the app

Run these commands from the repository root. The build uses the official Node 24 image. The app uses Linux host networking and listens on `127.0.0.1:5173` on the same machine as Nginx. [Docker host networking](https://docs.docker.com/engine/network/drivers/host/)

```sh
docker run --rm \
  --user "$(id -u):$(id -g)" \
  --env npm_config_cache=/tmp/npm-cache \
  --mount "type=bind,source=$PWD,target=/app" \
  --workdir /app node:24-bookworm-slim \
  sh -ec 'npm ci && npm run build'

docker run -d --name masslink-maas --restart unless-stopped \
  --network host --user "$(id -u):$(id -g)" \
  --cap-drop ALL --security-opt no-new-privileges --read-only \
  --env-file .env \
  --mount "type=bind,source=$PWD,target=/app,readonly" \
  --mount "type=bind,source=$PWD/data,target=/state" \
  --workdir /app node:24-bookworm-slim node server/start.js

curl -fsS http://127.0.0.1:5173/api/auth/session
```

The check should return `{"authenticated":false,"required":true,"username":null}`. If the app is still starting, check `docker logs --tail 50 masslink-maas` and retry.

### 4. Serve it over HTTPS with Nginx

Save the configuration below as `/etc/nginx/sites-available/masslink-maas`. Use the same domain as in `.env`.

```nginx
server {
    listen 80;
    server_name maas.example.com;

    location / {
        proxy_pass http://127.0.0.1:5173;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 5s;
        proxy_read_timeout 75s;
        client_max_body_size 64k;
    }
}
```

```sh
sudo ln -s /etc/nginx/sites-available/masslink-maas /etc/nginx/sites-enabled/masslink-maas
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d maas.example.com --redirect
curl -fsS https://maas.example.com/api/auth/session
```

Once the HTTPS check returns the session status from step 3, open the HTTPS URL in your browser and sign in with the credentials in `data/operator-auth`. [Certbot documentation](https://eff-certbot.readthedocs.io/en/latest/using.html)

### 5. Verify the deployment and add a model

1. In the **demo workspace**, create a streaming test against a demo service. Open its report, find usage in the ledger, and download a CSV.
2. In the **live workspace**, create a usage scope with an organization, project, and user. Under Model Services, enter a provider's full API endpoint and model ID. Save the API key through the console for encrypted storage or reference a server-side `MASSLINK_KEY_*` variable.
3. Configure input and output rates in Billing, then run a basic test. Check the report, the upstream token counts in Usage, and the allocation in Cost Analysis. Enable scheduled probes when you need periodic checks.

## Send usage from a gateway

Monitoring and billing use events from tests, scheduled probes, and gateway submissions. Send one event with `POST /api/usage` or up to 100 events in `{"events":[...]}` to `POST /api/usage/batch`. Copy the provider and scope IDs from the console and keep the same event ID and timestamp when retrying. Instances with operator login use a session cookie. [Working gateway example (Chinese)](deploy/README.md#通过-api-上报用量)

Input and output rates are in CNY per million tokens and apply according to the event timestamp. Billing closes by calendar month in UTC+8. Missing usage or rates go to the exception queue. Eligible late or corrected records can be included in a supplemental invoice.

See the [operating guide (Chinese)](deploy/README.md) for backups, upgrades, and troubleshooting.

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=Alice-Marx/MassLink-MaaS&type=Date)](https://star-history.com/#Alice-Marx/MassLink-MaaS&Date)
