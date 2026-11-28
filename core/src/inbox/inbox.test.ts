import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addFiles, baseName, checkFile, counts, courseCode, DEFAULT_KINDS, emptyState, INBOX, MAX_BYTES, parseState, place, suggest, undo } from './inbox.ts';
import type { Rules } from './inbox.ts';

// Dữ liệu MẪU tự bịa (môn MAUxxxx, thư mục mẫu).
const FOLDERS = ['Giải tích mẫu', 'Giải tích mẫu\\Slide bài giảng', 'Giải tích mẫu\\Bài tập', 'Vật lý mẫu', 'Vật lý mẫu\\Đề thi - Kiểm tra', 'Hành chính'];
const RULES: Rules = { courses: [{ code: 'MAU1111', folder: 'Giải tích mẫu' }, { code: 'mau2222', folder: 'Vật lý mẫu' }, { code: 'MAU9999', folder: 'Không có thư mục' }], kinds: DEFAULT_KINDS };

test('inbox: tên tệp, kiểm tệp', () => {
  assert.equal(baseName('C:\\x\\y\\a.pdf'), 'a.pdf');
  assert.equal(baseName(' /tmp/b c.png '), 'b c.png');
  assert.equal(baseName(undefined), '');
  assert.deepEqual(checkFile({ name: 'a.pdf', size: 10 }), [true, { name: 'a.pdf', size: 10 }]);
  assert.equal(checkFile({ name: '', size: 10 })[0], false);
  assert.equal(checkFile({ name: 'a', size: 0 })[0], false);
  assert.equal(checkFile({ name: 'a', size: -1 })[0], false);
  assert.equal(checkFile({ name: 'a', size: 1.5 })[0], false);
  assert.equal(checkFile({ name: 'a', size: MAX_BYTES })[0], true);
  assert.equal(checkFile({ name: 'a', size: MAX_BYTES + 1 })[0], false);
});

test('inbox: mã môn trong tên tệp', () => {
  assert.equal(courseCode('MAU1111_Chuong2.pdf'), 'MAU1111');
  assert.equal(courseCode('slide mau2222 tuan 3.pptx'), 'MAU2222');
  assert.equal(courseCode('ABMAU11112.pdf'), null);   // dính chữ / quá 4 số
  assert.equal(courseCode('De giua ki 2025.png'), null);
});

test('inbox: gợi ý theo mã môn + từ khoá loại tài liệu', () => {
  assert.deepEqual(suggest('MAU1111_Chuong2_DaoHam.pdf', FOLDERS, RULES), { folder: 'Giải tích mẫu\\Slide bài giảng', sure: true, rule: 'mã môn MAU1111 trong tên file' });
  assert.equal(suggest('MAU1111 Bài tập tuần 3.docx', FOLDERS, RULES).folder, 'Giải tích mẫu\\Bài tập');
  assert.equal(suggest('MAU1111_BaiTap_Tuan5.pdf', FOLDERS, RULES).folder, 'Giải tích mẫu\\Bài tập');   // viết liền kiểu CamelCase
  assert.equal(suggest('MAU1111_DeThi_2025.pdf', FOLDERS, RULES).folder, 'Giải tích mẫu');   // không có thư mục con Đề thi
  assert.equal(suggest('MAU1111 tong hop.pdf', FOLDERS, RULES).folder, 'Giải tích mẫu');   // không từ khoá → thư mục môn
  // Thư mục con không tồn tại → về thư mục môn.
  assert.equal(suggest('MAU2222 bai tap.pdf', FOLDERS, RULES).folder, 'Vật lý mẫu');
  // Mã môn có, nhưng thư mục không có trong danh sách → chưa chắc.
  const s9 = suggest('MAU9999.pdf', FOLDERS, RULES);
  assert.equal(s9.sure, false); assert.equal(s9.folder, null); assert.match(s9.reason ?? '', /chưa gắn/);
  // Không mã môn, có môn đang học → gợi ý (không tự xếp).
  const sc = suggest('Đề giữa kì mẫu.png', FOLDERS, RULES, 'Vật lý mẫu');
  assert.equal(sc.sure, false); assert.equal(sc.folder, 'Vật lý mẫu\\Đề thi - Kiểm tra'); assert.match(sc.reason ?? '', /đang học Vật lý mẫu/);
  assert.deepEqual(suggest('anh.png', FOLDERS, RULES), { folder: null, sure: false, reason: 'tên file không có mã môn.' });
});

