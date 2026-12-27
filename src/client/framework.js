/* Shared client framework for the three CRM DSH plugins. Concatenated into
 * each generated client.js inside the module loader factory; `React` and the
 * role definition are in the same closure. */

const { useState, useEffect, useMemo, useRef, useCallback } = React
const h = React.createElement

function errText(error) {
  if (error === null || error === undefined) return '未知错误'
  if (typeof error === 'string') return error
  return error.message ? String(error.message) : String(error)
}

function toNum(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

function fmtDate(value) {
  if (value === null || value === undefined || value === '') return '—'
  const text = String(value)
  if (text.length >= 10) return text.slice(0, 10)
  return text
}

function fmtDateTime(value) {
  if (value === null || value === undefined || value === '') return '—'
  const text = String(value).replace('T', ' ')
  return text.length >= 16 ? text.slice(0, 16) : text
}

function fmtEpoch(ms) {
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = value => String(value).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
}

function fmtMoney(value) {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  try {
    return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 0 }).format(number)
  } catch {
    return '¥' + number.toFixed(0)
  }
}

function fmtNumber(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  try { return new Intl.NumberFormat('zh-CN').format(number) } catch { return String(number) }
}

function fmtPercent(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return number + '%'
}

function short(text, length) {
  const value = text === null || text === undefined ? '' : String(text)
  const max = length || 40
  return value.length > max ? value.slice(0, max - 1) + '…' : value
}

// --------------------------------------------------------------------------
// HTTP API of the plugin host (DSH cookie authenticated)
// --------------------------------------------------------------------------

function createCrmApi(roleDef) {
  const prefix = roleDef.apiPrefix

  async function request(path, options) {
    let response
    try {
      response = await fetch(prefix + path, Object.assign({
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      }, options || {}))
    } catch (error) {
      throw new Error('无法访问 DSH 宿主 API：' + errText(error))
    }
    const text = await response.text()
    let data = null
    if (text !== '') {
      try { data = JSON.parse(text) } catch { data = null }
    }
    if (!response.ok) {
      const info = data && data.error ? data.error : {}
      const error = new Error(info.message || ('请求失败（HTTP ' + response.status + '）'))
      error.code = info.code || 'http_error'
      error.status = response.status
      error.retryable = info.retryable === true
      throw error
    }
    return data === null ? {} : data
  }

  function postJson(path, body) {
    return request(path, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    })
  }

  return {
    state: () => request('/state'),
    login: (payload) => postJson('/login', payload),
    logout: () => postJson('/logout', {}),
    op: async (opName, args) => {
      const data = await postJson('/op', { op: opName, args: args || {} })
      return data.value
    },
    startTask: (prompt, workspaceId, sessionId, title) => postJson('/start-task', { prompt, workspaceId, sessionId, title }),
    feedback: (verdict, title) => postJson('/feedback', { verdict, title }),
    registerTenant: (payload) => postJson('/register', payload),
    voiceTranscribe: (blob) => request('/voice-transcribe', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': blob.type || 'audio/wav' },
      body: blob,
    }),
  }
}

// --------------------------------------------------------------------------
// Local storage: one persistent CRM assistant conversation per (plugin, tenant, CRM account)
// --------------------------------------------------------------------------

function conversationKey(roleDef, user) {
  const tenantId = user && user.tenant_id !== undefined && user.tenant_id !== null ? user.tenant_id : 't'
  const userId = user && user.id !== undefined && user.id !== null ? user.id : 'u'
  return 'crmx:conversation:' + roleDef.pluginId + ':' + tenantId + ':' + userId
}

function readConversationId(roleDef, user) {
  try { return window.localStorage.getItem(conversationKey(roleDef, user)) || null } catch { return null }
}

function writeConversationId(roleDef, user, sessionId) {
  try {
    if (sessionId) window.localStorage.setItem(conversationKey(roleDef, user), sessionId)
    else window.localStorage.removeItem(conversationKey(roleDef, user))
  } catch { /* storage unavailable */ }
}

// --------------------------------------------------------------------------
// Hooks
// --------------------------------------------------------------------------

function useAsync(loader, deps) {
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState({ loading: true, data: null, error: '' })
  useEffect(() => {
    let alive = true
    setState(prev => ({ loading: true, data: prev.data, error: '' }))
    Promise.resolve().then(loader).then(data => {
      if (alive) setState({ loading: false, data, error: '' })
    }, error => {
      if (alive) setState({ loading: false, data: null, error: errText(error) })
    })
    return () => { alive = false }
  }, [...deps, nonce])
  return Object.assign({}, state, {
    reload: () => setNonce(n => n + 1),
    mutate: data => setState(prev => Object.assign({}, prev, { data })),
  })
}

function useNotice() {
  const [notice, setNotice] = useState(null)
  const timer = useRef(null)
  const notify = useCallback((tone, text) => {
    setNotice({ tone, text })
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => setNotice(null), 7000)
  }, [])
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current) }, [])
  return [notice, notify, () => setNotice(null)]
}

// --------------------------------------------------------------------------
// Small UI atoms
// --------------------------------------------------------------------------

function Spinner() {
  return h('span', { className: 'crmx-spinner', 'aria-hidden': 'true' })
}

function Btn({ kind, small, className, children, type, ...rest }) {
  return h('button', Object.assign({
    type: type || 'button',
    className: 'crmx-btn' + (kind ? ' crmx-btn-' + kind : '') + (small ? ' crmx-btn-sm' : '') + (className ? ' ' + className : ''),
  }, rest), children)
}

function Badge({ tone, children }) {
  return h('span', { className: 'crmx-badge' + (tone ? ' crmx-badge-' + tone : '') }, children)
}

function Notice({ notice, onClose }) {
  if (!notice) return null
  return h('div', { className: 'crmx-notice crmx-notice-' + (notice.tone || 'info'), role: notice.tone === 'error' ? 'alert' : 'status' },
    h('span', { className: 'crmx-notice-text' }, notice.text),
    h('button', { type: 'button', className: 'crmx-icon-btn', onClick: onClose, 'aria-label': '关闭通知' }, '×'))
}

function ErrorBlock({ message, onRetry }) {
  return h('div', { className: 'crmx-stateblock', role: 'alert' },
    h('div', null, h('strong', null, '加载失败'), h('p', { className: 'crmx-muted' }, message || '未知错误')),
    onRetry ? h(Btn, { onClick: onRetry }, '重试') : null)
}

function Empty({ title }) {
  return h('div', { className: 'crmx-empty' },
    h('p', { className: 'crmx-empty-title' }, title || '暂无数据'))
}

function Loading({ text }) {
  return h('div', { className: 'crmx-loading', role: 'status' }, h(Spinner), h('span', null, text || '加载中…'))
}

function Field({ label, hint, required, children, className }) {
  return h('label', { className: 'crmx-field' + (className ? ' ' + className : '') },
    h('span', { className: 'crmx-field-label' }, label, required ? h('span', { className: 'crmx-required' }, ' *') : null),
    children,
    hint ? h('span', { className: 'crmx-field-hint' }, hint) : null)
}

function Input(props) {
  const { value, onChange, className, ...rest } = props
  return h('input', Object.assign({
    className: 'crmx-input' + (className ? ' ' + className : ''),
    value: value === undefined || value === null ? '' : value,
    onChange: event => onChange && onChange(event.target.value),
  }, rest))
}

function TextArea(props) {
  const { value, onChange, className, rows, ...rest } = props
  return h('textarea', Object.assign({
    className: 'crmx-input crmx-textarea' + (className ? ' ' + className : ''),
    rows: rows || 3,
    value: value === undefined || value === null ? '' : value,
    onChange: event => onChange && onChange(event.target.value),
  }, rest))
}

function Select({ value, onChange, options, placeholder, ...rest }) {
  return h('select', Object.assign({
    className: 'crmx-select',
    value: value === undefined || value === null ? '' : String(value),
    onChange: event => onChange && onChange(event.target.value),
  }, rest),
    placeholder !== undefined ? h('option', { value: '' }, placeholder) : null,
    (options || []).map(option => h('option', { key: String(option.value), value: String(option.value) }, option.label)))
}

function Stat({ label, value, tone }) {
  return h('div', { className: 'crmx-stat' + (tone ? ' crmx-stat-' + tone : '') },
    h('div', { className: 'crmx-stat-label' }, label),
    h('div', { className: 'crmx-stat-value' }, value))
}

function Card({ title, actions, children, className }) {
  return h('section', { className: 'crmx-card' + (className ? ' ' + className : '') },
    (title || actions) ? h('div', { className: 'crmx-card-head' },
      h('div', null, title ? h('h2', { className: 'crmx-card-title' }, title) : null),
      actions ? h('div', { className: 'crmx-card-actions' }, actions) : null) : null,
    children)
}

const crmxModalStack = []

function Modal({ title, subtitle, onClose, children, footer, wide }) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const token = {}
    crmxModalStack.push(token)
    const onKey = event => {
      if (event.key !== 'Escape') return
      if (crmxModalStack[crmxModalStack.length - 1] !== token) return
      if (closeRef.current) { event.preventDefault(); closeRef.current() }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      const index = crmxModalStack.indexOf(token)
      if (index >= 0) crmxModalStack.splice(index, 1)
    }
  }, [])
  return h('div', {
    className: 'crmx-modal-backdrop',
    onMouseDown: event => { if (event.target === event.currentTarget && onClose) onClose() },
  },
  h('div', { className: 'crmx-modal' + (wide ? ' crmx-modal-wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { className: 'crmx-modal-head' },
      h('div', { className: 'crmx-modal-headtext' },
        h('h2', { className: 'crmx-modal-title' }, title),
        subtitle ? h('p', { className: 'crmx-modal-sub' }, subtitle) : null),
      h('button', { type: 'button', className: 'crmx-icon-btn', onClick: onClose, 'aria-label': '关闭' }, '×')),
    h('div', { className: 'crmx-modal-body' }, children),
    footer ? h('div', { className: 'crmx-modal-foot' }, footer) : null))
}

function ConfirmDialog({ title, message, confirmLabel, danger, busy, onConfirm, onClose }) {
  return h(Modal, {
    title: title || '请确认', onClose: busy ? undefined : onClose,
    footer: h('div', { className: 'crmx-btnrow' },
      h(Btn, { onClick: onClose, disabled: busy }, '取消'),
      h(Btn, { kind: danger ? 'danger' : 'primary', onClick: onConfirm, disabled: busy }, busy ? '处理中…' : (confirmLabel || '确认'))),
  }, h('p', { className: 'crmx-confirm-text' }, message))
}

