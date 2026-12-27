/**
 * Host-side smoke test for the three generated CRM DSH bundles.
 *
 * It starts a tiny fake CRM HTTP server implementing the endpoints used by the
 * plugins, mounts each plugin's Host half against a fake DSH context, then
 * drives the plugin's own HTTP API and agent tools end to end.
 *
 * Run: node dsh-plugins/test/host-smoke.mjs
 */

import http from 'node:http'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'

// ---------------------------------------------------------------------------
// Fake CRM
// ---------------------------------------------------------------------------

const PASSWORD = 'pw'
const USERS = {
  seller: { id: 2, username: 'seller', role: 'SELLER', tenant_id: 1, tenant_status: 1, tenant_name: 'North', is_deleted: 0 },
  manager: { id: 3, username: 'manager', role: 'MANAGER', tenant_id: 1, tenant_status: 1, tenant_name: 'North', is_deleted: 0 },
  admin: { id: 4, username: 'admin', role: 'ADMIN', tenant_id: 1, tenant_status: 1, tenant_name: 'North', is_deleted: 0 },
  waiting: { id: 6, username: 'waiting', role: 'ADMIN', tenant_id: 3, tenant_status: 0, tenant_name: 'PendingCo', is_deleted: 0 },
}

const state = {
  logins: 0,
  tokenLifeSeconds: 900,
  invalidateNextAuth: false,
  requests: [],
  tokens: new Map(),
  tenant: { id: 1, name: 'North', status: 1, api_key: 'SECRET-SHOULD-NOT-LEAK', api_key_configured: true, created_at: '2026-12-01T10:00:00', updated_at: '2026-12-02T10:00:00' },
  customers: [{ id: 1, tenant_id: 1, owner_id: 2, name: '云杉科技', industry: '软件', scale: 'Medium', contact_info: '0755-1234', address: '深圳' }],
}

function makeToken(user, plugin) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({
    sub: String(user.id), username: user.username, role: user.role, tenant_id: user.tenant_id,
    aud: 'crm-dsh', dsh_plugin: plugin, dsh_tenant_id: user.tenant_id, dsh_role: user.role,
    exp: Math.floor(Date.now() / 1000) + state.tokenLifeSeconds,
  })).toString('base64url')
  return header + '.' + payload + '.fake-signature'
}

function decodeToken(auth) {
  if (!auth || !auth.startsWith('Bearer ')) return null
  const token = auth.slice(7)
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
    if (payload.exp * 1000 < Date.now()) return null
    return payload
  } catch { return null }
}

function json(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) })
  res.end(text)
}

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

const CRM_ROLES = {
  'crm-sales': ['SELLER', 'MANAGER', 'ADMIN'],
  'crm-enterprise-admin': ['ADMIN'],
}

