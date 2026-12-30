import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('extension.js', import.meta.url), 'utf8');
const {afterHoursChange, showChange} = runInNewContext(
    source.slice(source.indexOf('function showChange'), source.indexOf('export default class')) +
    '\n({afterHoursChange, showChange})');

const chart = {
    meta: {
        regularMarketPrice: 80,
        regularMarketTime: 200,
        currentTradingPeriod: {regular: {start: 100}, post: {start: 200, end: 300}},
    },
    timestamp: [199, 200, 250, 270, 300],
    indicators: {quote: [{close: [80, 70, 90, null, 110]}]},
};

assert.equal(afterHoursChange(chart), 12.5);
const row = {};
assert.equal(afterHoursChange(chart, row), 12.5);
chart.indicators.quote[0].close[2] = null;
assert.equal(afterHoursChange(chart, row), 12.5);
assert.equal(afterHoursChange({...chart, indicators: {}}, row), 12.5);
chart.indicators.quote[0].close[3] = 84;
assert.ok(Math.abs(afterHoursChange(chart, row) - 5) < 1e-9);
chart.indicators.quote[0].close[3] = null;
const active = {post: {...row.post, end: Date.now() / 1000 + 3600}};
assert.ok(Math.abs(afterHoursChange(null, active) - 5) < 1e-9);
assert.equal(afterHoursChange(null, {post: row.post}), null);
const next = {regular: {start: 400}, post: {start: 500, end: 600}};
assert.equal(afterHoursChange({meta: {currentTradingPeriod: next}}, row), null);
assert.equal(afterHoursChange(null, row), null);
assert.equal(afterHoursChange(chart), -12.5);
chart.meta.regularMarketTime = 99;
assert.equal(afterHoursChange(chart), null);

const label = {};
showChange(label, -12.5);
assert.equal(label.text, '▼ 12.50%');
showChange(label, null);
assert.equal(label.text, '—');
assert.equal(label.style_class, null);
