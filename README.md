# AsBot

AsBot 是嵌入企业 MES 的数字员工平台。员工在工作台里与数字员工对话、分派任务和查看结果；管理员在同一套管理页面中配置模型、机器人、流水线、知识库、插件和账号。

主要能力：

- **数字员工工作台**：对话、任务、文件和导出，按部门和账号管理使用范围。
- **多平台接入**：企业微信、钉钉、飞书、Slack、Telegram、Discord 等即时通讯平台，以及通过 HTTP 接入的业务系统。
- **模型与知识库**：对接 OpenAI 兼容接口及各类模型服务，支持知识库检索、MCP 工具和技能。
- **插件与流水线**：内置官方插件随 AsBot 一起发布，首次初始化时安装；流水线负责消息处理、Runner 调度和回复。

## 从源码部署

AsBot 只从本仓库源码构建和运行，有两种方式。详细步骤见 `docs/zh/deploy/langbot/` 下的文档。

### Docker Compose

需要 Git、Docker 和 Docker Compose。`docker/docker-compose.yaml` 使用仓库根目录的 `Dockerfile` 构建名为 `asbot` 的镜像：

```bash
git clone <仓库地址> AsBot
cd AsBot/docker
docker compose --profile all up -d --build
```

启动后打开 `http://localhost:5300`，按初始化向导创建管理员账号。向导会安装 AsBot 自带的官方插件。

### 直接运行源码

需要 Python 3.11 及以上版本、[uv](https://docs.astral.sh/uv/)、Node.js 22 和 pnpm：

```bash
git clone <仓库地址> AsBot
cd AsBot
uv sync
cd web && pnpm install && pnpm build && cd ..
uv run main.py
```

同样打开 `http://localhost:5300` 完成初始化。

### 配置

首次启动会生成 `data/config.yaml`。常用配置项和环境变量写法见 `docs/zh/deploy/settings.mdx`。上游的 Space 服务（账号登录、插件市场、模型服务、分享上传、提示词库和版本检查）默认关闭，由 `space.enabled` 控制。

## 文档

用户和插件开发文档在 `docs/` 目录（中文、英文、日文），开发和设计说明在 `dev-docs/` 目录。

## 许可证

本项目以 Apache License 2.0 发布，全文见 [LICENSE](LICENSE)。

基于 LangBot 修改，遵循 Apache License 2.0
