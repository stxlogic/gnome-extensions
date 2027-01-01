import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {Parser} from './htmlparser.js';
import {sax} from './sax.js';

/**
 * Computes a stable identifier for read history or a thumbnail cache entry.
 * @param {string} value Text to encode as UTF-8.
 * @returns {string} The hexadecimal SHA-256 digest.
 */
export function digest(value) {
    const bytes = new GLib.Bytes(new TextEncoder().encode(value));
    return GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes);
}

const flags = GLib.UriFlags.ENCODED | GLib.UriFlags.PARSE_RELAXED;

/**
 * Resolves a relative or absolute URL against a base URL.
 * @param {?string} base The base URL, or null when href must be absolute.
 * @param {?string} href The link to resolve.
 * @returns {string} The resolved HTTP or HTTPS URL, or an empty string for a missing, invalid or oversized link.
 */
export function webUrl(base, href) {
    if (!href?.trim())
        return '';
    try {
        const url = GLib.Uri.resolve_relative(base, href.trim(), flags);
        const uri = GLib.Uri.parse(url, flags);
        if (url.length <= 4096 && ['http', 'https'].includes(uri.get_scheme()) && uri.get_host())
            return url;
    } catch {
        // Ignore broken links without losing the rest of the feed.
    }
    return '';
}

/**
 * Parses an ISO 8601 or HTTP date from a feed.
 * @param {string} [value] Publication or update date.
 * @returns {?number} Unix time in seconds, or null for a missing or invalid date.
 */
function timestamp(value) {
    if (!value)
        return null;
    const date = GLib.DateTime.new_from_iso8601(value, GLib.TimeZone.new_utc()) ??
        Soup.date_time_new_from_http_string(value);
    return date?.to_unix() ?? null;
}

const ignored = new Set(['style', 'script', 'template', 'noscript', 'head']);
const blocks = new Set(['address', 'article', 'aside', 'blockquote', 'br', 'div', 'figure',
    'figcaption', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li',
    'main', 'ol', 'p', 'pre', 'section', 'table', 'td', 'th', 'tr', 'ul']);

/**
 * Extracts a plain-text preview and the first image source from the start of an article.
 * @param {string} html Article markup or plain text.
 * @returns {{{image:string,text:string}}} The image reference and up to 500 characters of text.
 */
function summary(html) {
    let image = '';
    let text = '';
    let hidden = 0;
    const parser = new Parser({
        /**
         * Records visible images and block boundaries.
         * @param {string} name HTML element name.
         * @param {object} attrs Decoded attributes.
         */
        onopentag(name, attrs) {
            if (ignored.has(name))
                hidden++;
            if (hidden)
                return;
            if (blocks.has(name))
                text += ' ';
            if (name === 'img')
                image ||= attrs.src || '';
        },

        /**
         * Preserves spacing around inline elements.
         * @param {string} value Decoded text segment.
         */
        ontext(value) {
            if (!hidden)
                text += value;
        },

        /**
         * Ends hidden sections and separates adjacent blocks.
         * @param {string} name HTML element name.
         */
        onclosetag(name) {
            if (ignored.has(name))
                hidden--;
            if (!hidden && blocks.has(name))
                text += ' ';
        },
    });
    parser.end(html.slice(0, 8192));
    return {image, text: text.replace(/\s+/g, ' ').trim().slice(0, 500)};
}

/**
 * Reads RSS items or Atom entries that have both a title and a usable link.
 * @param {string} xml Feed XML.
 * @param {string} base Final feed URL used to resolve links and scope entry IDs.
 * @returns {object[]} Stories in feed order with source names and stable IDs.
 * @throws {Error} Malformed XML, a document type declaration or excessive nesting stops parsing.
 */
