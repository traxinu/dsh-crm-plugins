/* Role page for crm-enterprise-admin. */

const ENTERPRISE_ROLE_LABELS = { ADMIN: '管理员', MANAGER: '主管', SELLER: '销售员' }

function enterpriseRoleLabel(role) {
  return ENTERPRISE_ROLE_LABELS[role] || role || '—'
}

function EnterpriseStarterCard({ openTask, busy }) {
  const tasks = [
    { label: '团队销售简报', prompt: '请读取企业管理概览（stats/funnel、stats/performance、成员列表、阶段配置），生成团队销售简报：漏斗各阶段数量与金额、业绩分布、值得关注的成员或阶段，以及下一步管理动作建议。' },
    { label: '业绩差异分析', prompt: '请读取企业销售业绩（stats/performance）与团队漏斗（stats/funnel），分析成员之间、阶段之间的业绩差异与可能原因，并给出可执行的团队管理建议。若数据不足以判断原因，请在缺失信息中明确说明。' },
    { label: '阶段与产品配置体检', prompt: '请读取企业商机阶段、产品分类和产品列表，做一次配置体检：阶段赢单率是否异常（缺失、0 或 100）、阶段排序是否合理、产品是否有停用或无效分类、分类是否空缺。只做诊断，不要擅自修改；如需修改先向我确认。' },
  ]
  return h(Card, { title: 'Agent 任务', subtitle: '企业经营管理场景的分析与操作。' },
    h('div', { className: 'crmx-chip-row' }, tasks.map(task => h(Btn, {
      key: task.label, small: true, disabled: busy,
      onClick: () => openTask({ prompt: task.prompt, label: task.label }),
    }, task.label))))
}

function EnterpriseFunnelBars({ data }) {
  if (!data || data.length === 0) return h(Empty, { title: '还没有商机漏斗数据', hint: '创建商机后，阶段统计会出现在这里。' })
  const max = Math.max(...data.map(item => toNum(item.total_amount)), 1)
  return h('div', { className: 'crmx-chart-row' }, data.map(item => h('div', { key: String(item.stage_id), className: 'crmx-chart-line' },
    h('span', { className: 'crmx-chart-name', title: item.stage_name }, item.stage_name),
    h('div', { className: 'crmx-chart-track' }, h('div', { className: 'crmx-chart-bar', style: { width: Math.max(2, Math.round(toNum(item.total_amount) / max * 100)) + '%' } })),
    h('span', { className: 'crmx-chart-value' }, item.count + ' 个 · ' + fmtMoney(item.total_amount)))))
}

function EnterprisePerformanceBars({ data }) {
  if (!data || data.length === 0) return h(Empty, { title: '还没有业绩数据' })
  const sorted = data.slice().sort((left, right) => toNum(right.total_amount) - toNum(left.total_amount))
  const max = Math.max(...sorted.map(item => toNum(item.total_amount)), 1)
  return h('div', { className: 'crmx-chart-row' }, sorted.map((item, index) => h('div', { key: String(item.owner_id || index), className: 'crmx-chart-line' },
    h('span', { className: 'crmx-chart-name', title: item.owner_name }, item.owner_name || ('销售 #' + item.owner_id)),
    h('div', { className: 'crmx-chart-track' }, h('div', { className: 'crmx-chart-bar', style: { width: Math.max(2, Math.round(toNum(item.total_amount) / max * 100)) + '%' } })),
    h('span', { className: 'crmx-chart-value' }, item.count + ' 个 · ' + fmtMoney(item.total_amount)))))
}

