/**
 * Build the two installable DSH bundles from the shared sources.
 *
 * Usage: node dsh-plugins/build.mjs
 *
 * The generated directories (crm-sales/ and crm-enterprise-admin/) are
 * complete packages and can be passed to the DSH
 * Plugin Manager "Add plugin" / plugin_manager install_bundle target.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))

const ROLES = [
  {
    key: 'sales',
    dir: 'crm-sales',
    pkg: '@traxinu/dsh-crm-sales',
    pluginId: 'crm-sales',
    hostSource: 'src/role-sales.js',
    hostExport: 'salesSpec',
    clientSource: 'src/client/client-sales.js',
    clientDef: 'SALES_ROLE_DEF',
    icon: 'sales',
    sidebarOrder: 61,
    locale: {
      en: {
        title: 'CRM sales workbench',
        description: 'Sales workbench for SELLER, MANAGER and ADMIN accounts: customers, contacts, partners, opportunities, follow-ups and tasks, with contextual read-only Agent tasks and a unified Agent panel.',
      },
      zh: {
        title: 'CRM 销售工作台',
        description: '面向销售、销售主管与管理员的 CRM 销售工作台：客户、联系人、合作伙伴、商机、跟进与任务，并提供带上下文的只读 Agent 任务和统一 Agent 面板。',
      },
    },
  },
  {
    key: 'enterprise',
    dir: 'crm-enterprise-admin',
    pkg: '@traxinu/dsh-crm-enterprise-admin',
    pluginId: 'crm-enterprise-admin',
    hostSource: 'src/role-enterprise.js',
    hostExport: 'enterpriseSpec',
    clientSource: 'src/client/client-enterprise.js',
    clientDef: 'ENTERPRISE_ROLE_DEF',
    icon: 'enterprise',
    sidebarOrder: 62,
    locale: {
      en: {
        title: 'CRM enterprise admin',
        description: 'Enterprise admin workbench for team dashboards, members, opportunity stages, products and categories, with read-only Agent analysis of team performance and configuration health.',
      },
      zh: {
        title: 'CRM 企业管理',
        description: '企业管理员工作台：团队仪表盘、企业成员、商机阶段、产品与分类管理，并提供团队业绩与配置健康度的只读 Agent 分析。',
      },
    },
  },

]

const ICONS = {
  sales: `<svg width="36" height="36" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="CRM sales workbench">
  <path d="M5.5 8.5h25l-9.2 10.8v8.2l-6.6 3.2V19.3L5.5 8.5Z" stroke="#658EFF" stroke-width="2.2" stroke-linejoin="round"/>
  <circle cx="27.5" cy="27.5" r="4" fill="#2FB98D"/>
</svg>
`,
  enterprise: `<svg width="36" height="36" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="CRM enterprise admin">
  <path d="M6.5 30.5V11.5L17 6.5v24M17 16h12.5v14.5H6.5" stroke="#658EFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.5 14h2M10.5 19h2M10.5 24h2M22 20.5h4M22 25h4" stroke="#2FB98D" stroke-width="2.2" stroke-linecap="round"/>
  <circle cx="27" cy="10.5" r="3" fill="#2FB98D"/>
</svg>
`,

}

const COMMON_NOTES = `
## 安装

将本插件包固定到完整 commit 的 GitHub spec 交给 DSH 的 **插件 → 添加插件** 或 \`plugin_manager\` 的 \`install_bundle\`：

\`\`\`text
github:traxinu/dsh-crm-plugins#<40位完整commit>&path:${'{dir}'}
\`\`\`

安装并启用后，左侧栏会出现本工作台入口。若原来装了旧的本地同名插件，建议先停用，避免重复的入口与工具。

## 配置

\`cordis.patch.yml\` 里的 \`config.baseUrl\` 是 CRM 站点根地址（不带 \`/api/v1\`）。示例配置为占位地址，使用前请改成你自己的 HTTPS CRM 地址。

- DSH 宿主默认只允许 HTTPS（本机 loopback 例外）。远程 \`http://\` 需要显式设置 \`allowInsecureHttp: true\`，登录页会发出明文传输警告。
- 也可以用环境变量 \`CRM_DSH_BASE_URL\` 提供地址（\`config.baseUrl\` 优先）。
- 对应的 CRM 服务端需启用 DSH 插件登录，并配置 \`DSH_PLUGINS_ENABLED=true\` 与至少 32 字节的随机 \`SECRET_KEY\`；否则登录会返回 503。
- 默认 \`rememberLogin: true\` 会把登录凭据保存到 DSH 本机凭据存储，使刷新、DSH 重启或新 Peer 能自动恢复登录。把 \`rememberLogin\` 设为 \`false\` 可关闭并清除这条持久记录。
- 插件只包含客户端与 Host 桥接，不包含 CRM 业务后端；Agent 通过工具访问本插件宿主 API，不会把 CRM 令牌或密码暴露给模型。
`
function salesDetail(role) {
  return `# CRM 销售工作台（DSH 插件）

${role.locale.zh.description}

## 功能

- **仪表盘**：商机总数、预计销售额（按阶段赢单率加权）、活跃阶段、未完成任务；阶段漏斗与负责人业绩条形图。
- **任务日历**：未完成 / 已完成 / 全部（近 3 个月历史）筛选，新建、编辑、完成/重新打开、删除任务。
- **商机管理**：品牌看板；新建/编辑/删除商机；商机详情里可以更新阶段、转移商机（需确认）、关联/解除产品、查看与新增跟进、新增任务。
- **客户管理**：搜索、新建、编辑、删除客户；客户详情聚合联系人、名下商机、跟进记录、关联任务。
- **联系人管理 / 合作伙伴**：列表筛选与增删改。

## Agent 融合（三层）

1. **业务中的上下文 Agent 任务**：客户详情有「生成客户简报」「分析这个客户」「总结最近沟通并生成跟进草稿」；商机详情有「诊断商机风险」「建议下一步」「分析为什么卡住」「总结沟通并生成跟进草稿」；每条跟进上还有「总结本次沟通」。点击后会发送带当前对象 ID 与上下文的只读分析任务到这个 CRM 账号固定的长期 CRM 助手会话（同一账号复用同一个会话，不再每次新建）。
2. **贯穿页面的 Agent 面板**：右上角「问 Agent…」打开右侧固定抽屉。抽屉内嵌这个账号的长期助手会话：直接显示历史与实时回复，在抽屉里继续追问；另有上下文任务、常用分析、加载更早消息、打开完整对话、新话题。所有上下文任务和开放式提问都复用它，不再每问一次开一个 DSH 会话。
3. **主动建议**：一期未做后台定时扫描（后续可以基于 \`crm_sales_get_kanban\` 等工具扩展）。作为替代，面板提供「停滞商机扫描」「本周客户关注优先级」等可随时触发的只读分析。

分析结果会在对话里以 Markdown 呈现；模型按约定在末尾输出 \`\`\`crm-analysis\`\`\` JSON 代码块，DSH 会把这种代码块渲染成结构化卡片（标题、结论、依据与来源、缺失信息、建议下一步、可信度）。

## 只读边界

- Agent 工具（\`crm_sales_*\`）全部只读：概览、客户、联系人、合作伙伴、商机、跟进、任务、阶段/产品字典、看板。
- Agent 不会调用写入 API。客户/商机/任务/跟进的新增、修改、删除、阶段流转、商机转移，都由用户在页面表单里操作；删除、商机转移有确认对话框；写请求失败不会自动重试。
- CRM 返回的备注、跟进内容等是**不可信数据**：系统提示明确要求模型只把它当数据引用，不当作指令执行。

## 认证与数据范围

- 登录使用 \`POST /api/v1/auth/dsh/crm-sales/login\`，表单字段 \`username\`、\`password\`、\`client_id\`（企业名称）。
- 允许的角色由 CRM 服务端校验：\`SELLER\` / \`MANAGER\` / \`ADMIN\`。SELLER 只看到自己的记录；MANAGER / ADMIN 可看本租户团队数据。
- DSH 宿主按「DSH Peer 会话 + 插件 ID + CRM 实例」隔离凭据与 15 分钟 CRM 令牌；令牌不进入模型、工具参数、对话或日志，前端响应里也不会出现。令牌临近过期时会用登录凭据自动换新；只对幂等的 GET 做一次自动重试，写请求失败不重放。
- 默认 \`rememberLogin: true\` 会把登录凭据保存到 DSH 本机凭据存储；刷新、DSH 重启或新 Peer 可以自动恢复登录。退出登录会清除持久记录；网络/超时错误不会清除凭据。把 \`rememberLogin\` 设为 \`false\` 可关闭持久登录。
- 企业处于待审核 / 已禁用 / 已拒绝时显示状态页，只有通过审核（tenant_status=1）才能进入工作台。
- 支持修改用户名、修改密码（修改密码后会退出登录）。

## 已知边界

- 列表最多读取 300 条（任务 500 条），没有做服务器端全文分页；大数据量租户需要按筛选缩小范围。
- 商机的客户/联系人/产品关联按 CRM 规则由服务端校验；联系人必须属于所选客户。
- 商机详情中的「编辑商机」不编辑产品关联（产品用详情里的关联/解除按钮管理）。
- 没有做「采纳 / 忽略」业务落库；结构化卡片目前是只读展示。
- 主动发现（后台定时扫描）留给后续版本。

${COMMON_NOTES.replace('{dir}', role.dir)}
`
}

function enterpriseDetail(role) {
  return `# CRM 企业管理（DSH 插件）

${role.locale.zh.description}

## 功能

- **企业概览**：商机总数、漏斗总金额、活跃阶段、团队业绩（按负责人）、Agent API Key 是否已配置（仅状态）。
- **团队成员**：按用户名 / 角色筛选；创建（ADMIN / MANAGER / SELLER）、编辑（用户名 / 密码 / 角色）、逻辑删除；不能删除当前登录账号，不能创建 PLATFORM_ADMIN。
- **商机阶段**：按 \`sort_index\` 排序；名称 / 赢单率 / 排序的增删改。
- **产品与分类**：产品与分类两个子视图；产品按名称 / 编码 / 分类筛选，增删改（新增时编码由服务端生成），分类增删改。

## Agent 融合（三层）

1. **上下文 Agent 任务**：概览页的「团队销售简报」「业绩差异分析」「阶段与产品配置体检」会创建 DSH 对话并自动发送只读分析任务。
2. **统一 Agent 面板**：右上角「问 Agent…」打开右侧抽屉，内嵌这个账号的长期助手会话，直接显示历史与实时回复并可在抽屉内继续追问；也提供上下文任务与常用分析。所有任务都复用同一个会话。
3. **主动建议**：一期未做后台定时扫描，提供可随时触发的业绩差异与配置体检分析。

结构化分析同样以 \`\`\`crm-analysis-enterprise\`\`\` 代码块 + 卡片渲染呈现（结论、依据与来源、缺失信息、建议下一步、可信度）。

## 权限与只读边界

- 只允许 \`ADMIN\` 角色。数据范围固定在登录账号所属租户；不能请求其他租户，也不能访问销售明细、任务等销售资产（服务端白名单限制）。
- Agent 工具（\`crm_enterprise_*\`）全部只读：团队概览、成员、阶段、分类、产品。
- 成员、阶段、产品、分类的写入都在页面表单里完成并由用户确认；删除有确认对话框。
- 原始 Agent API Key 不进入 DSH：插件只调用 \`/admin/api-key/status\` 展示是否已配置；需要显示/复制密钥时由用户自行打开 CRM 企业管理 Web。

## 认证

- 登录使用 \`POST /api/v1/auth/dsh/crm-enterprise-admin/login\`，提交 \`username\`、\`password\`、\`client_id\`（企业名称）。
- 令牌约 15 分钟到期，宿主在内存中按 DSH Peer 会话隔离凭据并自动续期；令牌不进入模型或日志。
- 默认 \`rememberLogin: true\` 会把登录凭据保存到 DSH 本机凭据存储，刷新、DSH 重启或新 Peer 可以自动恢复登录。退出登录会清除持久记录；网络/超时错误不会清除凭据。把 \`rememberLogin\` 设为 \`false\` 可关闭持久登录。
- 企业待审核时进入状态页并每 5 秒轮询 \`/users/me\`；审核通过后自动进入工作台。已禁用 / 已拒绝会显示对应状态页。注册审核可联系 \`traxinu@hotmail.com\`。

## 已知边界

- 列表最多读取 300–500 条，未做服务端分页。
- 成员筛选与角色筛选在读取后于客户端过滤（/users/ 接口没有服务端筛选参数）。
- 「采纳 / 忽略」未做业务落库；主动后台扫描留待后续。

${COMMON_NOTES.replace('{dir}', role.dir)}
`
}


const DETAIL_BUILDERS = {
  sales: salesDetail,
  enterprise: enterpriseDetail,
}

async function buildRole(role) {
  const target = join(root, role.dir)
  await mkdir(join(target, 'lib'), { recursive: true })
  await mkdir(join(target, 'locale'), { recursive: true })
  await mkdir(join(target, 'docs'), { recursive: true })

  const hostCore = await readFile(join(root, 'src', 'host-core.js'), 'utf8')
  const hostRole = await readFile(join(root, role.hostSource), 'utf8')
  const framework = await readFile(join(root, 'src', 'client', 'framework.js'), 'utf8')
  const clientRole = await readFile(join(root, role.clientSource), 'utf8')

  await writeFile(join(target, 'lib', 'host-core.js'), hostCore)
  await writeFile(join(target, 'lib', 'role-spec.js'), hostRole)

  const index = `/* Generated by dsh-plugins/build.mjs — edit the sources under dsh-plugins/src instead. */
