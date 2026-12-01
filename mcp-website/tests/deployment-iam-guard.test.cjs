const {test} = require('node:test')
const assert = require('node:assert/strict')
const {createRequire} = require('node:module')
const cli = createRequire(require.resolve('firebase-tools/package.json'))
const {installCliGuards} = require('../../scripts/deployment/cli-guards.cjs')

const project = 'mcp-website-dev-39539'
const number = '1005755179074'
const manifest = {project,environment:'staging',wif_provider:`projects/${number}/locations/global/workloadIdentityPools/github-actions/providers/main-release`,
  identities:Object.fromEntries([['DEPLOY','github-deploy'],['BUILD','functions-build'],
    ['RUNTIME','app-runtime'],['WEB_RUNTIME','web-runtime']].map(([key,id]) =>
    [key + '_SERVICE_ACCOUNT',`${id}@${project}.iam.gserviceaccount.com`]))}
const endpoint = {project,region:'us-central1',platform:'gcfv2',id:'on_member_created',
  entryPoint:'on_member_created',runtime:'python311',codebase:'python_codebase',
  serviceAccount:manifest.identities.RUNTIME_SERVICE_ACCOUNT,
  eventTrigger:{eventType:'google.cloud.firestore.document.v1.created',eventFilters:{database:'(default)'}}}
const policy = {bindings:[
  ['roles/cloudfunctions.standardServiceAgent',`service-${number}@gcf-admin-robot.iam.gserviceaccount.com`],
  ['roles/cloudbuild.serviceAgent',`service-${number}@gcp-sa-cloudbuild.iam.gserviceaccount.com`],
  ['roles/eventarc.serviceAgent',`service-${number}@gcp-sa-eventarc.iam.gserviceaccount.com`],
  ['roles/pubsub.serviceAgent',`service-${number}@gcp-sa-pubsub.iam.gserviceaccount.com`],
  ['roles/eventarc.eventReceiver',manifest.identities.RUNTIME_SERVICE_ACCOUNT],
].map(([role,email]) => ({role,members:['serviceAccount:' + email]}))}

test('ordinary staging permits approved HTTP updates and refuses topology and secret IAM writes', async () => {
  const functions = cli('./lib/gcp/cloudfunctionsv2.js')
  const secrets = cli('./lib/gcp/secretManager.js')
  const saved = {update:functions.updateFunction,create:functions.createFunction,remove:functions.deleteFunction}
  const updates = []
  let topologyWrites = 0
  functions.updateFunction = async row => {updates.push(row.name)}
  functions.createFunction = functions.deleteFunction = async () => {topologyWrites++}
  const restore = installCliGuards(cli,manifest,{httpUpdatesOnly:true,approvedFunctions:['get_event']})
  const name = id => `projects/${project}/locations/us-central1/functions/${id}`
  try {
    await assert.rejects(functions.createFunction({name:name('get_event')}))
    await assert.rejects(functions.deleteFunction(name('get_event')))
    await assert.rejects(functions.updateFunction({name:name('not_approved')}))
    await assert.rejects(secrets.setIamPolicy(project,'synthetic-secret',{}))
    const http = {...endpoint,id:'get_event',entryPoint:'get_event',httpsTrigger:{}}
    delete http.eventTrigger
    for (const trigger of [{eventTrigger:endpoint.eventTrigger}, {scheduleTrigger:{}},
      {taskQueueTrigger:{}}, {blockingTrigger:{}}]) {
      assert.throws(() => functions.functionFromEndpoint({...http,...trigger}), /HTTP/)
    }
    functions.functionFromEndpoint(http)
    await functions.updateFunction({name:name('get_event')})
    assert.deepEqual(updates,[name('get_event')])
    assert.equal(topologyWrites,0)
  } finally {
    restore()
    functions.updateFunction = saved.update
    functions.createFunction = saved.create
    functions.deleteFunction = saved.remove
  }
  assert.throws(() => installCliGuards(cli,manifest,{httpUpdatesOnly:true,approvedFunctions:[]}))
  assert.throws(() => installCliGuards(cli,manifest,{httpUpdatesOnly:true,bootstrap:true}))
  assert.throws(() => installCliGuards(cli,{...manifest,environment:'production'},{httpUpdatesOnly:true,approvedFunctions:['get_event']}))
})

