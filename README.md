# MassLink MaaS

简体中文 · [English](README.en.md)

MassLink 是一个可自托管的 MaaS 运营台。它把模型和 Agent 接入、接口评测、用量记账与组织成本分析集中在一个工作区。

![MassLink 运营总览，使用内置演示数据](assets/dashboard.png)

## 功能

- **服务监控**：查看调用趋势、成功率、P95 耗时和服务限额利用率。按服务设置定时探测。
- **接口评测**：运行基础调用、流式响应、结构化输出、稳定性和协议兼容性用例。可设置预期文本和耗时上限，导出含请求 ID、用量和问题反馈的 Markdown 报告。
- **模型与 Agent 接入**：支持 OpenAI 兼容、阿里云百炼、Anthropic Messages、Gemini、A2A JSON-RPC 和 MCP Streamable HTTP。[接口协议对比](docs/协议对比.md)
- **用量与计费**：支持事件去重、批量入账、生效费率、异常重算或免计费、组织月账单与补充账单。
- **成本分析**：按组织、项目、用户或服务归集，支持筛选和 CSV 导出。

## 快速开始

需要 Node.js 24 或更高版本。

```sh
git clone https://github.com/Alice-Marx/MassLink-MaaS.git
cd MassLinkMaaS
npm ci
npm run dev
```

打开 [本地管理台](http://127.0.0.1:5173/)。首次运行会创建 SQLite 数据库和演示数据，演示工作区可以直接体验监控、测试与账单流程。

接入真实服务时，从页头切换到实调用工作区，依次配置资源归属、模型端点、凭据和费率，再运行验证用例。API Key 可通过页面加密保存，也可引用服务端的 `MASSLINK_KEY_*` 环境变量。演示和实调用的用量与账单分别统计。

## 计量与报表

网关可以通过 `POST /api/usage` 写入单条调用事件，或通过 `POST /api/usage/batch` 每批提交最多 100 条。每次重试应保留事件 ID、资源归属和发生时间。相同事件幂等入账，ID 冲突返回 HTTP 409。

```json
{
  "id": "gateway-request-001",
  "provider": "<service-id>",
  "scope": "<scope-id>",
  "at": "2026-01-12T10:30:00+08:00",
  "successful": true,
  "input": 1250,
  "output": 360,
  "latency": 482
}
```

输入和输出按人民币元 / 百万 Token 分开计价。费率由事件发生时间决定，账期按 UTC+8 自然月计算。用量或费率缺失的事件进入异常队列，补录后可以生成补充账单。

## 部署

```sh
npm ci
npm run build
npm start
```

应用由 React、Vite、Node.js 和 SQLite 组成。生产部署可配置运营登录、HTTPS 反向代理和子路径挂载。组织和用户维度用于用量归属。[部署说明](deploy/README.md) · [环境变量示例](.env.example)

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=Alice-Marx/MassLinkMaaS&type=Date)](https://star-history.com/#Alice-Marx/MassLinkMaaS&Date)
