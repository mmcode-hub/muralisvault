import assert from 'node:assert/strict';
import test from 'node:test';
import { figureCode, parseShortcode, splitBody, wordCount, youtubeId } from '../src/body.js';

test('standalone shortcodes become embeds and the rest stays as text', () => {
  const { segments, supported } = splitBody('Intro\n\n{{< figure src="a.jpg" alt="Gopuram" >}}\n\nMore text\n{{< youtubeLite id="dQw4w9WgXcQ" >}}');
  assert.equal(supported, true);
  assert.deepEqual(segments.map((segment) => segment.type), ['text', 'embed', 'text', 'embed']);
});

test('paired, inline or fenced shortcodes are handled safely', () => {
  assert.equal(splitBody('{{< details >}}\nHidden\n{{< /details >}}').supported, false);
  assert.equal(splitBody('Text with {{< icon "star" >}} inline').supported, false);
  const fenced = splitBody('```\n{{< figure src="x.jpg" >}}\n```');
  assert.equal(fenced.supported, true);
  assert.deepEqual(fenced.segments.map((segment) => segment.type), ['text']);
});

test('figure shortcodes are written and read back', () => {
  const code = figureCode({ src: 'gopuram-1a2b3c.jpg', alt: 'The "east" gopuram', caption: 'Kanchipuram, 2026' });
  assert.equal(code, '{{< figure src="gopuram-1a2b3c.jpg" alt="The ”east” gopuram" caption="Kanchipuram, 2026" >}}');
  assert.deepEqual(parseShortcode(code), { name: 'figure', params: { src: 'gopuram-1a2b3c.jpg', alt: 'The ”east” gopuram', caption: 'Kanchipuram, 2026' } });
});

test('YouTube links of every common shape give the video ID', () => {
  for (const link of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10', 'https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://m.youtube.com/embed/dQw4w9WgXcQ']) {
    assert.equal(youtubeId(link), 'dQw4w9WgXcQ', link);
  }
  assert.equal(youtubeId('https://example.com/watch?v=dQw4w9WgXcQ'), '');
});

test('word count ignores markup and embeds', () => {
  assert.equal(wordCount('# Title\n\nOne **two** [three](https://x)\n\n{{< figure src="a.jpg" >}}'), 4);
});