function EnterpriseDashboard({ api, openTask, busy, state }) {
  const overview = useAsync(() => api.op('overview'), [])
  if (overview.error) return h(ErrorBlock, { message: overview.error, onRetry: overview.reload })
  if (!overview.data) return h(Loading, { text: '读取企业概览…' })
  const data = overview.data
  const funnel = data.funnel || []
  const performance = data.performance || []
  const totalCount = funnel.reduce((sum, item) => sum + toNum(item.count), 0)
  const totalAmount = funnel.reduce((sum, item) => sum + toNum(item.total_amount), 0)
  const me = data.me || state.user || {}
  return h(React.Fragment, null,
    h('div', { className: 'crmx-stat-grid' },
      h(Stat, { label: '商机总数', value: fmtNumber(totalCount), hint: '按阶段统计求和' }),
      h(Stat, { label: '漏斗总金额', value: fmtMoney(totalAmount), hint: '阶段 total_amount 之和' }),
      h(Stat, { label: '活跃阶段', value: fmtNumber(funnel.length), hint: '仅含已有商机的阶段' }),
      h(Stat, { label: '团队成员业绩条数', value: fmtNumber(performance.length) }),
      h(Stat, { label: 'Agent API Key', value: data.api_key_configured ? '已配置' : '未配置', hint: '只显示状态，不显示密钥' })),
    h(EnterpriseStarterCard, { openTask, busy }),
    h('div', { className: 'crmx-two-col' },
      h(Card, { title: '全局销售漏斗', subtitle: '只列出包含商机的阶段' }, h(EnterpriseFunnelBars, { data: funnel })),
      h(Card, { title: '销售业绩', subtitle: '按本租户负责人汇总' }, h(EnterprisePerformanceBars, { data: performance }))),
    h(Card, { title: 'Agent API 密钥' },
      h('p', { style: { margin: 0 } }, data.api_key_configured ? '当前租户已配置 Agent API Key。' : '当前租户尚未配置 Agent API Key。')))
}

