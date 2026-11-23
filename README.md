# Wardrobe · 个人衣橱与 AI 穿搭

记录自己的衣服、鞋和配饰，根据天气、场合及个人偏好生成最多三套搭配，并通过按钮或聊天调整。

> 当前状态：**第一版开发完成，进入日常使用与反馈修复阶段**。P6 工程回归已完成，剩余外部验收项保留待验证；收尾状态见 [DEVELOPMENT](docs/DEVELOPMENT.md)，明细见 [验收台账](docs/plans/P6-acceptance.md)，备份运行限制见 [P5](docs/P5.md)。

## 已确定的产品

- 单人使用，Docker 在电脑本地运行；安卓 Chrome、iPhone iOS 18 Safari 访问，暂不适配微信。
- 首页“今日穿搭”，点击才生成，刷新恢复已有结果。衣橱管理有独立入口。
- 两条录入入口：Excel v2（兼容 v1，图片、属性与可选初始档案同文件）；批量照片经 AI 预填后审核。两者都需用户确认才入库，新增字段及模型边界见 [导入资料](docs/IMPORT-DETAILS.md)。
- 图片和品类必填，其他属性允许未知；默认可穿。预设属性与自定义标签并存。
- 保留原始照片，转换展示格式并生成去背景图，支持切回原图。
- 搭配支持锁定、局部替换、历史、收藏和实际穿着日历，历史保存快照。
- 穿搭轮换支持正常、避开近 7 天组合和优先近 30 天少穿，仅参考实际记录，规则见 [P7.2](docs/P7-2.md)。
- 和风天气：能定位则定位，否则手动选城市；第一版仅中国大陆，HTTPS 后续配置。
- 提供手动备份恢复；一个可删除的示例单品用于初次体验。

完整需求与验收场景以 [PRODUCT](docs/PRODUCT.md) 为准。

## 文档导航

| 文件 | 维护职责 |
|---|---|
| [AGENTS.md](AGENTS.md) | 全项目 AI 工作规则、读取顺序和质量要求 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 技术栈、模块边界、数据模型和工作流 |
| [docs/PRODUCT.md](docs/PRODUCT.md) | 用户已确定的行为、范围及验收标准 |
| [docs/CONTRACTS.md](docs/CONTRACTS.md) | API、SSE、数据字段及 Excel 模板设计约定 |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | 开发阶段、完成标准、实际进度与接续入口 |
| [docs/DECISIONS.md](docs/DECISIONS.md) | 关键决策、工程默认和待验证项 |
| [docs/REVIEW.md](docs/REVIEW.md) | 文档审查结果、需求覆盖及实现前验证门槛 |
| [docs/P1.md](docs/P1.md) | 基础工程交付、队列决策、运行边界与验证证据 |
| [docs/P2.md](docs/P2.md) | 衣橱/导入实现、媒体存储、重试边界与未验证项 |
| [docs/P3.md](docs/P3.md) | 偏好、默认城市、天气配置与条件草稿边界 |
| [docs/P4.md](docs/P4.md) | 搭配会话、Agent、不可变结果及千问配置 |
| [docs/P5.md](docs/P5.md) | 历史、收藏、穿着、备份恢复与维护运行限制 |
| [frontend/README.md](frontend/README.md) | 前端职责、计划结构与运行状态 |
| [backend/README.md](backend/README.md) | 后端职责、计划结构与运行状态 |

## 目录

```text
Wardrobe/
├── AGENTS.md
├── README.md
├── ARCHITECTURE.md
├── docs/
│   ├── PRODUCT.md
│   ├── CONTRACTS.md
│   ├── DEVELOPMENT.md
│   ├── DECISIONS.md
│   ├── REVIEW.md
│   ├── P1.md
│   ├── P2.md / P3.md
│   ├── history/              # 独立开发记录
│   └── adr/                  # 独立决策明细
├── compose.yaml
├── .env.example
├── scripts/                 # 结构、文档及 HTTP 故障验证
├── frontend/
│   ├── AGENTS.md
│   ├── README.md
│   ├── package.json / package-lock.json
│   ├── src/ / e2e/
│   └── Dockerfile
└── backend/
    ├── AGENTS.md
    ├── README.md
    ├── pyproject.toml / uv.lock
    ├── app/ / migrations/ / tests/
    └── Dockerfile
```

数据库使用 `wardrobe_postgres_data`，图片及导入原件使用 `wardrobe_media_data`，备份及恢复控制使用 `wardrobe_control_data` Docker 卷。目录树中的并列项用于概览，实际为独立文件/目录。

## 技术与运行

技术栈的唯一完整清单见 [ARCHITECTURE](ARCHITECTURE.md)。前端为 React、Node 24 LTS；后端为 Python、FastAPI、LangGraph；数据库为 PostgreSQL，配套 Alembic 与 PostgreSQL Checkpointer。

在项目根目录执行（需 Docker 已启动，支持 Compose；首次构建需下载图像依赖和去背景权重）：

```sh
docker compose up -d --build --wait
docker compose ps
```