test('ordinary staging checks artifact retention before proceeding past deployment preflight', async () => {
  const artifacts = cli('./lib/functions/artifacts.js')
  const resource = cli('./lib/gcp/resourceManager.js')
  const checks = cli('./lib/deploy/functions/checkIam.js')
  const saved = {repo:artifacts.getRepo,policy:resource.getIamPolicy}
  let repo = {name:`projects/${project}/locations/us-central1/repositories/gcf-artifacts`}
  let iamReads = 0
  artifacts.getRepo = async () => repo
  resource.getIamPolicy = async () => {iamReads++;return structuredClone(policy)}
  const restore = installCliGuards(cli,manifest,{httpUpdatesOnly:true,approvedFunctions:['get_event']})
  const http = {...endpoint,id:'get_event',entryPoint:'get_event',httpsTrigger:{}}
  delete http.eventTrigger
  const want = {endpoints:{'us-central1':{get_event:http}}}
  try {
    await assert.rejects(checks.ensureServiceAgentRoles(project,number,want),/retention/)
    assert.equal(iamReads,0)
    repo = {...repo,labels:{'firebase-functions-cleanup-opted-out':'true'}}
    await checks.ensureServiceAgentRoles(project,number,want)
    assert.equal(iamReads,1)
    repo = {...repo,labels:{},cleanupPolicies:{delete:{action:'DELETE'}}}
    await assert.rejects(checks.ensureServiceAgentRoles(project,number,want),/retention/)
    assert.equal(iamReads,1)
    // The Firebase opt-out label does not neutralize an existing DELETE policy.
    repo = {...repo,labels:{'firebase-functions-cleanup-opted-out':'true'},cleanupPolicyDryRun:false}
    await assert.rejects(checks.ensureServiceAgentRoles(project,number,want),/retention/)
    assert.equal(iamReads,1)
    repo = {...repo,cleanupPolicyDryRun:true}
    await checks.ensureServiceAgentRoles(project,number,want)
    assert.equal(iamReads,2)
  } finally {
    restore()
    artifacts.getRepo = saved.repo
    resource.getIamPolicy = saved.policy
  }
})

test('first Firestore deployment validates explicit bindings and cannot write project IAM', async () => {
  const resource = cli('./lib/gcp/resourceManager.js')
  const checks = cli('./lib/deploy/functions/checkIam.js')
  const savedGet = resource.getIamPolicy
  const savedSet = resource.setIamPolicy
  let writes = 0
  resource.getIamPolicy = async () => structuredClone(policy)
  resource.setIamPolicy = async () => { writes++; throw new Error('Unexpected live mutation') }
  const restore = installCliGuards(cli,manifest)
  try {
    const want = {endpoints:{'us-central1':{on_member_created:endpoint}}}
    await checks.ensureServiceAgentRoles(project,number,want,{endpoints:{}},false)
    assert.equal(writes,0)
    await assert.rejects(resource.setIamPolicy(number,{bindings:[]}),/IAM/)
    assert.equal(writes,0)
    resource.getIamPolicy = async () => ({bindings:policy.bindings.slice(0,2)})
    await assert.rejects(checks.ensureServiceAgentRoles(project,number,want,{endpoints:{}},false),/IAM/)
    assert.equal(writes,0)
    await assert.rejects(checks.ensureServiceAgentRoles('other-project',number,want,{endpoints:{}},false))
  } finally {
    restore()
    resource.getIamPolicy = savedGet
    resource.setIamPolicy = savedSet
  }
})

test('existing legacy Functions service-agent binding remains compatible', async () => {
  const resource = cli('./lib/gcp/resourceManager.js')
  const checks = cli('./lib/deploy/functions/checkIam.js')
  const savedGet = resource.getIamPolicy
  const legacy = structuredClone(policy)
  legacy.bindings[0].role = 'roles/cloudfunctions.serviceAgent'
  resource.getIamPolicy = async () => legacy
  const restore = installCliGuards(cli,manifest)
  try {
    await checks.ensureServiceAgentRoles(project,number,
      {endpoints:{'us-central1':{on_member_created:endpoint}}},{endpoints:{}},false)
  } finally {restore();resource.getIamPolicy = savedGet}
})

test('Functions service-agent compatibility still requires the exact unconditional principal', async () => {
  const resource = cli('./lib/gcp/resourceManager.js')
  const checks = cli('./lib/deploy/functions/checkIam.js')
  const savedGet = resource.getIamPolicy
  const restore = installCliGuards(cli,manifest)
  try {
    for (const role of ['roles/cloudfunctions.standardServiceAgent','roles/cloudfunctions.serviceAgent']) {
      for (const change of [
        {members:['serviceAccount:' + manifest.identities.RUNTIME_SERVICE_ACCOUNT]},
        {members:[`serviceAccount:service-999999999@gcf-admin-robot.iam.gserviceaccount.com`]},
        {condition:{title:'synthetic-condition',expression:'true'}},
        {role:'roles/editor'},
        {role:'roles/cloudfunctions.admin'},
      ]) {
        const invalid = structuredClone(policy)
        invalid.bindings[0] = {...invalid.bindings[0],role,...change}
        resource.getIamPolicy = async () => invalid
        await assert.rejects(checks.ensureServiceAgentRoles(project,number,
          {endpoints:{'us-central1':{on_member_created:endpoint}}},{endpoints:{}},false),/IAM/)
      }
    }
  } finally {restore();resource.getIamPolicy = savedGet}
})

