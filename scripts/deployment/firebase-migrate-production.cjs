// One-time owner migration of the legacy production functions and site onto the release pipeline.
// Separate from the OIDC release, the bootstrap and the staging migration: personal OAuth operator,
// update-in-place of the approved existing functions, creation of the approved new ones only, never delete.
const fs = require('node:fs')
const path = require('node:path')
const {createRequire} = require('node:module')
const {execFileSync} = require('node:child_process')
const {installAdapters, limitDeployConcurrency} = require('./firebase.cjs')
const {endpointSelectors, validateIdentities, validateProductionMigration} = require('./cli-guards.cjs')
const catalog = require('../../mcp-backend/functions/config/environment_catalog.json')
const {verifyOperator} = require('./firebase-bootstrap.cjs')

function ensure(ok, field) { if (!ok) throw new Error('Production migration validation failed: ' + field) }

function migrationPlan(manifest) {
  const endpoints = manifest.bootstrap?.endpoints
  const create = manifest.bootstrap?.create
  ensure(Array.isArray(endpoints) && Array.isArray(create), 'migration inventory')
  const kinds = Object.fromEntries(endpoints.map(row => [row.id, row.kind]))
  ensure(Object.keys(kinds).length === endpoints.length && create.every(id => id in kinds), 'migration inventory ids')
  return {update: endpoints.map(row => row.id).filter(id => !create.includes(id)), create, kinds}
}

function validateMigration(manifest, env, source) {
  ensure(manifest.environment === 'production' && manifest.project === catalog.environments.production.project_id, 'production project')
  ensure(!env.CI && !env.GITHUB_ACTIONS && !env.FIREBASE_TOKEN, 'local operator execution')
  ensure(env.PRODUCTION_MIGRATION_APPROVED === 'true', 'explicit production migration approval')
  ensure(/^[0-9a-f]{40}$/.test(manifest.sha) && source.sha === manifest.sha &&
    source.clean && source.onMain && env.BOOTSTRAP_APPROVED_SHA === manifest.sha, 'approved clean main source')
  ensure(typeof manifest.bootstrap?.operator === 'string' &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(manifest.bootstrap.operator) &&
    manifest.bootstrap.operator === env.BOOTSTRAP_OPERATOR_EMAIL, 'named operator')
  validateProductionMigration(manifest, migrationPlan(manifest))
}

async function main() {
  ensure(process.versions.node.split('.')[0] === '22', 'Node.js 22')
  const root = path.resolve(__dirname,'../..')
  const cliRoot = path.join(root,'mcp-website/node_modules/firebase-tools')
  const cli = createRequire(path.join(cliRoot,'package.json'))
  ensure(cli('./package.json').version === '14.26.0','pinned CLI')
  const operation = process.argv[2]
  ensure(process.argv.length === 3 && ['validate','backend','hosting'].includes(operation), 'scoped target')
  const config = path.join(root,'.local/release/config.json')
  ensure(process.env.MCP_RELEASE_CONFIG === config, 'configuration path')
  const manifest = JSON.parse(fs.readFileSync(config,'utf8'))
  const git = args => execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()
  let onMain = false
  try {git(['merge-base','--is-ancestor',manifest.sha,'origin/main']); onMain = true} catch {}
  validateMigration(manifest,process.env,{sha:git(['rev-parse','HEAD']),
    clean:git(['status','--porcelain','--untracked-files=normal']) === '',onMain})
  validateIdentities(manifest)
  const credentialPath = process.env.BOOTSTRAP_OPERATOR_ADC
  ensure(credentialPath && path.isAbsolute(credentialPath) &&
    credentialPath === process.env.GOOGLE_APPLICATION_CREDENTIALS, 'explicit operator ADC')
  const stat = fs.lstatSync(credentialPath)
  ensure(stat.isFile() && !stat.isSymbolicLink() && (stat.mode & 0o077) === 0 &&
    stat.uid === process.getuid(), 'private operator credential file')
  const profile = process.env.XDG_CONFIG_HOME
  ensure(profile && path.dirname(profile) === path.join(root,'.local/release') &&
    path.basename(profile).startsWith('operator-') &&
    fs.readdirSync(profile).length === 0, 'fresh Firebase authentication profile')
  const credential = JSON.parse(fs.readFileSync(credentialPath,'utf8'))
  const {GoogleAuth} = cli('google-auth-library')
  await verifyOperator(credential,manifest,new GoogleAuth())
  const only = endpointSelectors(cli,manifest.bootstrap.endpoints,['http','event','schedule'])
  if (operation === 'validate') return
  installAdapters(root,cli,manifest,credentialPath,{productionMigration:migrationPlan(manifest)})
  limitDeployConcurrency(cli)
  Object.assign(process.env,manifest.frontend)
  process.env.__NEXT_PROCESSED_ENV = 'true'
  const entry = path.join(cliRoot,'lib/bin/firebase.js')
  process.argv = [process.execPath,entry,'deploy','--non-interactive','--project',manifest.project,
    '--config',path.join(root,'firebase.release.generated.json'),'--only',operation === 'backend' ? only : 'hosting']
  require(entry)
}
if (require.main === module) {
  main().catch(() => { console.error('Guarded production migration failed; diagnostics withheld'); process.exit(1) })
}
module.exports = {validateMigration, migrationPlan}