function EnterpriseUsers({ api, notify, state }) {
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [editing, setEditing] = useState(null)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)
  const list = useAsync(() => api.op('users', { limit: 300 }), [])

  const all = Array.isArray(list.data) ? list.data : []
  const needle = search.trim().toLowerCase()
  const rows = all.filter(user => (roleFilter === '' || user.role === roleFilter)
    && (needle === '' || String(user.username || '').toLowerCase().includes(needle)))

  const roleBadge = role => h(Badge, { tone: role === 'ADMIN' ? 'brand' : role === 'MANAGER' ? 'success' : undefined }, enterpriseRoleLabel(role))

  function fields(creatingMode) {
    return [
      { key: 'username', label: '用户名', required: true, hint: '1–50 个字符', full: true, placeholder: '例如：zhangsan' },
      { key: 'password', label: creatingMode ? '初始密码' : '新密码', type: 'password', required: creatingMode, omitIfEmpty: !creatingMode, hint: creatingMode ? '6–72 个字符' : '留空表示不修改密码', placeholder: creatingMode ? '6–72 个字符' : '留空则不修改' },
      { key: 'role', label: '角色', type: 'select', required: true, options: [
        { value: 'ADMIN', label: '管理员（ADMIN）' },
        { value: 'MANAGER', label: '主管（MANAGER）' },
        { value: 'SELLER', label: '销售员（SELLER）' },
      ], hint: '不能分配 PLATFORM_ADMIN' },
    ]
  }

  async function save(values) {
    if (creating) {
      await api.op('user_create', values)
      notify('success', '成员已创建。')
      setCreating(false)
    } else {
      const payload = Object.assign({ id: editing.id }, values)
      await api.op('user_update', payload)
      notify('success', '成员已更新。')
      setEditing(null)
    }
    list.reload()
  }

  async function remove() {
    if (!deleting) return
    setBusy(true)
    try {
      await api.op('user_delete', { id: deleting.id })
      notify('success', '成员已删除（逻辑删除）。')
      setDeleting(null)
      list.reload()
    } catch (error) { notify('error', errText(error)) } finally { setBusy(false) }
  }

  const columns = [
    { key: 'id', label: 'ID', width: '60px' },
    { key: 'username', label: '用户名' },
    { key: 'role', label: '角色', render: row => roleBadge(row.role) },
    { key: 'tenant_id', label: '租户 ID' },
    { key: 'actions', label: '操作', width: '150px', render: row => h('div', { className: 'crmx-btnrow' },
      h(Btn, { small: true, onClick: event => { event.stopPropagation(); setEditing(row) } }, '编辑'),
      h(Btn, { small: true, kind: 'danger', disabled: state.user && state.user.id === row.id, title: state.user && state.user.id === row.id ? '不能删除当前登录账号' : '逻辑删除', onClick: event => { event.stopPropagation(); setDeleting(row) } }, '删除')) },
  ]

  return h(React.Fragment, null,
    h(Card, {
      title: '团队成员管理',
      subtitle: '创建 ADMIN / MANAGER / SELLER 角色。不能创建 PLATFORM_ADMIN，也不能删除当前登录账号。',
      actions: h('div', { className: 'crmx-btnrow' },
        h(Btn, { small: true, onClick: list.reload }, list.loading ? '刷新中…' : '刷新'),
        h(Btn, { kind: 'primary', small: true, onClick: () => { setCreating(true); setEditing(null) } }, '新建成员')),
    }),
    h('div', { className: 'crmx-toolbar' },
      h(Field, { label: '搜索用户名' }, h(Input, { value: search, onChange: setSearch, placeholder: '按用户名筛选' })),
      h(Field, { label: '角色筛选' }, h(Select, {
        value: roleFilter, onChange: setRoleFilter,
        options: [{ value: '', label: '全部角色' }, { value: 'ADMIN', label: '管理员' }, { value: 'MANAGER', label: '主管' }, { value: 'SELLER', label: '销售员' }],
      }))),
    list.error ? h(ErrorBlock, { message: list.error, onRetry: list.reload }) : h(Card, null,
      h(Table, { columns, rows, rowKey: 'id', loading: list.loading, emptyTitle: list.loading ? '加载中…' : '没有符合条件的成员' }),
      null),
    creating ? h(EntityFormModal, {
      title: '新建成员', fields: fields(true), initial: { role: 'SELLER' }, submitLabel: '创建成员',
      onSubmit: save, onClose: () => setCreating(false),
    }) : null,
    editing ? h(EntityFormModal, {
      title: '编辑成员', subtitle: '成员 #' + editing.id,
      fields: fields(false), initial: editing, submitLabel: '保存修改',
      onSubmit: save, onClose: () => setEditing(null),
    }) : null,
    deleting ? h(ConfirmDialog, {
      title: '删除成员', message: '确认删除成员「' + deleting.username + '」（#' + deleting.id + '）？这是逻辑删除，删除后该成员不能登录。',
      confirmLabel: '删除', danger: true, busy, onConfirm: remove, onClose: () => setDeleting(null),
    }) : null)
}

