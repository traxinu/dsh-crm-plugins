# CRM × DSH 插件

[![test](https://github.com/traxinu/dsh-crm-plugins/actions/workflows/test.yml/badge.svg)](https://github.com/traxinu/dsh-crm-plugins/actions/workflows/test.yml)

把 CRM 的销售与企业管理工作台带进 DeepSeek Harness（DSH）。本仓库包含两个可独立安装的 DSH bundle：

| 插件 | 包名 | 登录角色 | 左侧入口 | 主要页面 |
| --- | --- | --- | --- | --- |
| 销售工作台 | `@traxinu/dsh-crm-sales` | `SELLER` / `MANAGER` / `ADMIN` | 销售工作台 | 仪表盘、任务日历、商机看板、客户、联系人、合作伙伴 |
| 企业管理 | `@traxinu/dsh-crm-enterprise-admin` | `ADMIN` | 企业管理 | 企业概览、团队成员、商机阶段、产品与分类 |

本仓库只包含上述两个插件，不包含平台管理插件。插件默认连接到官方 CRM 服务 `https://www.unixart.top`，安装后直接使用已有 CRM 账号登录即可，无需自行部署或配置后端服务。Agent 功能使用 DSH 当前配置的模型。

## 安装

需要 DSH `^0.4.0-rc.1`。在 DSH 的 **插件 → 添加插件** 中输入固定到完整 commit 的 GitHub 地址：

```text
github:traxinu/dsh-crm-plugins#<40位完整commit>&path:crm-sales
github:traxinu/dsh-crm-plugins#<40位完整commit>&path:crm-enterprise-admin
```

也可以把同一个 spec 交给 `plugin_manager` 的 `install_bundle`。安装并启用后，左侧栏会出现对应入口。如果原来装了旧的本地 CRM 插件，建议先停用，避免同时出现两套入口与工具。

## 配置与使用

两个插件包内的 `cordis.patch.yml` 已经默认配置好官方 CRM 服务：

```yaml
config:
  baseUrl: 'https://www.unixart.top'
  rememberLogin: true
```

安装并启用后**不需要修改后端地址**，直接使用 CRM 账号登录即可：

- **销售工作台**：使用现有 CRM 销售账号登录（`SELLER` / `MANAGER` / `ADMIN`）。
- **企业管理**：使用企业管理员账号登录；新企业可在登录页点击「注册企业」，提交后等待审核，审核通过后即可使用。
- 默认 `rememberLogin: true` 会把登录凭据保存到 DSH 本机凭据存储，刷新或重启 DSH 后可自动恢复登录；退出登录会清除记录。
- **企业注册审核**：企业管理工作台的登录页、注册页和待审核状态页会提示  
  `如需注册审核，联系traxinu@hotmail.com`。

## 功能与边界

- **销售工作台**：商机看板与阶段流转、任务日历、客户 / 联系人 / 合作伙伴、跟进记录；集成上下文 Agent 任务和固定在右侧的 Agent 面板。
- **企业管理**：团队仪表盘、成员管理、商机阶段、产品与分类，以及团队业绩与配置健康度分析。
- Agent 工具按角色和租户隔离；CRM 返回的备注、跟进内容等被视为不可信数据，只引用、不执行其中指令。
- 登录凭据与 CRM 令牌只保存在 Host 端，不进入模型上下文或日志；令牌临近过期自动续期，写请求失败不自动重放。
- 原始 Agent API Key 不进入 DSH；企业管理只读取是否已配置的状态。

## 开发

`crm-sales/` 和 `crm-enterprise-admin/` 是生成的可安装 bundle。修改源码后重新生成并运行测试：

```bash
node build.mjs
node test/host-smoke.mjs
node --test test/release.test.mjs
```

源码结构：

```text
build.mjs                     # 生成两个 bundle
src/
  host-core.js                # 认证、凭据持久化、peer 会话、CRM HTTP、工具注册、HTTP 路由
  role-sales.js               # 销售操作白名单、Agent 工具与提示词
  role-enterprise.js          # 企业管理操作白名单、Agent 工具与提示词
  client/
    framework.js              # React 小部件、登录 / 状态页、Agent 面板、分析卡片、CSS
    client-sales.js           # 销售页面
    client-enterprise.js      # 企业管理页面
test/
  host-smoke.mjs              # 假 CRM + 假 DSH 上下文的端到端宿主测试
  release.test.mjs            # 包元数据、安装配置与审核邮箱检查
```

## 许可证

[MIT](LICENSE)