test('ordinary releases preserve invoker policy and refuse implicit policy changes', async () => {
  const run = cli('./lib/gcp/run.js')
  const savedGet = run.getIamPolicy
  run.getIamPolicy = async () => ({bindings:[{role:'roles/run.invoker',members:['allUsers']}]})
  const restore = installCliGuards(cli,manifest)
  const service = `projects/${project}/locations/us-central1/services/public-api`
  try {
    await run.setInvokerUpdate(project,service,['public'])
    await assert.rejects(run.setInvokerUpdate(project,service,[manifest.identities.RUNTIME_SERVICE_ACCOUNT]),/IAM/)
    await assert.rejects(run.setInvokerCreate(project,service,['public']),/IAM/)
    await assert.rejects(run.setIamPolicy(service,{bindings:[]}),/IAM/)
    await assert.rejects(run.setInvokerUpdate('other-project',service,['public']))
  } finally {
    restore()
    run.getIamPolicy = savedGet
  }
})

test('service IAM refuses nested paths and bootstrap refuses production', async () => {
  const run = cli('./lib/gcp/run.js')
  const restore = installCliGuards(cli,manifest)
  try {
    await assert.rejects(run.setInvokerUpdate(project,
      `projects/${project}/locations/us-central1/services/extra/public-api`,['public']),/target/)
  } finally { restore() }
  const prod = 'mcp-website-2a1ad'
  assert.throws(() => installCliGuards(cli,{...manifest,environment:'production',project:prod,
    identities:Object.fromEntries(Object.entries(manifest.identities).map(([key,value]) => [key,value.replace(project,prod)]))},
  {bootstrap:true}),/staging/)
})

test('real CLI selectors select exactly HTTP endpoints and reject prefix collisions', () => {
  const {bootstrapSelectors} = require('../../scripts/deployment/cli-guards.cjs')
  const endpoints = [{id:'get_event',kind:'http'},{id:'on_member',kind:'event'},{id:'cleanup',kind:'schedule'}]
  assert.equal(bootstrapSelectors(cli,endpoints),'functions:python_codebase:get_event')
  for (const rows of [[], [...endpoints,endpoints[0]], [{id:'api',kind:'http'},{id:'api-extra',kind:'event'}],
    [{id:'unknown',kind:'other'}]]) assert.throws(() => bootstrapSelectors(cli,rows))
})

test('real Fabricator resource exhaustion cannot delete or recreate during bootstrap', async () => {
  const functions = cli('./lib/gcp/cloudfunctionsv2.js')
  const poller = cli('./lib/operation-poller.js')
  const {Fabricator} = cli('./lib/deploy/functions/release/fabricator.js')
  const saved = {create:functions.createFunction,delete:functions.deleteFunction,poll:poller.pollOperation}
  let creates = 0, deletes = 0
  functions.createFunction = async () => {
    creates++
    if (creates === 1) throw Object.assign(new Error('Synthetic resource exhaustion'),{code:8})
    return {name:'synthetic-create'}
  }
  functions.deleteFunction = async () => {deletes++;return {name:'synthetic-delete'}}
  poller.pollOperation = async () => ({serviceConfig:{}})
  const restore = installCliGuards(cli,manifest,{bootstrap:true,approvedFunctions:['get_event']})
  try {
    const executor = {run:async callback => callback()}
    const fabricator = new Fabricator({executor,functionExecutor:executor,
      sources:{python_codebase:{storage:{bucket:'synthetic',object:'source.zip'}}},projectNumber:number})
    const http = {...endpoint,id:'get_event',entryPoint:'get_event',httpsTrigger:{}}
    delete http.eventTrigger
    await assert.rejects(fabricator.createV2Function(http,{abort(){},getToken:async () => undefined,poller(){}}))
    assert.equal(creates,1)
    assert.equal(deletes,0)
    await assert.rejects(functions.updateFunction({}),/Bootstrap/)
  } finally {
    restore()
    functions.createFunction = saved.create
    functions.deleteFunction = saved.delete
    poller.pollOperation = saved.poll
  }
})