function Table({ columns, rows, rowKey, onRowClick, emptyTitle, emptyHint, loading }) {
  if (loading && (!rows || rows.length === 0)) return h(Loading, null)
  if (!rows || rows.length === 0) return h(Empty, { title: emptyTitle, hint: emptyHint })

  const head = h('thead', null, h('tr', null, columns.map(col => h('th', {
    key: col.key,
    className: col.align === 'right' ? 'crmx-right' : undefined,
    style: col.width ? { width: col.width } : undefined,
  }, col.label))))

  const body = h('tbody', null, rows.map((row, index) => {
    const cells = columns.map(col => {
      const rendered = col.render
        ? col.render(row)
        : (row[col.key] === null || row[col.key] === undefined || row[col.key] === '' ? '—' : String(row[col.key]))
      return h('td', { key: col.key, className: col.align === 'right' ? 'crmx-right' : undefined }, rendered)
    })
    return h('tr', {
      key: rowKey ? String(row[rowKey]) : index,
      className: onRowClick ? 'crmx-row-click' : undefined,
      'data-crmx-record': onRowClick ? 'true' : undefined,
      onClick: onRowClick ? () => onRowClick(row) : undefined,
    }, cells)
  }))

  return h('div', { className: 'crmx-table-wrap' },
    h('table', { className: 'crmx-table' }, head, body))
}

function KeyValue({ rows }) {
  return h('dl', { className: 'crmx-kv' }, rows.filter(Boolean).map((row, index) => h('div', { className: 'crmx-kv-row', key: row.key || index },
    h('dt', null, row.label), h('dd', null, row.value))))
}

function Pager({ total, skip, limit, onChange }) {
  if (total <= limit) return null
  const page = Math.floor(skip / limit) + 1
  const pages = Math.max(1, Math.ceil(total / limit))
  return h('div', { className: 'crmx-pager' },
    h(Btn, { small: true, disabled: skip <= 0, onClick: () => onChange(Math.max(0, skip - limit)) }, '上一页'),
    h('span', { className: 'crmx-muted' }, '第 ' + page + ' / ' + pages + ' 页 · 共 ' + total + ' 条'),
    h(Btn, { small: true, disabled: (skip + limit) >= total, onClick: () => onChange(skip + limit) }, '下一页'))
}

// --------------------------------------------------------------------------
// Generic entity form (fields declaratively described by the role pages)
// --------------------------------------------------------------------------

function initialFormValues(fields, entity) {
  const values = {}
  for (const field of fields) {
    let value = entity && entity[field.key] !== undefined ? entity[field.key] : field.defaultValue
    if (field.type === 'multiselect') {
      values[field.key] = Array.isArray(value) ? value.map(String) : []
    } else if (field.type === 'checkbox') {
      values[field.key] = value === undefined ? false : !!value
    } else if (value === null || value === undefined) {
      values[field.key] = ''
    } else {
      values[field.key] = String(value)
    }
  }
  return values
}

function formPayload(fields, values, original) {
  const payload = {}
  for (const field of fields) {
    if (field.readOnly) continue
    const value = values[field.key]
    const originalValue = original ? original[field.key] : undefined
    const hadValue = originalValue !== undefined && originalValue !== null && originalValue !== ''
    if (field.type === 'multiselect') {
      payload[field.key] = (value || []).map(item => Number(item)).filter(item => Number.isFinite(item))
    } else if (field.type === 'number') {
      if (value === '' || value === undefined || value === null) {
        if (hadValue) payload[field.key] = null
        continue
      }
      payload[field.key] = Number(value)
    } else if (field.type === 'checkbox') {
      payload[field.key] = value === true
    } else if (field.type === 'datetime') {
      if (value === '') continue
      payload[field.key] = value.length === 16 ? value + ':00' : value
    } else if (field.type === 'password') {
      if (value === '' && field.omitIfEmpty) continue
      payload[field.key] = value
    } else {
      if (value === '' && field.omitIfEmpty) {
        if (hadValue) payload[field.key] = null
        continue
      }
      payload[field.key] = value
    }
  }
  return payload
}

function EntityFormModal({ title, subtitle, fields, initial, submitLabel, onSubmit, onClose }) {
  const [values, setValues] = useState(() => initialFormValues(fields, initial))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function setField(key, value) {
    setValues(prev => Object.assign({}, prev, { [key]: value }))
  }

  async function submit(event) {
    if (event && event.preventDefault) event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onSubmit(formPayload(fields, values, initial))
    } catch (failure) {
      setError(errText(failure))
    } finally {
      setBusy(false)
    }
  }

  const body = fields.map(field => {
    if (field.type === 'group') {
      return h('div', { key: field.key, className: 'crmx-form-group' }, h('h3', null, field.label),
        h('div', { className: 'crmx-form-grid' }, field.children.map(child => renderFormField(child, values, setField))))
    }
    return renderFormField(field, values, setField)
  })

  return h(Modal, { title, subtitle, onClose: busy ? undefined : onClose, wide: fields.length > 5 },
    h('form', { className: 'crmx-form', onSubmit: submit },
      body,
      error ? h('div', { className: 'crmx-notice crmx-notice-error', role: 'alert' }, error) : null,
      h('div', { className: 'crmx-form-actions' },
        h(Btn, { onClick: onClose, disabled: busy }, '取消'),
        h(Btn, { kind: 'primary', type: 'submit', disabled: busy }, busy ? '保存中…' : (submitLabel || '保存')))))
}

function renderFormField(field, values, setField) {
  if (field.type === 'hidden') return null
  const value = values[field.key]
  let control
  if (field.type === 'textarea') {
    control = h(TextArea, { value, onChange: next => setField(field.key, next), placeholder: field.placeholder, rows: field.rows || 3, required: !!field.required, disabled: field.readOnly })
  } else if (field.type === 'select') {
    const options = typeof field.options === 'function' ? field.options(values) : (field.options || [])
    control = h(Select, {
      value, onChange: next => setField(field.key, next), options,
      placeholder: field.placeholder === undefined ? (field.required ? '请选择' : '—') : field.placeholder,
      required: !!field.required, disabled: field.readOnly,
    })
  } else if (field.type === 'multiselect') {
    const selected = Array.isArray(value) ? value : []
    control = h('div', { className: 'crmx-checklist' }, (field.options || []).map(option => h('label', { key: String(option.value), className: 'crmx-check' },
      h('input', {
        type: 'checkbox', checked: selected.includes(String(option.value)),
        onChange: event => {
          const next = selected.filter(item => item !== String(option.value))
          if (event.target.checked) next.push(String(option.value))
          setField(field.key, next)
        },
      }), h('span', null, option.label))))
  } else if (field.type === 'checkbox') {
    control = h('input', { type: 'checkbox', checked: value === true, onChange: event => setField(field.key, event.target.checked) })
  } else if (field.type === 'datetime') {
    control = h(Input, { type: 'datetime-local', value, onChange: next => setField(field.key, next), required: !!field.required, disabled: field.readOnly })
  } else if (field.type === 'password') {
    control = h(Input, { type: 'password', value, onChange: next => setField(field.key, next), placeholder: field.placeholder, required: !!field.required, autoComplete: field.autoComplete || 'new-password' })
  } else if (field.type === 'number') {
    control = h(Input, { type: 'number', value, onChange: next => setField(field.key, next), placeholder: field.placeholder, required: !!field.required, min: field.min, max: field.max, step: field.step, disabled: field.readOnly })
  } else {
    control = h(Input, { value, onChange: next => setField(field.key, next), placeholder: field.placeholder, required: !!field.required, readOnly: field.readOnly, type: field.type || 'text' })
  }
  return h(Field, { key: field.key, label: field.label, hint: field.hint, required: !!field.required, className: field.full ? 'crmx-field-full' : undefined }, control)
}

// --------------------------------------------------------------------------
// Structured analysis card (rendered for ```crm-analysis fences)
// --------------------------------------------------------------------------

function parseAnalysis(code) {
  try {
    const value = JSON.parse(code)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    return value
  } catch { return null }
}

function confidenceLabel(value) {
  if (value === 'high') return '可信度 高'
  if (value === 'medium') return '可信度 中'
  if (value === 'low') return '可信度 低'
  return null
}

function AnalysisCard({ value }) {
  const evidence = Array.isArray(value.evidence) ? value.evidence : []
  const missing = Array.isArray(value.missing) ? value.missing : []
  const nextSteps = Array.isArray(value.nextSteps) ? value.nextSteps : []
  const confidence = confidenceLabel(value.confidence)
  return h('div', { className: 'crmx-analysis' },
    h('div', { className: 'crmx-analysis-head' },
      h('span', { className: 'crmx-analysis-eyebrow' }, 'CRM 分析'),
      value.title ? h('h4', { className: 'crmx-analysis-title' }, value.title) : null,
      confidence ? h('span', { className: 'crmx-badge crmx-badge-brand' }, confidence) : null),
    value.verdict ? h('div', { className: 'crmx-analysis-verdict' }, h(MarkdownLite, { text: String(value.verdict) })) : null,
    evidence.length > 0 ? h('section', { className: 'crmx-analysis-block' },
      h('h5', null, '依据'),
      h('ul', null, evidence.map((item, index) => h('li', { key: index },
        typeof item === 'string' ? item : h(React.Fragment, null,
          h('span', null, item && item.claim ? mdInline(String(item.claim), 'ev' + index + '-') : ''),
          item && item.source ? h('span', { className: 'crmx-analysis-source' }, String(item.source)) : null))))) : null,
    missing.length > 0 ? h('section', { className: 'crmx-analysis-block crmx-analysis-missing' },
      h('h5', null, '缺失信息'), h('ul', null, missing.map((item, index) => h('li', { key: index }, mdInline(String(item), 'ms' + index + '-'))))) : null,
    nextSteps.length > 0 ? h('section', { className: 'crmx-analysis-block' },
      h('h5', null, '建议下一步'),
      h('ol', null, nextSteps.map((item, index) => h('li', { key: index }, mdInline(String(item), 'ns' + index + '-'))))) : null)
}

function AnalysisFence({ code, children }) {
  const parsed = parseAnalysis(code)
  if (!parsed) return children
  // The CRM workbench unmounts once the conversation view opens; this style
  // element keeps the structured card styled without relying on that page.
  return h(React.Fragment, null, h('style', null, CRMX_CSS), h(AnalysisCard, { value: parsed }))
}

// --------------------------------------------------------------------------
// Page shell
// --------------------------------------------------------------------------

