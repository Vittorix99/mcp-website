const {test} = require('node:test')
const assert = require('node:assert/strict')
const {createRequire} = require('node:module')
const {installCliGuards, endpointKind, validateProductionMigration} = require('../../scripts/deployment/cli-guards.cjs')
const {validateMigration, migrationPlan} = require('../../scripts/deployment/firebase-migrate-production.cjs')

const project = 'mcp-website-2a1ad'
const sha = 'a'.repeat(40)
const operator = 'owner@example.com'
const identities = {DEPLOY_SERVICE_ACCOUNT:`github-deploy@${project}.iam.gserviceaccount.com`,
  BUILD_SERVICE_ACCOUNT:`functions-build@${project}.iam.gserviceaccount.com`,
  RUNTIME_SERVICE_ACCOUNT:`app-runtime@${project}.iam.gserviceaccount.com`,
  WEB_RUNTIME_SERVICE_ACCOUNT:`web-runtime@${project}.iam.gserviceaccount.com`}
const endpoints = [{id:'get_event',kind:'http'}, {id:'on_member',kind:'event'}, {id:'nightly',kind:'schedule'},
  {id:'deployment_health',kind:'http'}]
const manifest = {environment:'production',project,sha,
  wif_provider:'projects/407185703168/locations/global/workloadIdentityPools/p/providers/q', identities,
  bootstrap:{operator,endpoints,create:['deployment_health']}}
const plan = migrationPlan(manifest)
const name = id => `projects/${project}/locations/us-central1/functions/${id}`
const service = id => `projects/${project}/locations/us-central1/services/${id.replaceAll('_','-')}`
const base = {platform:'gcfv2',region:'us-central1',project,runtime:'python311',codebase:'python_codebase',
  source:{storageSource:{bucket:'b',object:'o'}},serviceAccount:identities.RUNTIME_SERVICE_ACCOUNT,labels:{}}
const http = id => ({...base,id,entryPoint:id,httpsTrigger:{}})
const event = id => ({...base,id,entryPoint:id,eventTrigger:{eventType:'google.cloud.firestore.document.v1.written',
  eventFilters:{database:'(default)',namespace:'(default)'},eventFilterPathPatterns:{document:'x/{id}'},retry:false}})
const schedule = id => ({...base,id,entryPoint:id,scheduleTrigger:{schedule:'every 24 hours',retryConfig:{}}})

function stub(cli) {
  const functions = cli('./lib/gcp/cloudfunctionsv2.js')
  const run = cli('./lib/gcp/run.js')
  const scheduler = cli('./lib/gcp/cloudscheduler.js')
  const saved = {update:functions.updateFunction, create:functions.createFunction, remove:functions.deleteFunction,
    invoker:run.setInvokerCreate, job:scheduler.createOrReplaceJob}
  const calls = {update:[], create:[], invoker:[], job:[]}
  functions.updateFunction = async fn => { calls.update.push(fn.name) }
  functions.createFunction = async fn => { calls.create.push(fn.name) }
  run.setInvokerCreate = async (p, n, i) => { calls.invoker.push([n, i]) }
  scheduler.createOrReplaceJob = async job => { calls.job.push(job.name) }
  const unstub = () => {
    functions.updateFunction = saved.update; functions.createFunction = saved.create; functions.deleteFunction = saved.remove
    run.setInvokerCreate = saved.invoker; scheduler.createOrReplaceJob = saved.job
  }
  return {functions, run, scheduler, calls, unstub}
}

