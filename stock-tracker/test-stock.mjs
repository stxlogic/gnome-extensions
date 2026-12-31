import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('extension.js', import.meta.url), 'utf8');
const {extendedHoursChange, showChange} = runInNewContext(
    source.slice(source.indexOf('function showChange'), source.indexOf('export default class')) +
    '\n({extendedHoursChange, showChange})');

const chart = {
    meta: {
        regularMarketPrice: 80,
        regularMarketTime: 200,
        currentTradingPeriod: {regular: {start: 100}, post: {start: 200, end: 300}},
    },
    timestamp: [199, 200, 250, 270, 300],
    indicators: {quote: [{close: [80, 70, 90, null, 110]}]},
};

assert.equal(extendedHoursChange(chart), 12.5);
// Yahoo can timestamp the regular closing print seconds after the scheduled close.
const delayed = {...chart, meta: {...chart.meta, regularMarketTime: 201}};
const delayedLabel = {};
showChange(delayedLabel, extendedHoursChange(delayed));
assert.equal(delayedLabel.text, '▲ 12.50%');
delayed.meta.regularMarketTime = 260;
assert.equal(extendedHoursChange(delayed), null);
const row = {};
assert.equal(extendedHoursChange(chart, row), 12.5);
chart.indicators.quote[0].close[2] = null;
assert.equal(extendedHoursChange(chart, row), 12.5);
assert.equal(extendedHoursChange({...chart, indicators: {}}, row), 12.5);
chart.indicators.quote[0].close[3] = 84;
assert.ok(Math.abs(extendedHoursChange(chart, row) - 5) < 1e-9);
chart.indicators.quote[0].close[3] = null;
const active = {extended: {...row.extended, end: Date.now() / 1000 + 3600}};
assert.ok(Math.abs(extendedHoursChange(null, active) - 5) < 1e-9);
assert.equal(extendedHoursChange(null, {extended: row.extended}), null);
const next = {regular: {start: 400}, post: {start: 500, end: 600}};
assert.equal(extendedHoursChange({meta: {currentTradingPeriod: next}}, row), null);
assert.equal(extendedHoursChange(null, row), null);
assert.equal(extendedHoursChange(chart), -12.5);
chart.meta.regularMarketTime = 99;
assert.equal(extendedHoursChange(chart), null);

const label = {};
showChange(label, -12.5);
assert.equal(label.text, '▼ 12.50%');
showChange(label, null);
assert.equal(label.text, '—');
assert.equal(label.style_class, null);

const now = Math.floor(Date.now() / 1000);
const morning = {
    meta: {
        regularMarketTime: now - 40000, regularMarketPrice: 80, previousClose: 75,
        currentTradingPeriod: {
            pre: {start: now - 3600, end: now + 60},
            regular: {start: now + 60},
            post: {start: now + 24000, end: now + 38000},
        },
    },
    timestamp: [now - 120, now - 60],
    indicators: {quote: [{close: [85, 70]}]},
};
const morningLabel = {};
showChange(morningLabel, extendedHoursChange(morning, active));
assert.deepEqual(morningLabel, {text: '▼ 12.50%', style_class: 'stock-loss'});
assert.equal(extendedHoursChange(null, active), -12.5);
morning.meta.currentTradingPeriod.pre.end = now;
morning.meta.currentTradingPeriod.regular.start = now;
showChange(morningLabel, extendedHoursChange(morning, active));
assert.deepEqual(morningLabel, {text: '—', style_class: null});