export function parse(xml, base) {
    const parser = sax.parser(true, {xmlns: true});

    /**
     * Propagates XML errors to the feed reader.
     * @param {Error} error The parser failure.
     */
    parser.onerror = error => { throw error; };
    const stories = [];
    const stack = [];
    let source, item, depth, text = '';

    /**
     * Rejects document type declarations before processing feed content.
     */
    parser.ondoctype = () => { throw new Error('Unsupported DTD'); };

    /**
     * Tracks nesting and collects article links and media attributes.
     * @param {object} node The opening XML tag.
     * @param {string} node.local Local element name.
     * @param {string} node.uri Namespace URI.
     * @param {object} node.attributes Attributes indexed by name.
     */
    parser.onopentag = ({local, uri, attributes}) => {
        if (stack.length >= 128)
            throw new Error('Feed nesting limit exceeded');
        const core = !uri || uri === 'http://www.w3.org/2005/Atom' || uri === 'http://purl.org/rss/1.0/';
        const tag = core || ['RDF', 'date', 'encoded'].includes(local) ? local : '';
        const a = Object.create(null);
        for (const attr of Object.values(attributes))
            a[attr.name] = attr.value;
        stack.push(tag);
        // Only accept direct stories in RSS 2.x, RSS 1.0 or Atom feeds.
        if ((tag === 'item' && stack.length === 3 && stack[0] === 'rss' && stack[1] === 'channel') ||
            (tag === 'item' && stack.length === 2 && stack[0] === 'RDF') ||
            (tag === 'entry' && stack.length === 2 && stack[0] === 'feed')) {
            item = Object.create(null);
            depth = stack.length;
        }
        if (!item || stack.length === depth + 1)
            text = '';
        if (!item)
            return;
        if (tag === 'link' && stack.length === depth + 1) {
            item.alternate = !a.rel || a.rel === 'alternate';
            if (item.alternate)
                item.url ||= webUrl(base, a.href);
        }
        if (local === 'thumbnail' || (['content', 'enclosure', 'link'].includes(local) &&
            (a.medium === 'image' || a.type?.startsWith('image/'))))
            item.image ||= a.url || a.href;
        if (tag === 'source' && a.url)
            item.publisher = webUrl(null, a.url);
        if (local === 'img')
            item.fallback ||= a.src;
    };

    /**
     * Appends text or CDATA to the current field.
     * @param {string} value The next segment of text.
     * @returns {string} The accumulated field text.
     */
    parser.ontext = parser.oncdata = value => text += value;

    /**
     * Finalizes each field and emits a story when its enclosing entry closes.
     */
    parser.onclosetag = () => {
        const tag = stack.pop();
        if (!item) {
            if (tag === 'title' && ['channel', 'feed'].includes(stack.at(-1)))
                source ||= text.trim();
        } else if (stack.length === depth) {
            const value = text.trim().replace(/\s+/g, ' ');
            if (tag === 'link' && item.alternate)
                item.url ||= webUrl(base, value);
            if (['title', 'guid', 'id', 'description', 'summary', 'encoded', 'content',
                'pubDate', 'published', 'date', 'updated'].includes(tag))
                item[tag] ||= value;
        } else if (stack.length < depth) {
            const {title, url} = item;
            if (title && url) {
                const guid = item.guid || item.id;
                let previewImage = '';
                let previewText = '';
                for (const field of [item.description, item.summary, item.encoded, item.content]) {
                    if (!field)
                        continue;
                    const preview = summary(field);
                    previewImage ||= preview.image;
                    if (preview.text && !/^comments$/i.test(preview.text)) {
                        previewText = preview.text;
                        break;
                    }
                }
                let image = webUrl(url, item.image || item.fallback || previewImage);
                if (!image && item.publisher && GLib.Uri.parse(url, flags).get_host() === 'news.google.com')
                    image = webUrl(item.publisher, '/favicon.ico');
                stories.push({title: title.slice(0, 300), url,
                    id: digest(guid ? base + '\0' + guid : url),
                    date: timestamp(item.pubDate || item.published || item.date || item.updated),
                    summary: previewText, image});
            }
            item = null;
        }
    };
    parser.write(xml).close();
    source = (source || GLib.Uri.parse(base, flags).get_host()).slice(0, 160);
    for (const story of stories)
        story.source = source;
    return stories;
}

/**
 * Interleaves feeds before optional date sorting so ties preserve feed order. Only the first
 * occurrence of each ID or URL counts toward the limit.
 * @param {object[][]} feeds Story lists in configured feed order.
 * @param {boolean} newest Whether to sort by descending publication time.
 * @param {number} limit Maximum number of unique stories to keep.
 * @returns {object[]} The combined stories in display order.
 */
export function merge(feeds, newest, limit) {
    const candidates = [];
    for (let i = 0; feeds.some(feed => i < feed.length); i++) {
        for (const feed of feeds) {
            if (feed[i])
                candidates.push(feed[i]);
        }
    }
    if (newest)
        candidates.sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
    const seen = new Set();
    const stories = [];
    for (const story of candidates) {
        if (seen.has(story.id) || seen.has(story.url))
            continue;
        seen.add(story.id);
        seen.add(story.url);
        stories.push(story);
        if (stories.length >= limit)
            break;
    }
    return stories;
}