function CrmRegisterScreen({ state, roleDef, api, onDone, onBack, onNeedLogin }) {
  const [tenantName, setTenantName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const tenant = tenantName.trim()
    const user = username.trim()
    if (tenant === '' || user === '' || password === '') { setError('请填写企业名称、管理员用户名和密码'); return }
    if (user.length > 50) { setError('用户名最长 50 个字符'); return }
    if (password.length > 72) { setError('密码长度最多 72 位'); return }
    if (password !== confirmPassword) { setError('两次输入的密码不一致'); return }
    setBusy(true)
    setError('')
    try {
      await api.registerTenant({ tenant_name: tenant, username: user, password })
    } catch (failure) {
      setError(errText(failure))
      setBusy(false)
      return
    }
    try {
      await api.login({ username: user, password, clientId: tenant })
      await onDone()
    } catch (failure) {
      onNeedLogin({ tenantName: tenant, username: user, password }, '企业已注册，但自动登录失败：' + errText(failure) + '。请使用企业名称、用户名和密码登录。')
    } finally {
      setBusy(false)
    }
  }

  return h('div', { className: 'crmx-auth' },
    h('div', { className: 'crmx-auth-card' },
      h('div', { className: 'crmx-auth-eyebrow' }, 'CRM × DSH'),
      h('h1', { className: 'crmx-auth-title' }, '注册企业账号'),
      roleDef && roleDef.reviewContactEmail ? h('div', { className: 'crmx-notice', role: 'note' },
        '如需注册审核，联系' + roleDef.reviewContactEmail) : null,
      state.insecureHttp ? h('div', { className: 'crmx-notice crmx-notice-error', role: 'alert' },
        '当前 CRM 地址使用明文 HTTP：注册信息会以未加密方式在网络上传输。') : null,
      h('form', { className: 'crmx-form', onSubmit: submit },
        h(Field, { label: '企业名称', required: true },
          h(Input, { value: tenantName, onChange: setTenantName, placeholder: '公司名称', autoComplete: 'organization', required: true })),
        h(Field, { label: '管理员用户名', required: true },
          h(Input, { value: username, onChange: setUsername, autoComplete: 'username', required: true })),
        h(Field, { label: '密码', required: true },
          h(Input, { type: 'password', value: password, onChange: setPassword, autoComplete: 'new-password', required: true })),
        h(Field, { label: '确认密码', required: true },
          h(Input, { type: 'password', value: confirmPassword, onChange: setConfirmPassword, autoComplete: 'new-password', required: true })),
        error ? h('div', { className: 'crmx-notice crmx-notice-error', role: 'alert' }, error) : null,
        h('div', { className: 'crmx-form-actions' },
          h(Btn, { kind: 'primary', type: 'submit', disabled: busy }, busy ? '注册中…' : '注册'))),
      h('div', { className: 'crmx-auth-actions' }, h(Btn, { small: true, onClick: onBack, disabled: busy }, '返回登录'))))
}

function CrmAuthScreen({ state, roleDef, api, onDone, refresh }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [clientId, setClientId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(state.lastError || '')
  const [mode, setMode] = useState('login')
  const registrationEnabled = roleDef.allowRegistration === true

  if (mode === 'register' && registrationEnabled) {
    return h(CrmRegisterScreen, {
      state, roleDef, api, onDone,
      onBack: () => { setError(''); setMode('login') },
      onNeedLogin: (values, message) => {
        setClientId(values.tenantName)
        setUsername(values.username)
        setPassword(values.password)
        setError(message)
        setMode('login')
      },
    })
  }

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api.login({
        username, password,
        ...(state.clientIdRequired ? { clientId } : {}),
      })
      await onDone()
    } catch (failure) {
      setError(errText(failure))
    } finally {
      setBusy(false)
    }
  }

  return h('div', { className: 'crmx-auth' },
    h('div', { className: 'crmx-auth-card' },
      h('div', { className: 'crmx-auth-eyebrow' }, 'CRM × DSH'),
      h('h1', { className: 'crmx-auth-title' }, roleDef.loginTitle || ('登录' + roleDef.title)),
      roleDef.reviewContactEmail ? h('div', { className: 'crmx-notice', role: 'note' },
        '如需注册审核，联系' + roleDef.reviewContactEmail) : null,
      state.insecureHttp ? h('div', { className: 'crmx-notice crmx-notice-error', role: 'alert' },
        '当前 CRM 地址使用明文 HTTP：登录密码与 CRM 令牌会以未加密方式在网络上传输。仅在可信网络 / 临时联调时使用，请尽快改用 HTTPS 入口（或 nginx 反向代理）。') : null,
      h('form', { className: 'crmx-form', onSubmit: submit },
        state.clientIdRequired ? h(Field, { label: '企业名称', required: true, hint: '与 CRM 登录页的“企业名称 / client_id”一致，忽略首尾空白及大小写。' },
          h(Input, { value: clientId, onChange: setClientId, placeholder: '例如：某某科技有限公司', autoComplete: 'organization', required: true })) : null,
        h(Field, { label: '用户名', required: true }, h(Input, { value: username, onChange: setUsername, autoComplete: 'username', required: true })),
        h(Field, { label: '密码', required: true }, h(Input, { type: 'password', value: password, onChange: setPassword, autoComplete: 'current-password', required: true })),
        error ? h('div', { className: 'crmx-notice crmx-notice-error', role: 'alert' }, error) : null,
        h('div', { className: 'crmx-form-actions' },
          h(Btn, { kind: 'primary', type: 'submit', disabled: busy }, busy ? '登录中…' : '登录'))),
      h('div', { className: 'crmx-auth-actions' },
        registrationEnabled ? h(Btn, { small: true, onClick: () => { setError(''); setMode('register') } }, '注册企业') : null,
        h(Btn, { small: true, onClick: refresh }, '重新读取登录状态'))))
}

function CrmConfigScreen({ state, refresh }) {
  return h('div', { className: 'crmx-auth' },
    h('div', { className: 'crmx-auth-card' },
      h('div', { className: 'crmx-auth-eyebrow' }, 'CRM × DSH'),
      h('h1', { className: 'crmx-auth-title' }, '尚未配置 CRM 实例地址'),
      h('p', { className: 'crmx-auth-lead' }, '设置插件 config.baseUrl 为 CRM 站点根地址（不含 /api/v1），然后重新加载。'),
      state.configError ? h('div', { className: 'crmx-notice crmx-notice-error', role: 'alert' }, state.configError) : null,
      h('div', { className: 'crmx-auth-actions' }, h(Btn, { onClick: refresh }, '重试'))))
}

function CrmStatusScreen({ state, roleDef, api, refresh, onLogout }) {
  const status = state.tenantStatus
  const pending = status === 0
  useEffect(() => {
    if (!pending) return undefined
    const timer = setInterval(() => { refresh() }, 5000)
    return () => clearInterval(timer)
  }, [pending, refresh])
  const text = status === 0 ? '等待平台管理员审核企业入驻申请' : status === 2 ? '企业账号已被禁用' : status === 3 ? '企业入驻申请已被拒绝' : '企业状态不允许使用此插件'
  const hint = status === 0 ? '审核通过后此页面会自动进入工作台；也可以点击“刷新状态”。' : status === 2 ? '请联系平台管理员恢复企业账号。' : status === 3 ? '请联系平台管理员了解原因，或修改企业信息后重新提交申请。' : '请联系平台管理员。'
  return h('div', { className: 'crmx-auth' },
    h('div', { className: 'crmx-auth-card' },
      h('div', { className: 'crmx-auth-eyebrow' }, state.panelTitle || 'CRM'),
      h('h1', { className: 'crmx-auth-title' }, pending ? '企业入驻审核中' : '企业当前不可用'),
      pending && roleDef && roleDef.reviewContactEmail ? h('div', { className: 'crmx-notice', role: 'note' },
        '如需注册审核，联系' + roleDef.reviewContactEmail) : null,
      h('div', { className: 'crmx-notice ' + (pending ? '' : 'crmx-notice-error'), role: 'status' }, text),
      h('div', { className: 'crmx-btnrow' },
        h(Btn, { onClick: refresh }, '刷新状态'),
        h(Btn, { onClick: onLogout }, '退出登录'))))
}

// --------------------------------------------------------------------------
// Agent drawer (layer 2) + contextual tasks (layer 1)
// --------------------------------------------------------------------------

function mdInline(text, keyPrefix) {
  const source = text === null || text === undefined ? '' : String(text)
  const nodes = []
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*\n]+\*)/g
  let last = 0
  let match
  let index = 0
  while ((match = pattern.exec(source)) !== null) {
    if (match.index > last) nodes.push(source.slice(last, match.index))
    const token = match[0]
    const key = keyPrefix + 't' + index
    index += 1
    if (token.slice(0, 2) === '**') {
      nodes.push(h('strong', { key }, token.slice(2, -2)))
    } else if (token.charAt(0) === '`') {
      nodes.push(h('code', { key, className: 'crmx-md-code-inline' }, token.slice(1, -1)))
    } else if (token.charAt(0) === '[') {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
      if (link && /^https?:\/\//i.test(link[2].trim())) {
        nodes.push(h('a', { key, href: link[2].trim(), target: '_blank', rel: 'noreferrer noopener' }, link[1]))
      } else {
        nodes.push(link ? link[1] : token)
      }
    } else {
      nodes.push(h('em', { key }, token.slice(1, -1)))
    }
    last = pattern.lastIndex
  }
  if (last < source.length) nodes.push(source.slice(last))
  return nodes
}

function mdWithBreaks(text, keyPrefix) {
  const parts = []
  const lines = String(text).split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    if (i > 0) parts.push(h('br', { key: keyPrefix + 'br' + i }))
    const inline = mdInline(lines[i], keyPrefix + 'l' + i + '-')
    for (const part of inline) parts.push(part)
  }
  return parts
}

function mdSplitRow(row) {
  return row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim())
}

