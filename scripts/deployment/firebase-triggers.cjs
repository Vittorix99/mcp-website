// One-time owner creation of the staging Firestore triggers (activate_staging_triggers.py).
// Same personal-OAuth operator boundary as the bootstrap and the migration. Creates only the approved triggers:
// no update, no deletion, no site, no scheduled job, no IAM write (the operator tool grants the targeted bindings).
const fs = require('node:fs')
const path = require('node:path')
const {createRequire} = require('node:module')
const {execFileSync} = require('node:child_process')
const {installAdapters, limitDeployConcurrency, installFailureReporter, reportEntryFailure} = require('./firebase.cjs')
const {endpointSelectors, validateIdentities, triggerServiceIdentities} = require('./cli-guards.cjs')
const {verifyOperator} = require('./firebase-bootstrap.cjs')

const STAGING_PROJECT = 'mcp-website-dev-39539'

function ensure(ok, field) { if (!ok) throw new Error('Trigger activation validation failed: ' + field) }

// The approved triggers are exactly the event endpoints of the checked-out code, as listed by the operator tool.
function approvedTriggers(manifest) {
  const endpoints = manifest.bootstrap?.endpoints
  ensure(Array.isArray(endpoints) && Array.isArray(manifest.triggers), 'trigger inventory')
  const events = endpoints.filter(row => row.kind === 'event').map(row => row.id).sort()
  ensure(events.length > 0 && JSON.stringify(events) === JSON.stringify([...manifest.triggers].sort()), 'approved triggers match the code')
  return events
}

function validateActivation(manifest, env, source, operation) {
  ensure(manifest.environment === 'staging' && manifest.project === STAGING_PROJECT, 'staging project')
  ensure(!env.CI && !env.GITHUB_ACTIONS && !env.FIREBASE_TOKEN, 'local operator execution')
  ensure(!['create','identity-pubsub','identity-eventarc'].includes(operation) || env.TRIGGERS_APPROVED === 'true', 'explicit trigger creation approval')
  ensure(/^[0-9a-f]{40}$/.test(manifest.sha) && source.sha === manifest.sha && source.clean && source.pushed &&
    env.BOOTSTRAP_APPROVED_SHA === manifest.sha, 'approved clean pushed source')
  ensure(typeof manifest.bootstrap?.operator === 'string' &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(manifest.bootstrap.operator) &&
    manifest.bootstrap.operator === env.BOOTSTRAP_OPERATOR_EMAIL, 'named operator')
  return approvedTriggers(manifest)
}

// `plan` is the CLI's own dry run (nothing built, uploaded or changed) and reports the missing project bindings.
function deployArguments(manifest, root, only, operation) {
  ensure(['plan','create'].includes(operation), 'scoped target')
  return ['deploy','--non-interactive','--project',manifest.project,
    '--config',path.join(root,'firebase.release.generated.json'),'--only',only,
    ...(operation === 'plan' ? ['--dry-run'] : [])]
}

async function main() {
  ensure(process.versions.node.split('.')[0] === '22', 'Node.js 22')
  const root = path.resolve(__dirname,'../..')
  const cliRoot = path.join(root,'mcp-website/node_modules/firebase-tools')
  const cli = createRequire(path.join(cliRoot,'package.json'))
  ensure(cli('./package.json').version === '14.26.0','pinned CLI')
  if (process.argv.length === 3 && process.argv[2] === 'selectors') {
    // Offline: the real pinned CLI selector for the event endpoints read from stdin.
    console.log(endpointSelectors(cli,JSON.parse(fs.readFileSync(0,'utf8')),['event']))
    return
  }
  const operation = process.argv[2]
  ensure(process.argv.length === 3 && ['validate','plan','create','identity-pubsub','identity-eventarc'].includes(operation), 'scoped target')
  const config = path.join(root,'.local/release/config.json')
  ensure(process.env.MCP_RELEASE_CONFIG === config, 'configuration path')
  const manifest = JSON.parse(fs.readFileSync(config,'utf8'))
  const git = args => execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()
  const triggers = validateActivation(manifest,process.env,{sha:git(['rev-parse','HEAD']),
    clean:git(['status','--porcelain','--untracked-files=normal']) === '',
    pushed:git(['branch','-r','--contains','HEAD']) !== ''},operation)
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
  const only = endpointSelectors(cli,manifest.bootstrap.endpoints,['event'])
  if (operation === 'validate') return
  installAdapters(root,cli,manifest,credentialPath,{createTriggers:true,approvedFunctions:triggers,
    eventFunctions:triggers,reportMissingBindings:operation === 'plan'})
  if (operation.startsWith('identity-')) {
    const identity = triggerServiceIdentities(manifest).find(row => operation === 'identity-' + row.service.split('.')[0])
    ensure(identity, 'approved identity target')
    await cli('./lib/requireAuth.js').requireAuth({project:manifest.project,nonInteractive:true})
    await cli('./lib/gcp/serviceusage.js').generateServiceIdentity(manifest.wif_provider.split('/')[1],identity.service,'functions')
    console.log(`RELEASE_ENSURED_IDENTITY=${identity.service} ${identity.email}`)
    return
  }
  limitDeployConcurrency(cli)
  const entry = path.join(cliRoot,'lib/bin/firebase.js')
  process.argv = [process.execPath,entry,...deployArguments(manifest,root,only,operation)]
  installFailureReporter(cli,{includeMessage:false})
  require(entry)
}
if (require.main === module) {
  main().catch(error => { reportEntryFailure(error,{includeMessage:false}); process.exit(1) })
}
module.exports = {validateActivation, approvedTriggers, deployArguments}