打开 [本地应用](http://localhost:8088)；API 文档在 [Swagger](http://localhost:8088/api/v1/docs)。进入“我的衣橱 → 录入衣服”使用照片或 Excel 导入；“设置 → 运行模拟任务”验证持久化与事件。启动使用显式 `PROVIDER_MODE=fake` 和 `RECOGNITION_MODE=fake`，分别模拟诊断/搭配与照片属性预填，不接入真实千问。

默认无需 `.env`。要修改端口或本地配置，首次复制 `.env.example` 为 `.env`（不要覆盖已有文件），再修改；Web 默认 `8088`，PostgreSQL 仅监听本机 `55438`。默认数据库密码只用于本机开发；若改密码，URL 中需使用可安全嵌入的值，已有数据库卷的密码不会随环境变量自动修改。

Compose 自动按数据库健康 → 单次迁移/Checkpointer 初始化 → API/worker/controller → Web 顺序启动。手动重新执行初始化：

```sh
docker compose run --rm migrate
docker compose logs --tail=100 api worker
docker compose stop
```

`stop` 保留数据，重新执行启动命令即可恢复。`docker compose down` 删除容器但保留命名卷；不要加 `-v`，那会删除数据库和图片。设置页提供完整备份下载和上传验证/确认恢复；先阅读 [P5](docs/P5.md) 的限额、维护态和版本兼容说明。

在仓库根目录运行完整回归。

```sh
make verify
```

首次准备需启动 Docker（支持 Compose v2），在 Node 24 环境执行 `cd frontend && npm ci && npx playwright install chromium --no-shell`，并在后端目录执行 `uv sync --locked`（Python 3.13）。完整回归依次运行结构与文档检查、前后端静态检查、前端构建及单测、PostgreSQL 测试、桌面及移动视口主流程。每次启动独立 Compose 项目，数据库测试和浏览器各用专用数据库，浏览器 Web 只监听随机本机端口。应用使用 Fake Provider，结束后清理本次容器与卷，pytest 日志、浏览器产物和失败时的 Compose 日志保留在 `data/acceptance/verify.*`。隔离网络默认从 `172.31.240.0/20` 中选两个未被 Docker 使用的 /28。若本机网络与该网段冲突，可设置 `WARDROBE_VERIFY_NETWORK_POOL` 指定另一个可用的 IPv4 网段。

单跑后端测试可用 `make test`。局部开发命令见 [前端 README](frontend/README.md) 和 [后端 README](backend/README.md)。

和风天气配置见 [P3](docs/P3.md)：在后端设置 QWEATHER_HOST 和 API Key 或 Bearer JWT；留空可使用手动城市/天气。真实账号联调证据见 [和风验收](docs/history/2026-10-27-qweather.md)。真实千问搭配配置见 [P4](docs/P4.md)，须提供账户地域对应地址和凭据。设置 `PROVIDER_MODE=disabled` 后诊断提交返回未配置错误，照片仍可转换并手工审核，不自动切回 Fake。`CUTOUT_ENABLED=false` 可禁用去背景，原图仍可使用。

手机通过电脑局域网 HTTP 访问时可能无法定位；设置页可直接手动填写城市。电脑 localhost 或可信 HTTPS 环境点击“使用当前位置”可尝试定位；失败仍可手动选择。搭配条件页自动保存本浏览器草稿，“核对条件”只校验条件、不生成；点击生成后，已提交条件及搭配会话可跨浏览器恢复。真实天气与云端 AI 接入后仍需网络，本地部署不代表可以离线使用这些服务。

## AI 接续开发

可选本地 Langfuse 的部署、登录凭据位置、追踪字段及费用估算口径见 [观测运行指南](docs/LANGFUSE.md)。观测数据使用独立存储，不包含在衣橱业务备份中。

先读 [AGENTS](AGENTS.md)，再读 [DEVELOPMENT](docs/DEVELOPMENT.md) 的“下一任务”。2026-10-29 用户要求先制定 [衣橱整理计划](docs/plans/wardrobe-organization.md)，随后授权 W1 单品生命周期，现已实现、验证并部署。入口为“我的衣橱 → 单品 → 生命周期”，见 [W1](docs/W1.md)。W2 四季盘点也已实现、验证并部署，入口“我的衣橱 → 四季盘点”，见 [W2](docs/W2.md)。W3 补充与处理已实现、验证并部署，入口“我的衣橱 → 补充与处理”，见 [W3](docs/W3.md)。W4 换季整理已实现、验证并部署，入口“我的衣橱 → 换季整理”，见 [W4](docs/W4.md)。2026-10-30 已重排 [P7 计划](docs/plans/P7-advanced.md)，P7.1 手动组搭配与直接记录穿着已实现、验证并部署，入口为衣橱或穿搭记录中的“手动搭配”，见 [P7.1](docs/P7-1.md)；P7.2 穿搭轮换和 P7.3 穿后反馈也已实现、验证并部署，见 [P7.2](docs/P7-2.md) / [P7.3](docs/P7-3.md)。P7.4 衣橱利用情况已实现、验证并部署，入口为“我的衣橱 → 利用情况”，见 [P7.4](docs/P7-4.md)。P7.5 日常洗衣与批量管理已实现、验证并部署，入口为“我的衣橱 → 洗衣与批量管理”，见 [P7.5](docs/P7-5.md)。P7.6 按收纳位置找衣服已实现、验证并部署，入口为“我的衣橱 → 位置”，见 [P7.6](docs/P7-6.md)。P7.7 常用搭配条件模板已实现、验证并部署，入口为“搭配条件 → 条件模板”，见 [P7.7](docs/P7-7.md)。P7.8 旅行胶囊衣橱已实现、验证并部署，入口为“穿搭记录 → 旅行胶囊衣橱”，见 [P7.8](docs/P7-8.md)。P7.9 参考图搭配已实现、验证并部署，入口为“穿搭记录 → 参考图搭配”，见 [P7.9](docs/P7-9.md)。2026-11-13 用户取消 P7.10 AI 虚拟试穿（P-29），不再实施，见 [取消决策](docs/adr/D-37-cancel-virtual-tryon.md)。P7 保留的九个阶段均已交付，后续按实际反馈维护。不自动继续旧验收计划或提前铺开后续阶段。文档中的“已确认需求”“工程默认”“待验证”和“已实现”必须区分。切勿重新引入已经取消的 CSV 导入、默认自动生成或自动偏好学习。