/** Minimal, safe Markdown renderer for the drawer transcript (headings, lists, tables, code, emphasis). */
function MarkdownLite({ text }) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0
  let k = 0
  const nextKey = () => 'md' + (k++)
  const listLike = value => /^\s{0,3}(?:[-*+]\s+|\d+[.)]\s+|#{1,6}\s+|>\s?|```)/.test(value)

  while (i < lines.length) {
    const line = lines[i]
    if (/^\s*$/.test(line)) { i += 1; continue }

    if (/^\s{0,3}```/.test(line)) {
      i += 1
      const code = []
      while (i < lines.length && !/^\s{0,3}```/.test(lines[i])) { code.push(lines[i]); i += 1 }
      if (i < lines.length) i += 1
      blocks.push(h('pre', { key: nextKey(), className: 'crmx-md-pre' }, h('code', null, code.join('\n'))))
      continue
    }

    const heading = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      const level = Math.min(6, heading[1].length + 1)
      blocks.push(h('h' + level, { key: nextKey(), className: 'crmx-md-heading' }, mdInline(heading[2].trim(), 'mdh' + i + '-')))
      i += 1
      continue
    }

    if (/^\s{0,3}(?:[-*_]\s*){3,}$/.test(line)) { blocks.push(h('hr', { key: nextKey() })); i += 1; continue }

    if (line.indexOf('|') >= 0 && i + 1 < lines.length && lines[i + 1].indexOf('|') >= 0
        && /^[\s|:\-]+$/.test(lines[i + 1]) && lines[i + 1].indexOf('-') >= 0) {
      let j = i
      const tableRows = []
      while (j < lines.length && lines[j].indexOf('|') >= 0 && !/^\s*$/.test(lines[j])) { tableRows.push(lines[j]); j += 1 }
      const header = mdSplitRow(tableRows[0])
      const body = tableRows.slice(2).map(mdSplitRow).filter(cells => cells.some(cell => cell !== ''))
      const headRow = h('tr', null, header.map((cell, ci) => h('th', { key: ci }, mdInline(cell, 'mdth' + i + '-' + ci + '-'))))
      const bodyRows = body.map((cells, ri) => {
        return h('tr', { key: ri }, cells.map((cell, ci) => h('td', { key: ci }, mdInline(cell, 'mdtd' + i + '-' + ri + '-' + ci + '-'))))
      })
      blocks.push(h('div', { key: nextKey(), className: 'crmx-md-table-wrap' },
        h('table', { className: 'crmx-md-table' }, h('thead', null, headRow), h('tbody', null, bodyRows))))
      i = j
      continue
    }

    if (/^\s{0,3}>\s?/.test(line)) {
      const quoted = []
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) { quoted.push(lines[i].replace(/^\s{0,3}>\s?/, '')); i += 1 }
      blocks.push(h('blockquote', { key: nextKey() }, mdWithBreaks(quoted.join('\n'), 'mdq' + i + '-')))
      continue
    }

    const ordered = /^\s{0,3}\d+[.)]\s+/.test(line)
    const unordered = !ordered && /^\s{0,3}[-*+]\s+/.test(line)
    if (ordered || unordered) {
      const marker = ordered ? /^\s{0,3}\d+[.)]\s+/ : /^\s{0,3}[-*+]\s+/
      const items = []
      let current = null
      while (i < lines.length) {
        if (marker.test(lines[i])) { if (current !== null) items.push(current); current = lines[i].replace(marker, ''); i += 1; continue }
        if (/^\s*$/.test(lines[i])) {
          let j = i + 1
          while (j < lines.length && /^\s*$/.test(lines[j])) j += 1
          if (j < lines.length && marker.test(lines[j])) { i = j; continue }
          break
        }
        if (/^\s+/.test(lines[i]) && current !== null) { current += '\n' + lines[i].trim(); i += 1; continue }
        break
      }
      if (current !== null) items.push(current)
      blocks.push(h(ordered ? 'ol' : 'ul', { key: nextKey(), className: 'crmx-md-list' },
        items.map((item, idx) => h('li', { key: idx }, mdWithBreaks(item, 'mdli' + i + '-' + idx + '-')))))
      continue
    }

    const para = []
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !listLike(lines[i])
           && !(lines[i].indexOf('|') >= 0 && i + 1 < lines.length && /^[\s|:\-]+$/.test(lines[i + 1]))) {
      para.push(lines[i]); i += 1
    }
    if (para.length === 0) { para.push(lines[i]); i += 1 }
    blocks.push(h('p', { key: nextKey(), className: 'crmx-md-p' }, mdWithBreaks(para.join('\n'), 'mdp' + i + '-')))
  }

  return h('div', { className: 'crmx-md' }, blocks)
}

function textFromContent(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '') parts.push(block.text)
  }
  return parts.join('\n').trim()
}

function transcriptOf(entries) {
  // The DSH Conversation renders the `surface` of a session: a message can be
  // replaced by a later surface event (compaction, retries, rewind). Raw event
  // windows keep the old nodes, so apply the same append/replace operations to
  // stay consistent with the main conversation after compaction.
  const surface = new Map()
  for (const entry of entries || []) {
    if (!entry || entry.type !== 'event') continue
    const event = entry.event
    if (!event || typeof event !== 'object') continue
    const op = event.surfaceOp
    if (op === undefined) continue
    if (op && typeof op === 'object' && op.op === 'replace') {
      const start = Number(op.startSeq)
      const end = Number(op.endSeq)
      for (const seq of Array.from(surface.keys())) {
        if (seq >= start && seq <= end) surface.delete(seq)
      }
    }
    let row = null
    if (event.type === 'user/message') {
      const data = event.data
      // Only real human prompts belong to the visible drawer transcript; skip
      // injected runtime context, skills, instructions, etc.
      if (data && data.source && data.source.kind === 'user') {
        const text = textFromContent(data.content)
        if (text !== '') row = { seq: event.seq, key: 'u' + event.seq, role: 'user', text, time: event.time }
      }
    } else if (event.type === 'assistant/message') {
      const data = event.data
      const text = textFromContent(data && data.message ? data.message.content : null)
      if (text !== '') row = { seq: event.seq, key: 'a' + event.seq, role: 'assistant', text, time: event.time }
    }
    if (row) surface.set(event.seq, row)
  }
  return Array.from(surface.values()).sort((left, right) => left.seq - right.seq)
}

/** Read one retained session's event window for the drawer (live, via ctx.sessions). */
function useCrmConversation(ctx, sessionId) {
  const [state, setState] = useState({ status: 'idle', entries: [], hasMore: false, running: false, error: '' })
  const [nonce, setNonce] = useState(0)
  const bindingRef = useRef(null)

  useEffect(() => {
    bindingRef.current = null
    if (!sessionId) {
      setState({ status: 'idle', entries: [], hasMore: false, running: false, error: '' })
      return undefined
    }
    const sessions = ctx && ctx.sessions
    if (!sessions || typeof sessions.retain !== 'function') {
      setState({ status: 'error', entries: [], hasMore: false, running: false, error: '当前 DSH 不支持读取会话' })
      return undefined
    }
    let alive = true
    let reference = null
    let offEvents = null
    let offSession = null
    let offList = null
    let waitTimer = null
    let triedWaiting = false
    setState(prev => Object.assign({}, prev, { status: 'loading', error: '' }))

    const listedNow = () => {
      try {
        const snapshot = sessions.list && typeof sessions.list.getSnapshot === 'function' ? sessions.list.getSnapshot() : null
        return !!(snapshot && ((snapshot.byId && snapshot.byId[sessionId]) || (Array.isArray(snapshot.ids) && snapshot.ids.includes(sessionId))))
      } catch { return false }
    }

    const bind = () => {
      if (!alive) return
      try {
        reference = sessions.retain(sessionId, { source: 'crmx-plugin', connection: true })
      } catch (error) {
        const message = errText(error)
        // A freshly created session can land in the client catalog a moment
        // after the host returned its id. Wait for the list frame once.
        if (!triedWaiting && message.indexOf('unknown session') >= 0
            && sessions.list && typeof sessions.list.subscribe === 'function') {
          triedWaiting = true
          const waitForList = () => {
            if (!alive) return
            if (!listedNow()) return
            if (waitTimer) { clearTimeout(waitTimer); waitTimer = null }
            if (offList) { offList(); offList = null }
            bind()
          }
          offList = sessions.list.subscribe(waitForList)
          waitTimer = setTimeout(() => {
            if (!alive) return
            if (offList) { offList(); offList = null }
            waitTimer = null
            setState({ status: 'error', entries: [], hasMore: false, running: false, error: '在 DSH 会话列表里没有找到这个会话（可能已被删除）。' })
          }, 5000)
          waitForList()
          return
        }
        setState({ status: 'error', entries: [], hasMore: false, running: false, error: message })
        return
      }
      Promise.resolve(reference.ready).then(binding => {
        if (!alive) return
        bindingRef.current = binding
        const publish = () => {
          if (!alive) return
          const window = binding.eventSource.getSnapshot()
          const snapshot = binding.session.getSnapshot()
          let status = 'ready'
          let error = snapshot.lastAgentError || ''
          if (snapshot.openState === 'loading' || snapshot.openState === 'cold') status = 'loading'
          if (snapshot.openState === 'error') {
            status = 'error'
            error = snapshot.openError ? (snapshot.openError.message || String(snapshot.openError)) : '读取会话失败'
          }
          if (snapshot.removed) { status = 'error'; error = '会话已从 DSH 会话列表中移除。' }
          setState({ status, entries: window.entries, hasMore: window.hasMore, running: !!snapshot.running, error })
        }
        publish()
        offEvents = binding.eventSource.subscribe(publish)
        offSession = binding.session.subscribe(publish)
      }).catch(error => {
        if (alive) setState({ status: 'error', entries: [], hasMore: false, running: false, error: errText(error) })
        try { if (reference) reference.release() } catch { /* ignore */ }
        reference = null
      })
    }

    bind()

    return () => {
      alive = false
      if (waitTimer) { clearTimeout(waitTimer); waitTimer = null }
      if (offList) offList()
      if (offEvents) offEvents()
      if (offSession) offSession()
      if (reference) reference.release()
    }
  }, [ctx, sessionId, nonce])

  function loadOlder() {
    const binding = bindingRef.current
    if (!binding) return
    try { Promise.resolve(binding.session.loadOlder()).catch(() => {}) } catch { /* ignore */ }
  }

  return Object.assign({}, state, { loadOlder, retry: () => setNonce(n => n + 1) })
}

function voiceErrorText(error) {
  if (!error) return '语音输入失败'
  const name = error.name || ''
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return '麦克风权限被拒绝；请在系统设置中允许 DeepSeek Harness 使用麦克风。'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return '没有检测到麦克风。'
  if (name === 'NotReadableError' || name === 'TrackStartError') return '麦克风被其他应用占用或暂时不可用。'
  return errText(error)
}

/** Encode 16 kHz mono float samples as the WAV the speech provider expects. */
function encodeVoiceWav(samples) {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const text = (at, value) => { for (let i = 0; i < value.length; i += 1) bytes[at + i] = value.charCodeAt(i) }
  text(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); text(8, 'WAVE'); text(12, 'fmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true)
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true)
  }
  return bytes
}

function voiceBytesToBase64(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}

function voiceDiscard(session) {
  if (!session) return
  try { if (session.recorder && session.recorder.state !== 'inactive') session.recorder.stop() } catch { /* ignore */ }
  try { if (session.stream) session.stream.getTracks().forEach(track => track.stop()) } catch { /* ignore */ }
  try { if (session.audioCtx) { const closing = session.audioCtx.close(); if (closing && closing.catch) closing.catch(() => {}) } } catch { /* ignore */ }
}

