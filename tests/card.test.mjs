// The card's refresh logic without a browser: MapLibre and the DOM are stubs.
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { build } from 'esbuild'

let Card
globalThis.HTMLElement = class {
  attachShadow() {
    return {}
  }
}
globalThis.customElements = { define: (_name, cls) => (Card = cls) }

const { outputFiles } = await build({
  entryPoints: ['src/ev-map-card.ts'],
  bundle: true,
  format: 'esm',
  write: false,
  plugins: [
    {
      name: 'stub-maplibre',
      setup(b) {
        b.onResolve({ filter: /^maplibre-gl/ }, (a) => ({ path: a.path, namespace: 'stub' }))
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default {}' }))
      },
    },
  ],
})
await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

const POSITIONS = { 'device_tracker.a': [13.7, 100.5], 'device_tracker.b': [18.8, 98.9] }
const reply = (entityId) => ({
  center: { latitude: POSITIONS[entityId][0], longitude: POSITIONS[entityId][1], entityId, heading: null },
  radiusMeters: 5000,
  stations: [],
})

function makeCard() {
  const card = new Card()
  card._config = { cars: Object.keys(POSITIONS) }
  card._activeEntity = 'device_tracker.a'
  card._map = { flyTo() {}, easeTo() {} }
  card._renderCarMarkers = card._updateStationList = () => {}
  card.renders = 0
  card._clearStationMarkers = () => card.renders++ // every rebuild starts here and closes open popups
  card.calls = []
  card._hass = {
    states: Object.fromEntries(
      Object.entries(POSITIONS).map(([id, [latitude, longitude]]) => [id, { attributes: { latitude, longitude } }]),
    ),
    callApi: (_method, path) =>
      new Promise((resolve) => {
        const entity = decodeURIComponent(path.split('entity=')[1])
        card.calls.push({ entity, answer: () => resolve(reply(entity)) })
      }),
  }
  return card
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

beforeEach(() => {
  Card._cachedData = Card._lastCenter = Card._lastEntityId = Card._lastConfigEntity = null
})

test('the 30 s refresh leaves the markers alone while nothing changed', async () => {
  const card = makeCard()
  card._fetchAndUpdate()
  card.calls[0].answer()
  await settle()
  assert.equal(card.renders, 1)

  card._fetchAndUpdate() // answered from the cache
  Card._cachedData = null // another card on the dashboard replaced the shared cache
  card._fetchAndUpdate()
  card.calls[1].answer()
  await settle()
  assert.equal(card.renders, 1)
})

test('picking another car during a request shows the stations of that car', async () => {
  const card = makeCard()
  card._fetchAndUpdate()
  card._selectCar('device_tracker.b')
  card.calls[0].answer() // the late answer for car a
  await settle()
  assert.deepEqual(card.calls.map((c) => c.entity), ['device_tracker.a', 'device_tracker.b'])
  assert.equal(card.renders, 0)

  card.calls[1].answer()
  await settle()
  assert.equal(Card._cachedData.center.entityId, 'device_tracker.b')
  assert.equal(card.renders, 1)
})
