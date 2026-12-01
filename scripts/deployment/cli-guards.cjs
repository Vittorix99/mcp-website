const catalog = require('../../mcp-backend/functions/config/environment_catalog.json')

function requireCondition(condition, message) {
  if (!condition) throw new Error(message)
}

function validateIdentities(manifest) {
  const resource = catalog.environments[manifest.environment]
  requireCondition(['staging','production'].includes(manifest.environment) &&
    resource?.project_id === manifest.project, 'Invalid deployment project')
  const keys = ['DEPLOY_SERVICE_ACCOUNT','BUILD_SERVICE_ACCOUNT',
    'RUNTIME_SERVICE_ACCOUNT','WEB_RUNTIME_SERVICE_ACCOUNT']
  const suffix = '@' + manifest.project + '.iam.gserviceaccount.com'
  const accounts = keys.map(key => manifest.identities?.[key])
  requireCondition(accounts.every(account => typeof account === 'string' &&
    /^[a-z][a-z0-9-]{4,28}[a-z0-9]@/.test(account) && account.endsWith(suffix) &&
    account.split('@').length === 2) && new Set(accounts).size === 4,
  'Invalid deployment identities')
}

function withBuildIdentity(endpoint, manifest, convert) {
  validateIdentities(manifest)
  const python = endpoint.codebase === 'python_codebase'
  const web = endpoint.codebase === 'firebase-frameworks-' + manifest.project
  requireCondition(endpoint.project === manifest.project && endpoint.platform === 'gcfv2' &&
    endpoint.region === 'us-central1' && (python || web) &&
    endpoint.runtime === (python ? 'python311' : 'nodejs22') &&
    endpoint.serviceAccount === manifest.identities[python ? 'RUNTIME_SERVICE_ACCOUNT' : 'WEB_RUNTIME_SERVICE_ACCOUNT'],
  'Unexpected function build target')
  const result = convert(endpoint)
  requireCondition(result?.buildConfig, 'Missing function build configuration')
  return {...result, buildConfig:{...result.buildConfig,
    serviceAccount:'projects/' + manifest.project + '/serviceAccounts/' + manifest.identities.BUILD_SERVICE_ACCOUNT}}
}

function missingProjectBindings(policy, required) {
  const missing = []
  for (const expected of required) {
    const roles = Array.isArray(expected.role) ? expected.role : [expected.role]
    for (const member of expected.members) {
      if (!(policy.bindings || []).some(binding => roles.includes(binding.role) && !binding.condition &&
        binding.members?.includes(member))) missing.push({role:roles[0],member})
    }
  }
  return missing
}

function assertProjectBindings(policy, required) {
  requireCondition(missingProjectBindings(policy,required).length === 0,
    'Required project IAM binding is missing; owner provisioning required')
}

function requiredProjectBindings(manifest, number, endpoints) {
  const rows = [
    // Existing projects may still carry the deprecated service-agent role.
    [['roles/cloudfunctions.standardServiceAgent','roles/cloudfunctions.serviceAgent'],
      `service-${number}@gcf-admin-robot.iam.gserviceaccount.com`],
    ['roles/cloudbuild.serviceAgent',`service-${number}@gcp-sa-cloudbuild.iam.gserviceaccount.com`],
  ]
  if (endpoints.some(endpoint => endpoint.eventTrigger)) {
    rows.push(['roles/eventarc.serviceAgent',`service-${number}@gcp-sa-eventarc.iam.gserviceaccount.com`],
      ['roles/pubsub.serviceAgent',`service-${number}@gcp-sa-pubsub.iam.gserviceaccount.com`],
      ['roles/eventarc.eventReceiver',manifest.identities.RUNTIME_SERVICE_ACCOUNT])
  }
  return rows.map(([role,email]) => ({role,members:['serviceAccount:' + email]}))
}

// Restricted updates require retention that cannot delete saved rollback images.
// The opt-out label alone does not disable an existing DELETE policy.
function migrationRetentionAllowed(repo) {
  const policies = Object.values(repo.cleanupPolicies || {})
  if (repo.cleanupPolicyDryRun !== true && policies.some(policy => policy.action === 'DELETE')) return false
  return repo.labels?.['firebase-functions-cleanup-opted-out'] === 'true' ||
    (policies.length > 0 && (repo.cleanupPolicyDryRun === true || policies.every(policy => policy.action !== 'DELETE')))
}

