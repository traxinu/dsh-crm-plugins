# CRM 企业管理

企业管理员工作台：团队仪表盘、企业成员、商机阶段、产品与分类管理，并提供团队业绩与配置健康度的只读 Agent 分析。

## 安装

在 DSH 的 **插件 → 添加插件** 中输入固定到完整 commit 的 GitHub 地址：

```text
github:traxinu/dsh-crm-plugins#<40位完整commit>&path:crm-enterprise-admin
```

使用前请把 `cordis.patch.yml` 的 `config.baseUrl` 改成你的 HTTPS CRM 地址。

完整说明见 [docs/DETAIL.md](docs/DETAIL.md)。