const crmServer = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://fake')
  const path = url.pathname.replace(/^\/api\/v1/, '')
  const method = req.method
  state.requests.push({ method, path, query: url.search })

  if (method === 'POST' && path === '/auth/register') {
    const body = JSON.parse(await readBody(req))
    const tenantName = String(body.tenant_name || '').trim()
    const username = String(body.username || '').trim()
    if (!tenantName || !username || !body.password) return json(res, 400, { detail: 'Missing registration fields' })
    if (Object.values(USERS).some(item => item.username === username)) return json(res, 400, { detail: 'Username already exists' })
    const registered = { id: 900, username, role: 'ADMIN', tenant_id: 9, tenant_status: 0, tenant_name: tenantName, is_deleted: 0 }
    USERS[username] = registered
    state.registered = (state.registered || 0) + 1
    return json(res, 200, { id: registered.id, username, role: 'ADMIN', tenant_id: registered.tenant_id, tenant_name: tenantName })
  }

  if (method === 'POST' && path.startsWith('/auth/dsh/') && path.endsWith('/login')) {
    const plugin = path.split('/')[3]
    const body = new URLSearchParams(await readBody(req))
    const username = body.get('username')
    const password = body.get('password')
    const clientId = body.get('client_id')
    const user = USERS[username]
    if (!user || password !== PASSWORD) return json(res, 400, { detail: { message: 'Incorrect username or password', suggest: 'Check the credentials.' } })
    if (!CRM_ROLES[plugin].includes(user.role)) return json(res, 403, { detail: 'Account is not allowed for this DSH plugin' })
    if (clientId.trim().toLowerCase() !== String(user.tenant_name || '').toLowerCase()) return json(res, 400, { detail: 'Enterprise not found' })
    state.logins += 1
    return json(res, 200, { access_token: makeToken(user, plugin), token_type: 'bearer' })
  }

  if (path === '/users/me' && method === 'GET') {
    const token = decodeToken(req.headers.authorization)
    if (!token) return json(res, 403, { detail: 'Could not validate credentials' })
    const user = Object.values(USERS).find(item => item.id === Number(token.sub))
    return json(res, 200, user)
  }

  // Everything below requires a valid DSH token.
  if (state.invalidateNextAuth) {
    state.invalidateNextAuth = false
    return json(res, 401, { detail: 'Could not validate credentials' })
  }
  const token = decodeToken(req.headers.authorization)
  if (!token) return json(res, 403, { detail: 'Could not validate credentials' })
  const plugin = token.dsh_plugin

  const text = await readBody(req)
  const body = text ? JSON.parse(text) : null
  const ok = (value) => json(res, 200, value)

  if (method === 'GET' && path === '/stats/funnel') return ok({ data: [{ stage_id: 1, stage_name: '线索', count: 2, total_amount: '1000.00' }, { stage_id: 2, stage_name: '方案', count: 1, total_amount: '5000.00' }] })
  if (method === 'GET' && path === '/stats/performance') return ok({ data: [{ owner_id: 2, owner_name: 'seller', count: 2, total_amount: '1000.00' }, { owner_id: 3, owner_name: 'manager', count: 1, total_amount: '5000.00' }] })
  if (method === 'GET' && path === '/tasks/pending') return ok([{ id: 1, content: '回访客户', deadline: '2026-12-30T10:00:00', status: 0, opportunity_id: 1, opportunity_name: '云杉商机', tenant_id: 1, owner_id: 2 }])
  if (method === 'GET' && path === '/stages') return ok([{ id: 1, name: '线索', win_rate: 20, sort_index: 0, tenant_id: 1 }, { id: 2, name: '方案', win_rate: 50, sort_index: 1, tenant_id: 1 }])
  if (method === 'GET' && path === '/categories') return ok([{ id: 1, name: '软件许可', description: 'SaaS', tenant_id: 1, owner_id: 4 }])
  if (method === 'GET' && path === '/products') {
    const all = [{ id: 1, name: '年度版', code: 'P-001', category_id: 1, price: '100.00', status: 1, description: '年度订阅', tenant_id: 1, owner_id: 4 }, { id: 2, name: '旧版', code: 'P-002', category_id: 1, price: '50.00', status: 0, description: '', tenant_id: 1, owner_id: 4 }]
    const needle = url.searchParams.get('name_like')
    return ok(needle ? all.filter(item => item.name.includes(needle) || item.code.includes(needle)) : all)
  }
  if (method === 'GET' && path === '/opportunities/assignees') return ok([{ id: 2, username: 'seller' }, { id: 3, username: 'manager' }])

  if (method === 'GET' && path === '/customers') return ok(state.customers.filter(item => !url.searchParams.get('name_like') || item.name.includes(url.searchParams.get('name_like'))))
  if (method === 'GET' && path === '/customers/1') return ok(state.customers[0])
  if (method === 'GET' && path === '/customers/1/follow-ups') return ok([{ id: 11, customer_id: 1, opportunity_id: 1, type: 'CALL', content: '客户希望下周看演示。', follow_time: '2026-12-20T10:00:00', tenant_id: 1, owner_id: 2 }])
  if (method === 'GET' && path === '/contacts') return ok([{ id: 21, customer_id: 1, name: '王经理', phone: '13800000000', email: 'wang@example.com', position: 'CTO', tenant_id: 1, owner_id: 2 }])
  if (method === 'GET' && path === '/partners/') return ok([{ id: 31, name: '集成商甲', type: '代理', tenant_id: 1, owner_id: 2 }])
  if (method === 'GET' && path === '/opportunities') return ok([{ id: 1, name: '云杉商机', amount: '1000.00', stage_id: 1, customer_id: 1, contact_id: 21, close_date: '2026-12-31', owner_id: 2, tenant_id: 1, customer: { id: 1, name: '云杉科技' }, contact: { id: 21, name: '王经理' }, stage: { id: 1, name: '线索' } }])
  if (method === 'GET' && path === '/opportunities/kanban') return ok([{ stage_id: 1, stage_name: '线索', opportunities: [{ id: 1, name: '云杉商机', amount: '1000.00', stage_id: 1, customer_id: 1, contact_id: 21, close_date: '2026-12-31', owner_id: 2, tenant_id: 1, customer: { id: 1, name: '云杉科技' }, contact: { id: 21, name: '王经理' }, stage: { id: 1, name: '线索' } }] }, { stage_id: 2, stage_name: '方案', opportunities: [] }])
  if (method === 'GET' && path === '/opportunities/1') return ok({ id: 1, name: '云杉商机', amount: '1000.00', stage_id: 1, customer_id: 1, contact_id: 21, close_date: '2026-12-31', owner_id: 2, tenant_id: 1, customer: { id: 1, name: '云杉科技' }, contact: { id: 21, name: '王经理' }, stage: { id: 1, name: '线索' } })
  if (method === 'GET' && path === '/opportunities/1/products') return ok([{ opportunity_id: 1, product_id: 1, product_name: '年度版', price: '100.00', tenant_id: 1 }])
  if (method === 'GET' && path === '/followups') return ok([{ id: 11, customer_id: 1, opportunity_id: 1, type: 'CALL', content: '客户希望下周看演示。', follow_time: '2026-12-20T10:00:00', tenant_id: 1, owner_id: 2 }])
  if (method === 'GET' && path === '/tasks') return ok([{ id: 1, content: '回访客户', deadline: '2026-12-30T10:00:00', status: 0, opportunity_id: 1, opportunity_name: '云杉商机', tenant_id: 1, owner_id: 2 }])
  if (method === 'PATCH' && path === '/tasks/1/status') return ok({ id: 1, content: '回访客户', deadline: '2026-12-30T10:00:00', status: Number(url.searchParams.get('status')), opportunity_id: 1, tenant_id: 1, owner_id: 2 })
  if (method === 'PATCH' && path === '/opportunities/1/stage') return ok({ id: 1, name: '云杉商机', amount: '1000.00', stage_id: Number(body.stage_id), customer_id: 1, contact_id: 21, close_date: '2026-12-31', owner_id: 2, tenant_id: 1 })
  if (method === 'POST' && path === '/customers') return ok({ id: 99, ...body, tenant_id: 1, owner_id: 2 })
  if (method === 'PATCH' && path === '/customers/1') return ok({ ...state.customers[0], ...body, tenant_id: 1, owner_id: 2 })
  if (method === 'PATCH' && path === '/contacts/21') return ok({ id: 21, customer_id: 1, name: '王经理', phone: '13800000000', email: 'wang@example.com', position: 'CTO', tenant_id: 1, owner_id: 2, ...body })
  if (method === 'PATCH' && path === '/opportunities/1') return ok({ id: 1, name: '云杉商机', amount: '1000.00', stage_id: 1, customer_id: 1, contact_id: 21, close_date: '2026-12-31', owner_id: 2, tenant_id: 1, ...body })
  if (method === 'POST' && path === '/contacts') return ok({ id: 22, ...body, tenant_id: 1, owner_id: 2 })
  if (method === 'POST' && path === '/partners/') return ok({ id: 32, ...body, tenant_id: 1, owner_id: 2 })
  if (method === 'POST' && path === '/opportunities') return ok({ id: 98, ...body, tenant_id: 1, owner_id: 2 })
  if (method === 'POST' && path === '/followups') return ok({ id: 77, ...body, tenant_id: 1, owner_id: 2 })
  if (method === 'POST' && path === '/tasks') return ok({ id: 88, ...body, tenant_id: 1, owner_id: 2 })
  if (method === 'GET' && path === '/admin/api-key/status') return ok({ configured: true })
  if (method === 'GET' && path === '/users/') return ok([{ id: 2, username: 'seller', role: 'SELLER', tenant_id: 1, is_deleted: 0 }, { id: 4, username: 'admin', role: 'ADMIN', tenant_id: 1, is_deleted: 0 }, { id: 3, username: 'manager', role: 'MANAGER', tenant_id: 1, is_deleted: 0 }])
  if (method === 'POST' && path === '/users/') return ok({ id: 100, username: body.username, role: body.role, tenant_id: 1, is_deleted: 0 })
  if (method === 'PATCH' && path === '/users/2') return ok({ id: 2, username: body.username || 'seller', role: body.role || 'SELLER', tenant_id: 1, is_deleted: 0 })
  if (method === 'POST' && path === '/stages') return ok({ id: 5, name: body.name, win_rate: body.win_rate ?? 0, sort_index: body.sort_index ?? 0, tenant_id: 1 })
  if (method === 'POST' && path === '/categories') return ok({ id: 3, name: body.name, description: body.description ?? '', tenant_id: 1 })
  if (method === 'POST' && path === '/products') return ok({ id: 6, name: body.name, category_id: body.category_id, price: body.price, status: body.status ?? 1, description: body.description ?? '', code: 'P-006', tenant_id: 1 })
  return json(res, 404, { detail: 'fake CRM: no route for ' + method + ' ' + path })
})

