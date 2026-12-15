/**
 * @jest-environment jsdom
 *
 * C25 (own marker): the no-entry layer is on at load on the details page of a
 * rejected spot (#map-config has "isRejected": true), and on no other page.
 * The filter panel checkbox reads the layer's state (map-data-init.js).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const LAYER_CONTROL = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'layer-control.js'), 'utf-8');
const MAP_DATA_INIT = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'map-data-init.js'), 'utf-8');

function runLayerControl(mapConfig) {
  document.body.innerHTML =
    '<script type="application/json" id="layer-control-config">{"currentLocale":"de"}</script>' +
    (mapConfig === undefined ? '' : '<script type="application/json" id="map-config">' + mapConfig + '</script>');
  const onMap = new Set();
  const map = { hasLayer: (g) => onMap.has(g) };
  const group = () => ({
    addTo(m) { expect(m).toBe(map); onMap.add(this); return this; },
    remove() { onMap.delete(this); return this; }
  });
  window.L = { layerGroup: group };
  global.L = window.L;
  window.paddelbuchMap = map;
  (0, eval)(LAYER_CONTROL);
  jest.advanceTimersByTime(100);
  return { map, groups: window.paddelbuchLayerGroups };
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  delete window.paddelbuchLayerGroups;
});

describe('layer-control.js', () => {
  test('rejected spot page: no-entry layer is on the map', () => {
    const { map, groups } = runLayerControl('{"isRejected": true}');
    expect(map.hasLayer(groups.noEntry)).toBe(true);
  });

  test.each([
    ['accepted spot page', '{"isRejected": false}'],
    ['page without the key (home, obstacle, notice, waterway)', '{"zoom": 8}'],
    ['page without #map-config', undefined],
    ['unreadable #map-config', '{not json'],
    ['"true" as a string', '{"isRejected": "true"}']
  ])('%s: no-entry layer stays off', (name, config) => {
    const { map, groups } = runLayerControl(config);
    expect(map.hasLayer(groups.noEntry)).toBe(false);
  });

  test('the other layers are on in every case', () => {
    const { map, groups } = runLayerControl('{"isRejected": false}');
    ['eventNotices', 'obstacles', 'protectedAreas'].forEach((k) => {
      expect(map.hasLayer(groups[k])).toBe(true);
    });
  });
});

describe('map-data-init.js', () => {
  test('the no-entry checkbox default is the layer state, not a constant', () => {
    expect(MAP_DATA_INIT).toMatch(/key: 'noEntry'[^\n]*defaultChecked: map\.hasLayer\(layerGroups\.noEntry\)/);
  });

  test('the other toggles keep their defaults', () => {
    expect(MAP_DATA_INIT).toMatch(/key: 'eventNotices'[^\n]*defaultChecked: true/);
    expect(MAP_DATA_INIT).toMatch(/key: 'obstacles'[^\n]*defaultChecked: true/);
    expect(MAP_DATA_INIT).toMatch(/key: 'protectedAreas'[^\n]*defaultChecked: true/);
  });
});

describe('spot layout', () => {
  test('writes isRejected into #map-config', () => {
    expect(fs.readFileSync(path.join(ROOT, '_layouts', 'spot.html'), 'utf-8'))
      .toMatch(/"isRejected": \{\{ is_rejected \| default: false \}\}/);
  });
});
