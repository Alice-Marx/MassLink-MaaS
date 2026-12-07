# MassLink MaaS

简体中文 · [English](README.en.md)

MassLink 是部署在自己服务器上的模型与 Agent 运营台，适合需要同时评估多个模型服务、排查接口问题并核算调用成本的团队。从接入一个模型开始，可以验证它能否稳定流式返回、记录响应和 Token 用量，再把这些调用归集到对应的组织、项目和用户。评测人员可以交付逐次调用报告，运营人员可以据此对账和按月出账。

![MassLink 运营总览，使用内置演示数据](assets/dashboard.png)

| 想完成的工作 | MassLink 提供的能力 |
| --- | --- |
| 找到接口问题 | 基础、SSE 流式、JSON 输出、连续调用和协议兼容性测试。可断言输出文本及耗时，导出含上游请求 ID 的 Markdown 报告。 |
| 跟踪服务表现 | 查看调用趋势、成功率、P95 耗时和限额利用率，为指定服务开启定时探测。 |
| 汇总账单与成本 | 接收去重的用量事件，按生效费率计算成本，处理缺失用量或费率，再生成组织月账单和补充账单。支持维度分摊和 CSV 导出。 |

支持 OpenAI 兼容接口、阿里云百炼、Anthropic Messages、Gemini、A2A JSON-RPC 和 MCP Streamable HTTP。演示与实调用工作区独立统计。实例使用一个运营账号，组织、项目和用户用于用量归集。[接口协议及支持边界](docs/协议对比.md)

## 在本机体验

安装 Node.js 24 或更高版本后运行以下命令。在 [本地管理台](http://127.0.0.1:5173/) 选择演示工作区，即可发起测试、查看用量和生成演示账单。

```sh
git clone https://github.com/Alice-Marx/MassLink-MaaS.git
cd MassLink-MaaS
npm ci
npm run dev
```

## 部署到自己的服务器

以下步骤以 **Ubuntu Linux、Docker Engine 和同机 Nginx** 为例。最终通过 `https://maas.example.com/` 登录。请把命令和配置中的 `maas.example.com` 都替换为自己的域名。已有站点且希望使用 `/MassLinkMaaS/` 时，先阅读 [子路径部署](deploy/README.md#在已有域名下使用子路径)。

### 1. 准备主机与域名

为域名添加指向服务器公网 IPv4 地址的 DNS A 记录，允许外部访问 TCP 80 和 443。应用端口 `5173` 留在服务器回环地址，由 Nginx 转发。

用自己的账号和 IP 替换下面的 SSH 连接示例。登录后，后续命令都在服务器上执行。

```sh
ssh deploy@203.0.113.10
```

安装依赖并确认 Docker 已能运行。[Docker Engine 安装说明](https://docs.docker.com/engine/install/ubuntu/)

```sh
sudo apt update
sudo apt install -y git nginx curl openssl certbot python3-certbot-nginx
docker version
```

### 2. 获取代码并设置运营账号

在服务器上克隆仓库。账号名为 `operator`，密码写入仅当前用户可读取的 `data/operator-auth`。该文件的格式为一行 `用户名:密码`。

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

`MASSLINK_PUBLIC_HOST` 是用户浏览器访问的主机名。容器中的 `/state` 对应服务器上的 `data/`，数据库、账号文件和用于解密 API Key 的主密钥都保存在此目录。[环境变量说明](.env.example)

### 3. 构建并启动

以下命令都在仓库根目录运行。构建使用官方 Node 24 镜像。运行容器使用 Linux host 网络，应用监听主机的 `127.0.0.1:5173`，Nginx 也在同一台主机上。[Docker host 网络说明](https://docs.docker.com/engine/network/drivers/host/)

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

最后一条命令应返回 `{"authenticated":false,"required":true,"username":null}`。如果刚启动时连接失败，先用 `docker logs --tail 50 masslink-maas` 查看启动状态。

### 4. 通过 Nginx 提供 HTTPS

将下面的配置保存为 `/etc/nginx/sites-available/masslink-maas`。域名要和 `.env` 中的值一致。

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

当 HTTPS 检查返回步骤 3 中的会话信息后，用浏览器打开自己的域名，从服务器的 `data/operator-auth` 读取密码并登录。证书申请和续期方式见 [Certbot 文档](https://eff-certbot.readthedocs.io/en/latest/using.html)。

### 5. 验收，并接入第一个模型

1. 保持在**演示工作区**，点击「新建测试」，选择任一演示服务，运行「流式响应」。确认报告可打开、用量页有记录且 CSV 可以下载。
2. 切换到**实调用工作区**，在「用量统计 → 资源归属」创建组织、项目和用户，再在「模型服务」添加供应商的完整 API 端点和模型 ID。凭据可在页面内加密保存，也可使用服务端的 `MASSLINK_KEY_*` 环境变量。
3. 在「计费与账单」配置输入和输出费率，运行一次基础调用。到「测试实验室」查看报告，到「用量统计」核对上游返回的 Token，到「成本分析」检查归属与计量金额。定时健康探测可按需启用。

## 对接现有网关

MassLink 的监控和账单使用平台测试、探测以及网关提交的用量。网关可以通过 `POST /api/usage` 写入单条事件，或提交 `{"events":[...]}` 至 `POST /api/usage/batch`，每批最多 100 条。服务和归属 ID 可以在管理台复制，重试时应保留事件 ID 和时间戳。开启运营登录的实例需要使用登录接口获取会话 Cookie。[用量上报示例](deploy/README.md#通过-api-上报用量)

费率为人民币元 / 百万 Token，输入和输出分开计价，按事件发生时间选择生效版本。账期按 UTC+8 的自然月计算。缺少用量或费率的记录进入异常队列，结算后新增的可计费记录可生成补充账单。

遇到 502、421、登录或资源加载问题，或者需要备份和升级，请使用 [部署与排障手册](deploy/README.md)。

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=Alice-Marx/MassLink-MaaS&type=Date)](https://star-history.com/#Alice-Marx/MassLink-MaaS&Date)