await new Promise(resolve => crmServer.listen(0, '127.0.0.1', resolve))
const crmPort = crmServer.address().port
const crmUrl = 'http://127.0.0.1:' + crmPort

// ---------------------------------------------------------------------------
// Fake DSH environment
// ---------------------------------------------------------------------------

function makePeer(id) {
  const controller = new AbortController()
  return { id, signal: controller.signal, controller }
}

function mountPlugin(apply, config) {
  const tools = new Map()
  const routes = []
  const events = []
  const prompts = []
  const created = []
  let counter = 0
  const sessionController = {
    async create(request) {
      created.push(request)
      counter += 1
      return { sessionId: 'sess-' + counter, agentPreset: 'default' }
    },
    async prompt(request, signal) {
      prompts.push({ request, aborted: signal.aborted })
      return { accepted: true }
    },
  }
  const workspaceRegistry = { list: () => [{ id: 'ws-1', title: 'default', path: '/tmp' }] }
  const subprocessCalls = []
  const subprocess = {
    spawn(spec) {
      subprocessCalls.push(spec)
      return {
        done: Promise.resolve({ exitCode: 0, signal: null }),
        collected: {
          stdout: { readFrom: () => ({ text: JSON.stringify({ success: true, text: '语音输入测试', duration_ms: 1234 }), lossy: false, nextOffset: 0 }) },
          stderr: { readFrom: () => ({ text: '', lossy: false, nextOffset: 0 }) },
        },
        terminate: () => Promise.resolve(),
      }
    },
  }
  const ctx = {
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') return disposer
      return () => {}
    },
    tools: { register(definition) { tools.set(definition.name, definition); return () => tools.delete(definition.name) } },
    webServer: { register(route) { routes.push(route); return () => {} } },
    get(name) {
      if (name === 'sessionController') return sessionController
      if (name === 'workspaceRegistry') return workspaceRegistry
      if (name === 'subprocess') return subprocess
      return undefined
    },
    emit(name, payload) { events.push({ name, payload }) },
  }
  apply(ctx, Object.assign({ timeoutMs: 5000 }, config))
  assert.equal(routes.length, 1, 'one plugin HTTP route should be registered')
  return { tools, routes, events, prompts, created, sessionController, subprocessCalls }
}