test('bootstrap checks real CLI cleanup metadata before deployment and never changes policy', async () => {
  const artifacts = cli('./lib/functions/artifacts.js')
  const savedGet = artifacts.getRepo
  const name = `projects/${project}/locations/us-central1/repositories/gcf-artifacts`
  let repo = {name,labels:{'firebase-functions-cleanup-opted-out':'true'}}
  artifacts.getRepo = async () => repo
  const restore = installCliGuards(cli,manifest,{bootstrap:true,approvedFunctions:['get_event']})
  try {
    assert.deepEqual(await artifacts.checkCleanupPolicy(project,['us-central1']),{locationsToSetup:[],locationsWithErrors:[]})
    repo = {name}
    await assert.rejects(artifacts.checkCleanupPolicy(project,['us-central1']),/retention/)
    await assert.rejects(artifacts.setCleanupPolicies(project,['us-central1'],1),/policy/)
  } finally {restore();artifacts.getRepo = savedGet}
})

const prodProject = 'mcp-website-2a1ad'
const production = {...manifest,environment:'production',project:prodProject,
  wif_provider:'projects/407185703168/locations/global/workloadIdentityPools/github-actions/providers/main-release',
  identities:Object.fromEntries(Object.entries(manifest.identities).map(([key,value]) => [key,value.replace(project,prodProject)]))}
const functionName = id => `projects/${project}/locations/us-central1/functions/${id}`
const httpEndpoint = () => { const http = {...endpoint,id:'get_event',entryPoint:'get_event',httpsTrigger:{}}; delete http.eventTrigger; return http }

function stubWrites() {
  const functions = cli('./lib/gcp/cloudfunctionsv2.js')
  const scheduler = cli('./lib/gcp/cloudscheduler.js')
  const saved = {update:functions.updateFunction,create:functions.createFunction,remove:functions.deleteFunction,job:scheduler.createOrReplaceJob}
  const writes = []
  functions.updateFunction = async row => {writes.push(['update',row.name])}
  functions.createFunction = async row => {writes.push(['create',row.name])}
  functions.deleteFunction = async name => {writes.push(['delete',name])}
  scheduler.createOrReplaceJob = async job => {writes.push(['job',job?.name])}
  return {functions,scheduler,writes,restore() {
    functions.updateFunction = saved.update; functions.createFunction = saved.create
    functions.deleteFunction = saved.remove; scheduler.createOrReplaceJob = saved.job
  }}
}

test('ordinary staging updates approved triggers in place but never creates, deletes or schedules', async () => {
  const stub = stubWrites()
  const restore = installCliGuards(cli,manifest,{httpUpdatesOnly:true,approvedFunctions:['get_event','on_member_created'],
    eventFunctions:['on_member_created']})
  try {
    stub.functions.functionFromEndpoint(httpEndpoint())
    stub.functions.functionFromEndpoint(endpoint)
    assert.throws(() => stub.functions.functionFromEndpoint({...endpoint,id:'on_other',entryPoint:'on_other'}),/approved triggers|Unapproved/)
    const {eventTrigger, ...noTrigger} = endpoint
    assert.throws(() => stub.functions.functionFromEndpoint({...noTrigger,scheduleTrigger:{}}),/HTTP/)
    assert.throws(() => stub.functions.functionFromEndpoint({...endpoint,scheduleTrigger:{}}),/HTTP/)
    await stub.functions.updateFunction({name:functionName('on_member_created')})
    await stub.functions.updateFunction({name:functionName('get_event')})
    await assert.rejects(stub.functions.updateFunction({name:functionName('on_other')}),/Unapproved/)
    await assert.rejects(stub.functions.createFunction({name:functionName('on_member_created')}),/creation/)
    await assert.rejects(stub.functions.deleteFunction(functionName('on_member_created')),/deletion/)
    await assert.rejects(stub.scheduler.createOrReplaceJob({name:'projects/x/locations/us-central1/jobs/y'}),/scheduler/)
    assert.deepEqual(stub.writes,[['update',functionName('on_member_created')],['update',functionName('get_event')]])
  } finally { restore(); stub.restore() }
})