test('production migration updates only approved functions, creates only the approved new ones, never deletes', async () => {
  const cli = createRequire(require.resolve('firebase-tools/package.json'))
  const {functions, calls, unstub} = stub(cli)
  const restore = installCliGuards(cli, manifest, {productionMigration:plan})
  try {
    for (const id of ['get_event', 'on_member', 'nightly']) await functions.updateFunction({name:name(id)})
    assert.deepEqual(calls.update, ['get_event', 'on_member', 'nightly'].map(name))
    await assert.rejects(functions.updateFunction({name:name('deployment_health')}), /Unapproved production update/)
    await assert.rejects(functions.updateFunction({name:name('unapproved')}), /Unapproved production update/)
    await assert.rejects(functions.updateFunction({name:`projects/other/locations/us-central1/functions/get_event`}), /Unexpected function target/)
    await assert.rejects(functions.updateFunction({name:`projects/${project}/locations/europe-west1/functions/get_event`}), /Unexpected function target/)
    await functions.createFunction({name:name('deployment_health')})
    assert.deepEqual(calls.create, [name('deployment_health')])
    await assert.rejects(functions.createFunction({name:name('get_event')}), /Unapproved production creation/)
    await assert.rejects(functions.createFunction({name:name('unapproved')}), /Unapproved production creation/)
    await assert.rejects(functions.deleteFunction(name('get_event')), /forbids function deletion/)
  } finally { restore(); unstub() }
})

test('production migration keeps each trigger kind and rejects anything else', () => {
  const cli = createRequire(require.resolve('firebase-tools/package.json'))
  const {functions, unstub} = stub(cli)
  const restore = installCliGuards(cli, manifest, {productionMigration:plan})
  try {
    assert.ok(functions.functionFromEndpoint(http('get_event')).buildConfig)
    assert.ok(functions.functionFromEndpoint(event('on_member')).buildConfig)
    assert.ok(functions.functionFromEndpoint(schedule('nightly')).buildConfig)
    assert.ok(functions.functionFromEndpoint(http('deployment_health')).buildConfig)
    assert.throws(() => functions.functionFromEndpoint(http('on_member')), /changes the trigger kind/)
    assert.throws(() => functions.functionFromEndpoint(event('get_event')), /changes the trigger kind/)
    assert.throws(() => functions.functionFromEndpoint(schedule('get_event')), /changes the trigger kind/)
    assert.throws(() => functions.functionFromEndpoint(http('unapproved')), /changes the trigger kind/)
    assert.throws(() => functions.functionFromEndpoint({...http('get_event'),taskQueueTrigger:{}}), /changes the trigger kind/)
    assert.throws(() => functions.functionFromEndpoint({...http('get_event'),serviceAccount:'other@x.iam.gserviceaccount.com'}), /Unexpected function build target/)
  } finally { restore(); unstub() }
})

test('production migration allows new public access only for the approved new functions', async () => {
  const cli = createRequire(require.resolve('firebase-tools/package.json'))
  const {functions, run, calls, unstub} = stub(cli)
  const restore = installCliGuards(cli, manifest, {productionMigration:plan})
  try {
    await assert.rejects(run.setInvokerCreate(project, service('deployment_health'), ['public']), /New service IAM requires/)
    functions.functionFromEndpoint(http('deployment_health'))
    await run.setInvokerCreate(project, service('deployment_health'), ['public'])
    assert.deepEqual(calls.invoker, [[service('deployment_health'), ['public']]])
    await assert.rejects(run.setInvokerCreate(project, service('deployment_health'), ['allAuthenticatedUsers']), /New service IAM requires/)
    await assert.rejects(run.setInvokerCreate(project, service('get_event'), ['public']), /New service IAM requires/)
    await assert.rejects(run.setInvokerCreate('other', service('deployment_health'), ['public']), /Unexpected IAM service target/)
  } finally { restore(); unstub() }
})