async function transcribeRecorded(ctx, api, bytes) {
  let remoteMessage = ''
  // Prefer DSH's built-in voice input capability when its selected provider is ready.
  if (ctx && typeof ctx.get === 'function') {
    try {
      // `remote:<namespace>` is a Cordis associated service. Reading it through
      // the context store avoids the inject requirement that property access
      // (`ctx.remote.speech`) enforces on this optional integration.
      const speech = ctx.get('remote:speech')
      if (speech && typeof speech.catalog === 'function' && typeof speech.transcribe === 'function') {
        const catalogResult = await speech.catalog()
        const catalog = catalogResult && catalogResult.ok ? catalogResult.value : null
        if (catalog === null) {
          remoteMessage = catalogResult && catalogResult.error && catalogResult.error.message
            ? catalogResult.error.message
            : '无法读取 DSH 语音识别状态'
        } else {
          const selection = catalog.selection
          const provider = Array.isArray(catalog.providers)
            ? catalog.providers.find(item => item.id === (selection && selection.providerId))
            : null
          const phase = provider && provider.preparation ? provider.preparation.phase : ''
          if (!provider) {
            remoteMessage = 'DSH 内置语音识别没有选择可用的识别器'
          } else if (phase !== 'ready' && phase !== 'standby' && phase !== 'waking') {
            remoteMessage = `DSH 内置语音识别当前未就绪（${phase || 'unknown'}）`
          } else if (catalog.maxAudioBytes && bytes.length > catalog.maxAudioBytes) {
            remoteMessage = '录音超过 DSH 内置语音识别的大小限制'
          } else {
            const result = await speech.transcribe({
              audioBase64: voiceBytesToBase64(bytes),
              providerId: provider.id,
              language: selection.language,
            }, new AbortController().signal)
            if (result && result.ok && result.value && result.value.text) return result.value.text.trim()
            remoteMessage = result && result.error && result.error.message ? result.error.message : 'DSH 语音识别没有返回文字'
          }
        }
      } else {
        remoteMessage = '当前页面没有加载 DSH 内置语音识别服务（remote:speech）'
      }
    } catch (error) { remoteMessage = errText(error) }
  } else {
    remoteMessage = '当前环境无法访问 DSH 内置语音识别服务'
  }
  // Fallback: the host bridge runs the installed Ark voice skill ASR script.
  try {
    const result = await api.voiceTranscribe(new Blob([bytes], { type: 'audio/wav' }))
    const text = result && typeof result.text === 'string' ? result.text.trim() : ''
    if (text !== '') return text
    throw new Error(remoteMessage || '没有识别到语音内容')
  } catch (error) {
    throw new Error(remoteMessage ? remoteMessage + '；' + errText(error) : errText(error))
  }
}

function useVoiceInput(ctx, api, onText) {
  const [recording, setRecording] = useState(false)
  const [starting, setStarting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState('')
  const sessionRef = useRef(null)
  const timerRef = useRef(null)
  const textRef = useRef(onText)
  const mountedRef = useRef(true)
  textRef.current = onText

  useEffect(() => () => {
    mountedRef.current = false
    if (timerRef.current !== null) { clearInterval(timerRef.current); timerRef.current = null }
    const session = sessionRef.current
    sessionRef.current = null
    voiceDiscard(session)
  }, [])

  async function start() {
    if (recording || busy || starting) return
    setError('')
    setStarting(true)
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function' || typeof MediaRecorder === 'undefined') {
      setError('当前环境不支持语音输入。')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      })
      if (!mountedRef.current) { stream.getTracks().forEach(track => track.stop()); return }
      const AudioCtor = window.AudioContext || window.webkitAudioContext
      const audioCtx = new AudioCtor()
      const recorder = new MediaRecorder(stream)
      const chunks = []
      recorder.ondataavailable = event => { if (event.data && event.data.size > 0) chunks.push(event.data) }
      recorder.start()
      sessionRef.current = { stream, audioCtx, recorder, chunks, startedAt: Date.now() }
      setStarting(false)
      setRecording(true)
      setSeconds(0)
      timerRef.current = setInterval(() => {
        const session = sessionRef.current
        if (!session) return
        const elapsed = Math.floor((Date.now() - session.startedAt) / 1000)
        setSeconds(elapsed)
        if (elapsed >= 120) void stop()
      }, 1000)
    } catch (failure) { setStarting(false); setError(voiceErrorText(failure)) }
  }

  async function stop() {
    const session = sessionRef.current
    if (!session) return
    sessionRef.current = null
    if (timerRef.current !== null) { clearInterval(timerRef.current); timerRef.current = null }
    setRecording(false)
    setBusy(true)
    setError('')
    try {
      const recorder = session.recorder
      if (recorder.state === 'inactive') throw new Error('没有录到声音')
      await new Promise((resolve, reject) => {
        recorder.addEventListener('stop', () => resolve(), { once: true })
        recorder.addEventListener('error', () => reject(new Error('录音失败')), { once: true })
        try { recorder.stop() } catch (failure) { reject(failure) }
      })
      const blob = new Blob(session.chunks, { type: recorder.mimeType || 'audio/webm' })
      if (blob.size === 0) throw new Error('没有录到声音')
      const decoded = await session.audioCtx.decodeAudioData(await blob.arrayBuffer())
      const duration = Math.min(decoded.duration, 120)
      if (!(duration > 0)) throw new Error('没有录到声音')
      const offline = new OfflineAudioContext(1, Math.max(1, Math.floor(duration * 16000)), 16000)
      const source = offline.createBufferSource()
      source.buffer = decoded
      source.connect(offline.destination)
      source.start()
      const rendered = await offline.startRendering()
      const bytes = encodeVoiceWav(rendered.getChannelData(0))
      const text = await transcribeRecorded(ctx, api, bytes)
      if (mountedRef.current) textRef.current(text)
    } catch (failure) {
      if (mountedRef.current) setError(voiceErrorText(failure))
    } finally {
      voiceDiscard(session)
      if (mountedRef.current) { setBusy(false); setSeconds(0) }
    }
  }

  return { recording, starting, busy, seconds, error, start, stop }
}

function AgentDrawer({ roleDef, context, onClearContext, onClose, sendTask, busy, ctx, api, conversationId, onOpenConversation, onResetConversation }) {
  const [question, setQuestion] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)
  const conversation = useCrmConversation(ctx, conversationId)
  const messages = useMemo(() => transcriptOf(conversation.entries), [conversation.entries])
  const chatRef = useRef(null)
  const voice = useVoiceInput(ctx, api, text => {
    setQuestion(previous => previous.trim() === '' ? text : previous.replace(/\s+$/, '') + '\n' + text)
  })

  useEffect(() => {
    const node = chatRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [messages.length, conversation.running])

  function submit() {
    const text = question.trim()
    if (text === '' || busy) return
    sendTask({ prompt: roleDef.askPrompt(text, context), label: text.slice(0, 48) })
    setQuestion('')
  }

  const visible = messages.slice(-40)
  const messageNodes = visible.map(item => {
    if (item.role !== 'assistant') {
      return h('div', { key: item.key, className: 'crmx-msg crmx-msg-user' },
        h('div', { className: 'crmx-msg-role' }, '你'),
        h('div', { className: 'crmx-msg-text' }, short(item.text, 600)))
    }
    const fence = item.text.match(/```[ \t]*crm-analysis(?:-enterprise|-platform)?[ \t]*\r?\n([\s\S]*?)```/)
    const analysis = fence ? parseAnalysis(fence[1]) : null
    const bodyText = analysis ? item.text.replace(fence[0], '').trim() : item.text
    return h('div', { key: item.key, className: 'crmx-msg crmx-msg-assistant' },
      h('div', { className: 'crmx-msg-role' }, 'CRM Agent'),
      bodyText ? h('div', { className: 'crmx-msg-text' }, h(MarkdownLite, { text: bodyText })) : null,
      analysis ? h(AnalysisCard, { value: analysis }) : null)
  })

  let chatBody
  if (!conversationId) {
    chatBody = h('p', { className: 'crmx-muted' }, '还没有对话')
  } else if (conversation.status === 'loading') {
    chatBody = h(Loading, { text: '读取对话记录…' })
  } else if (conversation.status === 'error') {
    chatBody = h(React.Fragment, null,
      h('div', { className: 'crmx-notice crmx-notice-error' }, '读取对话失败：' + conversation.error),
      h(Btn, { small: true, onClick: conversation.retry }, '重试读取'))
  } else if (messages.length === 0) {
    chatBody = h('p', { className: 'crmx-muted' }, '还没有消息')
  } else {
    chatBody = messageNodes
  }

  return h('aside', { className: 'crmx-agent', 'aria-label': 'CRM Agent 面板' },
    h('div', { className: 'crmx-agent-head' },
      h('div', null,
        h('div', { className: 'crmx-agent-eyebrow' }, 'CRM AGENT'),
        h('h2', { className: 'crmx-agent-title' }, '分析 · 推荐 · 追问')),
      h('button', { type: 'button', className: 'crmx-icon-btn', onClick: onClose, 'aria-label': '关闭 Agent 面板' }, '×')),
    h('div', { className: 'crmx-agent-scroll' },
      h('div', { className: 'crmx-agent-context' },
      context
        ? h(React.Fragment, null,
          h('span', null, '当前上下文：', h('strong', null, context.label || (context.kind + ' #' + context.id))),
          h(Btn, { small: true, onClick: onClearContext, title: '取消选中当前记录' }, '取消选中'))
        : h('span', { className: 'crmx-muted' }, '未选中记录')),
    h('div', { className: 'crmx-agent-block crmx-chat-block' },
      h('div', { className: 'crmx-chat-head' },
        h('h3', { className: 'crmx-agent-section' }, '与 CRM 助手对话'),
        h('div', { className: 'crmx-btnrow' },
          conversationId ? h(Btn, { small: true, onClick: onOpenConversation }, '打开完整对话') : null,
          conversationId ? h(Btn, { small: true, disabled: busy, onClick: () => setConfirmReset(true) }, '新话题') : null)),
      h('div', { className: 'crmx-chat', ref: chatRef, 'aria-live': 'polite' },
        chatBody,
        conversation.running ? h('div', { className: 'crmx-typing' }, h(Spinner), 'Agent 正在思考…') : null,
        messages.length > visible.length ? h('p', { className: 'crmx-muted' }, '仅显示最近 40 条') : null),
      conversation.hasMore ? h(Btn, { small: true, onClick: conversation.loadOlder }, '加载更早的消息') : null,
      conversation.status === 'ready' && conversation.error ? h('p', { className: 'crmx-muted' }, '最近一次模型错误：' + conversation.error) : null,
      h(TextArea, {
        rows: 3, value: question, placeholder: '继续追问（Enter 发送，Shift+Enter 换行）',
        'aria-label': 'Agent 提问输入', onChange: setQuestion,
        onKeyDown: event => {
          if (event.key !== 'Enter' || event.shiftKey) return
          if (event.nativeEvent && event.nativeEvent.isComposing) return
          if (busy || voice.recording || voice.busy || voice.starting) return
          event.preventDefault()
          if (question.trim() !== '') submit()
        },
      }),
      h('div', { className: 'crmx-agent-buttons' },
        h(Btn, { small: true, disabled: busy || voice.busy || voice.starting, title: voice.recording ? '停止录音并转写' : '语音输入', onClick: () => { if (voice.recording) voice.stop(); else voice.start() } },
          voice.busy ? '转写中…' : voice.recording ? '停止并转写' : voice.starting ? '等待麦克风…' : '语音输入'),
        h(Btn, { kind: 'primary', small: true, disabled: busy || voice.recording || voice.busy || voice.starting || question.trim() === '', onClick: submit }, busy ? '发送中…' : '发送')),
      voice.recording ? h('p', { className: 'crmx-muted' }, '录音中 ' + voice.seconds + ' 秒') : null,
      voice.error ? h('p', { className: 'crmx-muted crmx-voice-error' }, voice.error) : null),
    confirmReset ? h(ConfirmDialog, {
      title: '开始新话题',
      message: '将从这个账号当前的 CRM 助手会话切换到新会话。旧会话仍保留在 DSH 侧边栏的会话列表中，不会被删除。确认开始新话题吗？',
      confirmLabel: '开始新话题', busy,
      onConfirm: () => { setConfirmReset(false); onResetConversation() },
      onClose: () => setConfirmReset(false),
    }) : null))
}

class CrmBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }
  static getDerivedStateFromError(error) {
    return { error }
  }
  componentDidCatch(error) {
    try { console.error('crmx: panel render failed', error) } catch { /* noop */ }
  }
  render() {
    if (this.state.error) {
      return h('div', { className: 'crmx-notice crmx-notice-error', role: 'alert' },
        h('span', { className: 'crmx-notice-text' }, 'CRM 面板渲染失败：' + errText(this.state.error) + '。请刷新页面重试。'),
        h(Btn, { small: true, onClick: () => this.setState({ error: null }) }, '重试'))
    }
    return this.props.children
  }
}

// --------------------------------------------------------------------------
// Workbench shell
// --------------------------------------------------------------------------

function CrmWorkbench({ state, api, ctx, roleDef, wsId, onRefresh, onLogout, slotProps }) {
  const [tab, setTab] = useState(roleDef.tabs[0].id)
  const [context, setContext] = useState(null)
  const [agentOpen, setAgentOpen] = useState(false)
  const [notice, notify, clearNotice] = useNotice()
  const [conversationId, setConversationId] = useState(() => readConversationId(roleDef, state.user))
  const [busy, setBusy] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)

  useEffect(() => { setContext(null) }, [tab])

  useEffect(() => {
    if (!agentOpen) return undefined
    const onPointerDown = event => {
      const target = event.target
      if (!target || typeof target.closest !== 'function') return
      if (target.closest('.crmx-agent')) return
      if (target.closest('[data-crmx-agent-toggle]')) return
      if (target.closest('[data-crmx-record]')) return
      // Dialog interactions (商机/客户详情、确认框) belong to the record flow:
      // closing a detail dialog must not also dismiss the Agent drawer.
      if (target.closest('.crmx-modal-backdrop')) return
      setAgentOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [agentOpen])

  function openSession(sessionId) {
    try { ctx.uiWorkspace.openSession(sessionId) } catch (error) { notify('error', '无法打开会话：' + errText(error)) }
  }

  async function sendTask({ prompt }) {
    if (busy) return
    setAgentOpen(true)
    setBusy(true)
    try {
      let result = null
      if (conversationId) {
        try {
          result = await api.startTask(prompt, wsId, conversationId, undefined)
        } catch (error) {
          if (error && error.code === 'continuation_unavailable') {
            // The stored conversation vanished (deleted / invalid). Start a
            // fresh one once, without losing the current prompt.
            writeConversationId(roleDef, state.user, null)
            setConversationId(null)
            result = null
          } else {
            throw error
          }
        }
      }
      if (!result) {
        const title = roleDef.title + ' · ' + (state.user && state.user.username ? state.user.username : 'CRM')
        result = await api.startTask(prompt, wsId, undefined, title)
      }
      if (!result || !result.sessionId) throw new Error('CRM 助手会话没有返回 sessionId')
      if (result.sessionId !== conversationId) {
        setConversationId(result.sessionId)
        writeConversationId(roleDef, state.user, result.sessionId)
      }
      notify('success', '已发送到 CRM 助手对话。')
    } catch (error) {
      notify('error', errText(error))
    } finally {
      setBusy(false)
    }
  }

  function openFullConversation() {
    if (conversationId) openSession(conversationId)
  }

  function resetConversation() {
    writeConversationId(roleDef, state.user, null)
    setConversationId(null)
    notify('info', '已开始新话题。下一条问题会创建新的 CRM 助手会话。')
  }

  async function doLogout() {
    try { await api.logout() } catch { /* the UI still returns to the login screen */ }
    await onLogout()
  }

  const bodyProps = {
    state, api, ctx, roleDef, tab, setTab, context, setContext,
    notify, openTask: sendTask, openAgent: () => setAgentOpen(true),
    agentOpen, busy,
  }

  return h('div', { className: 'crmx-page' },
    h('style', null, CRMX_CSS),
    h('div', { className: 'crmx-inner' },
      h('header', { className: 'crmx-top' },
        h('div', { className: 'crmx-brand' },
          h('span', { className: 'crmx-brand-mark' }, h(roleDef.SidebarIcon, { size: 26, active: true })),
          h('div', null,
            h('div', { className: 'crmx-eyebrow' }, 'CRM · ' + (state.roleLabel || roleDef.title)),
            h('h1', { className: 'crmx-title' }, roleDef.title))),
        h('div', { className: 'crmx-top-actions' },
          h(Btn, { kind: 'ghost', 'data-crmx-agent-toggle': 'true', onClick: () => setAgentOpen(open => !open), 'aria-pressed': agentOpen, title: '打开 Agent 面板' }, '问 Agent…'),
          h('span', { className: 'crmx-user' },
            h('span', { className: 'crmx-user-name' }, state.user ? state.user.username : '—'),
            h(Badge, null, state.user ? state.user.role : ''),
            state.user && state.user.tenant_name ? h('span', { className: 'crmx-muted' }, state.user.tenant_name) : null),
          h(Btn, { kind: 'ghost', small: true, onClick: () => setAccountOpen(true) }, '账户'),
          h(Btn, { kind: 'ghost', small: true, onClick: doLogout }, '退出'))),
      h('nav', { className: 'crmx-tabs', 'aria-label': roleDef.title + '导航' },
        roleDef.tabs.map(item => h('button', {
          key: item.id, type: 'button', className: 'crmx-tab' + (tab === item.id ? ' crmx-tab-active' : ''),
          'aria-current': tab === item.id ? 'page' : undefined, onClick: () => setTab(item.id),
        }, item.label))),
      notice ? h('div', { className: 'crmx-toast-layer' }, h(Notice, { notice, onClose: clearNotice })) : null,
      state.insecureHttp ? h('div', { className: 'crmx-notice crmx-notice-error' },
        '当前 CRM 地址是明文 HTTP，登录密码与令牌会在网络上明文传输；建议改用 HTTPS。') : null,
      h('div', { className: 'crmx-body' },
        h('main', { className: 'crmx-main' }, h(CrmBoundary, null, h(roleDef.Body, bodyProps))),
        agentOpen ? h(CrmBoundary, null, h(AgentDrawer, {
          roleDef, context, onClearContext: () => setContext(null), onClose: () => setAgentOpen(false), sendTask, busy, ctx, api, conversationId,
          onOpenConversation: openFullConversation, onResetConversation: resetConversation,
        })) : null),
      h(AccountModal, {
        open: accountOpen, onClose: () => setAccountOpen(false), api, state, notify, onLogout: doLogout, onRefresh,
      })))
}

function AccountModal({ open, onClose, api, state, notify, onLogout, onRefresh }) {
  const [username, setUsername] = useState(state.user ? state.user.username : '')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) {
      setUsername(state.user ? state.user.username : '')
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); setError('')
    }
  }, [open])

  if (!open) return null

  async function saveProfile(event) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      await api.op('update_profile', { username })
      notify('success', '用户名已更新。')
      await onRefresh()
    } catch (failure) { setError(errText(failure)) } finally { setBusy(false) }
  }

  async function savePassword(event) {
    event.preventDefault()
    if (newPassword !== confirmPassword) { setError('两次输入的新密码不一致'); return }
    setBusy(true); setError('')
    try {
      await api.op('change_password', { current_password: currentPassword, new_password: newPassword })
      notify('success', '密码已修改，请使用新密码重新登录。')
      onClose()
      await onLogout()
    } catch (failure) { setError(errText(failure)) } finally { setBusy(false) }
  }

  return h(Modal, { title: '账户', onClose: busy ? undefined : onClose },
    h('form', { className: 'crmx-form', onSubmit: saveProfile },
      h(Field, { label: '用户名', required: true, hint: '1–50 个字符' },
        h(Input, { value: username, onChange: setUsername, required: true, maxLength: 50, autoComplete: 'username' })),
      h('div', { className: 'crmx-form-actions' }, h(Btn, { kind: 'primary', type: 'submit', disabled: busy }, '保存用户名'))),
    h('hr', { className: 'crmx-hr' }),
    h('form', { className: 'crmx-form', onSubmit: savePassword },
      h(Field, { label: '当前密码', required: true }, h(Input, { type: 'password', value: currentPassword, onChange: setCurrentPassword, required: true, autoComplete: 'current-password' })),
      h(Field, { label: '新密码', required: true, hint: '6–72 个字符，不能与旧密码相同' }, h(Input, { type: 'password', value: newPassword, onChange: setNewPassword, required: true, autoComplete: 'new-password' })),
      h(Field, { label: '确认新密码', required: true }, h(Input, { type: 'password', value: confirmPassword, onChange: setConfirmPassword, required: true, autoComplete: 'new-password' })),
      error ? h('div', { className: 'crmx-notice crmx-notice-error', role: 'alert' }, error) : null,
      h('div', { className: 'crmx-form-actions' }, h(Btn, { kind: 'primary', type: 'submit', disabled: busy }, busy ? '保存中…' : '修改密码'))))
}

// --------------------------------------------------------------------------
// Root component and plugin entry
// --------------------------------------------------------------------------

function CrmApp({ ctx, roleDef, slotProps }) {
  const api = useMemo(() => createCrmApi(roleDef), [])
  const [state, setState] = useState(null)
  const [stateError, setStateError] = useState('')

  const useWorkspaces = slotProps && typeof slotProps.useWorkspaces === 'function' ? slotProps.useWorkspaces : null
  const workspaceSnapshot = useWorkspaces ? useWorkspaces(snapshot => snapshot) : null
  const wsId = workspaceSnapshot && workspaceSnapshot.items && workspaceSnapshot.items[0]
    ? workspaceSnapshot.items[0].workspaceId
    : undefined

  const refresh = useCallback(async () => {
    try {
      const next = await api.state()
      setState(next)
      setStateError('')
    } catch (error) {
      setStateError(errText(error))
      setState(prev => prev || { configured: true, loggedIn: false, pluginId: roleDef.pluginId, panelTitle: roleDef.title })
    }
  }, [api])

  useEffect(() => { refresh() }, [refresh])

  if (state === null) {
    return h('div', { className: 'crmx-page' }, h('style', null, CRMX_CSS),
      h('div', { className: 'crmx-inner' }, h('div', { className: 'crmx-center' },
        stateError ? h(ErrorBlock, { message: stateError, onRetry: refresh }) : h(Loading, { text: '正在读取 CRM 会话…' }))))
  }

  if (!state.configured) {
    return h('div', { className: 'crmx-page' }, h('style', null, CRMX_CSS),
      h('div', { className: 'crmx-inner' }, h(CrmConfigScreen, { state, refresh })))
  }

  if (!state.loggedIn) {
    return h('div', { className: 'crmx-page' }, h('style', null, CRMX_CSS),
      h('div', { className: 'crmx-inner' }, h(CrmAuthScreen, { state, roleDef, api, onDone: refresh, refresh })))
  }

  const tenantBlocked = state.tenantStatus !== null && state.tenantStatus !== undefined && state.tenantStatus !== 1

  if (tenantBlocked) {
    return h('div', { className: 'crmx-page' }, h('style', null, CRMX_CSS),
      h('div', { className: 'crmx-inner' }, h(CrmStatusScreen, { state, roleDef, api, refresh, onLogout: async () => { await api.logout().catch(() => {}); await refresh() } })))
  }

  return h(React.Fragment, null,
    stateError ? h('div', { className: 'crmx-page' }, h('style', null, CRMX_CSS),
      h('div', { className: 'crmx-inner' }, h('div', { className: 'crmx-notice crmx-notice-error', role: 'alert' }, stateError))) : null,
    h(CrmWorkbench, { state, api, ctx, roleDef, wsId, onRefresh: refresh, onLogout: refresh, slotProps }))
}