test('the staging migration updates approved triggers in place but never creates, deletes or schedules', async () => {
  const {migrationProfile} = require('../../scripts/deployment/firebase-migrate.cjs')
  const {guards} = migrationProfile(cli,[{id:'get_event',kind:'http'},{id:'on_member_created',kind:'event'},
    {id:'cleanup',kind:'schedule'}])
  assert.deepEqual(guards,{migrate:true,approvedFunctions:['get_event','on_member_created'],
    eventFunctions:['on_member_created']})
  const stub = stubWrites()
  const restore = installCliGuards(cli,manifest,guards)
  try {
    stub.functions.functionFromEndpoint(httpEndpoint())
    stub.functions.functionFromEndpoint(endpoint)
    const {eventTrigger, ...noTrigger} = endpoint
    assert.throws(() => stub.functions.functionFromEndpoint({...noTrigger,scheduleTrigger:{}}),/HTTP/)
    assert.throws(() => stub.functions.functionFromEndpoint({...endpoint,id:'on_other',entryPoint:'on_other'}),/approved triggers|Unapproved/)
    await stub.functions.updateFunction({name:functionName('on_member_created')})
    await assert.rejects(stub.functions.createFunction({name:functionName('on_member_created')}),/updates existing functions only/)
    await assert.rejects(stub.functions.deleteFunction(functionName('on_member_created')),/deletion/)
    await assert.rejects(stub.scheduler.createOrReplaceJob({name:'projects/x/locations/us-central1/jobs/y'}),/scheduler/)
    assert.deepEqual(stub.writes,[['update',functionName('on_member_created')]])
  } finally { restore(); stub.restore() }
})

test('event functions are a staging-only option of the release, the trigger creation and the migration', () => {
  for (const options of [{eventFunctions:['on_member_created']},
    {bootstrap:true,approvedFunctions:['on_member_created'],eventFunctions:['on_member_created']},
    {migrate:true,approvedFunctions:['get_event'],eventFunctions:['on_member_created']},
    {httpUpdatesOnly:true,approvedFunctions:['get_event'],eventFunctions:['on_member_created']},
    {httpUpdatesOnly:true,approvedFunctions:['Bad-Id'],eventFunctions:['Bad-Id']},
    {httpUpdatesOnly:true,approvedFunctions:['get_event'],reportMissingBindings:true}]) {
    assert.throws(() => installCliGuards(cli,manifest,options))
  }
  for (const options of [{eventFunctions:['on_member_created'],approvedFunctions:['on_member_created']},
    {createTriggers:true,approvedFunctions:['on_member_created'],eventFunctions:['on_member_created']},
    {migrate:true,approvedFunctions:['on_member_created'],eventFunctions:['on_member_created']}]) {
    assert.throws(() => installCliGuards(cli,production,options))
  }
})

test('production guards are unchanged: no trigger restriction, no scheduler or staging option', async () => {
  const stub = stubWrites()
  const restore = installCliGuards(cli,production)
  try {
    const prodEndpoint = {...endpoint,project:prodProject,serviceAccount:production.identities.RUNTIME_SERVICE_ACCOUNT}
    stub.functions.functionFromEndpoint(prodEndpoint)
    const {eventTrigger, ...noTrigger} = prodEndpoint
    stub.functions.functionFromEndpoint({...noTrigger,id:'nightly',scheduleTrigger:{}})
    await stub.functions.createFunction({name:'p/new'})
    await stub.functions.updateFunction({name:'p/existing'})
    await stub.scheduler.createOrReplaceJob({name:'p/job'})
    assert.deepEqual(stub.writes.map(([kind]) => kind),['create','update','job'])
  } finally { restore(); stub.restore() }
})

const triggerOptions = {createTriggers:true,approvedFunctions:['on_member_created'],eventFunctions:['on_member_created']}

test('trigger creation creates only the approved triggers and nothing else', async () => {
  const stub = stubWrites()
  const secrets = cli('./lib/gcp/secretManager.js')
  const resource = cli('./lib/gcp/resourceManager.js')
  const run = cli('./lib/gcp/run.js')
  const restore = installCliGuards(cli,manifest,triggerOptions)
  const service = `projects/${project}/locations/us-central1/services/on-member-created`
  try {
    stub.functions.functionFromEndpoint(endpoint)
    assert.throws(() => stub.functions.functionFromEndpoint(httpEndpoint()),/approved triggers/)
    assert.throws(() => stub.functions.functionFromEndpoint({...endpoint,id:'on_other',entryPoint:'on_other'}),/approved triggers/)
    assert.throws(() => stub.functions.functionFromEndpoint({...httpEndpoint(),codebase:`firebase-frameworks-${project}`,
      runtime:'nodejs22',serviceAccount:manifest.identities.WEB_RUNTIME_SERVICE_ACCOUNT}),/approved triggers/)
    await stub.functions.createFunction({name:functionName('on_member_created')})
    await assert.rejects(stub.functions.createFunction({name:functionName('get_event')}),/Unapproved trigger creation/)
    await assert.rejects(stub.functions.createFunction({name:'projects/other/locations/us-central1/functions/on_member_created'}),/Unapproved/)
    await assert.rejects(stub.functions.updateFunction({name:functionName('get_event')}),/updates/)
    await assert.rejects(stub.functions.deleteFunction(functionName('get_event')),/deletion/)
    await assert.rejects(stub.scheduler.createOrReplaceJob({name:'job'}),/scheduler/)
    await assert.rejects(secrets.setIamPolicy(project,'synthetic-secret',{}),/Secret IAM/)
    await assert.rejects(resource.setIamPolicy(number,{bindings:[]}),/Project IAM/)
    await assert.rejects(run.setIamPolicy(service,{bindings:[]}),/Service IAM/)
    await assert.rejects(run.setInvokerCreate(project,service,['public']),/New service IAM/)
    assert.deepEqual(stub.writes,[['create',functionName('on_member_created')]])
  } finally { restore(); stub.restore() }
  for (const options of [{...triggerOptions,approvedFunctions:['on_member_created','get_event']},
    {...triggerOptions,eventFunctions:[],approvedFunctions:[]}, {...triggerOptions,httpUpdatesOnly:true},
    {...triggerOptions,bootstrap:true}, {...triggerOptions,migrate:true}]) {
    assert.throws(() => installCliGuards(cli,manifest,options))
  }
})