test('production migration replaces only the approved scheduler jobs and restores the CLI afterwards', async () => {
  const cli = createRequire(require.resolve('firebase-tools/package.json'))
  const {scheduler, calls, unstub} = stub(cli)
  const stubbed = scheduler.createOrReplaceJob
  const restore = installCliGuards(cli, manifest, {productionMigration:plan})
  try {
    const job = id => ({name:`projects/${project}/locations/us-central1/jobs/firebase-schedule-${id}-us-central1`})
    await scheduler.createOrReplaceJob(job('nightly'))
    assert.deepEqual(calls.job, [job('nightly').name])
    await assert.rejects(scheduler.createOrReplaceJob(job('get_event')), /Unapproved scheduler job/)
    await assert.rejects(scheduler.createOrReplaceJob(job('other')), /Unapproved scheduler job/)
    await assert.rejects(scheduler.createOrReplaceJob({name:`projects/other/locations/us-central1/jobs/firebase-schedule-nightly-us-central1`}), /Unapproved scheduler job/)
    await assert.rejects(scheduler.createOrReplaceJob({name:`projects/${project}/locations/europe-west1/jobs/firebase-schedule-nightly-europe-west1`}), /Unapproved scheduler job/)
  } finally { restore() }
  assert.equal(scheduler.createOrReplaceJob, stubbed)
  unstub()
})

test('production migration refuses wrong environments, mixed modes and malformed inventories', () => {
  const cli = createRequire(require.resolve('firebase-tools/package.json'))
  assert.throws(() => installCliGuards(cli, {...manifest,environment:'staging'}, {productionMigration:plan}))
  assert.throws(() => installCliGuards(cli, manifest, {productionMigration:plan, migrate:true}))
  assert.throws(() => installCliGuards(cli, manifest, {productionMigration:plan, bootstrap:true}))
  assert.throws(() => installCliGuards(cli, manifest, {productionMigration:plan, httpUpdatesOnly:true}))
  for (const bad of [{...plan,update:[]}, {...plan,create:['on_member']}, {...plan,update:['get_event','get_event']},
    {...plan,kinds:{...plan.kinds,get_event:'task'}}, {...plan,kinds:{get_event:'http'}}, {...plan,update:['Bad-ID']}]) {
    assert.throws(() => validateProductionMigration(manifest, bad), /exact approved inventory/)
  }
  assert.equal(endpointKind({httpsTrigger:{}}), 'http')
  assert.equal(endpointKind({httpsTrigger:{},eventTrigger:{}}), null)
  assert.equal(endpointKind({}), null)
})

test('production migration needs its own approval, the named operator and a clean approved main source', () => {
  const env = {BOOTSTRAP_OPERATOR_EMAIL:operator, BOOTSTRAP_APPROVED_SHA:sha, PRODUCTION_MIGRATION_APPROVED:'true'}
  const source = {sha, clean:true, onMain:true}
  validateMigration(manifest, env, source)
  for (const [m, e, s] of [
    [manifest, {...env,PRODUCTION_MIGRATION_APPROVED:'yes'}, source],
    [manifest, {...env,PRODUCTION_MIGRATION_APPROVED:undefined,MIGRATION_APPROVED:'true',BOOTSTRAP_CLOUD_APPROVED:'true'}, source],
    [manifest, {...env,CI:'true'}, source], [manifest, {...env,GITHUB_ACTIONS:'true'}, source],
    [manifest, {...env,FIREBASE_TOKEN:'x'}, source],
    [manifest, {...env,BOOTSTRAP_OPERATOR_EMAIL:'other@example.com'}, source],
    [manifest, {...env,BOOTSTRAP_APPROVED_SHA:'b'.repeat(40)}, source],
    [manifest, env, {...source,clean:false}], [manifest, env, {...source,onMain:false}],
    [manifest, env, {...source,sha:'b'.repeat(40)}],
    [{...manifest,environment:'staging'}, env, source], [{...manifest,project:'mcp-website-dev-39539'}, env, source]]) {
    assert.throws(() => validateMigration(m, e, s), /Production migration validation failed|exact approved inventory/)
  }
})