function EnterpriseStages({ api, notify }) {
  const [editing, setEditing] = useState(null)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)
  const list = useAsync(() => api.op('stages'), [])
  const rows = (Array.isArray(list.data) ? list.data : []).slice().sort((left, right) => toNum(left.sort_index) - toNum(right.sort_index))

  const fields = [
    { key: 'name', label: '阶段名称', required: true, full: true, placeholder: '例如：需求确认' },
    { key: 'win_rate', label: '赢单率（%）', type: 'number', min: 0, max: 100, step: 1, hint: '0–100 的百分数' },
    { key: 'sort_index', label: '排序', type: 'number', step: 1, hint: '升序显示' },
  ]

  async function save(values) {
    if (creating) { await api.op('stage_create', values); notify('success', '阶段已创建。'); setCreating(false) }
    else { await api.op('stage_update', Object.assign({ id: editing.id }, values)); notify('success', '阶段已更新。'); setEditing(null) }
    list.reload()
  }
  async function remove() {
    setBusy(true)
    try { await api.op('stage_delete', { id: deleting.id }); notify('success', '阶段已删除。'); setDeleting(null); list.reload() }
    catch (error) { notify('error', errText(error)) } finally { setBusy(false) }
  }

  const columns = [
    { key: 'id', label: 'ID', width: '60px' },
    { key: 'name', label: '阶段名称' },
    { key: 'win_rate', label: '赢单率 (%)', align: 'right', render: row => fmtPercent(row.win_rate) },
    { key: 'sort_index', label: '排序', align: 'right' },
    { key: 'actions', label: '操作', width: '150px', render: row => h('div', { className: 'crmx-btnrow' },
      h(Btn, { small: true, onClick: () => setEditing(row) }, '编辑'),
      h(Btn, { small: true, kind: 'danger', onClick: () => setDeleting(row) }, '删除')) },
  ]

  return h(React.Fragment, null,
    h(Card, {
      title: '商机阶段', subtitle: '阶段顺序按 sort_index 升序。赢单率用于预估销售金额（total_amount × win_rate / 100）。被未删除商机引用的阶段不能删除。',
      actions: h('div', { className: 'crmx-btnrow' },
        h(Btn, { small: true, onClick: list.reload }, list.loading ? '刷新中…' : '刷新'),
        h(Btn, { kind: 'primary', small: true, onClick: () => { setCreating(true); setEditing(null) } }, '新建阶段')),
    }),
    list.error ? h(ErrorBlock, { message: list.error, onRetry: list.reload }) : h(Card, null,
      h(Table, { columns, rows, rowKey: 'id', loading: list.loading, emptyTitle: list.loading ? '加载中…' : '还没有阶段' })),
    creating ? h(EntityFormModal, {
      title: '新建阶段', fields, initial: {}, submitLabel: '创建阶段',
      onSubmit: save, onClose: () => setCreating(false),
    }) : null,
    editing ? h(EntityFormModal, {
      title: '编辑阶段', subtitle: '阶段 #' + editing.id, fields, initial: editing, submitLabel: '保存修改',
      onSubmit: save, onClose: () => setEditing(null),
    }) : null,
    deleting ? h(ConfirmDialog, {
      title: '删除阶段', message: '确认删除阶段「' + deleting.name + '」？若仍有未删除商机引用它，CRM 会拒绝删除并在此显示错误。',
      confirmLabel: '删除', danger: true, busy, onConfirm: remove, onClose: () => setDeleting(null),
    }) : null)
}