test('inbox: thêm tệp → tự xếp / chờ chọn / trùng / từ chối; id theo seq', () => {
  const st0 = emptyState(FOLDERS);
  const r = addFiles(st0, [
    { name: 'C:\\Downloads\\MAU1111_Chuong2.pdf', size: 1000 },
    { name: 'anh bang.jpg', size: 2000 },
    { name: 'to.zip', size: MAX_BYTES + 1 },
  ], RULES, { current: 'Hành chính', source: 'watch' });
  assert.deepEqual(r.added, ['f1', 'f2']);
  assert.equal(r.rejected.length, 1); assert.match(r.rejected[0]?.why ?? '', /200 MB/);
  assert.equal(r.state.seq, 2);
  assert.deepEqual(st0.items, []);   // không đổi trạng thái cũ
  const [a, b] = [r.state.items.find((x) => x.id === 'f1'), r.state.items.find((x) => x.id === 'f2')];
  assert.equal(a?.status, 'placed'); assert.equal(a?.placedBy, 'rule'); assert.equal(a?.relPath, 'Giải tích mẫu\\Slide bài giảng\\MAU1111_Chuong2.pdf'); assert.equal(a?.source, 'watch');
  assert.equal(b?.status, 'needs_choice'); assert.equal(b?.suggestion, 'Hành chính');
  assert.equal(r.state.items[0]?.id, 'f2');   // mới nhất lên đầu
  // Trùng tên + kích thước → duplicate, chỉ ra bản đã có.
  const r2 = addFiles(r.state, [{ name: 'MAU1111_Chuong2.pdf', size: 1000 }, { name: 'anh bang.jpg', size: 2000 }, { name: 'anh bang.jpg', size: 2001 }], RULES);
  const d = r2.state.items.filter((x) => x.status === 'duplicate');
  assert.equal(d.length, 2);
  assert.equal(d.find((x) => x.name === 'MAU1111_Chuong2.pdf')?.dupOf, 'Giải tích mẫu\\Slide bài giảng\\MAU1111_Chuong2.pdf');
  assert.equal(d.find((x) => x.name === 'anh bang.jpg')?.dupOf, INBOX + '\\anh bang.jpg');
  assert.deepEqual(counts(r2.state), { total: 5, waiting: 2, placed: 1, duplicate: 2, queued: 0, error: 0 });
});

test('inbox: xếp, hoàn tác, xếp lại', () => {
  const { state } = addFiles(emptyState(FOLDERS), [{ name: 'anh.jpg', size: 5 }, { name: 'MAU1111 lab.pdf', size: 6 }], RULES, { current: 'Vật lý mẫu' });
  assert.equal(place(state, 'f9', 'Hành chính')[0], false);
  assert.equal(place(state, 'f1', 'Không có')[0], false);
  assert.equal(place(state, 'f2', 'Hành chính')[0], false);   // f2 đã tự xếp, không chờ chọn
  const p = place(state, 'f1', 'Hành chính');
  assert.equal(p[0], true); if (!p[0]) return;
  const it = p[1].items.find((x) => x.id === 'f1');
  assert.equal(it?.status, 'placed'); assert.equal(it?.placedBy, 'you'); assert.equal(it?.relPath, 'Hành chính\\anh.jpg');
  assert.equal(it?.suggestion, undefined); assert.equal(it?.prev?.suggestion, 'Vật lý mẫu');
  assert.equal(undo(state, 'f1')[0], false);   // chưa xếp thì không hoàn tác
  const u = undo(p[1], 'f1');
  assert.equal(u[0], true); if (!u[0]) return;
  const back = u[1].items.find((x) => x.id === 'f1');
  assert.equal(back?.status, 'needs_choice'); assert.equal(back?.suggestion, 'Hành chính'); assert.equal(back?.relPath, undefined); assert.equal(back?.prev, undefined);
  assert.match(back?.reason ?? '', /00 Inbox/);
  assert.equal(undo(u[1], 'f1')[0], false);   // không hoàn tác hai lần
  // Hoàn tác mục UC tự xếp.
  const u2 = undo(state, 'f2');
  assert.equal(u2[0], true); if (!u2[0]) return;
  assert.equal(u2[1].items.find((x) => x.id === 'f2')?.suggestion, 'Giải tích mẫu\\Bài tập');
  assert.equal(place(u2[1], 'f2', 'Giải tích mẫu')[0], true);
});

test('inbox: đọc lại trạng thái từ JSON (kho của vỏ)', () => {
  const { state } = addFiles(emptyState(FOLDERS), [{ name: 'a.pdf', size: 1 }], RULES);
  assert.deepEqual(parseState(JSON.parse(JSON.stringify(state))), state);
  assert.equal(parseState(null), null);
  assert.equal(parseState({ v: 2, seq: 0, folders: [], items: [] }), null);
  assert.equal(parseState({ v: 1, seq: 0, folders: [], items: [{ id: 1 }] }), null);
  assert.equal(parseState({ v: 1, seq: 1.5, folders: [], items: [] }), null);
});
