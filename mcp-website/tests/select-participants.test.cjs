const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const vm = require('node:vm')
const React = require('react')
const {renderToStaticMarkup} = require('react-dom/server')
const swc = require('next/dist/build/swc')

async function load() {
  await swc.loadBindings()
  const source = readFileSync(require.resolve('../components/pages/events/SelectParticipants.jsx'), 'utf8')
  const code = swc.transformSync(source, {
    filename: 'SelectParticipants.jsx',
    jsc: {parser: {syntax: 'ecmascript', jsx: true}, transform: {react: {runtime: 'automatic'}}},
    module: {type: 'commonjs'},
  }).code
  const loaded = {exports: {}}
  vm.runInNewContext(code, {module: loaded, exports: loaded.exports, require})
  return loaded.exports
}

const participants = [
  {name: 'Mario', surname: 'Rossi', email: 'mario@example.com', phone: '+390000000000'},
  {name: 'Giulia', surname: 'Bianchi', email: 'giulia@example.com', phone: '+390000000001'},
]

test('summary shows every participant with email and phone, and the warning', async () => {
  const {SelectParticipants, CHECK_DATA_NOTICE} = await load()
  const html = renderToStaticMarkup(React.createElement(SelectParticipants, {participants}))

  for (const p of participants) {
    assert.match(html, new RegExp(`${p.name} ${p.surname}`))
    assert.ok(html.includes(p.email), `missing ${p.email}`)
    assert.ok(html.includes(p.phone), `missing ${p.phone}`)
  }
  assert.match(CHECK_DATA_NOTICE, /tessera e la partecipazione all'evento/)
  assert.ok(html.includes('Controlla bene i dati'))
})

test('the edit button appears only when a handler is given', async () => {
  const {SelectParticipants} = await load()

  assert.doesNotMatch(renderToStaticMarkup(React.createElement(SelectParticipants, {participants})), /Modifica i dati/)
  assert.match(
    renderToStaticMarkup(React.createElement(SelectParticipants, {participants, onEdit: () => {}})),
    /Modifica i dati/,
  )
})
