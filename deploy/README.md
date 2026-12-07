# 部署 MassLink MaaS

MassLink 需要 Node.js 24 或更高版本。默认监听 `127.0.0.1:5173`，SQLite 数据库存储在 `data/masslink.sqlite`。

## 使用 HTTPS 和运营登录

为运营账号创建凭据文件并限制读取权限。以下命令适用于有 OpenSSL 的 Unix shell。

```sh
umask 077
mkdir -p data
printf 'operator:%s\n' "$(openssl rand -hex 24)" > data/operator-auth
```

在项目的 `.env` 设置以下变量，将示例域名替换为实际域名。

```dotenv
MASSLINK_AUTH_FILE=./data/operator-auth
MASSLINK_PUBLIC_HOST=maas.example.com
MASSLINK_AUTH_PROXY=127.0.0.1
MASSLINK_BASE_PATH=/MassLinkMaaS
```

`MASSLINK_AUTH_PROXY` 填写应用看到的反向代理来源 IP。使用根路径时省略 `MASSLINK_BASE_PATH`。

```sh
npm ci
npm run build
npm start
```

将 [示例 location 配置](nginx-masslink.conf) 放入 Nginx 的 HTTPS 虚拟主机，保留转发路径。设置 `MASSLINK_BASE_PATH` 后重新构建前端，使资源和 API 使用相同前缀。根路径部署可以改用转发到同一端口的 `location /`。

## API 与数据

开启运营登录后，脚本可向 `POST /api/auth/login` 发送含 `username` 和 `password` 的 JSON，并保留响应的会话 Cookie。使用子路径部署时，在 API 路径前加上该前缀。

部署实例使用单运营账号。组织、项目、用户用于用量归属。保留 SQLite 文件与凭据主密钥文件，使用 SQLite 一致性备份。数据库和密钥位置可在 [环境变量示例](../.env.example) 中配置。
