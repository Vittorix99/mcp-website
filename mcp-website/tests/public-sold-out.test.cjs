const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { test } = require('node:test')
const vm = require('node:vm')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const swc = require('next/dist/build/swc')

async function renderComponent(file, name, mocks) {
  await swc.loadBindings()
  const code = swc.transformSync(readFileSync(require.resolve(file), 'utf8'), {
    filename: file,
    jsc: { parser: { syntax: 'ecmascript', jsx: true }, transform: { react: { runtime: 'automatic' } } },
    module: { type: 'commonjs' },
  }).code
  const loaded = { exports: {} }
  vm.runInNewContext(code, {
    module: loaded, exports: loaded.exports,
    require: key => Object.hasOwn(mocks, key) ? mocks[key] : require(key),
  })
  return props => renderToStaticMarkup(React.createElement(loaded.exports[name], props))
}

const event = { title: 'Evento di prova', slug: 'evento-di-prova', date: '23-12-2026', status: 'sold_out', price: 20 }
const eventsConfig = {
  EVENT_STATUSES: { ACTIVE: 'active', SOLD_OUT: 'sold_out', COMING_SOON: 'coming_soon', ENDED: 'ended' },
  PURCHASE_MODES: { PUBLIC: 'PUBLIC', ONLY_MEMBERS: 'ONLY_MEMBERS', ON_REQUEST: 'ON_REQUEST' },
  resolvePurchaseMode: () => 'PUBLIC',
}
const empty = () => null

test('sold-out checkout displays the status without mounting purchase or payment controls', async () => {
  const component = await renderComponent('../components/pages/events/event-types/EventPurchaseContent.jsx', 'default', {
    '@/config/events-utils': eventsConfig,
    '@/components/warnings/PaymentBlockedWarning': () => React.createElement('span', null, 'Coordinate IBAN'),
    '@/components/pages/events/QuantitySelector': () => React.createElement('span', null, 'Selettore quantità'),
    '@/components/pages/events/ParticipantsInfoPanel': empty,
    '@/components/pages/events/PayPalSection': { PayPalSection: empty },
    '@/components/pages/events/modals/ParticipantsModal': empty,
    '@/components/pages/events/SelectParticipants': { SelectParticipants: empty },
    '@/services/discountCodes': {},
  })
  for (const payment_blocked of [true, false]) {
    const html = component({ event, settings: { payment_blocked } })
    assert.match(html, /Sold out/)
    assert.doesNotMatch(html, /Acquista|Selettore quantità|Coordinate IBAN/)
  }
  assert.match(component({ event: { ...event, status: 'active' }, settings: {} }), /Selettore quantità/)
})

test('the homepage shows sold out and keeps the link to event information', async () => {
  const component = await renderComponent('../components/pages/NextEventSection.jsx', 'NextEventSection', {
    '@/config/events-utils': eventsConfig,
    '@/config/firebaseStorage': {},
    '@/config/routes': { routes: { events: { details: '/events' } }, getRoute: (route, slug) => route + '/' + slug },
    '@/components/SectionLabel': { SectionLabel: empty },
    '@/hooks/useReveal': { useReveal: empty },
  })
  const html = component({ event })
  assert.match(html, /Sold out/)
  assert.match(html, /href="\/events\/evento-di-prova"/)
  assert.doesNotMatch(html, /Tickets &amp; Info/)
  assert.match(component({ event: { ...event, status: 'active' } }), /Tickets &amp; Info/)
})
