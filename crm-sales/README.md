# CRM 销售工作台

面向销售、销售主管与管理员的 CRM 销售工作台：客户、联系人、合作伙伴、商机、跟进与任务，并提供带上下文的只读 Agent 任务和统一 Agent 面板。

## 安装

在 DSH 的 **插件 → 添加插件** 中输入固定到完整 commit 的 GitHub 地址：

```text
github:traxinu/dsh-crm-plugins#<40位完整commit>&path:crm-sales
```

使用前请把 `cordis.patch.yml` 的 `config.baseUrl` 改成你的 HTTPS CRM 地址。

完整说明见 [docs/DETAIL.md](docs/DETAIL.md)。
