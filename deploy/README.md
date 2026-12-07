# MassLink 部署与排障手册

新服务器从 [README 的 Ubuntu 部署教程](../README.md#部署到自己的服务器) 开始。本手册适用于已有 HTTPS 站点、网关接入以及实例维护。

## 在已有域名下使用子路径

以下示例将控制台挂到 `https://example.com/MassLinkMaaS/`。在首次构建前修改 `.env` 中的域名和路径，其余设置沿用部署教程。

```dotenv
MASSLINK_PUBLIC_HOST=example.com
MASSLINK_BASE_PATH=/MassLinkMaaS
```

如果应用已在根路径运行，先停止容器，再用新配置重新构建并创建容器。将 [子路径配置](nginx-masslink.conf) 安装到 Nginx，并在现有域名的 HTTPS `server` 块中加入 `include /etc/nginx/snippets/masslink-maas.conf;`。

```sh
sudo install -m 0644 deploy/nginx-masslink.conf /etc/nginx/snippets/masslink-maas.conf
```

保存虚拟主机后检查配置并重载。

```sh
sudo nginx -t && sudo systemctl reload nginx
curl -fsS https://example.com/MassLinkMaaS/api/auth/session
```

子路径转发需保留原始请求 URI。示例中的 `proxy_pass` 地址后没有斜杠，因此 `/MassLinkMaaS/api/...` 会完整传给应用。浏览器访问 `/MassLinkMaaS` 时会跳转到带斜杠的登录入口。

## 直接用 Node.js 运行

服务器已有 Node.js 24 或更高版本时，也可以直接运行应用。按 README 创建运营凭据，将 `.env` 中的存储路径换为主机路径，其余域名和监听配置沿用。

```dotenv
MASSLINK_AUTH_FILE=./data/operator-auth
MASSLINK_DB=./data/masslink.sqlite
```

```sh
npm ci
npm run build
npm start
```

将 `npm start` 交给服务器的进程管理器，工作目录设为仓库根目录，运行用户应能读运营凭据并写数据目录。HTTPS 配置与容器部署相同。

## 通过 API 上报用量

在「模型服务 → 详情」获取服务 ID，在「用量统计 → 资源归属」获取归属 ID。下面的 Bash 示例从部署目录读取运营账号，用 Python 3 生成请求，再通过 HTTPS 向指定归属提交一条示例用量。建议使用专门的测试归属验证。

```bash
(
  set -eu
  umask 077
  base=https://maas.example.com
  provider='<service-id>'
  scope='<scope-id>'
  cookies=$(mktemp)
  trap 'rm -f -- "$cookies"' EXIT

  python3 - <<'PY' | curl -fsS -c "$cookies" \
    -H 'Content-Type: application/json' --data-binary @- "$base/api/auth/login"
import json
from pathlib import Path

username, password = Path("data/operator-auth").read_text().rstrip("\r\n").split(":", 1)
print(json.dumps({"username": username, "password": password}))
PY

  python3 - "$provider" "$scope" > data/usage-example.json <<'PY'
import json
import sys
import uuid
from datetime import datetime, timezone

print(json.dumps({
    "id": "gateway-example-" + str(uuid.uuid4()),
    "provider": sys.argv[1],
    "scope": sys.argv[2],
    "at": datetime.now(timezone.utc).isoformat(),
    "successful": True,
    "input": 1250,
    "output": 360,
    "latency": 482,
}))
PY

  curl -fsS -b "$cookies" -H 'Content-Type: application/json' \
    --data-binary @data/usage-example.json "$base/api/usage"
  curl -fsS -b "$cookies" -H 'Content-Type: application/json' \
    --data '{}' "$base/api/auth/logout"
)
```

子路径部署时，将 `base` 设为 `https://example.com/MassLinkMaaS`。接口使用输入和输出 Token 计量，`latency` 单位为毫秒。补传同一事件时复用原始 JSON 中的 ID、归属和时间戳。批量入口 `POST /api/usage/batch` 接收 `{"events":[...]}`，每批最多 100 条。

## 备份、升级与恢复

数据库、运营账号和控制台生成的加密主密钥都在主机的 `data/` 下。备份时一并保存 `.env`，丢失主密钥会导致此前在控制台保存的 API Key 无法解密。自定义存储路径时同时纳入对应文件。

单机容器部署可以短暂停服以获得一致备份。在部署目录执行下面的命令。

```sh
umask 077
mkdir -p "$HOME/masslink-backups"
docker stop masslink-maas
tar -czf "$HOME/masslink-backups/masslink-$(date +%Y%m%d-%H%M%S).tar.gz" .env data
docker start masslink-maas
```

升级前记录 `git rev-parse HEAD`，并完成一次备份。执行 `git pull --ff-only` 后，在维护窗口停止并移除应用容器，再按 [构建并启动](../README.md#3-构建并启动) 的命令构建并运行。重复使用原 `.env` 和 `data/`。恢复到新主机时，将这些文件解包到新检出的仓库，确认文件归属与容器运行用户一致，然后构建和启动。

## 常见问题

| 现象 | 如何定位 |
| --- | --- |
| Nginx 返回 502 | 在服务器执行 `curl -fsS http://127.0.0.1:5173/api/auth/session`，子路径部署时加对应前缀。检查容器状态和 `docker logs --tail 50 masslink-maas`。 |
| 返回 421 | 核对 `MASSLINK_PUBLIC_HOST` 是否匹配浏览器中的域名，以及 Nginx 是否保留 `Host` 请求头。 |
| 页面能打开但登录后回到登录页 | 确认浏览器使用 HTTPS，并检查浏览器是否收到会话 Cookie。子路径、构建资源和反向代理路径应一致。 |
| 更新后 JS 或 CSS 返回 404 | 核对构建和运行是否使用同一个 `MASSLINK_BASE_PATH`，以及 `proxy_pass` 是否保留子路径。 |
| SQLite 或凭据文件权限错误 | 检查容器运行 UID/GID 是否能读取 `data/operator-auth`，并能写入整个 `data/`。 |
| 实调用工作区只有用量没有金额 | 对照服务的生效费率、供应商 Token 字段与调用时间，查看计费异常队列。 |
