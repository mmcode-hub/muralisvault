// Article text is Markdown with Hugo shortcodes. A shortcode standing alone on its own line
// becomes an embed card in the editor; anything else with shortcodes opens in Markdown view
// so it is never damaged.

const STANDALONE = /^\{\{([<%])\s*([\w-]+)([\s\S]*?)\s*[%>]\}\}\s*$/;
const FENCE = /^\s*(```|~~~)/;

/** Splits Markdown into text and embed segments. `supported` is false when it must stay as Markdown. */
export function splitBody(markdown) {
  const segments = [];
  let text = [];
  let fence = null;
  let supported = true;
  const flush = () => {
    if (text.join('\n').trim()) segments.push({ type: 'text', text: text.join('\n') });
    text = [];
  };
  for (const line of String(markdown || '').replace(/\r\n?/g, '\n').split('\n')) {
    const fenceMatch = FENCE.exec(line);
    if (fence) {
      if (fenceMatch && fenceMatch[1] === fence) fence = null;
      text.push(line);
    } else if (fenceMatch) {
      fence = fenceMatch[1];
      text.push(line);
    } else if (STANDALONE.test(line) && !line.includes('{{< /') && !line.includes('{{% /')) {
      flush();
      segments.push({ type: 'embed', code: line.trim() });
    } else {
      if (line.includes('{{<') || line.includes('{{%')) supported = false;
      text.push(line);
    }
  }
  flush();
  return { segments, supported };
}

/** Name and parameters of a shortcode such as {{< figure src="a.jpg" alt="Gopuram" >}}. */
export function parseShortcode(code) {
  const match = STANDALONE.exec(String(code).trim());
  if (!match) return { name: '', params: {} };
  const params = {};
  for (const param of match[3].matchAll(/([\w-]+)=(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+))/g)) {
    params[param[1]] = (param[2] ?? param[3] ?? param[4] ?? '').replace(/\\"/g, '"');
  }
  return { name: match[2], params };
}

const quote = (value) => String(value).replace(/[\r\n]+/g, ' ').replaceAll('"', '\u201d').trim();

export function figureCode({ src, alt, caption }) {
  return `{{< figure src="${quote(src)}" alt="${quote(alt)}"${caption?.trim() ? ` caption="${quote(caption)}"` : ''} >}}`;
}

export const youtubeCode = (id) => `{{< youtubeLite id="${id}" >}}`;
export const videoCode = (src) => `{{< video src="${quote(src)}" >}}`;

/** YouTube video ID from a watch, short, embed or youtu.be link. */
export function youtubeId(link) {
  try {
    const url = new URL(String(link).trim());
    const host = url.hostname.replace(/^www\.|^m\./, '');
    let id = '';
    if (host === 'youtu.be') id = url.pathname.slice(1);
    else if (host.endsWith('youtube.com')) id = url.searchParams.get('v') || url.pathname.split('/').filter(Boolean).at(-1) || '';
    return /^[\w-]{11}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

export function wordCount(markdown) {
  const plain = String(markdown || '')
    .replace(/\{\{[<%][\s\S]*?[%>]\}\}/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#*_`>~|-]/g, ' ');
  return plain.trim() ? plain.trim().split(/\s+/).length : 0;
}