// One-time production migration: `update` ids already exist and are updated in place, `create` ids are the only
// functions that may be created (public HTTP only), `kinds` maps every approved id to http|event|schedule.
function validateProductionMigration(manifest, plan) {
  const ids = [...plan.update, ...plan.create]
  requireCondition(manifest.environment === 'production' && manifest.project === catalog.environments.production.project_id &&
    ids.every(id => /^[a-z][a-z0-9_-]{0,62}$/.test(id)) && new Set(ids).size === ids.length &&
    plan.update.length > 0 && plan.create.every(id => plan.kinds[id] === 'http') &&
    ids.every(id => ['http','event','schedule'].includes(plan.kinds[id])) &&
    Object.keys(plan.kinds).length === ids.length, 'Production migration requires an exact approved inventory')
}

function endpointKind(endpoint) {
  const kinds = [['httpsTrigger','http'],['eventTrigger','event'],['scheduleTrigger','schedule']]
    .filter(([field]) => endpoint[field]).map(([, kind]) => kind)
  const others = ['callableTrigger','taskQueueTrigger','blockingTrigger'].some(field => endpoint[field])
  return kinds.length === 1 && !others ? kinds[0] : null
}

const TRIGGER_APIS = new Set(['cloudfunctions.googleapis.com','cloudbuild.googleapis.com','run.googleapis.com',
  'artifactregistry.googleapis.com','secretmanager.googleapis.com','firebasehosting.googleapis.com',
  'eventarc.googleapis.com','pubsub.googleapis.com','firestore.googleapis.com','storage.googleapis.com',
  'identitytoolkit.googleapis.com','cloudscheduler.googleapis.com'])

function triggerServiceIdentities(manifest) {
  requireCondition(manifest.environment === 'staging' && manifest.project === catalog.environments.staging.project_id &&
    manifest.wif_provider?.split('/')[1] === '1005755179074', 'Unexpected service identity project')
  return ['pubsub','eventarc'].map(service => ({service:service + '.googleapis.com',
    email:`service-1005755179074@gcp-sa-${service}.iam.gserviceaccount.com`}))
}

const FUNCTION_ID = /^[a-z][a-z0-9_-]{0,62}$/

