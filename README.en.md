# MassLink MaaS

[简体中文](README.md) · English

MassLink is a self-hosted Model as a Service operations console. It brings model and agent onboarding, API evaluation, usage metering, and organizational cost analysis into one workspace.

![MassLink dashboard with built-in demo data](assets/dashboard.png)

## Features

- **Service monitoring** tracks request volume, success rate, P95 latency, and usage against configured service limits. Probes can run on a per-service schedule.
- **API evaluation** checks basic responses, streaming, structured output, stability, and compatibility. Tests support expected text and latency limits, with Markdown reports covering request IDs, token counts, and feedback.
- **Model and agent adapters** cover OpenAI-compatible endpoints, Alibaba Cloud Model Studio, Anthropic Messages, Gemini, A2A JSON-RPC, and MCP Streamable HTTP. [Protocol comparison in Chinese](docs/协议对比.md)
- **Metering and billing** support idempotent events, batch ingestion, effective-dated rates, exception handling, monthly invoices, and supplemental invoices.
- **Cost analysis** groups usage by organization, project, user, or service and exports filtered rows to CSV.

## Quick start

Requires Node.js 24 or later.

```sh
git clone https://github.com/Alice-Marx/MassLinkMaaS.git
cd MassLinkMaaS
npm ci
npm run dev
```

Open the [local console](http://127.0.0.1:5173/). On first launch, MassLink creates a SQLite database and seeds a demo workspace for exploring the dashboard, test reports, and billing.

To connect a real service, switch to the live workspace, add a usage scope, configure the endpoint and credentials, and set a rate. Enter an API key in the console for encrypted storage or reference a `MASSLINK_KEY_*` server environment variable. Demo and live usage are kept in separate ledgers.

## Metering and billing

A gateway can send a single event to `POST /api/usage` or up to 100 events to `POST /api/usage/batch`. Retries use the same event ID, scope, and timestamp. An unchanged event is idempotent. A conflicting event ID returns HTTP 409.

Input and output rates are priced separately in CNY per million tokens. Rate versions use the event timestamp, and billing periods follow the UTC+8 calendar. Missing usage or rates go to an exception queue and can be reconciled before supplemental invoicing.

## Production

```sh
npm ci
npm run build
npm start
```

The stack uses React, Vite, Node.js, and SQLite. Deploy with an operator login and an HTTPS reverse proxy. A configurable base path supports subpath hosting. Organization and user fields identify usage scopes. [Deployment guide in Chinese](deploy/README.md) · [Environment variables](.env.example)

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=Alice-Marx/MassLinkMaaS&type=Date)](https://star-history.com/#Alice-Marx/MassLinkMaaS&Date)