function createCrmClientPlugin(roleDef) {
  return {
    inject: ['slots', 'uiWorkspace', 'sessions'],

    apply(ctx) {
      function Main(props) {
        return h(CrmApp, { ctx, roleDef, slotProps: props })
      }
      function SidebarIcon(props) {
        return h(roleDef.SidebarIcon, { size: props.size || 18, active: !!props.active })
      }
      function Fence(props) {
        return h(AnalysisFence, { code: props.code, children: props.children })
      }

      ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main', key: roleDef.panelId,
      }, Main)), 'crmx: main panel')

      ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist', id: roleDef.panelId, order: roleDef.sidebarOrder || 60,
        label: () => roleDef.title,
      }, SidebarIcon)), 'crmx: sidebar entry')

      ctx.effect(() => ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
        name: 'conversation.chat.markdown.fence', key: roleDef.fenceLang || 'crm-analysis',
        id: roleDef.packageName + ':analysis-fence',
      }, Fence)), 'crmx: crm-analysis fence')
    },
  }
}

const CRMX_CSS = `
  .crmx-page {
    height: 100%;
    overflow-y: auto;
    box-sizing: border-box;
    color: var(--dsw-alias-label-primary);
    padding: 0 clamp(16px, 4vw, 40px);
  }
  .crmx-inner {
    max-width: 1280px;
    margin: 0 auto;
    padding-bottom: 48px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    font-size: 13px;
    line-height: 20px;
    container-type: inline-size;
    container-name: crmxpage;
  }
  .crmx-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    padding-top: calc(26px + var(--dsh-frame-top-clearance, 0px));
  }
  .crmx-brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .crmx-brand-mark {
    flex: none; width: 40px; height: 40px; display: inline-flex; align-items: center; justify-content: center;
    box-sizing: border-box; border-radius: 10px; border: 0.5px solid var(--dsw-alias-border-l2);
    background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-brand-primary);
  }
  .crmx-eyebrow { font-size: 11px; line-height: 16px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
  .crmx-title { margin: 2px 0 0; font-size: 20px; line-height: 28px; font-weight: 500; }
  .crmx-subtitle { margin: 2px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
  .crmx-top-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
  .crmx-user { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
  .crmx-user-name { font-weight: 500; color: var(--dsw-alias-label-primary); }
  .crmx-muted { color: var(--dsw-alias-label-secondary); }
  .crmx-tabs { display: flex; flex-wrap: wrap; gap: 2px; border-bottom: 0.5px solid var(--dsw-alias-border-l1); }
  .crmx-tab {
    appearance: none; font: inherit; font-size: 13px; line-height: 20px; padding: 8px 12px; cursor: pointer;
    border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary);
  }
  .crmx-tab:hover { color: var(--dsw-alias-label-primary); }
  .crmx-tab-active { color: var(--dsw-alias-label-primary); border-bottom-color: var(--dsw-alias-brand-primary); }
  .crmx-body { display: flex; align-items: flex-start; gap: 16px; min-width: 0; }
  .crmx-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 14px; }
  .crmx-card { border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 12px; padding: 14px; background: var(--dsw-alias-bg-layer-1); min-width: 0; }
  .crmx-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 10px; flex-wrap: wrap; }
  .crmx-card-title { margin: 0; font-size: 14px; line-height: 22px; font-weight: 500; }
  .crmx-card-sub { margin: 2px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
  .crmx-card-actions { display: flex; gap: 6px; flex-wrap: wrap; }
  .crmx-btn {
    appearance: none; font: inherit; font-size: 13px; line-height: 18px; box-sizing: border-box;
    display: inline-flex; align-items: center; justify-content: center; gap: 4px;
    height: 32px; padding: 0 12px; border-radius: 8px; cursor: pointer; white-space: nowrap;
    border: 0.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  }
  .crmx-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
  .crmx-btn:disabled { cursor: default; opacity: 0.45; }
  .crmx-btn-primary { background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); border-color: transparent; }
  .crmx-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-brand-primary); opacity: 0.92; }
  .crmx-btn-ghost { background: transparent; }
  .crmx-btn-danger { color: var(--dsw-alias-state-error-primary); }
  .crmx-btn-sm { height: 26px; padding: 0 8px; font-size: 12px; line-height: 16px; }
  .crmx-icon-btn { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 18px; line-height: 1; padding: 4px 6px; cursor: pointer; border-radius: 6px; }
  .crmx-icon-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
  .crmx-btn:focus-visible, .crmx-input:focus-visible, .crmx-select:focus-visible, .crmx-tab:focus-visible, .crmx-task:focus-visible, .crmx-icon-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
  .crmx-input, .crmx-select {
    font: inherit; font-size: 13px; line-height: 18px; box-sizing: border-box; width: 100%;
    height: 32px; padding: 0 9px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 8px;
    background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
  }
  .crmx-textarea { height: auto; padding: 7px 9px; resize: vertical; min-height: 64px; }
  .crmx-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .crmx-field-label { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
  .crmx-field-hint { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
  .crmx-required { color: var(--dsw-alias-state-error-primary); }
  .crmx-form { display: flex; flex-direction: column; gap: 10px; }
  .crmx-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; }
  .crmx-field-full { grid-column: 1 / -1; }
  .crmx-form-actions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
  .crmx-form-group { display: flex; flex-direction: column; gap: 6px; }
  .crmx-form-group > h3 { margin: 0; font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
  .crmx-checklist { display: flex; flex-wrap: wrap; gap: 4px 12px; max-height: 160px; overflow-y: auto; padding: 4px 0; }
  .crmx-check { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; line-height: 18px; }
  .crmx-notice {
    display: flex; align-items: flex-start; gap: 8px; box-sizing: border-box; padding: 8px 12px;
    border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1);
    font-size: 13px; line-height: 20px; overflow-wrap: anywhere;
  }
  .crmx-notice-error { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 35%, transparent); color: var(--dsw-alias-state-error-primary); }
  .crmx-voice-error { color: var(--dsw-alias-state-error-primary); }
  .crmx-notice-success { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 35%, transparent); }
  .crmx-notice-text { flex: 1; min-width: 0; }
  .crmx-toast-layer { position: fixed; top: 16px; right: 16px; z-index: 2000; width: min(420px, calc(100vw - 32px)); }
  .crmx-toast-layer .crmx-notice { background: var(--dsw-alias-bg-overlay); box-shadow: 0 8px 24px color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent); }
  .crmx-loading { display: flex; align-items: center; gap: 8px; padding: 12px 0; color: var(--dsw-alias-label-secondary); }
  .crmx-spinner { display: inline-block; width: 14px; height: 14px; flex: none; box-sizing: border-box; border-radius: 50%; border: 2px solid var(--dsw-alias-border-l2); border-top-color: var(--dsw-alias-brand-primary); animation: crmx-spin 900ms linear infinite; }
  @keyframes crmx-spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .crmx-spinner { animation-duration: 3s; } }
  .crmx-empty { padding: 26px 12px; text-align: center; color: var(--dsw-alias-label-secondary); }
  .crmx-empty-title { margin: 0 0 4px; font-size: 13px; color: var(--dsw-alias-label-primary); }
  .crmx-empty-hint { margin: 0; font-size: 12px; line-height: 18px; }
  .crmx-stateblock { border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 12px; padding: 14px; background: var(--dsw-alias-bg-layer-1); display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .crmx-stateblock p { margin: 4px 0 0; }
  .crmx-center { min-height: 40vh; display: flex; align-items: center; justify-content: center; padding-top: calc(24px + var(--dsh-frame-top-clearance, 0px)); }
  .crmx-auth { min-height: 70vh; display: flex; align-items: center; justify-content: center; padding: calc(24px + var(--dsh-frame-top-clearance, 0px)) 0 32px; }
  .crmx-auth-card { width: min(460px, 100%); box-sizing: border-box; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 14px; padding: 28px; background: var(--dsw-alias-bg-layer-1); }
  .crmx-auth-eyebrow { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
  .crmx-auth-title { margin: 6px 0 8px; font-size: 22px; line-height: 30px; font-weight: 500; }
  .crmx-auth-lead { margin: 0 0 16px; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); white-space: pre-line; }
  .crmx-auth-foot { margin: 4px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); white-space: pre-line; }
  .crmx-auth-base { display: block; margin-top: 4px; }
  .crmx-auth-hint { margin: 12px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
  .crmx-auth-actions { margin-top: 12px; display: flex; gap: 8px; }
  .crmx-stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
  .crmx-stat { border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 10px; padding: 12px 14px; background: var(--dsw-alias-bg-layer-1); min-width: 0; }
  .crmx-stat-label { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
  .crmx-stat-value { margin-top: 4px; font-size: 20px; line-height: 28px; font-weight: 500; overflow-wrap: anywhere; }
  .crmx-stat-hint { margin-top: 3px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
  .crmx-two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; align-items: start; }
  .crmx-chart-row { display: flex; flex-direction: column; gap: 8px; }
  .crmx-chart-line { display: grid; grid-template-columns: minmax(80px, 140px) minmax(0, 1fr) auto; align-items: center; gap: 10px; font-size: 12px; line-height: 18px; }
  .crmx-chart-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .crmx-chart-track { height: 8px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
  .crmx-chart-bar { height: 100%; border-radius: 999px; background: var(--dsw-alias-brand-primary); min-width: 2px; }
  .crmx-chart-value { white-space: nowrap; color: var(--dsw-alias-label-secondary); }
  .crmx-table-wrap { overflow-x: auto; }
  .crmx-table { width: 100%; border-collapse: collapse; font-size: 12px; line-height: 18px; }
  .crmx-table th { text-align: left; font-weight: 500; color: var(--dsw-alias-label-secondary); padding: 7px 8px; border-bottom: 0.5px solid var(--dsw-alias-border-l2); white-space: nowrap; }
  .crmx-table td { padding: 8px; border-bottom: 0.5px solid var(--dsw-alias-border-l1); vertical-align: top; overflow-wrap: anywhere; }
  .crmx-table tr:last-child td { border-bottom: 0; }
  .crmx-row-click { cursor: pointer; }
  .crmx-row-click:hover { background: var(--dsw-alias-bg-layer-2); }
  .crmx-right { text-align: right; }
  .crmx-badge { display: inline-flex; align-items: center; box-sizing: border-box; padding: 1px 7px; border-radius: 999px; border: 0.5px solid var(--dsw-alias-border-l2); font-size: 11px; line-height: 18px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
  .crmx-badge-brand { color: var(--dsw-alias-brand-primary); }
  .crmx-badge-success { color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 30%, transparent); }
  .crmx-badge-warn { color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, transparent); }
  .crmx-badge-error { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent); }
  .crmx-kv { margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px 16px; }
  .crmx-kv-row { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  .crmx-kv dt { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
  .crmx-kv dd { margin: 0; overflow-wrap: anywhere; }
  .crmx-modal-backdrop { position: fixed; inset: 0; z-index: 1000; background: color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent); display: flex; align-items: flex-start; justify-content: center; padding: 48px 16px 32px; overflow-y: auto; }
  .crmx-modal { width: min(560px, 100%); box-sizing: border-box; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 14px; background: var(--dsw-alias-bg-overlay); box-shadow: 0 12px 40px color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent); display: flex; flex-direction: column; }
  .crmx-modal-wide { width: min(880px, 100%); }
  .crmx-modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px 18px 10px; }
  .crmx-modal-headtext { min-width: 0; }
  .crmx-modal-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 500; }
  .crmx-modal-sub { margin: 3px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
  .crmx-modal-body { padding: 6px 18px 16px; display: flex; flex-direction: column; gap: 12px; }
  .crmx-modal-foot { padding: 10px 18px 16px; display: flex; justify-content: flex-end; gap: 8px; border-top: 0.5px solid var(--dsw-alias-border-l1); }
  .crmx-btnrow { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .crmx-agent {
    position: fixed; top: calc(72px + var(--dsh-frame-top-clearance, 0px)); right: clamp(12px, 2vw, 24px); bottom: 16px;
    width: min(640px, calc(100vw - 32px)); box-sizing: border-box;
    border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-overlay);
    padding: 14px; display: flex; flex-direction: column; gap: 12px; overflow: hidden; z-index: 900;
    box-shadow: 0 12px 40px color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent);
  }
  .crmx-btn[aria-pressed="true"] { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); }
  .crmx-agent-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
  .crmx-agent-scroll { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 12px; overflow: hidden; }
  .crmx-agent-scroll > * { flex-shrink: 0; }
  .crmx-agent-scroll > .crmx-chat-block { flex: 1 1 auto; min-height: 0; }
  .crmx-chat-block > * { flex-shrink: 0; }
  .crmx-chat-block > .crmx-chat { flex: 1 1 auto; min-height: 110px; max-height: none; }
  .crmx-agent-eyebrow { font-size: 10px; letter-spacing: 0.08em; color: var(--dsw-alias-label-secondary); }
  .crmx-agent-title { margin: 2px 0 0; font-size: 15px; line-height: 22px; font-weight: 500; }
  .crmx-agent-context { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; line-height: 18px; padding: 8px 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2); overflow-wrap: anywhere; }
  .crmx-agent-context > span { min-width: 0; }
  .crmx-agent-block { display: flex; flex-direction: column; gap: 6px; }
  .crmx-agent-section { margin: 0; font-size: 11px; line-height: 16px; font-weight: 500; color: var(--dsw-alias-label-secondary); letter-spacing: 0.02em; }
  .crmx-task { appearance: none; font: inherit; text-align: left; cursor: pointer; display: flex; flex-direction: column; gap: 2px; align-items: flex-start; padding: 8px 10px; border-radius: 8px; border: 0.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
  .crmx-task:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); }
  .crmx-task:disabled { opacity: 0.5; cursor: default; }
  .crmx-task-label { font-size: 12px; line-height: 18px; font-weight: 500; }
  .crmx-task-hint { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
  .crmx-agent-buttons { display: flex; gap: 6px; flex-wrap: wrap; }
  .crmx-agent-foot { margin: 0; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
  .crmx-recent { display: flex; flex-direction: column; gap: 6px; }
  .crmx-recent-item { display: flex; flex-direction: column; gap: 4px; padding: 7px 8px; border-radius: 8px; border: 0.5px solid var(--dsw-alias-border-l1); }
  .crmx-recent-main { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
  .crmx-recent-label { font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }
  .crmx-recent-time { flex: none; font-size: 10px; color: var(--dsw-alias-label-secondary); }
  .crmx-pager { display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-top: 10px; font-size: 12px; flex-wrap: wrap; }
  .crmx-chat-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .crmx-chat { display: flex; flex-direction: column; gap: 8px; min-height: 110px; max-height: min(42vh, 420px); overflow-y: auto; padding: 8px; border: 0.5px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); }
  .crmx-msg { border-radius: 12px; padding: 8px 10px; font-size: 12px; line-height: 18px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .crmx-msg-user { align-self: flex-end; max-width: 84%; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-1)); border: 0.5px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, var(--dsw-alias-border-l1)); border-bottom-right-radius: 4px; }
  .crmx-msg-assistant { align-self: stretch; background: var(--dsw-alias-bg-layer-2); border: 0.5px solid var(--dsw-alias-border-l1); border-bottom-left-radius: 4px; }
  .crmx-msg-role { font-size: 10px; line-height: 14px; letter-spacing: 0.04em; color: var(--dsw-alias-label-secondary); margin-bottom: 2px; }
  .crmx-msg-user .crmx-msg-role { color: color-mix(in srgb, var(--dsw-alias-brand-primary) 65%, var(--dsw-alias-label-secondary)); }
  .crmx-msg-text { white-space: pre-wrap; overflow-wrap: anywhere; }
  .crmx-typing { display: flex; align-items: center; gap: 6px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
  .crmx-md { display: flex; flex-direction: column; gap: 4px; }
  .crmx-md p { margin: 0; }
  .crmx-md h3, .crmx-md h4, .crmx-md h5, .crmx-md h6 { margin: 2px 0 0; font-weight: 600; line-height: 1.4; font-size: 12px; }
  .crmx-md h3 { font-size: 14px; }
  .crmx-md h4 { font-size: 13px; }
  .crmx-md ul, .crmx-md ol { margin: 0; padding-left: 18px; }
  .crmx-md li { margin: 2px 0; }
  .crmx-md blockquote { margin: 2px 0; padding: 2px 8px; border-left: 2px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); }
  .crmx-md pre { margin: 2px 0; padding: 8px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); overflow-x: auto; white-space: pre; }
  .crmx-md pre code { padding: 0; background: transparent; font-size: 11px; }
  .crmx-md-code-inline { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; padding: 0 4px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2); }
  .crmx-md-table-wrap { overflow-x: auto; }
  .crmx-md-table { width: 100%; border-collapse: collapse; font-size: 11px; line-height: 16px; }
  .crmx-md-table th, .crmx-md-table td { border: 0.5px solid var(--dsw-alias-border-l2); padding: 3px 6px; text-align: left; vertical-align: top; }
  .crmx-md-table th { background: var(--dsw-alias-bg-layer-2); font-weight: 500; }
  .crmx-md a { color: var(--dsw-alias-brand-primary); word-break: break-all; }
  .crmx-md hr { border: 0; border-top: 0.5px solid var(--dsw-alias-border-l1); margin: 4px 0; width: 100%; }
  .crmx-hr { border: 0; border-top: 0.5px solid var(--dsw-alias-border-l1); margin: 4px 0; width: 100%; }
  .crmx-toolbar { display: flex; align-items: flex-end; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
  .crmx-toolbar .crmx-field { flex: 1 1 180px; }
  .crmx-chip-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .crmx-clickable { cursor: pointer; }
  .crmx-clickable:hover { text-decoration: underline; }
  .crmx-analysis { border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 12px; padding: 12px 14px; background: var(--dsw-alias-bg-layer-1); display: flex; flex-direction: column; gap: 8px; color: var(--dsw-alias-label-primary); }
  .crmx-analysis-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; }
  .crmx-analysis-eyebrow { font-size: 10px; letter-spacing: 0.08em; color: var(--dsw-alias-brand-primary); }
  .crmx-analysis-title { margin: 0; font-size: 14px; line-height: 22px; font-weight: 500; }
  .crmx-analysis-verdict { margin: 0; font-size: 13px; line-height: 20px; }
  .crmx-analysis-block h5 { margin: 0 0 4px; font-size: 11px; line-height: 16px; font-weight: 500; color: var(--dsw-alias-label-secondary); letter-spacing: 0.02em; }
  .crmx-analysis-block ul, .crmx-analysis-block ol { margin: 0; padding-left: 18px; font-size: 12px; line-height: 18px; display: flex; flex-direction: column; gap: 2px; }
  .crmx-analysis-source { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 999px; border: 0.5px solid var(--dsw-alias-border-l2); font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
  .crmx-analysis-missing { color: var(--dsw-alias-state-warn-primary); }
  .crmx-kanban { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(220px, 1fr); gap: 10px; overflow-x: auto; padding-bottom: 6px; align-items: start; }
  .crmx-kanban-col { border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-base); padding: 10px; display: flex; flex-direction: column; gap: 8px; min-width: 0; min-height: 64px; }
  .crmx-kanban-head { display: flex; flex-direction: column; gap: 2px; }
  .crmx-kanban-name { font-size: 12px; line-height: 18px; font-weight: 500; }
  .crmx-kanban-meta { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
  .crmx-opp-card { text-align: left; appearance: none; font: inherit; cursor: pointer; display: flex; flex-direction: column; gap: 4px; padding: 9px 10px; border-radius: 8px; border: 0.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
  .crmx-opp-card:hover { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); }
  .crmx-kanban-col.crmx-kanban-over { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); }
  .crmx-opp-card[draggable="true"] { cursor: grab; }
  .crmx-opp-card:active { cursor: grabbing; }
  .crmx-opp-moving { opacity: 0.45; }
  .crmx-opp-name { font-size: 12px; line-height: 18px; font-weight: 500; overflow-wrap: anywhere; }
  .crmx-opp-amount { font-size: 13px; line-height: 18px; }
  .crmx-opp-meta { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
  .crmx-detail-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  .crmx-section-title { margin: 0 0 6px; font-size: 12px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
  .crmx-followup { border: 0.5px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; }
  .crmx-followup-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .crmx-followup-content { white-space: pre-line; overflow-wrap: anywhere; }
  @container crmxpage (max-width: 920px) {
    .crmx-two-col, .crmx-detail-grid { grid-template-columns: 1fr; }
    .crmx-form-grid { grid-template-columns: 1fr; }
  }
  @media (max-width: 720px) {
    .crmx-top { flex-direction: column; }
    .crmx-top-actions { justify-content: flex-start; }
  }
`
