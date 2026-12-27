import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const read = (relative) => readFileSync(path.join(root, relative), 'utf8')

const plugins = [
  { dir: 'crm-sales', name: '@traxinu/dsh-crm-sales' },
  { dir: 'crm-enterprise-admin', name: '@traxinu/dsh-crm-enterprise-admin' },
]

test('root license is plain MIT', () => {
  const license = read('LICENSE')
  assert.match(license, /^MIT License\n\nCopyright \(c\) 2026 traxinu\n/)
  assert.match(license, /OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE\.\n$/)
})

test('only the two public CRM plugins are present', () => {
  assert.equal(existsSync(path.join(root, 'crm-platform-admin')), false)
  assert.equal(existsSync(path.join(root, 'src/role-platform.js')), false)
  assert.equal(existsSync(path.join(root, 'src/client/client-platform.js')), false)
  for (const relative of ['build.mjs', 'README.md', 'test/host-smoke.mjs']) {
    assert.equal(read(relative).includes('crm-platform-admin'), false, `${relative} must not ship platform admin`)
  }
})

test('both bundles have public metadata and matching generated files', () => {
  for (const plugin of plugins) {
    const pkg = JSON.parse(read(`${plugin.dir}/package.json`))
    assert.equal(pkg.name, plugin.name)
    assert.equal(pkg.version, '1.0.6')
    assert.equal(pkg.license, 'MIT')
    assert.equal(pkg.private, undefined)
    assert.equal(pkg.engines?.dsh, '^0.4.0-rc.1')
    assert.equal(pkg.repository?.url, 'https://github.com/traxinu/dsh-crm-plugins.git')
    assert.equal(pkg.repository?.directory, plugin.dir)
    assert.ok(pkg.files.includes('LICENSE'))
    assert.ok(pkg.files.includes('docs'))
    assert.ok(existsSync(path.join(root, plugin.dir, 'LICENSE')))
    assert.ok(existsSync(path.join(root, plugin.dir, 'index.js')))
    assert.ok(existsSync(path.join(root, plugin.dir, 'client.js')))
    assert.ok(existsSync(path.join(root, plugin.dir, 'docs/DETAIL.md')))
  }
})

test('bundle configs use the official CRM service and persistent login default', () => {
  for (const plugin of plugins) {
    const patch = read(`${plugin.dir}/cordis.patch.yml`)
    assert.match(patch, /baseUrl: 'https:\/\/www\.unixart\.top'/)
    assert.match(patch, /rememberLogin: true/)
    assert.equal(patch.includes('your-crm.example.com'), false)
  }
  assert.match(read('src/host-core.js'), /const DEFAULT_BASE_URL = 'https:\/\/www\.unixart\.top'/)
})

test('install instructions use the DSH Git path parameter', () => {
  const text = [read('README.md'), read('build.mjs'), ...plugins.map(plugin => read(`${plugin.dir}/README.md`))].join('\n')
  assert.match(text, /github:traxinu\/dsh-crm-plugins#<40位完整commit>&path:crm-sales/)
  assert.match(text, /github:traxinu\/dsh-crm-plugins#<40位完整commit>&path:crm-enterprise-admin/)
  assert.equal(/&path=/.test(text), false)
})

test('clients register under public names and the review contact is enterprise-only', () => {
  const sales = read('crm-sales/client.js')
  const enterprise = read('crm-enterprise-admin/client.js')
  for (const [name, source] of [['crm-sales', sales], ['crm-enterprise-admin', enterprise]]) {
    assert.equal(source.includes('@local/'), false, `${name} client must not reference @local packages`)
  }
  assert.ok(sales.includes('"@traxinu/dsh-crm-sales"'))
  assert.ok(enterprise.includes('"@traxinu/dsh-crm-enterprise-admin"'))
  assert.equal(sales.includes('traxinu@hotmail.com'), false)
  assert.equal(enterprise.includes("reviewContactEmail: 'traxinu@hotmail.com'"), true)
  assert.equal(enterprise.includes("'如需注册审核，联系' + roleDef.reviewContactEmail"), true)
})

test('source and generated host core stay in sync', () => {
  const source = read('src/host-core.js')
  for (const plugin of plugins) {
    assert.equal(read(`${plugin.dir}/lib/host-core.js`), source)
    assert.ok(source.includes("ctx.get('credentials')"))
  }
})