test('trigger creation dry run reports exactly the missing bindings; the real run refuses without them', async () => {
  const resource = cli('./lib/gcp/resourceManager.js')
  const checks = cli('./lib/deploy/functions/checkIam.js')
  const artifacts = cli('./lib/functions/artifacts.js')
  const saved = {get:resource.getIamPolicy,set:resource.setIamPolicy,repo:artifacts.getRepo,log:console.log}
  let writes = 0
  resource.getIamPolicy = async () => ({bindings:structuredClone(policy.bindings.slice(0,2))})
  resource.setIamPolicy = async () => { writes++ }
  artifacts.getRepo = async () => ({name:`projects/${project}/locations/us-central1/repositories/gcf-artifacts`,
    labels:{'firebase-functions-cleanup-opted-out':'true'}})
  const want = {endpoints:{'us-central1':{on_member_created:endpoint}}}
  const lines = []
  let restore = installCliGuards(cli,manifest,{...triggerOptions,reportMissingBindings:true})
  try {
    console.log = line => lines.push(line)
    await checks.ensureServiceAgentRoles(project,number,want,{endpoints:{}},true)
  } finally { console.log = saved.log; restore() }
  assert.deepEqual(lines,[
    `RELEASE_MISSING_BINDING=roles/eventarc.serviceAgent serviceAccount:service-${number}@gcp-sa-eventarc.iam.gserviceaccount.com`,
    `RELEASE_MISSING_BINDING=roles/pubsub.serviceAgent serviceAccount:service-${number}@gcp-sa-pubsub.iam.gserviceaccount.com`,
    `RELEASE_MISSING_BINDING=roles/eventarc.eventReceiver serviceAccount:${manifest.identities.RUNTIME_SERVICE_ACCOUNT}`])
  restore = installCliGuards(cli,manifest,triggerOptions)
  try {
    await assert.rejects(checks.ensureServiceAgentRoles(project,number,want,{endpoints:{}},false),/IAM binding is missing/)
    resource.getIamPolicy = async () => structuredClone(policy)
    await checks.ensureServiceAgentRoles(project,number,want,{endpoints:{}},false)
    assert.equal(writes,0)
  } finally {
    restore()
    resource.getIamPolicy = saved.get; resource.setIamPolicy = saved.set; artifacts.getRepo = saved.repo
  }
})