// `eventFunctions`: the approved ids that are Firestore triggers (staging only). The ordinary staging release may update
// them in place like the HTTP ones; `createTriggers` is the one-time owner creation of exactly those ids, nothing else.
function installCliGuards(cli, manifest, {bootstrap = false, migrate = false, httpUpdatesOnly = false, approvedFunctions = [],
  eventFunctions = [], createTriggers = false, reportMissingBindings = false, productionMigration = null} = {}) {
  validateIdentities(manifest)
  requireCondition(!productionMigration || (!bootstrap && !migrate && !httpUpdatesOnly && !createTriggers), 'Production migration excludes other restricted modes')
  if (productionMigration) validateProductionMigration(manifest, productionMigration)
  requireCondition(!createTriggers || (!bootstrap && !migrate && !httpUpdatesOnly && manifest.environment === 'staging' &&
    eventFunctions.length > 0 && JSON.stringify([...approvedFunctions].sort()) === JSON.stringify([...eventFunctions].sort())),
  'Trigger creation requires staging and an approved trigger inventory')
  requireCondition(eventFunctions.length === 0 || ((httpUpdatesOnly || createTriggers || migrate) &&
    manifest.environment === 'staging' &&
    eventFunctions.every(id => FUNCTION_ID.test(id) && approvedFunctions.includes(id)) &&
    new Set(eventFunctions).size === eventFunctions.length), 'Event functions require an approved staging inventory')
  // Reporting instead of refusing is only for the trigger creation dry run, which cannot write anything.
  requireCondition(!reportMissingBindings || createTriggers, 'Binding report requires the trigger creation dry run')
  requireCondition(!bootstrap || manifest.environment === 'staging', 'Bootstrap requires staging')
  // One-time owner migration: update the existing approved functions in place, never create or delete.
  requireCondition(!migrate || (!bootstrap && manifest.environment === 'staging'), 'Migration requires staging and excludes bootstrap')
  requireCondition(!httpUpdatesOnly || (!bootstrap && !migrate && manifest.environment === 'staging' &&
    approvedFunctions.length > 0 && approvedFunctions.every(id => /^[a-z][a-z0-9_-]{0,62}$/.test(id)) &&
    new Set(approvedFunctions).size === approvedFunctions.length), 'HTTP updates require an approved staging inventory')
  const restricted = bootstrap || migrate || httpUpdatesOnly || createTriggers || Boolean(productionMigration)
  requireCondition(cli('./package.json').version === '14.26.0', 'Review the pinned CLI adapter')
  const functions = cli('./lib/gcp/cloudfunctionsv2.js')
  const resource = cli('./lib/gcp/resourceManager.js')
  const checks = cli('./lib/deploy/functions/checkIam.js')
  const iam = cli('./lib/gcp/iam.js')
  const backend = cli('./lib/deploy/functions/backend.js')
  const run = cli('./lib/gcp/run.js')
  const proto = cli('./lib/gcp/proto.js')
  const artifacts = cli('./lib/functions/artifacts.js')
  const secrets = cli('./lib/gcp/secretManager.js')
  const scheduler = cli('./lib/gcp/cloudscheduler.js')
  const api = cli('./lib/ensureApiEnabled.js')
  const usage = cli('./lib/gcp/serviceusage.js')
  const originals = {deleteFunction:functions.deleteFunction,updateFunction:functions.updateFunction,
    createFunction:functions.createFunction,
    cleanupCheck:artifacts.checkCleanupPolicy,cleanupSet:artifacts.setCleanupPolicies,convert:functions.functionFromEndpoint, projectSet:resource.setIamPolicy,
    secretSet:secrets.setIamPolicy,
    agentCheck:checks.ensureServiceAgentRoles, accountCheck:checks.checkServiceAccountIam, runSet:run.setIamPolicy,
    invokerCreate:run.setInvokerCreate, invokerUpdate:run.setInvokerUpdate, jobWrite:scheduler.createOrReplaceJob,
    apiEnsure:api.ensure, identityGenerate:usage.generateServiceIdentity}
  if (createTriggers) {
    const identities = triggerServiceIdentities(manifest)
    const projectNumber = manifest.wif_provider.split('/')[1]
    api.ensure = async (project, service, prefix) => {
      const name = typeof service === 'string' && service.startsWith('https://') ? service.slice(8) : service
      requireCondition([manifest.project,projectNumber].includes(String(project)) && TRIGGER_APIS.has(name),
        'Unexpected API project or service')
      requireCondition(await api.check(project,service,prefix,true), 'Pre-enabled API required for trigger activation')
    }
    usage.generateServiceIdentity = async (number, service, prefix) => {
      const identity = identities.find(row => row.service === service)
      requireCondition(String(number) === projectNumber && identity, 'Unexpected service identity')
      if (reportMissingBindings) {
        // Simulation only: Google-owned agents cannot be inspected as consumer-project service accounts.
        console.log(`RELEASE_PLANNED_IDENTITY=${service} ${identity.email}`)
        return
      }
      let operation = await originals.identityGenerate(number,service,prefix)
      requireCondition(operation && !operation.error, 'Service identity initialization failed')
      if (operation.done !== true) {
        requireCondition(typeof operation.name === 'string' && /^operations\/[a-zA-Z0-9._-]+$/.test(operation.name),
          'Unexpected service identity operation')
        const response = await cli('./lib/operation-poller.js').pollOperation({
          apiOrigin:'https://serviceusage.googleapis.com',apiVersion:'v1beta1',operationResourceName:operation.name,
          headers:{'x-goog-quota-user':`projects/${projectNumber}`},masterTimeout:60000})
        operation = {done:true,response}
      }
      requireCondition(operation.response?.email === identity.email, 'Unexpected initialized service identity')
      return operation
    }
  }
  if (bootstrap) {
    functions.deleteFunction = async () => { throw new Error('Bootstrap forbids function deletion and destructive recovery') }
    functions.updateFunction = async () => { throw new Error('Bootstrap requires new functions; updates need owner investigation') }
    artifacts.checkCleanupPolicy = async (project, locations) => {
      requireCondition(project === manifest.project && locations.every(location => location === 'us-central1'), 'Unexpected artifact repository')
      for (const location of locations) {
        const repo = await artifacts.getRepo(project,location,true)
        requireCondition(repo.name === `projects/${project}/locations/${location}/repositories/gcf-artifacts` &&
          repo.labels?.['firebase-functions-cleanup-opted-out'] === 'true' &&
          Object.values(repo.cleanupPolicies || {}).every(policy => policy.action !== 'DELETE'),
        'Approved artifact retention opt-out required before bootstrap')
      }
      return {locationsToSetup:[],locationsWithErrors:[]}
    }
  }
  artifacts.setCleanupPolicies = async () => { throw new Error('Artifact cleanup policy changes require owner provisioning') }
  // Restricted staging modes may only use secret access that already exists.
  if (restricted) secrets.setIamPolicy = async () => { throw new Error('Secret IAM writes require explicit owner provisioning') }
  const newPublicServices = new Set()
  const webFunctions = new Set()
  if (migrate || httpUpdatesOnly) {
    const approved = new Set(approvedFunctions)
    const mode = migrate ? 'Migration' : 'Staging release'
    functions.deleteFunction = async () => { throw new Error(mode + ' forbids function deletion') }
    functions.createFunction = async () => { throw new Error(mode + ' updates existing functions only; creation needs owner investigation') }
    // firebase-tools checks the artifact repository only after the updates; verify it here so a
    // bad state is rejected by the same guard, never left half-migrated and unprompted.
    artifacts.checkCleanupPolicy = async (project, locations) => {
      requireCondition(project === manifest.project && locations.every(location => location === 'us-central1'), 'Unexpected artifact repository')
      for (const location of locations) {
        const repo = await artifacts.getRepo(project,location,true)
        requireCondition(repo.name === `projects/${project}/locations/${location}/repositories/gcf-artifacts` &&
          migrationRetentionAllowed(repo), 'Approved artifact retention required before migration')
      }
      return {locationsToSetup:[],locationsWithErrors:[]}
    }
    functions.updateFunction = async function(cloudFunction, ...rest) {
      const id = String(cloudFunction?.name || '').split('/').at(-1)
      requireCondition(cloudFunction.name === `projects/${manifest.project}/locations/us-central1/functions/${id}` &&
        (approved.has(id) || webFunctions.has(id)), migrate ? 'Unapproved migration function' : 'Unapproved staging release function')
      return originals.updateFunction.call(this,cloudFunction,...rest)
    }
  }
  if (createTriggers) {
    const creatable = new Set(approvedFunctions)
    functions.deleteFunction = async () => { throw new Error('Trigger creation forbids function deletion') }
    functions.updateFunction = async () => { throw new Error('Trigger creation forbids updates of existing functions') }
    functions.createFunction = async function(cloudFunction, ...rest) {
      const id = String(cloudFunction?.name || '').split('/').at(-1)
      requireCondition(cloudFunction?.name === `projects/${manifest.project}/locations/us-central1/functions/${id}` &&
        creatable.has(id), 'Unapproved trigger creation')
      return originals.createFunction.call(this,cloudFunction,...rest)
    }
    artifacts.checkCleanupPolicy = async (project, locations) => {
      requireCondition(project === manifest.project && locations.every(location => location === 'us-central1'), 'Unexpected artifact repository')
      for (const location of locations) {
        const repo = await artifacts.getRepo(project,location,true)
        requireCondition(repo.name === `projects/${project}/locations/${location}/repositories/gcf-artifacts` &&
          migrationRetentionAllowed(repo), 'Approved artifact retention required before trigger creation')
      }
      return {locationsToSetup:[],locationsWithErrors:[]}
    }
  }
  // Staging never runs scheduled jobs: they would act on their own on the test data.
  if (httpUpdatesOnly || createTriggers || migrate) {
    scheduler.createOrReplaceJob = async () => { throw new Error('Unapproved scheduler job on staging') }
  }
  if (productionMigration) {
    const updatable = new Set(productionMigration.update)
    const creatable = new Set(productionMigration.create)
    const functionId = cloudFunction => {
      const id = String(cloudFunction?.name || '').split('/').at(-1)
      requireCondition(cloudFunction?.name === `projects/${manifest.project}/locations/us-central1/functions/${id}`, 'Unexpected function target')
      return id
    }
    functions.deleteFunction = async () => { throw new Error('Production migration forbids function deletion') }
    functions.createFunction = async function(cloudFunction, ...rest) {
      requireCondition(creatable.has(functionId(cloudFunction)), 'Unapproved production creation')
      return originals.createFunction.call(this,cloudFunction,...rest)
    }
    functions.updateFunction = async function(cloudFunction, ...rest) {
      const id = functionId(cloudFunction)
      requireCondition(updatable.has(id) || webFunctions.has(id), 'Unapproved production update')
      return originals.updateFunction.call(this,cloudFunction,...rest)
    }
    artifacts.checkCleanupPolicy = async (project, locations) => {
      requireCondition(project === manifest.project && locations.every(location => location === 'us-central1'), 'Unexpected artifact repository')
      for (const location of locations) {
        const repo = await artifacts.getRepo(project,location,true)
        requireCondition(repo.name === `projects/${project}/locations/${location}/repositories/gcf-artifacts` &&
          migrationRetentionAllowed(repo), 'Approved artifact retention required before migration')
      }
      return {locationsToSetup:[],locationsWithErrors:[]}
    }
    // Scheduled functions replace their Cloud Scheduler job: only the approved jobs, in the approved region.
    const approvedJobs = new Set(productionMigration.update.filter(id => productionMigration.kinds[id] === 'schedule')
      .map(id => `projects/${manifest.project}/locations/us-central1/jobs/firebase-schedule-${id}-us-central1`))
    scheduler.createOrReplaceJob = async function(job, ...rest) {
      requireCondition(approvedJobs.has(job?.name), 'Unapproved scheduler job')
      return originals.jobWrite.call(this,job,...rest)
    }
  }
  function serviceTarget(project, name) {
    requireCondition(project === manifest.project && typeof name === 'string' &&
      name === `projects/${manifest.project}/locations/us-central1/services/${name.split('/').at(-1)}` &&
      /^[a-z][a-z0-9-]{0,62}$/.test(name.split('/').at(-1)), 'Unexpected IAM service target')
  }
  functions.functionFromEndpoint = endpoint => {
    const result = withBuildIdentity(endpoint,manifest,originals.convert)
    if (productionMigration && endpoint.codebase === 'python_codebase') {
      const id = endpoint.id
      requireCondition(productionMigration.kinds[id] === endpointKind(endpoint), 'Production migration changes the trigger kind')
      if (productionMigration.create.includes(id)) {
        newPublicServices.add(`projects/${manifest.project}/locations/us-central1/services/${id.toLowerCase().replaceAll('_','-')}`)
      }
    } else if (restricted) {
      const kind = endpointKind(endpoint)
      // Only an approved Firestore trigger may be event-driven; everything else stays HTTP only, as before.
      const trigger = kind === 'event' && endpoint.codebase === 'python_codebase' && eventFunctions.includes(endpoint.id)
      requireCondition(trigger || (kind === 'http' && !createTriggers), 'Restricted staging modes only permit HTTP functions and approved triggers')
      if (endpoint.codebase === 'python_codebase') {
        requireCondition(approvedFunctions.includes(endpoint.id), 'Unapproved bootstrap function')
      } else {
        webFunctions.add(endpoint.id)
        requireCondition(webFunctions.size === 1, 'Unexpected extra SSR function')
      }
    }
    if (bootstrap) {
      newPublicServices.add(`projects/${manifest.project}/locations/us-central1/services/${endpoint.id.toLowerCase().replaceAll('_','-')}`)
    }
    return result
  }
  resource.setIamPolicy = async () => { throw new Error('Project IAM writes require explicit owner provisioning') }
  run.setIamPolicy = async () => { throw new Error('Service IAM writes require explicit owner provisioning') }
  // The pinned CLI checks the unused Appspot account even for custom identities.
  checks.checkServiceAccountIam = async project => {
    requireCondition(project === manifest.project, 'Unexpected IAM project identity')
    for (const key of ['BUILD_SERVICE_ACCOUNT','RUNTIME_SERVICE_ACCOUNT','WEB_RUNTIME_SERVICE_ACCOUNT']) {
      const result = await iam.testResourceIamPermissions('https://iam.googleapis.com','v1',
        `projects/${project}/serviceAccounts/${manifest.identities[key]}`,['iam.serviceAccounts.actAs'])
      requireCondition(result?.passed === true, 'Missing permissions on configured service account; owner provisioning required')
    }
  }
  checks.ensureServiceAgentRoles = async (project, number, want) => {
    requireCondition(project === manifest.project && /^[0-9]+$/.test(String(number)) &&
      String(number) === manifest.wif_provider?.split('/')[1], 'Unexpected IAM project identity')
    const endpoints = backend.allEndpoints(want)
    requireCondition(endpoints.every(endpoint => endpoint.project === manifest.project), 'Unexpected IAM endpoint project')
    if (bootstrap || httpUpdatesOnly || createTriggers) await artifacts.checkCleanupPolicy(project,['us-central1'])
    const policy = await resource.getIamPolicy(String(number))
    const required = requiredProjectBindings(manifest,number,endpoints)
    if (reportMissingBindings) {
      // Dry run of the trigger creation: list what the owner must grant, in a form the operator tool compares.
      for (const {role,member} of missingProjectBindings(policy,required)) console.log(`RELEASE_MISSING_BINDING=${role} ${member}`)
      return
    }
    assertProjectBindings(policy,required)
  }
  run.setInvokerCreate = async (project, name, invoker, ...rest) => {
    serviceTarget(project,name)
    requireCondition((bootstrap || productionMigration) && newPublicServices.has(name) &&
      JSON.stringify(invoker) === '["public"]', 'New service IAM requires approved operator bootstrap')
    return originals.invokerCreate(project,name,invoker,...rest)
  }
  run.setInvokerUpdate = async (project, name, invoker) => {
    serviceTarget(project,name)
    const expected = proto.getInvokerMembers(invoker,project).sort()
    const policy = await run.getIamPolicy(name)
    const rows = (policy.bindings || []).filter(binding => binding.role === 'roles/run.invoker')
    requireCondition(rows.length === 1 && !rows[0].condition &&
      JSON.stringify([...rows[0].members].sort()) === JSON.stringify(expected),
    'Service IAM differs from approved configuration; owner provisioning required')
  }
  return () => {
    functions.deleteFunction = originals.deleteFunction
    functions.updateFunction = originals.updateFunction
    functions.createFunction = originals.createFunction
    artifacts.checkCleanupPolicy = originals.cleanupCheck
    artifacts.setCleanupPolicies = originals.cleanupSet
    functions.functionFromEndpoint = originals.convert
    resource.setIamPolicy = originals.projectSet
    secrets.setIamPolicy = originals.secretSet
    secrets.setIamPolicy = originals.secretSet
    checks.ensureServiceAgentRoles = originals.agentCheck
    checks.checkServiceAccountIam = originals.accountCheck
    run.setIamPolicy = originals.runSet
    run.setInvokerCreate = originals.invokerCreate
    run.setInvokerUpdate = originals.invokerUpdate
    scheduler.createOrReplaceJob = originals.jobWrite
    api.ensure = originals.apiEnsure
    usage.generateServiceIdentity = originals.identityGenerate
  }
}