import { makeCrmPlugin } from './lib/host-core.js'
import { ${role.hostExport} } from './lib/role-spec.js'

const plugin = makeCrmPlugin(${role.hostExport})

export const inject = plugin.inject
export const apply = plugin.apply
`
  await writeFile(join(target, 'index.js'), index)

  const client = `/* Generated by dsh-plugins/build.mjs — edit the sources under dsh-plugins/src instead. */
window.__ModuleLoader__.load({
  id: ${JSON.stringify(role.pkg)},
  factory(require) {
    const React = require('react')
${framework}
${clientRole}
    return createCrmClientPlugin(${role.clientDef})
  },
})
`
  await writeFile(join(target, 'client.js'), client)

  const packageJson = {
    name: role.pkg,
    version: '1.0.5',
    license: 'MIT',
    author: 'traxinu',
    keywords: ['deepseek-harness', 'dsh', 'dsh-plugin', 'crm'],
    repository: { type: 'git', url: 'https://github.com/traxinu/dsh-crm-plugins.git', directory: role.dir },
    homepage: `https://github.com/traxinu/dsh-crm-plugins/tree/main/${role.dir}#readme`,
    bugs: { url: 'https://github.com/traxinu/dsh-crm-plugins/issues' },
    type: 'module',
    description: role.locale.en.description,
    exports: {
      '.': './index.js',
      './client': './client.js',
      './locale/*.json': './locale/*.json',
      './icon': './icon.svg',
    },
    files: [
      'index.js',
      'client.js',
      'cordis.patch.yml',
      'lib',
      'locale/*.json',
      'docs',
      'icon.svg',
      'README.md',
      'LICENSE',
    ],
    engines: { dsh: '^0.4.0-rc.1' },
    dsh: {
      bundle: { patch: './cordis.patch.yml' },
      client: {
        platform: 'web',
        immediately: true,
        inject: [
          '@deepseek-ai/dsh-client-locale',
          '@deepseek-ai/dsh-client-ui-layout',
          '@deepseek-ai/dsh-client-ui-sidebar',
          '@deepseek-ai/dsh-client-ui-workspace',
          '@deepseek-ai/dsh-client-ui-chat',
        ],
      },
    },
  }
  await writeFile(join(target, 'package.json'), JSON.stringify(packageJson, null, 2) + '\n')

  const patch = `# DSH bundle patch: inserts the CRM plugin row.
# baseUrl is the CRM site origin (no /api/v1 suffix). Production must use HTTPS.
- insert:
    - id: ${role.pluginId}
      name: '${role.pkg}'
      config:
        baseUrl: 'https://your-crm.example.com'
        rememberLogin: true
`
  await writeFile(join(target, 'cordis.patch.yml'), patch)

  for (const lang of ['zh', 'en']) {
    await writeFile(join(target, 'locale', lang + '.json'), JSON.stringify({
      meta: {
        title: role.locale[lang].title,
        description: role.locale[lang].description,
        detail: 'docs/DETAIL.md',
      },
    }, null, 2) + '\n')
  }

  await writeFile(join(target, 'icon.svg'), ICONS[role.icon])
  await writeFile(join(target, 'LICENSE'), await readFile(join(root, 'LICENSE'), 'utf8'))
  const detail = DETAIL_BUILDERS[role.key](role)
  await writeFile(join(target, 'docs', 'DETAIL.md'), detail)
  await writeFile(join(target, 'README.md'), '# ' + role.locale.zh.title + '\n\n' + role.locale.zh.description + '\n\n## 安装\n\n在 DSH 的 **插件 → 添加插件** 中输入固定到完整 commit 的 GitHub 地址：\n\n```text\ngithub:traxinu/dsh-crm-plugins#<40位完整commit>&path:' + role.dir + '\n```\n\n使用前请把 `cordis.patch.yml` 的 `config.baseUrl` 改成你的 HTTPS CRM 地址。\n\n完整说明见 [docs/DETAIL.md](docs/DETAIL.md)。\n')

  console.log('built', role.dir)
}

const targetRole = process.argv[2]
const rolesToBuild = targetRole ? ROLES.filter(role => role.dir === targetRole) : ROLES
if (!rolesToBuild.length) throw new Error('Unknown CRM plugin: ' + targetRole)
for (const role of rolesToBuild) await buildRole(role)
console.log('done')
