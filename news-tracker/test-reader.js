import {merge, parse} from './feeds.js';

/**
 * Compares two test values by their JSON representations.
 * @param {*} actual The observed value.
 * @param {*} expected The expected value.
 * @throws {Error} The serialized values differ.
 */
function equal(actual, expected) {
    if (JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const base = 'https://example.org/feed';
const [story] = parse(`<rss xmlns:media="urn:media"><channel><title>News</title>
    <item><media:title>Caption</media:title><media:description>Photo</media:description><title>Hello</title><guid>1</guid><link>/article</link>
    <description><![CDATA[<p>A &amp; B</p>]]></description>
    <pubDate>Thu, 01 Jan 1970 00:01:00 GMT</pubDate>
    <media:thumbnail url="/thumb"/></item></channel></rss>`, base);
equal(story.title, 'Hello');
equal(story.summary, 'A & B');
equal(story.date, 60);
equal(story.source, 'News');
equal(story.id, '877c7a6f5ddf5948cd543abcf19b182e75374ee304d1d0a9401e3ec4a03de936');
equal(story.image, 'https://example.org/thumb');

/**
 * Parses a single Atom entry for the merge tests.
 * @param {string} link Relative article path.
 * @param {string} date Update timestamp to put in the entry.
 * @param {string} [feed=base] Feed URL used to scope the entry ID.
 * @returns {object} The parsed test story.
 */
function article(link, date, feed = base) {
    return parse(`<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Story</title>
        <id>1</id><link rel="self" href="/feed"/><link href="/${link}"/><updated>${date}</updated>
        </entry></feed>`, feed)[0];
}
const old = article('old', 'invalid');
const recent = article('new', '2026-01-01T00:00:00Z');
const other = article('other', 'invalid', base + '2');
const duplicate = article('new', 'invalid', base + '3');
equal(old.date, null);
equal(recent.date, 1767225600);
equal(merge([[old, recent], [other, duplicate]], true, 50), [recent, other]);
equal(merge([[old, recent], [other]], false, 1), [old]);
equal(merge([[old, duplicate], [other]], false, 3), [old, other, duplicate]);
equal(parse('<rss><channel><item><title>X</title><link>file:///tmp/test</link></item></channel></rss>', base), []);
const [preview] = parse(`<feed><entry><title>X</title><link href="relative"/>
    <summary>&lt;img src="img.png"/&gt;A &amp;#38; B</summary></entry></feed>`, base);
equal(preview.image, 'https://example.org/img.png');
equal(preview.summary, 'A & B');
let rejected = false;
try {
    parse('<rss><item></rss>', base);
} catch {
    rejected = true;
}
equal(rejected, true);
equal(old.image, '');
const [google] = parse(`<rss><channel><item><title>News</title>
    <link>https://news.google.com/rss/articles/123</link>
    <source url="https://example.org">Publisher</source></item></channel></rss>`, base);
equal(google.image, 'https://example.org/favicon.ico');
const entry = '<item><title>X</title><link>/story</link></item>';
equal(parse(`<html><channel>${entry}</channel></html>`, base), []);
equal(parse(`<rss><channel><description>${entry}</description></channel></rss>`, base), []);
equal(parse(`<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${entry}</rdf:RDF>`, base).length, 1);
equal(parse('<feed><entry><title>X</title><link href="javascript:void(0)"/></entry></feed>', base), []);
const [local] = parse(`<feed><entry><title>X</title><link href="/news"/>
    <summary><![CDATA[<img src="https://cdn.example.org/thumb" onerror="ignored()">Text]]></summary>
    </entry></feed>`, 'http://localhost/feed');
equal(local.url, 'http://localhost/news');
equal(local.image, 'https://cdn.example.org/thumb');
equal(local.summary, 'Text');

const [formatted] = parse(`<rss><channel><item><title>Test</title><link>/article</link>
    <description><![CDATA[<style>div {color:red}</style><p>Read <b>this</b>.</p>
    <script>alert('hidden')</script><p>Next<br>line&nbsp;&amp; more.</p><img alt="a > b" src="/pic?a=1&amp;b=2">]]></description>
    </item></channel></rss>`, base);
equal(formatted.summary, 'Read this. Next line & more.');
equal(formatted.image, 'https://example.org/pic?a=1&b=2');


const comments = '<description><![CDATA[<a href="/discussion">Comments</a>]]></description>';
const [discussion, fallbackStory, ordinary] = parse(`<rss><channel>
    <item><title>One</title><link>/one</link>${comments}</item>
    <item><title>Two</title><link>/two</link>${comments}<content>Actual story</content></item>
    <item><title>Three</title><link>/three</link><description>Comments on the plan</description></item>
</channel></rss>`, base);
equal(discussion.summary, '');
equal(fallbackStory.summary, 'Actual story');
equal(ordinary.summary, 'Comments on the plan');
print('Reader checks passed');