test('production migration checks the artifact registry itself, with the same rule as the Python layer', async () => {
  const cli = createRequire(require.resolve('firebase-tools/package.json'))
  const artifacts = cli('./lib/functions/artifacts.js')
  const savedRepo = artifacts.getRepo
  const {functions, unstub} = stub(cli)
  const repoName = `projects/${project}/locations/us-central1/repositories/gcf-artifacts`
  const keep = {action:'KEEP'}, remove = {action:'DELETE'}
  const optOut = {'firebase-functions-cleanup-opted-out':'true'}
  let repo
  artifacts.getRepo = async () => repo
  const restore = installCliGuards(cli, manifest, {productionMigration:plan})
  try {
    for (const allowed of [{labels:optOut}, {cleanupPolicies:{a:keep}},
      {cleanupPolicies:{a:keep,b:remove}, cleanupPolicyDryRun:true}, {labels:optOut, cleanupPolicies:{a:keep,b:remove}, cleanupPolicyDryRun:true}]) {
      repo = {name:repoName, ...allowed}
      assert.deepEqual(await artifacts.checkCleanupPolicy(project, ['us-central1']), {locationsToSetup:[],locationsWithErrors:[]})
    }
    // The opt-out label alone does not disable an existing DELETE policy: the CLI guard refuses it mid-run.
    for (const refused of [{}, {labels:optOut, cleanupPolicies:{a:remove}}, {cleanupPolicies:{a:keep,b:remove}},
      {labels:optOut, cleanupPolicies:{a:keep,b:remove}, cleanupPolicyDryRun:false}]) {
      repo = {name:repoName, ...refused}
      await assert.rejects(artifacts.checkCleanupPolicy(project, ['us-central1']), /retention required/)
    }
    repo = {name:repoName, labels:optOut}
    await assert.rejects(artifacts.checkCleanupPolicy('other', ['us-central1']), /Unexpected artifact repository/)
    await assert.rejects(artifacts.checkCleanupPolicy(project, ['europe-west1']), /Unexpected artifact repository/)
  } finally { restore(); artifacts.getRepo = savedRepo; unstub() }
})

test('production migration updates exactly one SSR site function and nothing it has not seen', async () => {
  const cli = createRequire(require.resolve('firebase-tools/package.json'))
  const {functions, calls, unstub} = stub(cli)
  const restore = installCliGuards(cli, manifest, {productionMigration:plan})
  const ssr = id => ({platform:'gcfv2',id,region:'us-central1',project,entryPoint:id,runtime:'nodejs22',
    codebase:'firebase-frameworks-' + project, source:{storageSource:{bucket:'b',object:'o'}},
    serviceAccount:identities.WEB_RUNTIME_SERVICE_ACCOUNT, labels:{}, httpsTrigger:{}})
  try {
    await assert.rejects(functions.updateFunction({name:name('ssrsite')}), /Unapproved production update/)
    functions.functionFromEndpoint(ssr('ssrsite'))
    await functions.updateFunction({name:name('ssrsite')})
    assert.deepEqual(calls.update, [name('ssrsite')])
    assert.throws(() => functions.functionFromEndpoint(ssr('anotherssr')), /Unexpected extra SSR function/)
    // The SSR site must stay HTTP: an event or scheduled site function is refused by the restricted rule.
    assert.throws(() => functions.functionFromEndpoint({...ssr('ssrsite'), httpsTrigger:undefined, scheduleTrigger:{schedule:'every 24 hours'}}), /only permit HTTP functions/)
  } finally { restore(); unstub() }
})

test('update-only production migration has no function to create and keeps every guard', async () => {
  const cli = createRequire(require.resolve('firebase-tools/package.json'))
  const updateOnly = {...manifest, bootstrap:{operator, endpoints, create:[]}}
  const only = migrationPlan(updateOnly)
  assert.deepEqual(only.create, [])
  assert.equal(only.update.length, endpoints.length)
  const {functions, calls, unstub} = stub(cli)
  const restore = installCliGuards(cli, updateOnly, {productionMigration:only})
  try {
    await functions.updateFunction({name:name('deployment_health')})
    assert.deepEqual(calls.update, [name('deployment_health')])
    await assert.rejects(functions.createFunction({name:name('deployment_health')}), /Unapproved production creation/)
    await assert.rejects(functions.createFunction({name:name('brand_new')}), /Unapproved production creation/)
    await assert.rejects(functions.updateFunction({name:name('brand_new')}), /Unapproved production update/)
  } finally { restore(); unstub() }
})
