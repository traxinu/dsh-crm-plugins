# CRM 企业管理（DSH 插件）

企业管理员工作台：团队仪表盘、企业成员、商机阶段、产品与分类管理，并提供团队业绩与配置健康度的只读 Agent 分析。

## 功能

- **企业概览**：商机总数、漏斗总金额、活跃阶段、团队业绩（按负责人）、Agent API Key 是否已配置（仅状态）。
- **团队成员**：按用户名 / 角色筛选；创建（ADMIN / MANAGER / SELLER）、编辑（用户名 / 密码 / 角色）、逻辑删除；不能删除当前登录账号，不能创建 PLATFORM_ADMIN。
- **商机阶段**：按 `sort_index` 排序；名称 / 赢单率 / 排序的增删改。
- **产品与分类**：产品与分类两个子视图；产品按名称 / 编码 / 分类筛选，增删改（新增时编码由服务端生成），分类增删改。

## Agent 融合（三层）

1. **上下文 Agent 任务**：概览页的「团队销售简报」「业绩差异分析」「阶段与产品配置体检」会创建 DSH 对话并自动发送只读分析任务。
2. **统一 Agent 面板**：右上角「问 Agent…」打开右侧抽屉，内嵌这个账号的长期助手会话，直接显示历史与实时回复并可在抽屉内继续追问；也提供上下文任务与常用分析。所有任务都复用同一个会话。
3. **主动建议**：一期未做后台定时扫描，提供可随时触发的业绩差异与配置体检分析。

结构化分析同样以 ```crm-analysis-enterprise``` 代码块 + 卡片渲染呈现（结论、依据与来源、缺失信息、建议下一步、可信度）。

## 权限与只读边界

- 只允许 `ADMIN` 角色。数据范围固定在登录账号所属租户；不能请求其他租户，也不能访问销售明细、任务等销售资产（服务端白名单限制）。
- Agent 工具（`crm_enterprise_*`）全部只读：团队概览、成员、阶段、分类、产品。
- 成员、阶段、产品、分类的写入都在页面表单里完成并由用户确认；删除有确认对话框。
- 原始 Agent API Key 不进入 DSH：插件只调用 `/admin/api-key/status` 展示是否已配置；需要显示/复制密钥时由用户自行打开 CRM 企业管理 Web。

## 认证

- 登录使用 `POST /api/v1/auth/dsh/crm-enterprise-admin/login`，提交 `username`、`password`、`client_id`（企业名称）。
- 令牌约 15 分钟到期，宿主在内存中按 DSH Peer 会话隔离凭据并自动续期；令牌不进入模型或日志。
- 默认 `rememberLogin: true` 会把登录凭据保存到 DSH 本机凭据存储，刷新、DSH 重启或新 Peer 可以自动恢复登录。退出登录会清除持久记录；网络/超时错误不会清除凭据。把 `rememberLogin` 设为 `false` 可关闭持久登录。
- 企业待审核时进入状态页并每 5 秒轮询 `/users/me`；审核通过后自动进入工作台。已禁用 / 已拒绝会显示对应状态页。注册审核可联系 `traxinu@hotmail.com`。

## 已知边界

- 列表最多读取 300–500 条，未做服务端分页。
- 成员筛选与角色筛选在读取后于客户端过滤（/users/ 接口没有服务端筛选参数）。
- 「采纳 / 忽略」未做业务落库；主动后台扫描留待后续。


## 安装

将本插件包固定到完整 commit 的 GitHub spec 交给 DSH 的 **插件 → 添加插件** 或 `plugin_manager` 的 `install_bundle`：

```text
github:traxinu/dsh-crm-plugins#<40位完整commit>&path:crm-enterprise-admin
```

安装并启用后，左侧栏会出现本工作台入口。若原来装了旧的本地同名插件，建议先停用，避免重复的入口与工具。

## 配置

`cordis.patch.yml` 里的 `config.baseUrl` 是 CRM 站点根地址（不带 `/api/v1`）。示例配置为占位地址，使用前请改成你自己的 HTTPS CRM 地址。

- DSH 宿主默认只允许 HTTPS（本机 loopback 例外）。远程 `http://` 需要显式设置 `allowInsecureHttp: true`，登录页会发出明文传输警告。
- 也可以用环境变量 `CRM_DSH_BASE_URL` 提供地址（`config.baseUrl` 优先）。
- 对应的 CRM 服务端需启用 DSH 插件登录，并配置 `DSH_PLUGINS_ENABLED=true` 与至少 32 字节的随机 `SECRET_KEY`；否则登录会返回 503。
- 默认 `rememberLogin: true` 会把登录凭据保存到 DSH 本机凭据存储，使刷新、DSH 重启或新 Peer 能自动恢复登录。把 `rememberLogin` 设为 `false` 可关闭并清除这条持久记录。
- 插件只包含客户端与 Host 桥接，不包含 CRM 业务后端；Agent 通过工具访问本插件宿主 API，不会把 CRM 令牌或密码暴露给模型。