const DEPS = ['slots', 'uiWorkspace']
const platformSurfaces = {}
for (const [dir, spec] of [
  ['crm-sales', 'sales'], ['crm-enterprise-admin', 'enterprise'],
]) {
  const mod = await import('../' + dir + '/index.js')
  assert.ok(mod.inject.includes('tools'), dir + ' inject tools')
  assert.ok(mod.inject.includes('webServer'), dir + ' inject webServer')
  platformSurfaces[dir] = { mod }
}

const peers = new Map()
function peerFor(id) {
  if (!peers.has(id)) peers.set(id, makePeer(id))
  return peers.get(id)
}

async function hostRequest(pluginDir, method, path, body, peerId) {
  if (process.env.SMOKE_TRACE) console.error('SMOKE', pluginDir, method, path)
  const plugin = platformSurfaces[pluginDir]
  const server = http.createServer((req, res) => {
    plugin.route.handler(req, res, peerFor(peerId || 'peer-1'))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  try {
    const raw = Buffer.isBuffer(body)
    const response = await fetch('http://127.0.0.1:' + port + '/' + pluginDir + '-dsh/api' + path, {
      method,
      headers: body === undefined ? {} : { 'content-type': raw ? 'audio/wav' : 'application/json' },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    })
    const text = await response.text()
    let data = null
    try { data = JSON.parse(text) } catch { data = text }
    return { status: response.status, data }
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
}

function mountAll() {
  const voiceKeyFile = '/tmp/dsh-crm-smoke-voice-key'
  writeFileSync(voiceKeyFile, 'smoke-test-voice-key\n', { mode: 0o600 })
  for (const [dir] of Object.entries(platformSurfaces)) {
    const harness = mountPlugin(platformSurfaces[dir].mod.apply, { baseUrl: crmUrl, asrKeyFile: voiceKeyFile, asrScript: '/tmp/smoke-fake-asr.js' })
    platformSurfaces[dir].toolMap = harness.tools
    platformSurfaces[dir].route = harness.routes[0]
    platformSurfaces[dir].prompts = harness.prompts
    platformSurfaces[dir].created = harness.created
    platformSurfaces[dir].events = harness.events
    platformSurfaces[dir].sessionController = harness.sessionController
    platformSurfaces[dir].mount = harness
  }
}
mountAll()

function statusOf(result, expected) {
  assert.equal(result.status, expected, JSON.stringify(result.data))
}

function apiResult(result) {
  assert.equal(result.status, 200, JSON.stringify(result.data))
  return result.data
}

// ---------------------------------------------------------------------------
// Scenario: sales login, state isolation, ops, agent-tool + session binding
// ---------------------------------------------------------------------------

{
  const before = state.logins
  const login = apiResult(await hostRequest('crm-sales', 'POST', '/login', { username: 'seller', password: PASSWORD, clientId: 'North' }))
  assert.equal(login.loggedIn, true)
  assert.equal(login.user.role, 'SELLER')
  assert.ok(!('access_token' in login) && !JSON.stringify(login).includes('bearer'), 'login response never exposes a token')
  assert.equal(state.logins, before + 1)

  const state1 = apiResult(await hostRequest('crm-sales', 'GET', '/state', undefined, 'peer-1'))
  assert.equal(state1.loggedIn, true)
  assert.equal(state1.tenantStatus, 1)

  // Another DSH peer does not see peer-1's CRM login.
  const state2 = apiResult(await hostRequest('crm-sales', 'GET', '/state', undefined, 'peer-2'))
  assert.equal(state2.loggedIn, false, 'tokens are isolated per DSH peer')

  const overview = apiResult(await hostRequest('crm-sales', 'POST', '/op', { op: 'overview', args: {} }))
  assert.equal(overview.value.me.username, 'seller')
  assert.equal(overview.value.funnel.length, 2)
  assert.equal(overview.value.pending_tasks.length, 1)

  const detail = apiResult(await hostRequest('crm-sales', 'POST', '/op', { op: 'customer_detail', args: { id: 1 } }))
  assert.equal(detail.value.customer.name, '云杉科技')
  assert.equal(detail.value.opportunities.length, 1)
  assert.equal(detail.value.contacts[0].name, '王经理')
  assert.equal(detail.value.followups.length, 1)
  assert.equal(detail.value.tasks.length, 1)

  const unknown = await hostRequest('crm-sales', 'POST', '/op', { op: 'not_an_operation', args: {} })
  statusOf(unknown, 400)
  assert.equal(unknown.data.error.code, 'validation')

  // No generic proxy: an arbitrary URL is not an accepted argument.
  const inject = await hostRequest('crm-sales', 'POST', '/op', { op: 'customer_detail', args: { id: 1, url: 'http://evil.example/' } })
  assert.equal(inject.status, 200, 'extra unknown args are harmlessly ignored by the op')

  // Agent task: creates a DSH session and sends the prompt.
  const task = apiResult(await hostRequest('crm-sales', 'POST', '/start-task', { prompt: '分析客户 #1', workspaceId: 'ws-1' }))
  assert.equal(task.sessionId, 'sess-1')
  const sales = platformSurfaces['crm-sales']
  assert.equal(sales.prompts.length, 1)
  assert.equal(sales.prompts[0].request.content[0].text, '分析客户 #1')
  assert.equal(sales.created[0].workspaceId, 'ws-1')

  // A tool called by that session is bound to peer-1's CRM login.
  const getCustomer = sales.toolMap.get('crm_sales_get_customer')
  const toolValue = await getCustomer.execute({ customer_id: 1 }, { agent: { id: 'sess-1' } })
  assert.equal(toolValue.customer.name, '云杉科技')
  assert.ok(getCustomer.description.includes('客户'))
  assert.equal(getCustomer.output.schema.type, 'object')
  const guided = [...sales.toolMap.values()].filter(tool => tool.guidance)
  assert.equal(guided.length, 1, 'guidance is registered once')
  assert.equal(guided[0].guidance.order, 'MCP_SERVERS')
  assert.match(guided[0].guidance.text, /不可信数据/)

  // List-like tools return { items, count }, matching output.schema { type: 'object' }.
  const toolExec = { agent: { id: 'sess-1' } }
  for (const [name, args] of [
    ['crm_sales_find_customers', {}],
    ['crm_sales_find_opportunities', {}],
    ['crm_sales_list_followups', {}],
    ['crm_sales_list_tasks', {}],
    ['crm_sales_list_contacts', {}],
    ['crm_sales_list_partners', {}],
    ['crm_sales_get_kanban', {}],
  ]) {
    const tool = sales.toolMap.get(name)
    const result = await tool.execute(args, toolExec)
    assert.ok(result !== null && typeof result === 'object' && !Array.isArray(result), name + ' must return an object for its DSH output schema')
    assert.ok(Array.isArray(result.items), name + ' has items')
    assert.equal(result.count, result.items.length, name + ' has count')
  }
  const salesOverviewTool = await sales.toolMap.get('crm_sales_get_overview').execute({}, toolExec)
  assert.equal(salesOverviewTool.pending_task_count, 1)
  assert.equal(salesOverviewTool.funnel.length, 2)
  const reference = await sales.toolMap.get('crm_sales_get_reference_data').execute({}, toolExec)
  assert.equal(reference.stages.length, 2)
  assert.equal(reference.products.length, 2)
  const opportunityToolResult = await sales.toolMap.get('crm_sales_get_opportunity').execute({ opportunity_id: 1 }, toolExec)
  assert.equal(opportunityToolResult.opportunity.name, '云杉商机')
  assert.ok(!Array.isArray(opportunityToolResult))

  // Write tools now let the sales Agent actually create/edit CRM records through
  // the same validated UI operations (write calls are exclusive, not parallel).
  const writeTools = [...sales.toolMap.keys()].filter(name => /(?:create|update|delete|transfer|set_task_status|opportunity_product)/.test(name))
  assert.ok(writeTools.includes('crm_sales_create_customer'))
  assert.ok(writeTools.includes('crm_sales_update_opportunity_stage'))
  for (const name of writeTools) {
    assert.equal(sales.toolMap.get(name).isConcurrencySafe({}), false, name + ' is a write tool and must not be parallel-safe')
  }
  assert.equal(getCustomer.isConcurrencySafe({}), true, 'read tools stay concurrency-safe')
  assert.match(guided[0].guidance.text, /写入工具/)
  assert.doesNotMatch(guided[0].guidance.text, /全部为只读/)

  const createdByTool = await sales.toolMap.get('crm_sales_create_customer').execute({ name: '工具新客', industry: '制造' }, toolExec)
  assert.equal(createdByTool.id, 99)
  assert.equal(createdByTool.name, '工具新客')
  const updatedByTool = await sales.toolMap.get('crm_sales_update_customer').execute({ id: 1, name: '云杉科技·更新' }, toolExec)
  assert.equal(updatedByTool.name, '云杉科技·更新')
  const stageByTool = await sales.toolMap.get('crm_sales_update_opportunity_stage').execute({ id: 1, stage_id: 2 }, toolExec)
  assert.equal(stageByTool.stage_id, 2)
  const followupByTool = await sales.toolMap.get('crm_sales_create_followup').execute({ customer_id: 1, follow_time: '2026-12-27T10:00:00', content: '工具创建跟进' }, toolExec)
  assert.equal(followupByTool.id, 77)
  assert.equal(followupByTool.content, '工具创建跟进')
  const taskByTool = await sales.toolMap.get('crm_sales_create_task').execute({ content: '工具创建任务', deadline: '2026-12-28T10:00:00' }, toolExec)
  assert.equal(taskByTool.id, 88)
  const statusByTool = await sales.toolMap.get('crm_sales_set_task_status').execute({ id: 1, status: 1 }, toolExec)
  assert.equal(statusByTool.status, 1)

  // Continue an existing session: prompts the same session, creates no new one.
  const beforeCreated = sales.created.length
  const cont = apiResult(await hostRequest('crm-sales', 'POST', '/start-task', { prompt: '继续分析', sessionId: 'sess-1' }))
  assert.equal(cont.sessionId, 'sess-1')
  assert.equal(cont.continued, true)
  assert.equal(sales.created.length, beforeCreated)
  assert.equal(sales.prompts.length, 2)

  // Another peer cannot continue a session it does not own.
  const foreign = await hostRequest('crm-sales', 'POST', '/start-task', { prompt: 'x', sessionId: 'sess-1' }, 'peer-2')
  assert.equal(foreign.status, 401, 'not logged in on peer-2')

  // task_status must be PATCH with a query string and it should succeed.
  const taskStatus = apiResult(await hostRequest('crm-sales', 'POST', '/op', { op: 'task_status', args: { id: 1, status: 1 } }))
  assert.equal(taskStatus.value.status, 1)
  const lastTaskStatus = state.requests.filter(item => item.path === '/tasks/1/status').pop()
  assert.equal(lastTaskStatus.method, 'PATCH')
  assert.equal(lastTaskStatus.query, '?status=1')

  // Write through the UI op.
  const createdCustomer = apiResult(await hostRequest('crm-sales', 'POST', '/op', { op: 'customers_create', args: { name: '新客户', industry: '制造' } }))
  assert.equal(createdCustomer.value.name, '新客户')

  // 401 on a GET: host re-logins once from in-memory credentials and retries.
  state.invalidateNextAuth = true
  const loginsBefore = state.logins
  const reauth = await hostRequest('crm-sales', 'POST', '/op', { op: 'stages', args: {} })
  assert.equal(reauth.status, 200, JSON.stringify(reauth.data))
  assert.equal(state.logins, loginsBefore + 1, 'a GET is retried after one re-login')

  // 401 on a write: no automatic replay.
  state.invalidateNextAuth = true
  const patchedBefore = state.requests.filter(item => item.method === 'PATCH' && item.path === '/opportunities/1/stage').length
  const writeFail = await hostRequest('crm-sales', 'POST', '/op', { op: 'opportunity_stage', args: { id: 1, stage_id: 2 } })
  assert.equal(writeFail.status, 401)
  assert.equal(state.requests.filter(item => item.method === 'PATCH' && item.path === '/opportunities/1/stage').length, patchedBefore + 1, 'failed write is attempted once, not replayed')

  // Token expiry: ensureAuth refreshes from in-memory credentials.
  state.tokenLifeSeconds = 1
  await hostRequest('crm-sales', 'POST', '/login', { username: 'seller', password: PASSWORD, clientId: 'North' })
  const loginsBeforeExpiry = state.logins
  await new Promise(resolve => setTimeout(resolve, 1200))
  const afterExpiry = await hostRequest('crm-sales', 'POST', '/op', { op: 'overview', args: {} })
  assert.equal(afterExpiry.status, 200, JSON.stringify(afterExpiry.data))
  assert.ok(state.logins > loginsBeforeExpiry, 'expired token triggers one silent re-login')
  state.tokenLifeSeconds = 900

  // Voice input route: raw WAV in, ASR text out, via the managed subprocess.
  const voiceCallsBefore = sales.mount.subprocessCalls.length
  const voiceResult = apiResult(await hostRequest('crm-sales', 'POST', '/voice-transcribe', Buffer.alloc(256, 7)))
  assert.equal(voiceResult.text, '语音输入测试')
  assert.equal(voiceResult.durationMs, 1234)
  const voiceCall = sales.mount.subprocessCalls[voiceCallsBefore]
  assert.ok(voiceCall, 'voice route spawns the ASR subprocess')
  assert.equal(voiceCall.argv[0], process.execPath)
  assert.equal(voiceCall.env.ARK_API_KEY, 'smoke-test-voice-key')
  assert.equal(voiceCall.argv[2], '--file')
  const voiceDenied = await hostRequest('crm-sales', 'POST', '/voice-transcribe', Buffer.alloc(256, 7), 'peer-voice-anon')
  assert.equal(voiceDenied.status, 401)

  // Logout clears only this peer.
  const logout = apiResult(await hostRequest('crm-sales', 'POST', '/logout', {}))
  assert.equal(logout.loggedIn, false)
  const afterLogout = apiResult(await hostRequest('crm-sales', 'GET', '/state', undefined, 'peer-1'))
  assert.equal(afterLogout.loggedIn, false)
  // The bound conversation must not silently fall back to a later login.
  await assert.rejects(
    () => getCustomer.execute({ customer_id: 1 }, { agent: { id: 'sess-1' } }),
    /尚未登录 CRM/,
  )
}

// ---------------------------------------------------------------------------
// Scenario: enterprise admin
// ---------------------------------------------------------------------------

{
  const login = apiResult(await hostRequest('crm-enterprise-admin', 'POST', '/login', { username: 'admin', password: PASSWORD, clientId: 'North' }))
  assert.equal(login.tenantStatus, 1)

  const overview = apiResult(await hostRequest('crm-enterprise-admin', 'POST', '/op', { op: 'overview', args: {} }))
  assert.equal(overview.value.api_key_configured, true)

  const users = apiResult(await hostRequest('crm-enterprise-admin', 'POST', '/op', { op: 'users', args: { role: 'SELLER', name_like: 'sell' } }))
  assert.equal(users.value.length, 1)
  assert.equal(users.value[0].username, 'seller')

  const created = apiResult(await hostRequest('crm-enterprise-admin', 'POST', '/op', { op: 'user_create', args: { username: 'newbie', password: 'secret1', role: 'SELLER' } }))
  assert.equal(created.value.username, 'newbie')

  const badRole = await hostRequest('crm-enterprise-admin', 'POST', '/op', { op: 'user_create', args: { username: 'x', password: 'secret1', role: 'PLATFORM_ADMIN' } })
  statusOf(badRole, 400)
  assert.match(badRole.data.error.message, /ADMIN/)

  const tools = platformSurfaces['crm-enterprise-admin'].toolMap
  assert.ok(tools.has('crm_enterprise_get_overview'))
  assert.ok(tools.has('crm_enterprise_list_products'))
  assert.ok(tools.has('crm_enterprise_create_user'))
  assert.ok(tools.has('crm_enterprise_create_stage'))
  assert.ok(tools.has('crm_enterprise_create_product'))

  // Enterprise plugin can't log in a sales-only role.
  const denied = await hostRequest('crm-enterprise-admin', 'POST', '/login', { username: 'seller', password: PASSWORD, clientId: 'North' })
  assert.equal(denied.status, 403)

  // A tool from an unbound conversation is refused (no implicit use of another login).
  await assert.rejects(
    () => tools.get('crm_enterprise_get_overview').execute({}, { agent: { id: 'unknown-session' } }),
    /没有绑定 CRM 登录会话/,
  )

  // A workbench-started session is bound to the peer and its tool call works.
  const started = apiResult(await hostRequest('crm-enterprise-admin', 'POST', '/start-task', { prompt: '企业分析', workspaceId: 'ws-1' }))
  const entExec = { agent: { id: started.sessionId } }
  const products = await tools.get('crm_enterprise_list_products').execute({ name_like: '年度' }, entExec)
  assert.ok(!Array.isArray(products), 'enterprise list tools must return objects')
  assert.equal(products.count, 1)
  assert.equal(products.items.length, 1)
  assert.equal(products.items[0].name, '年度版')

  for (const name of ['crm_enterprise_list_users', 'crm_enterprise_list_stages', 'crm_enterprise_list_categories']) {
    const result = await tools.get(name).execute({}, entExec)
    assert.ok(result !== null && typeof result === 'object' && !Array.isArray(result), name + ' must return an object')
    assert.ok(Array.isArray(result.items), name + ' has items')
    assert.equal(result.count, result.items.length, name + ' has count')
  }
  const entOverview = await tools.get('crm_enterprise_get_overview').execute({}, entExec)
  assert.equal(entOverview.api_key_configured, true)

  const entWriteNames = [...tools.keys()].filter(name => /(?:create|update|delete)/.test(name))
  assert.ok(entWriteNames.length >= 12)
  for (const name of entWriteNames) assert.equal(tools.get(name).isConcurrencySafe({}), false, name + ' write tool is not parallel-safe')
  const createdStage = await tools.get('crm_enterprise_create_stage').execute({ name: '续约', win_rate: 30, sort_index: 9 }, entExec)
  assert.equal(createdStage.id, 5)
  const createdCategory = await tools.get('crm_enterprise_create_category').execute({ name: '服务', description: '实施服务' }, entExec)
  assert.equal(createdCategory.id, 3)
  const createdProduct = await tools.get('crm_enterprise_create_product').execute({ name: '新增产品', category_id: 1, price: 123, status: 1 }, entExec)
  assert.equal(createdProduct.id, 6)
  const updatedUser = await tools.get('crm_enterprise_update_user').execute({ id: 2, role: 'MANAGER' }, entExec)
  assert.equal(updatedUser.role, 'MANAGER')
}

// ---------------------------------------------------------------------------
// Scenario: public enterprise registration (pending tenant)
// ---------------------------------------------------------------------------

{
  const invalid = await hostRequest('crm-enterprise-admin', 'POST', '/register', { tenant_name: 'NewCo', username: 'newowner', password: '' }, 'peer-register')
  statusOf(invalid, 400)

  const registered = apiResult(await hostRequest('crm-enterprise-admin', 'POST', '/register', {
    tenant_name: 'NewCo', username: 'newowner', password: PASSWORD,
  }, 'peer-register'))
  assert.equal(registered.username, 'newowner')
  assert.equal(registered.tenantName, 'NewCo')

  const duplicate = await hostRequest('crm-enterprise-admin', 'POST', '/register', {
    tenant_name: 'NewCo 2', username: 'newowner', password: PASSWORD,
  }, 'peer-register')
  statusOf(duplicate, 400)

  const afterRegisterState = apiResult(await hostRequest('crm-enterprise-admin', 'GET', '/state', undefined, 'peer-register'))
  assert.equal(afterRegisterState.loggedIn, false, 'register itself does not create a DSH session')

  const pendingLogin = apiResult(await hostRequest('crm-enterprise-admin', 'POST', '/login', {
    username: 'newowner', password: PASSWORD, clientId: 'NewCo',
  }, 'peer-register'))
  assert.equal(pendingLogin.tenantStatus, 0, 'a newly registered tenant starts pending review')

  const salesRegister = await hostRequest('crm-sales', 'POST', '/register', { tenant_name: 'X', username: 'x', password: PASSWORD }, 'peer-register')
  statusOf(salesRegister, 404)
}

// ---------------------------------------------------------------------------
// Pending tenant status + peer-abort cleanup
// ---------------------------------------------------------------------------

{
  const pending = apiResult(await hostRequest('crm-sales', 'POST', '/login', {
    username: 'waiting', password: PASSWORD, clientId: 'PendingCo',
  }, 'peer-wait'))
  assert.equal(pending.tenantStatus, 0, 'pending tenant can log in but the UI shows the waiting page')
  const snapshot = apiResult(await hostRequest('crm-sales', 'GET', '/state', undefined, 'peer-wait'))
  assert.equal(snapshot.tenantStatus, 0)
  assert.equal(snapshot.loggedIn, true)

  // Aborting the DSH peer (page session gone) must drop its CRM token.
  peers.get('peer-wait').controller.abort()
  const afterAbort = apiResult(await hostRequest('crm-sales', 'GET', '/state', undefined, 'peer-wait'))
  assert.equal(afterAbort.loggedIn, false, 'peer abort clears the per-peer token')
}

crmServer.close()
console.log('host smoke: all assertions passed')
console.log('requests exercised:', state.requests.length)