test('trigger dry run records proposed Google-owned identities without identity reads or writes', async () => {
  const {Client} = cli('./lib/apiv2.js')
  const config = cli('./lib/configstore.js').configstore
  const prepare = cli('./lib/deploy/functions/prepare.js')
  const api = cli('./lib/ensureApiEnabled.js')
  const usage = cli('./lib/gcp/serviceusage.js')
  const saved = {request:Client.prototype.request,get:config.get,set:config.set,log:console.log,
    ensure:api.ensure,generate:usage.generateServiceIdentity}
  let cache = {}, enabled = true
  const requests = [], output = []
  config.get = key => { assert.equal(key,'apiEnablementCache'); return cache }
  config.set = (key,value) => { assert.equal(key,'apiEnablementCache'); cache = value }
  console.log = line => output.push(line)
  Client.prototype.request = async function(options) {
    requests.push({method:options.method,path:options.path})
    // Google-owned service agents are not ordinary service accounts of the consumer project.
    if (options.method !== 'GET' || !options.path.includes('/services/')) throw new Error('Forbidden identity lookup/write')
    return {body:{state:enabled ? 'ENABLED' : 'DISABLED'}}
  }
  const want = {requiredAPIs:{},endpoints:{'us-central1':{on_member_created:endpoint}}}
  const restore = installCliGuards(cli,manifest,{...triggerOptions,reportMissingBindings:true})
  try {
    await prepare.ensureAllRequiredAPIsEnabled(number,want)
    assert.deepEqual(requests.filter(row => row.method !== 'GET' || row.path.includes('/serviceAccounts/')),[])
    assert.deepEqual(output,[
      `RELEASE_PLANNED_IDENTITY=pubsub.googleapis.com service-${number}@gcp-sa-pubsub.iam.gserviceaccount.com`,
      `RELEASE_PLANNED_IDENTITY=eventarc.googleapis.com service-${number}@gcp-sa-eventarc.iam.gserviceaccount.com`,
    ])
    enabled = false; cache = {}; requests.length = 0
    await assert.rejects(prepare.ensureAllRequiredAPIsEnabled(number,want))
    assert.deepEqual(requests.filter(row => row.method !== 'GET'),[])
    await assert.rejects(usage.generateServiceIdentity('999','pubsub.googleapis.com'))
    await assert.rejects(usage.generateServiceIdentity(number,'other.googleapis.com'))
    await assert.rejects(api.ensure('wrong-project','pubsub.googleapis.com','functions'))
    await assert.rejects(api.ensure(number,'unexpected.googleapis.com','functions'))
  } finally {
    restore(); console.log = saved.log
    Client.prototype.request = saved.request; config.get = saved.get; config.set = saved.set
  }
  assert.equal(api.ensure,saved.ensure)
  assert.equal(usage.generateServiceIdentity,saved.generate)
})

test('approved trigger identity initialization validates exact ServiceUsage writes and completed responses', async () => {
  const {Client} = cli('./lib/apiv2.js')
  const usage = cli('./lib/gcp/serviceusage.js')
  const api = cli('./lib/ensureApiEnabled.js')
  const poller = cli('./lib/operation-poller.js')
  const saved = {request:Client.prototype.request,generate:usage.generateServiceIdentity,ensure:api.ensure,poll:poller.pollOperation}
  const requests = []
  let state = 'complete'
  const email = `service-${number}@gcp-sa-pubsub.iam.gserviceaccount.com`
  Client.prototype.request = async function(options) {
    requests.push({method:options.method,path:options.path})
    assert.equal(this.opts.urlPrefix,'https://serviceusage.googleapis.com')
    if (options.method === 'POST') {
      assert.equal(options.path,`projects/${number}/services/pubsub.googleapis.com:generateServiceIdentity`)
      if (state === 'pending') return {body:{name:'operations/approved-operation',done:false}}
      if (state === 'invalid-operation') return {body:{name:'projects/other/operations/unapproved',done:false}}
      return {body:{done:true,...(state === 'error' ? {error:{code:403,message:'SENTINEL'}} : {}),
        response:{email:state === 'wrong-email' ? 'other@example.com' : email}}}
    }
    assert.equal(options.method,'GET')
    if (options.path.includes('/services/')) return {body:{state:'DISABLED'}}
    assert.equal(options.path,'operations/approved-operation')
    return {body:{done:true,response:{email}}}
  }
  const restore = installCliGuards(cli,manifest,triggerOptions)
  try {
    assert.equal((await usage.generateServiceIdentity(number,'pubsub.googleapis.com')).response.email,email)
    state = 'pending'
    assert.equal((await usage.generateServiceIdentity(number,'pubsub.googleapis.com')).response.email,email)
    assert.ok(requests.some(row => row.method === 'GET'))
    for (state of ['wrong-email','error','invalid-operation']) await assert.rejects(usage.generateServiceIdentity(number,'pubsub.googleapis.com'))
    state = 'pending'
    poller.pollOperation = async options => {
      assert.equal(options.masterTimeout,60000)
      throw new Error('SDK polling timeout')
    }
    await assert.rejects(usage.generateServiceIdentity(number,'pubsub.googleapis.com'),/timeout/)
    const beforeApi = requests.length
    await assert.rejects(api.ensure(number,'pubsub.googleapis.com','functions'),/Pre-enabled API/)
    assert.deepEqual(requests.slice(beforeApi).map(row => row.method),['GET'])
    const before = requests.length
    await assert.rejects(usage.generateServiceIdentity('999','pubsub.googleapis.com'))
    await assert.rejects(usage.generateServiceIdentity(number,'unexpected.googleapis.com'))
    await assert.rejects(api.ensure(number,'unexpected.googleapis.com','functions'))
    assert.equal(requests.length,before)
  } finally {restore();Client.prototype.request=saved.request;poller.pollOperation=saved.poll}
  assert.equal(usage.generateServiceIdentity,saved.generate)
  assert.equal(api.ensure,saved.ensure)
})