function EnterpriseProducts({ api, notify }) {
  const [subTab, setSubTab] = useState('products')
  const categoriesState = useAsync(() => api.op('categories'), [])
  const [nameLike, setNameLike] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [productQuery, setProductQuery] = useState({ name_like: '', category_id: '' })
  const productsState = useAsync(() => api.op('products', {
    name_like: productQuery.name_like || undefined,
    category_id: productQuery.category_id === '' ? undefined : Number(productQuery.category_id),
    limit: 300,
  }), [productQuery.name_like, productQuery.category_id])

  const categories = Array.isArray(categoriesState.data) ? categoriesState.data : []
  const categoryName = id => { const found = categories.find(item => item.id === id); return found ? found.name : (id === null || id === undefined ? '—' : '#' + id) }
  const categoryOptions = categories.map(item => ({ value: item.id, label: item.name }))

  const [editingProduct, setEditingProduct] = useState(null)
  const [creatingProduct, setCreatingProduct] = useState(false)
  const [deletingProduct, setDeletingProduct] = useState(null)
  const [editingCategory, setEditingCategory] = useState(null)
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [deletingCategory, setDeletingCategory] = useState(null)
  const [busy, setBusy] = useState(false)

  function productFields(creatingMode) {
    return [
      { key: 'name', label: '产品名称', required: true, full: true },
      { key: 'category_id', label: '分类', type: 'select', required: true, options: categoryOptions, placeholder: '选择分类' },
      { key: 'price', label: '价格（¥）', type: 'number', min: 0, step: 0.01 },
      { key: 'status', label: '状态', type: 'select', options: [{ value: '1', label: '启用（可被商机关联）' }, { value: '0', label: '停用（不可新关联）' }] },
      { key: 'code', label: '产品编码', readOnly: creatingMode, placeholder: creatingMode ? '保存后系统自动生成' : '可修改', hint: '新增时由服务端生成' },
      { key: 'description', label: '描述', type: 'textarea', full: true, rows: 3 },
    ]
  }

  async function saveProduct(values) {
    if (creatingProduct) { await api.op('product_create', values); notify('success', '产品已创建。'); setCreatingProduct(false) }
    else { await api.op('product_update', Object.assign({ id: editingProduct.id }, values)); notify('success', '产品已更新。'); setEditingProduct(null) }
    productsState.reload()
  }
  async function removeProduct() {
    setBusy(true)
    try { await api.op('product_delete', { id: deletingProduct.id }); notify('success', '产品已删除。'); setDeletingProduct(null); productsState.reload() }
    catch (error) { notify('error', errText(error)) } finally { setBusy(false) }
  }
  async function saveCategory(values) {
    if (creatingCategory) { await api.op('category_create', values); notify('success', '分类已创建。'); setCreatingCategory(false) }
    else { await api.op('category_update', Object.assign({ id: editingCategory.id }, values)); notify('success', '分类已更新。'); setEditingCategory(null) }
    categoriesState.reload()
  }
  async function removeCategory() {
    setBusy(true)
    try { await api.op('category_delete', { id: deletingCategory.id }); notify('success', '分类已删除。'); setDeletingCategory(null); categoriesState.reload(); productsState.reload() }
    catch (error) { notify('error', errText(error)) } finally { setBusy(false) }
  }

  const productRows = Array.isArray(productsState.data) ? productsState.data : []
  const productColumns = [
    { key: 'code', label: '代码', width: '110px' },
    { key: 'name', label: '产品名称' },
    { key: 'category_id', label: '分类', render: row => categoryName(row.category_id) },
    { key: 'price', label: '价格 (¥)', align: 'right', render: row => fmtMoney(row.price) },
    { key: 'status', label: '状态', render: row => row.status === 1 ? h(Badge, { tone: 'success' }, '启用') : h(Badge, null, '停用') },
    { key: 'description', label: '描述', render: row => row.description ? short(row.description, 60) : '—' },
    { key: 'actions', label: '操作', width: '150px', render: row => h('div', { className: 'crmx-btnrow' },
      h(Btn, { small: true, onClick: () => setEditingProduct(row) }, '编辑'),
      h(Btn, { small: true, kind: 'danger', onClick: () => setDeletingProduct(row) }, '删除')) },
  ]

  const categoryColumns = [
    { key: 'id', label: 'ID', width: '60px' },
    { key: 'name', label: '分类名称' },
    { key: 'description', label: '描述', render: row => row.description ? short(row.description, 80) : '—' },
    { key: 'actions', label: '操作', width: '150px', render: row => h('div', { className: 'crmx-btnrow' },
      h(Btn, { small: true, onClick: () => setEditingCategory(row) }, '编辑'),
      h(Btn, { small: true, kind: 'danger', onClick: () => setDeletingCategory(row) }, '删除')) },
  ]

  const categoryFields = [{ key: 'name', label: '分类名称', required: true, full: true }, { key: 'description', label: '描述', type: 'textarea', rows: 3, full: true }]

  return h(React.Fragment, null,
    h(Card, { title: '产品与分类', subtitle: '产品管理保留分类/产品两个子视图，对应原企业管理 Web 的产品 UI。商机关联时只能选择 status=1 的产品。' },
      h('div', { className: 'crmx-chip-row' },
        h('button', { type: 'button', className: 'crmx-tab' + (subTab === 'products' ? ' crmx-tab-active' : ''), onClick: () => setSubTab('products') }, '产品'),
        h('button', { type: 'button', className: 'crmx-tab' + (subTab === 'categories' ? ' crmx-tab-active' : ''), onClick: () => setSubTab('categories') }, '分类'))),
    subTab === 'products' ? h(React.Fragment, null,
      h('div', { className: 'crmx-toolbar' },
        h(Field, { label: '搜索产品名称或代码' }, h(Input, { value: nameLike, onChange: setNameLike, placeholder: '例如：年度版' })),
        h(Field, { label: '按分类筛选' }, h(Select, {
          value: categoryFilter, onChange: setCategoryFilter,
          options: [{ value: '', label: '全部分类' }].concat(categoryOptions),
        })),
        h(Btn, { kind: 'primary', onClick: () => setProductQuery({ name_like: nameLike.trim(), category_id: categoryFilter }) }, '查询'),
        h(Btn, { onClick: () => { setNameLike(''); setCategoryFilter(''); setProductQuery({ name_like: '', category_id: '' }) } }, '重置'),
        h(Btn, { small: true, onClick: productsState.reload }, productsState.loading ? '刷新中…' : '刷新')),
      productsState.error ? h(ErrorBlock, { message: productsState.error, onRetry: productsState.reload }) : h(Card, {
        actions: h(Btn, { kind: 'primary', small: true, onClick: () => { setCreatingProduct(true); setEditingProduct(null) } }, '新建产品'),
      }, h(Table, { columns: productColumns, rows: productRows, rowKey: 'id', loading: productsState.loading, emptyTitle: productsState.loading ? '加载中…' : '没有符合条件的产品' })),
      creatingProduct ? h(EntityFormModal, {
        title: '新建产品', fields: productFields(true), initial: { status: 1, price: 0 }, submitLabel: '创建产品',
        onSubmit: saveProduct, onClose: () => setCreatingProduct(false),
      }) : null,
      editingProduct ? h(EntityFormModal, {
        title: '编辑产品', subtitle: '产品 #' + editingProduct.id, fields: productFields(false), initial: editingProduct, submitLabel: '保存修改',
        onSubmit: saveProduct, onClose: () => setEditingProduct(null),
      }) : null,
      deletingProduct ? h(ConfirmDialog, {
        title: '删除产品', message: '确认删除产品「' + deletingProduct.name + '」？', confirmLabel: '删除', danger: true, busy,
        onConfirm: removeProduct, onClose: () => setDeletingProduct(null),
      }) : null) : h(React.Fragment, null,
      categoriesState.error ? h(ErrorBlock, { message: categoriesState.error, onRetry: categoriesState.reload }) : h(Card, {
        actions: h('div', { className: 'crmx-btnrow' },
          h(Btn, { small: true, onClick: categoriesState.reload }, categoriesState.loading ? '刷新中…' : '刷新'),
          h(Btn, { kind: 'primary', small: true, onClick: () => { setCreatingCategory(true); setEditingCategory(null) } }, '新建分类')),
      }, h(Table, { columns: categoryColumns, rows: categories, rowKey: 'id', loading: categoriesState.loading, emptyTitle: categoriesState.loading ? '加载中…' : '还没有产品分类' })),
      creatingCategory ? h(EntityFormModal, {
        title: '新建分类', fields: categoryFields, initial: {}, submitLabel: '创建分类', onSubmit: saveCategory, onClose: () => setCreatingCategory(false),
      }) : null,
      editingCategory ? h(EntityFormModal, {
        title: '编辑分类', subtitle: '分类 #' + editingCategory.id, fields: categoryFields, initial: editingCategory, submitLabel: '保存修改',
        onSubmit: saveCategory, onClose: () => setEditingCategory(null),
      }) : null,
      deletingCategory ? h(ConfirmDialog, {
        title: '删除分类', message: '确认删除分类「' + deletingCategory.name + '」？若仍有未删除产品引用它，CRM 会拒绝删除。',
        confirmLabel: '删除', danger: true, busy, onConfirm: removeCategory, onClose: () => setDeletingCategory(null),
      }) : null))
}

