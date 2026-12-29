import unittest
from reader import merge, parse

BASE = 'https://example.org/feed'


class ReaderTests(unittest.TestCase):
    def test_rss(self):
        story, = parse("""<rss xmlns:media="urn:media"><channel><title>News</title>
            <item><title>Hello</title><guid>1</guid><link>/article</link>
            <description><![CDATA[<p>A &amp; B</p>]]></description>
            <pubDate>Thu, 01 Jan 1970 00:01:00 GMT</pubDate>
            <media:thumbnail url="/thumb"/></item></channel></rss>""", BASE)
        self.assertEqual(story['summary'], 'A & B')
        self.assertEqual(story['date'], 60)
        self.assertEqual(story['image'], 'https://example.org/thumb')

    def test_atom_merge(self):
        def article(link, date, base=BASE):
            return parse(f"""<feed xmlns="urn:atom"><entry><title>Story</title>
                <id>1</id><link href="/{link}"/><updated>{date}</updated>
                </entry></feed>""", base)[0]

        old = article('old', 'invalid')
        new = article('new', '2026-01-01T00:00:00Z')
        other = article('other', 'invalid', BASE + '2')
        duplicate = article('new', 'invalid', BASE + '3')
        self.assertIsNone(old['date'])
        self.assertEqual(merge([[old, new], [other, duplicate]], True, 50), [new, other])
        self.assertEqual(merge([[old, new], [other]], False, 1), [old])
