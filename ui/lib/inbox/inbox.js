export const MAX_BYTES = 200 * 1024 * 1024;
export const INBOX = '00 Inbox';
export const DEFAULT_KINDS = [
    { words: ['de thi', 'de giua ki', 'de cuoi ki', 'kiem tra', 'giua ki', 'cuoi ki', 'exam'], sub: 'Đề thi - Kiểm tra' },
    { words: ['bai tap', 'lab', 'homework', 'bt'], sub: 'Bài tập' },
    { words: ['slide', 'bai giang', 'chuong', 'lecture', 'bai'], sub: 'Slide bài giảng' },
];
export function emptyState(folders = []) { return { v: 1, seq: 0, folders: [...folders], items: [] }; }
export function baseName(raw) {
    const s = String(raw ?? '').trim();
    const parts = s.split(/[\\/]/);
    return (parts[parts.length - 1] ?? '').trim();
}
export function fold(s) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
        .toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
}
export function checkFile(f) {
    const name = baseName(f.name);
    if (!name)
        return [false, 'Tệp không có tên.'];
    const size = Number(f.size);
    if (!Number.isInteger(size) || size < 0)
        return [false, name + ': không đọc được kích thước tệp.'];
    if (size === 0)
        return [false, name + ': tệp rỗng (0 byte).'];
    if (size > MAX_BYTES)
        return [false, name + ': quá 200 MB.'];
    return [true, { name, size }];
}
export function courseCode(name) {
    const m = /(?:^|[^A-Za-z0-9])([A-Za-z]{2,4}\d{4})(?![0-9])/.exec(name);
    return m && m[1] ? m[1].toUpperCase() : null;
}
function withKind(base, name, folders, kinds) {
    const f = ' ' + fold(name) + ' ';
    const flat = f.replace(/ /g, '');
    const hit = (w) => f.includes(' ' + w + ' ') || (w.length >= 3 && f.includes(' ' + w))
        || (w.includes(' ') && w.length >= 6 && flat.includes(w.replace(/ /g, '')));
    for (const k of kinds) {
        if (k.words.some(hit)) {
            const sub = base + '\\' + k.sub;
            if (folders.includes(sub))
                return sub;
        }
    }
    return base;
}
export function suggest(name, folders, rules, current) {
    const code = courseCode(name);
    const course = code ? rules.courses.find((c) => c.code.toUpperCase() === code) : undefined;
    if (code && course && folders.includes(course.folder)) {
        return { folder: withKind(course.folder, name, folders, rules.kinds), sure: true, rule: 'mã môn ' + code + ' trong tên file' };
    }
    const why = code ? 'mã môn ' + code + ' chưa gắn với thư mục nào' : 'tên file không có mã môn';
    if (current && folders.includes(current)) {
        return { folder: withKind(current, name, folders, rules.kinds), sure: false, reason: why + '; lúc file tới bạn đang học ' + current + '.' };
    }
    return { folder: null, sure: false, reason: why + '.' };
}
export function addFiles(st, files, rules, ctx = {}) {
    let seq = st.seq;
    const items = [...st.items];
    const added = [];
    const rejected = [];
    for (const raw of files) {
        const ok = checkFile(raw);
        if (!ok[0]) {
            rejected.push({ name: baseName(raw.name), why: ok[1] });
            continue;
        }
        const { name, size } = ok[1];
        seq += 1;
        const id = 'f' + seq;
        const base = { id, name, size, status: 'queued' };
        if (ctx.source)
            base.source = ctx.source;
        const same = items.find((x) => x.name === name && x.size === size && x.status !== 'duplicate' && x.status !== 'error');
        let it;
        if (same) {
            it = { ...base, status: 'duplicate', dupOf: same.relPath ?? INBOX + '\\' + same.name };
        }
        else {
            const s = suggest(name, st.folders, rules, ctx.current);
            if (s.sure && s.folder) {
                it = { ...base, status: 'placed', placedBy: 'rule', relPath: s.folder + '\\' + name, prev: { status: 'needs_choice' } };
                if (s.rule)
                    it.rule = s.rule;
            }
            else {
                it = { ...base, status: 'needs_choice' };
                if (s.reason)
                    it.reason = s.reason;
                if (s.folder)
                    it.suggestion = s.folder;
            }
        }
        items.unshift(it);
        added.push(id);
    }
    return { state: { ...st, seq, items }, added, rejected };
}
function replaceItem(st, it) {
    return { ...st, items: st.items.map((x) => (x.id === it.id ? it : x)) };
}
export function place(st, id, folder) {
    const it = st.items.find((x) => x.id === id);
    if (!it)
        return [false, 'Không thấy mục này.'];
    if (it.status !== 'needs_choice' && it.status !== 'error')
        return [false, 'Mục này không chờ chọn thư mục.'];
    if (!st.folders.includes(folder))
        return [false, 'Thư mục không có trong danh sách.'];
    const prev = { status: it.status };
    if (it.reason)
        prev.reason = it.reason;
    if (it.suggestion)
        prev.suggestion = it.suggestion;
    const { reason: _r, suggestion: _s, ...rest } = it;
    return [true, replaceItem(st, { ...rest, status: 'placed', placedBy: 'you', relPath: folder + '\\' + it.name, prev })];
}
export function undo(st, id) {
    const it = st.items.find((x) => x.id === id);
    if (!it)
        return [false, 'Không thấy mục này.'];
    if (it.status !== 'placed' || !it.prev || !it.relPath)
        return [false, 'Mục này không hoàn tác được.'];
    const was = it.relPath.split('\\').slice(0, -1).join('\\');
    const { relPath: _p, placedBy: _b, rule: _u, prev: _v, ...rest } = it;
    const back = { ...rest, status: 'needs_choice', reason: 'bạn vừa hoàn tác, file về lại ' + INBOX + '.' };
    if (was)
        back.suggestion = was;
    return [true, replaceItem(st, back)];
}
export function counts(st) {
    const n = (s) => st.items.filter((x) => x.status === s).length;
    return { total: st.items.length, waiting: n('needs_choice'), placed: n('placed'), duplicate: n('duplicate'), queued: n('queued'), error: n('error') };
}
export function parseState(j) {
    if (!j || typeof j !== 'object')
        return null;
    const o = j;
    if (o.v !== 1 || !Array.isArray(o.items) || !Array.isArray(o.folders) || !Number.isInteger(o.seq))
        return null;
    const okItem = (x) => !!x && typeof x === 'object' && typeof x.id === 'string' && typeof x.name === 'string';
    if (!o.items.every(okItem) || !o.folders.every((f) => typeof f === 'string'))
        return null;
    return { v: 1, seq: o.seq, folders: o.folders, items: o.items };
}
