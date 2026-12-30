// Run parsing and image decoding outside the Shell process.
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {digest, merge, parse, webUrl} from './feeds.js';

Gio._promisify(Soup.Session.prototype, 'send_async');
Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async');
const session = new Soup.Session({timeout: 8, user_agent: 'NewsTracker/1', max_conns: 5});
const request = new Gio.Cancellable();
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 25, () => {
    request.cancel();
    return GLib.SOURCE_REMOVE;
});

/**
 * Reads a response in chunks and rejects downloads larger than two million bytes.
 * @param {string} url HTTP or HTTPS address.
 * @returns {Promise<{base:string,bytes:GLib.Bytes}>} The final URL and downloaded bytes.
 */
async function download(url) {
    if (!webUrl(null, url))
        throw new Error('Invalid URL');
    const message = Soup.Message.new('GET', url);
    const stream = await session.send_async(message, GLib.PRIORITY_DEFAULT, request);
    try {
        const base = message.get_uri().to_string();
        if (message.status_code !== 200 || !webUrl(null, base))
            throw new Error('Download failed');
        const output = Gio.MemoryOutputStream.new_resizable();
        while (true) {
            const chunk = await stream.read_bytes_async(65536, GLib.PRIORITY_DEFAULT, request);
            if (!chunk.get_size())
                break;
            if (output.get_data_size() + chunk.get_size() > 2_000_000)
                throw new Error('Response too large');
            output.write_bytes(chunk, request);
        }
        output.close(null);
        return {base, bytes: output.steal_as_bytes()};
    } finally {
        stream.close(null);
    }
}

/**
 * Decodes the response using its XML encoding declaration and parses the feed.
 * @param {string} url Feed address.
 * @returns {Promise<object[]>} Parsed stories, or an empty list if the download or parser fails.
 */
async function fetchFeed(url) {
    try {
        const {bytes, base} = await download(url);
        const data = bytes.get_data();
        const header = new TextDecoder().decode(data.subarray(0, 256));
        const encoding = header.match(/^<\?xml\s+[^>]*encoding=["']([^"']+)/i)?.[1];
        return parse(new TextDecoder(encoding).decode(data), base);
    } catch {
        return [];
    }
}

/**
 * Center-crops an image and rounds its corners for display at double resolution.
 * @param {GLib.Bytes} bytes Encoded image data.
 * @returns {GdkPixbuf.Pixbuf} A 112 by 112 pixel thumbnail with an alpha channel.
 * @throws {Error} Unsupported, invalid or oversized images cannot be decoded.
 */
function thumbnail(bytes) {
    const data = bytes.get_data();
    const signature = String.fromCharCode(...data.subarray(0, 12));
    let type;
    if (signature.startsWith('\xff\xd8\xff'))
        type = 'jpeg';
    else if (signature.startsWith('\x89PNG\r\n\x1a\n'))
        type = 'png';
    else if (/^GIF8[79]a/.test(signature))
        type = 'gif';
    else if (signature.startsWith('RIFF') && signature.endsWith('WEBP'))
        type = 'webp';
    else if (signature.startsWith('\x00\x00\x01\x00'))
        type = 'ico';
    else
        throw new Error('Unsupported image');
    const loader = GdkPixbuf.PixbufLoader.new_with_type(type);
    let oversized = false;
    loader.connect('size-prepared', (_, width, height) => {
        oversized = width * height > 8_000_000;
        if (oversized)
            loader.set_size(1, 1);
    });
    try {
        loader.write_bytes(bytes);
    } finally {
        loader.close();
    }
    if (oversized)
        throw new Error('Image too large');
    const image = loader.get_pixbuf();
    const side = Math.min(image.width, image.height);
    const crop = image.new_subpixbuf(Math.floor((image.width - side) / 2),
        Math.floor((image.height - side) / 2), side, side);
    const icon = crop.scale_simple(112, 112, GdkPixbuf.InterpType.BILINEAR).add_alpha(false, 0, 0, 0);
    const pixels = icon.get_pixels();
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            if (Math.hypot(15.5 - x, 15.5 - y) > 16) {
                for (const row of [y, 111 - y]) {
                    for (const col of [x, 111 - x])
                        pixels[row * icon.rowstride + col * 4 + 3] = 0;
                }
            }
        }
    }
    return GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(pixels),
        icon.colorspace, true, 8, 112, 112, icon.rowstride);
}

/**
 * Prunes stale thumbnails and fills missing cache entries for visible stories.
 * @param {string} folder Local thumbnail cache directory.
 * @param {string[]} urls Thumbnail URLs for visible stories.
 * @returns {Promise<Object<string,?string>>} Cache paths keyed by the original requests, with null for failed downloads.
 */
async function images(folder, urls) {
    GLib.mkdir_with_parents(folder, 0o700);
    const cache = Gio.File.new_for_path(folder);
    const files = cache.enumerate_children('standard::name,time::modified', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    const entries = [];
    for (let info; (info = files.next_file(null));) {
        if (/^[a-f0-9]{64}\.png$/.test(info.get_name()))
            entries.push({file: files.get_child(info), time: info.get_attribute_uint64('time::modified')});
    }
    files.close(null);
    entries.sort((a, b) => b.time - a.time);
    entries.forEach(({file, time}, i) => {
        if (i >= 100 - urls.length || Date.now() / 1000 - time > 604800)
            GLib.unlink(file.get_path());
    });
    const paths = Object.create(null);
    await Promise.all(urls.map(async url => {
        const path = cache.get_child(digest(url) + '.png').get_path();
        try {
            if (!GLib.file_test(path, GLib.FileTest.IS_REGULAR)) {
                const {bytes} = await download(url);
                const [, png] = thumbnail(bytes).save_to_bufferv('png', [], []);
                GLib.file_set_contents(path, png);
            }
            paths[url] = path;
        } catch {
            paths[url] = null;
        }
    }));
    return paths;
}

if (ARGV[0] === '--images') {
    const input = new Gio.DataInputStream({base_stream: new GioUnix.InputStream({fd: 0})});
    const [line] = input.read_line_utf8(null);
    print(JSON.stringify(await images(ARGV[1], JSON.parse(line))));
} else {
    const feeds = await Promise.all(ARGV.slice(2, 7).map(fetchFeed));
    const stories = merge(feeds, ARGV[1] === 'true', Number(ARGV[0]));
    print(JSON.stringify({stories, failed: feeds.filter(feed => !feed.length).length}));
}