test('trigger entry reports safe failure type before authentication without exposing invalid configuration', () => {
  const {spawnSync} = require('node:child_process')
  const entry = require.resolve('../../scripts/deployment/firebase-triggers.cjs')
  const result = spawnSync(process.execPath, [entry, 'plan'], {
    env:{MCP_RELEASE_CONFIG:'/SENTINEL-private-config',BOOTSTRAP_OPERATOR_ADC:'/SENTINEL-private-credential'},
    encoding:'utf8',timeout:10000,
  })
  assert.equal(result.error, undefined)
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /^RELEASE_ERROR_TYPE=Error$/m)
  assert.doesNotMatch(result.stderr, /SENTINEL|\n\s+at /)
})


test('trigger entry never reports malformed operator credential fragments', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const {spawnSync} = require('node:child_process')
  const entry = require.resolve('../../scripts/deployment/firebase-triggers.cjs')
  const root = path.resolve(path.dirname(entry),'../..')
  const directory = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'trigger-diagnostics-'))
  const preload = path.join(directory,'synthetic.cjs')
  const config = path.join(root,'.local/release/config.json')
  const adc = path.join(directory,'synthetic-adc.json')
  const profile = path.join(root,'.local/release/operator-synthetic')
  const synthetic = {...manifest,sha:'a'.repeat(40),bootstrap:{operator:'owner@example.com',
    endpoints:[{id:'on_member_created',kind:'event'}]},triggers:['on_member_created']}
  // Intercept only synthetic inputs; no real checkout state, credential, or authentication is read.
  fs.writeFileSync(preload, `
    const fs = require('node:fs')
    const read = fs.readFileSync, stat = fs.lstatSync, list = fs.readdirSync
    fs.readFileSync = (file,...args) => file === ${JSON.stringify(config)} ? ${JSON.stringify(JSON.stringify(synthetic))} :
      file === ${JSON.stringify(adc)} ? 'refreshsecretSAMPLEabcdefghijklmnopqrstuvwxyz' : read(file,...args)
    fs.lstatSync = (file,...args) => file === ${JSON.stringify(adc)} ?
      {isFile:()=>true,isSymbolicLink:()=>false,mode:0o600,uid:process.getuid()} : stat(file,...args)
    fs.readdirSync = (file,...args) => file === ${JSON.stringify(profile)} ? [] : list(file,...args)
    require('node:child_process').execFileSync = (command,args) => {
      if (command !== 'git') throw new Error('Unexpected external command')
      if (args[0] === 'rev-parse') return 'a'.repeat(40)
      if (args[0] === 'status') return ''
      if (args[0] === 'branch') return 'origin/synthetic'
      throw new Error('Unexpected git query')
    }
  `)
  try {
    const result = spawnSync(process.execPath,['--require',preload,entry,'plan'],{encoding:'utf8',timeout:10000,
      env:{MCP_RELEASE_CONFIG:config,BOOTSTRAP_OPERATOR_ADC:adc,GOOGLE_APPLICATION_CREDENTIALS:adc,
        XDG_CONFIG_HOME:profile,BOOTSTRAP_OPERATOR_EMAIL:'owner@example.com',BOOTSTRAP_APPROVED_SHA:'a'.repeat(40)}})
    assert.equal(result.error,undefined)
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.match(result.stderr,/^RELEASE_ERROR_TYPE=SyntaxError$/m)
    assert.doesNotMatch(result.stderr,/refreshsec|SAMPLE|RELEASE_MESSAGE=|\n\s+at /)
  } finally { fs.rmSync(directory,{recursive:true,force:true}) }
})


test('direct identity targets require creation approval and trusted staging source', () => {
  const {validateActivation} = require('../../scripts/deployment/firebase-triggers.cjs')
  const m = {...manifest,sha:'a'.repeat(40),bootstrap:{operator:'owner@example.com',
    endpoints:[{id:'on_member_created',kind:'event'}]},triggers:['on_member_created']}
  const env = {BOOTSTRAP_OPERATOR_EMAIL:'owner@example.com',BOOTSTRAP_APPROVED_SHA:m.sha}
  const source = {sha:m.sha,clean:true,pushed:true}
  for (const target of ['identity-pubsub','identity-eventarc']) {
    assert.throws(() => validateActivation(m,env,source,target),/approval/)
    validateActivation(m,{...env,TRIGGERS_APPROVED:'true'},source,target)
    for (const changed of [{clean:false},{pushed:false},{sha:'b'.repeat(40)}])
      assert.throws(() => validateActivation(m,{...env,TRIGGERS_APPROVED:'true'},{...source,...changed},target))
    assert.throws(() => validateActivation({...m,environment:'production'},{...env,TRIGGERS_APPROVED:'true'},source,target))
  }
})