function endpointSelectors(cli, endpoints, kinds) {
  requireCondition(Array.isArray(endpoints) && endpoints.length > 0 &&
    endpoints.every(row => /^[a-z][a-z0-9_-]{0,62}$/.test(row.id) &&
      ['http','event','schedule'].includes(row.kind)) &&
    new Set(endpoints.map(row => row.id)).size === endpoints.length, 'Invalid bootstrap inventory')
  const approved = endpoints.filter(row => kinds.includes(row.kind)).map(row => row.id).sort()
  requireCondition(approved.length > 0, 'Empty migration inventory for the selected endpoint kinds')
  const only = approved.map(id => 'functions:python_codebase:' + id).join(',')
  const helper = cli('./lib/deploy/functions/functionsDeployHelper.js')
  const filters = helper.getEndpointFilters({only},[{codebase:'python_codebase'}])
  const selected = endpoints.filter(row => helper.endpointMatchesAnyFilter(
    {...row,codebase:'python_codebase'},filters)).map(row => row.id).sort()
  requireCondition(JSON.stringify(selected) === JSON.stringify(approved), 'Ambiguous bootstrap CLI selector')
  return only
}

function bootstrapSelectors(cli, endpoints) {
  return endpointSelectors(cli, endpoints, ['http'])
}

module.exports = {triggerServiceIdentities, bootstrapSelectors, endpointSelectors, endpointKind, validateProductionMigration, validateIdentities, withBuildIdentity, assertProjectBindings, missingProjectBindings, requiredProjectBindings, installCliGuards, migrationRetentionAllowed}
