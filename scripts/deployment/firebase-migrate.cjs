// One-time owner migration of existing staging functions, triggers and site to the per-component identity.
// Deliberately separate from the OIDC release and from the bootstrap: updates in place only,
// the same personal-OAuth operator boundary as the bootstrap, never create or delete.
const fs = require('node:fs')
const path = require('node:path')
const {createRequire} = require('node:module')
const {execFileSync} = require('node:child_process')
const {installAdapters, limitDeployConcurrency} = require('./firebase.cjs')
const {endpointSelectors, validateIdentities} = require('./cli-guards.cjs')
const {validateOperatorCredential, verifyOperator} = require('./firebase-bootstrap.cjs')

function ensure(ok, field) { if (!ok) throw new Error('Migration validation failed: ' + field) }
function validateMigration(manifest, env, source) {
  ensure(manifest.environment === 'staging' && manifest.project === 'mcp-website-dev-39539', 'staging project')
  ensure(!env.CI && !env.GITHUB_ACTIONS && !env.FIREBASE_TOKEN, 'local operator execution')
  ensure(env.MIGRATION_APPROVED === 'true', 'explicit migration approval')
  ensure(/^[0-9a-f]{40}$/.test(manifest.sha) && source.sha === manifest.sha &&
    source.clean && source.onMain && env.BOOTSTRAP_APPROVED_SHA === manifest.sha, 'approved clean main source')
  ensure(typeof manifest.bootstrap?.operator === 'string' &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(manifest.bootstrap.operator) &&
    manifest.bootstrap.operator === env.BOOTSTRAP_OPERATOR_EMAIL, 'named operator')
}
// The endpoint set of the ordinary staging release: HTTP functions and Firestore triggers, never scheduled jobs.
function migrationProfile(cli, endpoints) {
  const only = endpointSelectors(cli,endpoints,['http','event'])
  const ids = kind => endpoints.filter(row => row.kind === kind).map(row => row.id)
  return {only,guards:{migrate:true,approvedFunctions:[...ids('http'),...ids('event')],eventFunctions:ids('event')}}
}
async function main() {
  ensure(process.versions.node.split('.')[0] === '22', 'Node.js 22')
  const root = path.resolve(__dirname,'../..')
  const cliRoot = path.join(root,'mcp-website/node_modules/firebase-tools')
  const cli = createRequire(path.join(cliRoot,'package.json'))
  ensure(cli('./package.json').version === '14.26.0','pinned CLI')
  const operation = process.argv[2]
  if (process.argv.length === 3 && operation === 'selectors') {
    console.log(migrationProfile(cli,JSON.parse(fs.readFileSync(0,'utf8'))).only)
    return
  }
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
  const {only,guards} = migrationProfile(cli,manifest.bootstrap.endpoints)
  if (operation === 'validate') return
  installAdapters(root,cli,manifest,credentialPath,guards)
  limitDeployConcurrency(cli)
  Object.assign(process.env,manifest.frontend)
  process.env.__NEXT_PROCESSED_ENV = 'true'
  const entry = path.join(cliRoot,'lib/bin/firebase.js')
  process.argv = [process.execPath,entry,'deploy','--non-interactive','--project',manifest.project,
    '--config',path.join(root,'firebase.release.generated.json'),'--only',operation === 'backend' ? only : 'hosting']
  require(entry)
}
if (require.main === module) {
  main().catch(() => { console.error('Guarded staging migration failed; diagnostics withheld'); process.exit(1) })
}
module.exports = {validateMigration, migrationProfile}
