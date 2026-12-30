// Run with node test-weather.mjs. Load the data logic without starting GNOME Shell.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('extension.js', import.meta.url), 'utf8');
const {WeatherTracker, description, weatherIcon, forecastRows, forecastHumidity, forecastWind} = runInNewContext(
    source.slice(source.indexOf('const conditions =')).replace('export default ', '') +
    '\n({WeatherTracker, description, weatherIcon, forecastRows, forecastHumidity, forecastWind})', {Extension: class {}});

assert.equal(description({textDescription: '  ', icon: '/icons/land/night/sct'}), 'Partly cloudy');
assert.equal(weatherIcon({icon: '/icons/land/night/skc'}), 'weather-clear-night-symbolic');
const periods = Array.from({length: 28}, (_, i) => ({
    startTime: new Date(Date.UTC(2026, 6, 1, i * 12)).toISOString(),
    isDaytime: i % 2 === 0,
}));
assert.equal(forecastRows(periods, false).length, 24);
const days = forecastRows(periods.slice(1), true);
assert.equal(days.length, 7);
assert.equal(days[0].periods.length, 1);
assert.equal(days[1].periods.length, 2);

const tracker = new WeatherTracker();
const request = {
    /**
     * Keeps the simulated observation request active throughout the test.
     * @returns {boolean} Always false.
     */
    is_cancelled: () => false
};
const row = {humidity: {}, zip: '60601', place: {}, point: {}, stations: ['A', 'B']};

/**
 * Returns a station reading with condition text only for station B.
 * @param {string} url Station observation endpoint.
 * @returns {Promise<object>} A simulated NWS response.
 */
tracker._json = async url => ({properties: {
    timestamp: new Date().toISOString(), temperature: {value: 10},
    relativeHumidity: {value: url.includes('/B/') ? 62.6 : null},
    textDescription: url.includes('/B/') ? 'Cloudy' : ' ',
}});

for (const url of [undefined, 'http://api.weather.gov/gridpoints', 'https://api.weather.gov.example.org/',
    'https://api.weather.gov@example.org/', 'https://api.open-meteo.com/'])
    await assert.rejects(tracker._nwsJson(url, request), /Invalid NWS URL/);
assert.ok((await tracker._nwsJson('https://api.weather.gov/gridpoints/LOT/1,2/forecast', request)).properties);

/**
 * Skips Shell rendering while testing station selection.
 */
tracker._render = () => {};
await tracker._weather(row, request);
assert.equal(row.humidity.text, '63%');
assert.equal(row.data.textDescription, 'Cloudy');
row.stations = ['A'];
let hourlyFallback = false;

/**
 * Records whether missing conditions trigger the hourly fallback.
 * @param {object} _ Unused location row.
 * @param {boolean} hourlyOnly Whether to fetch only hourly conditions.
 * @returns {boolean} The recorded flag.
 */
tracker._loadDetails = (_, hourlyOnly) => hourlyFallback = hourlyOnly;
await tracker._weather(row, request);
assert.equal(row.humidity.text, '~63%');
assert.equal(hourlyFallback, true);
assert.equal(row.data.temperature.value, 10);

const wind = {windDirection: 'NW', windSpeed: '5 to 10 mph'};
assert.equal(forecastWind(wind, false), 'NW 5–10 mph');
assert.equal(forecastWind(wind, true), 'NW 8–16 km/h');
assert.equal(forecastWind({}, true), '—');
const hours = [0, null, 82.6].map(value => ({relativeHumidity: {value}}));
assert.equal(forecastHumidity(hours), '0–83%');
assert.equal(forecastHumidity(hours.slice(2)), '83%');
assert.equal(forecastHumidity([]), '—');

const sample = {
    utc_offset_seconds: 3600,
    current: {time: '2026-07-01T10:15', temperature_2m: 20, weather_code: 2, is_day: 1},
    hourly: {
        time: ['2026-07-01T09:00', '2026-07-01T10:00'], temperature_2m: [18, 20],
        weather_code: [0, 2], relative_humidity_2m: [60, 55], is_day: [1, 1],
        precipitation_probability: [0, 10], wind_speed_10m: [12, 16], wind_direction_10m: [90, 180],
    },
    daily: {
        time: ['2026-07-01'], temperature_2m_max: [25], temperature_2m_min: [15],
        weather_code: [2], precipitation_probability_max: [20],
        wind_speed_10m_max: [24], wind_direction_10m_dominant: [270],
    },
};
const weather = new WeatherTracker();
weather._details = request;

/**
 * Skips Shell UI updates while testing provider selection and caching.
 */
weather._showForecast = weather._showAlerts = weather._render = () => {};
const urls = [];

/**
 * Records each URL and simulates geocoding, model data and partial NWS coverage.
 * @param {string} url Requested provider endpoint.
 * @returns {Promise<object>} The matching fixture, or a rejection for unavailable endpoints.
 */
weather._json = async url => {
    urls.push(url);
    if (url.includes('geocoding-api'))
        return {results: [{name: 'Paris', country_code: 'FR', latitude: 48, longitude: 2}]};
    if (url.includes('api.open-meteo.com'))
        return sample;
    if (url === 'https://api.weather.gov/gridpoints/LOT/1,2/forecast/hourly')
        return {properties: {periods}};
    throw new Error('NWS unavailable');
};
const paris = weather._selected = {humidity: {}, zip: 'Paris:FR', location: {}};
await weather._weather(paris, request);
assert.equal(urls.length, 2);
assert.match(urls[0], /name=Paris&countryCode=FR/);
assert.equal(paris.humidity.text, '—');
assert.equal(paris.data.timestamp, '2026-07-01T09:15:00.000Z');
assert.equal(paris.hourly.length, 1);
assert.equal(forecastWind(paris.hourly[0], false), 'S 10 mph');
assert.equal(paris.daily[1].temperature, 15);
await weather._weather(paris, request);
assert.equal(urls.length, 2);

const us = weather._selected = {humidity: {}, place: {nws: true, latitude: 41, longitude: -87},
    point: {forecastHourly: 'https://api.weather.gov/gridpoints/LOT/1,2/forecast/hourly', forecast: 'https://api.weather.gov/gridpoints/LOT/1,2/forecast'}, stations: ['A']};
await weather._weather(us, request);
assert.equal(us.alerts, false);
assert.equal(us.hourly, periods);
assert.equal(us.daily[0].temperature, 25);
assert.equal(us.data.provider, 'Open-Meteo');
assert.equal(urls.filter(url => url.startsWith('https://api.open-meteo.com')).length, 2);

/**
 * Simulates a US geocoding result that covers only one of the requested ZIPs.
 * @param {string} url Open-Meteo geocoding request.
 * @returns {Promise<object>} A Boston result with a leading-zero ZIP.
 */
weather._json = async url => {
    urls.push(url);
    return {results: [{name: 'Boston', admin1: 'Massachusetts', country_code: 'US', postcodes: ['02108']}]};
};

const boston = {zip: '02108', location: {}};
const beforeLookup = urls.length;
assert.equal((await weather._locate(boston, request)).nws, true);
assert.equal(urls.length, beforeLookup + 1);
assert.equal(urls.at(-1), 'https://geocoding-api.open-meteo.com/v1/search?count=1&name=02108&countryCode=US');
assert.equal(boston.location.text, 'Boston, MA 02108');
await assert.rejects(weather._locate({zip: '00000', location: {}}, request), /Location not found/);
