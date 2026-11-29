const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ESC[c] ?? c);
}
function unescapeHtml(s) {
    return s.replace(/&(amp|lt|gt|quot|#39);/g, (_m, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[n] ?? ''));
}
const SAFE_SCHEMES = /^(https?:|mailto:)/i;
export function safeHref(escapedUrl) {
    const raw = unescapeHtml(escapedUrl).replace(/[\u0000- \u007f]/g, '');
    if (!SAFE_SCHEMES.test(raw))
        return null;
    return escapeHtml(raw);
}
const HOLD = (i) => '\u0000' + i + '\u0000';
function inline(s) {
    const held = [];
    const hold = (html) => { held.push(html); return HOLD(held.length - 1); };
    s = s.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_m, _t, code) => hold('<code>' + code.trim() + '</code>'));
    s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_m, text, url) => {
        const href = safeHref(url);
        return href ? hold(`<a href="${href}" rel="noopener noreferrer" target="_blank">${emph(text)}</a>`) : emph(text);
    });
    s = emph(s);
    return s.replace(/\u0000(\d+)\u0000/g, (_m, i) => held[Number(i)] ?? '');
}
function emph(s) {
    return s
        .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
        .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
        .replace(/(^|[^*\w])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, '$1<em>$2</em>')
        .replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/g, '$1<em>$2</em>');
}
const RE_FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/;
const RE_HEAD = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RE_HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const RE_QUOTE = /^\s{0,3}&gt;\s?(.*)$/;
const RE_UL = /^\s*[-*+]\s+(.*)$/;
const RE_OL = /^\s*(\d{1,9})[.)]\s+(.*)$/;
const RE_TSEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
function cells(line) {
    let t = line.trim();
    if (t.startsWith('|'))
        t = t.slice(1);
    if (t.endsWith('|') && !t.endsWith('\\|'))
        t = t.slice(0, -1);
    return t.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}
const isTableRow = (l) => l.includes('|');
function blocks(lines) {
    let html = '';
    let i = 0;
    let para = [];
    const flush = () => { if (para.length) {
        html += '<p>' + inline(para.join('\n')).replace(/\n/g, '<br>') + '</p>';
        para = [];
    } };
    while (i < lines.length) {
        const l = lines[i] ?? '';
        const f = RE_FENCE.exec(l);
        if (f) {
            flush();
            const fence = f[1] ?? '```', lang = (f[2] ?? '').toLowerCase().replace(/[^a-z0-9+#-]/g, '');
            const body = [];
            i++;
            while (i < lines.length && !(lines[i] ?? '').trim().startsWith(fence))
                body.push(lines[i++] ?? '');
            i++;
            html += `<pre><code${lang ? ` class="lang-${lang}"` : ''}>${body.join('\n')}</code></pre>`;
            continue;
        }
        if (!l.trim()) {
            flush();
            i++;
            continue;
        }
        const h = RE_HEAD.exec(l);
        if (h) {
            flush();
            const n = (h[1] ?? '#').length;
            html += `<h${n}>${inline(h[2] ?? '')}</h${n}>`;
            i++;
            continue;
        }
        if (RE_HR.test(l)) {
            flush();
            html += '<hr>';
            i++;
            continue;
        }
        if (isTableRow(l) && RE_TSEP.test(lines[i + 1] ?? '') && (lines[i + 1] ?? '').includes('-')) {
            flush();
            const head = cells(l);
            const align = cells(lines[i + 1] ?? '').map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : ''));
            const at = (k) => (align[k] ? ` style="text-align:${align[k]}"` : '');
            html += '<table><thead><tr>' + head.map((c, k) => `<th${at(k)}>${inline(c)}</th>`).join('') + '</tr></thead><tbody>';
            i += 2;
            while (i < lines.length && (lines[i] ?? '').trim() && isTableRow(lines[i] ?? '')) {
                const row = cells(lines[i] ?? '');
                html += '<tr>' + head.map((_c, k) => `<td${at(k)}>${inline(row[k] ?? '')}</td>`).join('') + '</tr>';
                i++;
            }
            html += '</tbody></table>';
            continue;
        }
        if (RE_QUOTE.test(l)) {
            flush();
            const inner = [];
            while (i < lines.length && RE_QUOTE.test(lines[i] ?? ''))
                inner.push(RE_QUOTE.exec(lines[i++] ?? '')?.[1] ?? '');
            html += '<blockquote>' + blocks(inner) + '</blockquote>';
            continue;
        }
        const ul = RE_UL.exec(l), ol = ul ? null : RE_OL.exec(l);
        if (ul || ol) {
            flush();
            const ordered = !!ol;
            const start = ol ? Number(ol[1]) : 1;
            html += ordered ? (start !== 1 ? `<ol start="${start}">` : '<ol>') : '<ul>';
            while (i < lines.length) {
                const cur = lines[i] ?? '';
                const m = ordered ? RE_OL.exec(cur) : RE_UL.exec(cur);
                if (!m)
                    break;
                html += '<li>' + inline((ordered ? m[2] : m[1]) ?? '') + '</li>';
                i++;
            }
            html += ordered ? '</ol>' : '</ul>';
            continue;
        }
        para.push(l);
        i++;
    }
    flush();
    return html;
}
export function render(src) {
    const clean = String(src ?? '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
    return blocks(escapeHtml(clean).split('\n'));
}