function EnterpriseBody(props) {
  if (props.tab === 'users') return h(EnterpriseUsers, props)
  if (props.tab === 'stages') return h(EnterpriseStages, props)
  if (props.tab === 'products') return h(EnterpriseProducts, props)
  return h(EnterpriseDashboard, props)
}

function EnterpriseSidebarIcon({ size, active }) {
  return h('svg', {
    width: size || 18, height: size || 18, viewBox: '0 0 36 36', fill: 'none',
    stroke: 'currentColor', strokeWidth: active ? 2.2 : 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': 'true', focusable: 'false',
  },
  h('path', { d: 'M6.5 31V11.5L17 6.5v24.5M17 16h12.5V31H6.5' }),
  h('path', { d: 'M10.5 13.5h2M10.5 18.5h2M10.5 23.5h2M22 20.5h4M22 25h4' }))
}

const ENTERPRISE_ROLE_DEF = {
  pluginId: 'crm-enterprise-admin',
  packageName: '@traxinu/dsh-crm-enterprise-admin',
  panelId: 'crm-enterprise-admin:workspace',
  apiPrefix: '/crm-enterprise-admin-dsh/api',
  sidebarOrder: 62,
  title: '企业管理',
  subtitle: '团队仪表盘 · 成员 · 商机阶段 · 产品与分类',
  loginTitle: '登录企业管理',
  allowRegistration: true,
  reviewContactEmail: 'traxinu@hotmail.com',
  loginLead: '使用企业管理员账号登录。\n管理团队成员、商机阶段、产品与分类，并查看团队仪表盘。',
  tabs: [
    { id: 'dashboard', label: '企业概览' },
    { id: 'users', label: '团队成员' },
    { id: 'stages', label: '商机阶段' },
    { id: 'products', label: '产品与分类' },
  ],
  Body: EnterpriseBody,
  fenceLang: 'crm-analysis-enterprise',
  SidebarIcon: EnterpriseSidebarIcon,
  starterTasks: [
    { label: '团队销售简报', hint: '漏斗 · 业绩 · 成员', prompt: '请读取企业管理概览（stats/funnel、stats/performance、成员列表、阶段配置），生成团队销售简报：漏斗各阶段数量与金额、业绩分布、值得关注的成员或阶段，以及下一步管理动作建议。' },
    { label: '业绩差异分析', hint: '成员与阶段差异', prompt: '请读取企业销售业绩（stats/performance）与团队漏斗（stats/funnel），分析成员之间、阶段之间的业绩差异与可能原因，并给出可执行的团队管理建议。若数据不足以判断原因，请在缺失信息中明确说明。' },
    { label: '阶段与产品配置体检', hint: '赢单率 · 停用产品', prompt: '请读取企业商机阶段、产品分类和产品列表，做一次配置体检：阶段赢单率是否异常（缺失、0 或 100）、阶段排序是否合理、产品是否有停用或无效分类、分类是否空缺。只做诊断，不要擅自修改；如需修改先向我确认。' },
  ],
  contextTasks() { return [] },
  askPrompt(question, context) {
    const contextLine = context && context.label ? '\n\n当前页面上下文：' + context.label + '。' : ''
    return '我是 CRM 企业管理员，正在使用 DSH「企业管理」工作台。请使用 crm_enterprise_* 工具回答我的问题。\n\n' + question + contextLine + '\n\n请按 CRM 工具约定用 Markdown 直接回答，内容含结论、依据（附来源）、缺失信息与建议下一步。不要输出 crm-analysis JSON 代码块，也不要生成结构化卡片。你可以调用 crm_enterprise_* 的查询和写入工具；写入按 guidance 的确认规则执行，完成后如实说明结果。'
  },
}
