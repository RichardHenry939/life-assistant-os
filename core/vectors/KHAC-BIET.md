# Khác biệt và lỗi của bản cũ (P1.1, 13/11/2026)

Lõi mới KHÔNG tự sửa các chỗ dưới đây; ví dụ trong `*.jsonl` ghi đúng hành vi bản cũ (kể cả chỗ ném lỗi: `out.raises` / `out.raise`). Chủ quyết từng chỗ; câu hỏi gom ở `D:\Tools\QUESTIONS.md`.
Chỗ lõi mới cố ý khác bản cũ theo Q3, Q4 (và Q2 ở UI) cũng ghi vào đây khi thi công P1.3–P1.7.

---

<!-- nguồn: quiet -->
# quiet — khác biệt / giới hạn khi sinh ví dụ (P1.1)

Không thấy chỗ bản cũ sai rõ ràng.

Giới hạn bộ ví dụ:
- Chỉ dùng datetime CÓ múi giờ (GMT+7 và UTC). Datetime không múi giờ bản cũ coi thẳng là giờ GMT+7 (không đổi) — chưa có ví dụ.
- `messenger_open(None)` đọc đồng hồ thật -> không sinh ví dụ; mọi dòng đều truyền `now`.
- Đầu vào kiểu `date` / `datetime` / chuỗi được ghi ở `in.type`; chuỗi dài hơn 10 ký tự bản cũ cắt `[:10]` (có 1 ví dụ).


---

<!-- nguồn: nap -->
# nap — khác biệt / lỗi bản cũ (P1.1)

1. **LỖI RÕ (bản cũ ném TypeError):** buổi học / thi chen vào 13:00–15:00 mà kết thúc sang ngày sau (`_blue` đổi thành `'24:00'`)
   -> `options` dòng 121: `_m(max(...) if max(...) != '24:00' else 1440)` — ưu tiên toán tử làm `_m(1440)` -> `TypeError`.
   Lan ra `window`, `spans`, `wake_min` (và `write` thật: tín hiệu ngủ trưa không ghi được hôm đó).
   Vector ghi `out = {"raises": "TypeError"}` (note "kết thúc sang ngày sau -> 24:00"). Ý định có lẽ là `e1 = 1440`. Lõi mới cần chủ chốt: giữ ném lỗi hay sửa.
2. Lưu ý (có chủ đích theo docstring "giờ ăn không tính"): khung sát trước / sau buổi chen (`adj`) KHÔNG xét giờ ăn,
   nên có khung 11:00–13:00 chồng bữa trưa 12:00–13:00 (ca "chen 13:00–13:45"). Chỉ nhánh dự phòng (lưới gần 13:00) mới tránh giờ ăn.
3. Tệp "đã dậy" ghi đúng giờ bắt đầu khung (13:00) -> phần vàng ngủ trưa rỗng. Bản cũ chỉ cho bấm từ +90 phút nên thực tế khó gặp.
4. Đang chờ chọn 2 khung -> `spans` không có phần ngủ trưa, `wake_min` = None, tệp "đã dậy" bị bỏ qua (đúng mã, ghi để lõi mới biết).

Thế khi sinh: `CHOICE`, `WAKE`, `OUT` -> tmp; `_camp` -> giả (state_in.camp). Ngày mẫu 2026-11-18 nằm trong đợt quân sự
nên `yellow()` (base = cả ngày vàng) ra đêm 00:00–05:00 và 21:30–24:00.


---

<!-- nguồn: focusday -->
# focusday — khác biệt / giới hạn (P1.1)

1. `plan` sinh với `busy` GIẢ (in.busy) theo A2: chưa có ví dụ cho chính `busy()` thật (gộp nap.events, ngủ trưa, giờ ăn
   focus_rules.meals_today, ngoại khoá, late.prep_spans, walk.view) — các nguồn đó cần Notion / tệp school/.
2. `eligible` kiểm "còn khung học" bằng `STUDY` gốc (`any(b > hm ...)`), không qua `plan`/`MIN_SLICE`:
   21:29 ngày thường vẫn được bấm dù khung học chỉ còn 1 phút (< 5 phút tối thiểu của wallet.start_focus). Có vẻ sót; chưa sửa.
3. `enforce`: phiên đã chạy xong (`done`) mà vẫn trong khung thì KHÔNG chốt (để wallet tự chốt) — ghi để lõi mới khớp.
4. Sổ cái: `wallet._add` dùng `uuid4` -> thay bằng bộ đếm tất định (`wallet.uuid` giả), id ra dạng `0000000000`. Lõi mới không nên so `id`.
5. `exam_focus._exams` thế bằng bản lọc DEPTS gốc chạy trên state_in.exams (thay exam_watch.exams() đọc PDF/FAMI).


---

<!-- nguồn: late -->
# late — khác biệt / giới hạn (P1.1)

1. `offline_classes` lọc ngày bằng chuỗi `start[:10]`, KHÔNG quy về GMT+7: buổi ghi giờ UTC 23:30 ngày 01/12 (= 06:30 GMT+7 ngày 02/12)
   bị bỏ khỏi ngày 02/12 (có 1 ví dụ). `prep_spans` lại dùng `astimezone(TZ)`. Lệch nhau; nguồn thật luôn ghi +07:00 nên chưa gây lỗi.
2. Giờ không múi (`...T06:45:00`) -> `astimezone()` lấy múi của máy chạy: không tất định giữa máy, nên bộ ví dụ không có ca này.
3. "Buổi đầu ngày" tính trên danh sách buổi TRỰC TIẾP: buổi online 06:45 + buổi trực tiếp 07:30 -> tím 06:00–07:30 (90 phút). Có vẻ đúng ý; ghi để chủ biết.
4. Hai buổi cách nhau < 15 phút -> hai đoạn tím chồng nhau, không gộp.
5. Buổi 00:10 -> tím bắt đầu 23:55 hôm trước (đoạn vắt qua ngày).


---

<!-- nguồn: wallet -->
# Khác biệt / chỗ đáng ngờ của bản cũ — `wallet.py` (P1.1, chưa sửa gì)

Ghi lại để chủ quyết; vector `wallet.jsonl` giữ ĐÚNG hành vi bản cũ.

1. **Giải trí bị `day_cut` chốt ghi sổ lúc 00:00 của NGÀY MỚI.** `day_cut` gọi `end_fun(st, min(now, mid))` nên dòng `fun` có `at` = 00:00 hôm sau. `fun_gate` hôm sau coi đó là "lần giải trí trước trong ngày" → lần giải trí đầu của ngày mới có thể bị chặn (phải tích luỹ thêm). Ví dụ: dòng `day_cut` ghi chú "giải trí qua 00:00: trừ tới 00:00" (ledger `at` = `2026-11-17T00:00:00+07:00`). Có vẻ trái luật "lần đầu trong ngày dùng ngay".
2. **Phần thưởng của phiên bị chốt sớm ghi sổ theo `now`, không theo `at`.** `end_focus(..., at=00:00)` gọi lúc 00:20 → dòng `focus` có `at` 00:20 hôm sau, trong khi phiên (`sessions.end`) là 00:00. `stats` theo ngày vì vậy đếm phút "earned" vào ngày mới. Ví dụ: `day_cut` "qua 00:00 lúc đang dừng".
3. **`merge_phone` cắt đầu phiên nhưng giữ nguyên `total`.** Phiên điện thoại bị cắt đầu (chồng phiên khác) được tính khối từ giờ bắt đầu MỚI với tổng cũ, nên số khối/phút có thể khác hẳn phiên gốc. Không rõ có chủ ý không. Ví dụ: "hai phiên chồng giờ trong cùng lô".
4. **`merge_phone` đánh dấu `phone_seen` trước khi kiểm giờ đêm / độ dài.** Phiên bị bỏ (bắt đầu trong giờ đêm, dưới 60 giây, bị nuốt hết) vẫn vào `phone_seen` và vẫn trả id về để xác nhận → mất hẳn, không gửi lại được. Có thể là chủ ý (chống lặp).
5. **`merge_phone` chỉ cắt ở giờ bắt đầu đêm của NGÀY BẮT ĐẦU**; không có giới hạn tổng 5–480 như `start_focus` (vd `total` 1 hay 10000 đều nhận).
6. **`revoke_deadline` không kiểm ví đủ**: số dư có thể âm sau thu hồi (nếu đã tiêu giải trí). A4 cho phép số dư âm nên chỉ ghi nhận.
7. Nhỏ: `start_focus` nhận chuỗi số (`'30'`) vì dùng `int()`; `paused_s` là số thực (giây) trong JSON (`300.0`) — lõi TS phải giữ đúng kiểu khi so khớp, hoặc bộ so sánh bỏ qua khác biệt int/float.

Không sinh được / giới hạn:
- id do `uuid4` sinh: đã thế bằng bộ đếm tất định (`p…` khi dựng trạng thái, `x000000001…` trong lần gọi được ghi). Lõi mới cần nhận bộ sinh id từ ngoài để khớp.
- `_signal`: thay bằng bản ghi nhận trong bộ nhớ, kết quả ở `out.signals` (`[focus, until]`).
- Không có ví dụ cho `view`, `focus_by_day`, `sound_value`, `hold_signal`, `load`/`save` (ngoài bảng A2).


---

<!-- nguồn: colors -->
# Khác biệt / chỗ đáng ngờ của bản cũ — `focus_rules.color_now` (P1.1, chưa sửa gì)

1. **Đang đi bộ iCTSV = đỏ bất kể giờ**: `walk_phone.load()['active']` có `start` là đỏ, không kiểm đã quá lâu hay khác ngày. Lượt đi bộ treo (điện thoại không báo kết thúc) sẽ giữ đỏ mãi. Ví dụ: "đỏ: đang đi bộ iCTSV".
2. **Buổi học qua nửa đêm không bao giờ xanh biển** sau 00:00, và buổi có `end` "00:00" hôm sau thì không xanh biển lúc nào (so chuỗi `hm < en[11:16]`, chỉ xét `start` cùng ngày). Chưa sinh ví dụ riêng cho buổi kết thúc 00:00.
3. **"NGHỈ" phân biệt hoa thường**: "nghỉ Giải tích" vẫn là xanh biển. Ví dụ: '"nghỉ" chữ thường: vẫn xanh biển'.
4. **Ngoại khoá đã đăng ký không phải xanh biển** (chỉ `Class`/`Exam`) — docstring bản cũ tự ghi là đi tắt; A1 mục 9 lại coi ngoại khoá là "đã có màu". Chủ quyết lõi mới tô màu gì cho ngoại khoá.
5. Giờ ăn ghi cứng (`MEALS`, `BREAKFAST_WEEKEND`, `DINNER_CAMP`); A1 mục 2 muốn người dùng đổi được.

Giới hạn bộ vector: các nguồn (`nap.events`, `nap.spans`, `sleep_tonight.lock_until`, `walk_phone.load`, `walk.view`, `late.prep_spans`, `camp_today`) là hàm giả trả dữ liệu trong `in`; chỉ `quiet_hours` là mã thật. Vector này kiểm THỨ TỰ LỚP và mô tả, không kiểm cách từng nguồn tự tính (thuộc `nap`, `late`, `walk`).


---

<!-- nguồn: tick -->
# Khác biệt / chỗ đáng ngờ của bản cũ — `focus_rules._tick`, `_phase_sync` (P1.1, chưa sửa gì)

1. **Giờ ngủ (vàng) không kết thúc giải trí**: chỉ có giải trí đang chạy thì `_tick` trả `None` (docstring: "giờ ngủ đã có khoá riêng"). Ví tiếp tục bị trừ tới khi hết `cap`. Lõi mới (không có khoá đêm riêng) cần chủ quyết. Ví dụ: "vàng, chỉ có giải trí: không đụng".
2. **Tím chuyển thẳng sang đỏ** (`auto='purple'`, màu đỏ) → `pause` lại, ghi `auto='red'`, `forced` mới; khoảng dừng không bị cắt đôi (vẫn một `paused_at`). Đúng ý, chỉ ghi để lõi mới làm y vậy.
3. **Đỏ khi chỉ có giải trí**: kết thúc giải trí nhưng không có tín hiệu chặn nào được gửi (`signals` rỗng) — hợp lý vì giải trí đã gỡ chặn.
4. **`_phase_sync` ghi tệp ví mỗi lần đổi pha** (gọi `wallet.save`) dù `_tick` cũng tự lưu; trong vector, `out.saved` là bản tệp do `_phase_sync` ghi.
5. Trong `_tick`, khối "hết tím/đỏ" chạy cho MỌI màu không phải vàng/đỏ/tím, kể cả xanh biển — tức hết giờ ăn mà vào giờ học thì tự tiếp tục (đúng luật A1 mục 8).

Giới hạn bộ vector:
- `color_now` thay bằng hàm trả `in.color`/`in.why`.
- `focus_day` là module giả (`refresh`/`enforce` rỗng, `tick` trả `'focus_day.tick'`): không kiểm phần ngày tập trung bên trong `_tick` (có vector `focusday` riêng).
- `tick` (lớp ngoài, đọc `sleep_tonight`) không có ví dụ; chỉ `_tick`.


---

<!-- nguồn: marks -->
# marks — khác biệt / ghi chú (P1.1)

- **Q3 (đã chốt 13/11): KHÁC bản cũ.** Bản cũ chỉ bắn thông báo nổi 06:00–23:00 (docstring `alerts.py`, luật nằm trong `alerts.tick`/`notify`, KHÔNG nằm trong các hàm có ví dụ ở đây). Lõi mới gửi mọi mốc đúng giờ, kể cả giờ ngủ. `marks.jsonl` không mã hoá luật 06–23 nên không cần sửa ví dụ; chỉ đừng chép luật đó sang lõi.
- `MARKS` là bảng hằng, chỉ có 3 dòng (3 loại hạn) -> bộ chạy báo `DUOI_30={'MARKS': 3}`. Cố ý: không bịa thêm loại. Loại lạ rơi về `Môn học` được phủ trong `mark_due` (kind = "Loại lạ").
- `mark_at` khi các mốc gần nhau hơn `grace` (10, 5, 2, 1 phút): trả mốc NHỎ nhất chứa `left` (duyệt `sorted(marks)` tăng dần). Có ví dụ "mốc trùng cửa sổ".
- `night_slots` không lọc mốc đã qua so với giờ hiện tại (việc của nơi gọi). So mốc trùng dùng `abs(...) < 1` phút: lệch đúng 1 phút thì vẫn giữ (có ví dụ).
- `mark_due` trả `left` là số thực phút (không làm tròn); lõi TS phải so bằng số thực.


---

<!-- nguồn: nudge -->
# nudge — ghi chú (P1.1)

- Khung nhắc `08:00 <= t < 21:30` là hằng cứng (`nudge.FROM/TO`), không lấy từ `quiet_hours`: ngoài đợt quân sự vẫn dừng 21:30 dù giờ ngủ 22:00. Đúng docstring; ghi để lõi khỏi suy từ giờ ngủ.
- `decide`: `planHours` 0/None -> target 0 -> không nhắc dù còn việc chưa xong.
- `_quiet` so `now - last < 60 phút`; `last` ở tương lai cũng tính là "vừa nhắc".


---

<!-- nguồn: exam -->
# exam — ghi chú (P1.1)

- `upcoming`: hôm nay vừa là D-1 môn A vừa là D-2 môn B -> chỉ lấy kỳ thi GẦN NHẤT (A). D-0 của môn A đồng thời D-1 môn B -> `upcoming` trả B, `exam_today` = true (nơi gọi quyết không tự bật). Có ví dụ 19–22/11.
- `DEPTS` không phân biệt hoa thường (`it3000` được tính); tiền tố phải có chữ số ngay sau (`MIX101` không tính).
- Môn không mã: `exam_focus` bỏ; `exam_watch.review` vẫn giữ (khoá theo tên).
- `review` không dùng `now` trừ khi chuyển cho `exams()` (fami giả bỏ qua).


---

<!-- nguồn: walk -->
# walk — khác biệt / lỗi bản cũ (P1.1)

- **Lỗi rõ (bản cũ):** `target_for` ném `ValueError` khi một ngày thi có kèm giờ (`'2026-10-14T08:00:00+07:00'`): dòng 94 kiểm `_d(x)` rồi lại gọi `dt.date.fromisoformat(x)` với chuỗi gốc, không phải `_d(x)`. Ví dụ ghi `out = {"raises": "ValueError"}` (note "ngày thi dạng có giờ"). Đề xuất lõi mới: cắt 10 ký tự như `_d`. Chưa sửa gì trong bản cũ; cần chủ chốt lõi mới theo bản cũ (ném lỗi) hay sửa.
- `slot`: buổi học thiếu `end` thành đoạn dài 0 nhưng vẫn đẩy điểm bắt đầu tới giờ của nó (ví dụ "buổi thiếu end (dài 0) vẫn đẩy khung"). Quirk, không chắc là lỗi.
- `slot`: ưu tiên "nửa đầu khung" thắng giờ sớm hơn: còn sáng 07:40 (nửa sau) vẫn chọn 17:00 (nửa đầu). Đúng ý "luật A" trong mã, ghi để lõi khỏi "sửa".
- `slot`: `rush` chỉ xét giờ bắt đầu (7 hoặc 18), không xét khung vắt qua 07:00.
- `military`: buổi MIL có `start` None -> ngày rỗng `''` -> `active: true, from: '', to: ''` (rác). Quirk đầu vào hỏng.
- `target_for` với `exam_days` chứa `''`/`None`: bỏ qua ở bước tuần thi; bước tăng dùng `in exam_days` nên không ảnh hưởng.


---

<!-- nguồn: tree -->
# tree — ghi chú (P1.1)

- Chỉ nhánh mặc định (goals = [1]). Các nhánh khác của bản cũ không chuyển sang — đúng phạm vi A2.
- "Đủ 180 phút" là 180 phút RÒNG (xanh trừ xám/2), không phải liên tục: 08:00–11:00 xanh sau 120 phút xám thì chưa thắng. Có ví dụ cả hai.
- Đã thắng thì `continue`: `green` ngừng đếm ở 180 (Camp 360) dù còn xanh.
- `p` là số thực cộng dồn từng phút (vd 0.9999999999999974 vẫn thắng nhờ dung sai 1e-9); lõi TS phải cộng đúng thứ tự từng phút để khớp.
- `L.sleepH || 22`, `L.wakeH || 6`: giá trị 0 không dùng được (rơi về mặc định). Quirk.
- Nhánh mặc định không bao giờ có `lost`; luật héo Q5 (0 phút hoặc p chạm −1, ngày bỏ giờ xám thì không héo) là luật mới ngoài `treeCalc` — lõi tự thêm, không có trong ví dụ.
- Số thực trong tree.jsonl in theo kiểu JS (do Node sinh), có thể khác dạng repr của Python ở số rất nhỏ/lớn.



---

<!-- nguồn: P1.5 (lõi TS nap / focusday / late, 14/11/2026) -->
# P1.5 — lõi mới so với bản cũ

Không có chỗ lõi mới CỐ Ý khác bản cũ: cả ba tệp khớp 100% (nap 340/340, focusday 151/151, late 116/116), kể cả các lỗi đã ghi ở trên.
- nap mục 1 (TypeError khi buổi chen tan sang ngày sau): lõi vẫn ném lỗi (`NapError`, `pyType = 'TypeError'`), chờ chủ (QUESTIONS 33).
- late mục 1 (lọc ngày bằng chuỗi): lõi giữ nguyên (QUESTIONS 37).
- Khác về CÁCH TỔ CHỨC, không đổi kết quả: tiền tố môn thi của gói HUST (MI, PH, IT, EE, ET) là tham số `countsExam` của `focusday.eligible`, không ghi cứng trong lõi; giờ ăn của nhánh dự phòng ngủ trưa lấy từ `time/meals.ts` (một nơi duy nhất).
- Đi tắt: `focusday.ts keepDayTag` chép lại giá trị `day` (ngày tập trung) vào phiên vừa chốt vì `wallet.ts` ghi `true` (QUESTIONS 34).


---

<!-- nguồn: P1.6 (lõi TS colors / tick / plan, 15/11/2026) -->
# P1.6 — lõi mới so với bản cũ

Không có chỗ lõi mới CỐ Ý khác bản cũ: `colors.jsonl` 131/131, `tick.jsonl` 170/170 (`_tick` 62, `_phase_sync` 108), kể cả các chỗ đáng ngờ đã ghi ở mục colors và tick phía trên (giữ nguyên, chờ chủ: QUESTIONS 41).
- Khác về CÁCH TỔ CHỨC, không đổi kết quả: giờ ăn của lớp tím lấy từ `time/meals.ts` (bản cũ chép lần 3 trong `focus_rules.MEALS`); giờ đêm từ `time/quiet.ts`; mọi nguồn (lịch, ngủ trưa, chuẩn bị đi học, ngủ bù, thể dục, đi bộ, Camp) là tham số `ColorInput`, không đọc tệp.
- `_tick` trả `'idle'` thay vì gọi `focus_day.tick` (nơi gọi tự chạy ngày tập trung); thông báo đẩy vào `ctx.notices` thay vì gửi.
- Bản kế hoạch ngày (`plan/`) là phần mới, không có trong bản cũ; `block_level` để `none` (QUESTIONS 38).
- Đi tắt: bốn hàm `wallet.view/by_user/hold_signal/_left_s` viết tạm trong `tick.ts` (QUESTIONS 39).


---

<!-- nguồn: P1.7 (lõi TS marks / nudge / exam / walk / tree, 15/11/2026) -->
# P1.7 — lõi mới so với bản cũ

Không có chỗ lõi mới CỐ Ý khác bản cũ về kết quả: marks 283/283, nudge 115/115, exam 175/175, walk 167/167, tree 54/54, kể cả các chỗ đã ghi ở mục marks / nudge / exam / walk / tree phía trên.
- **Q3 (KHÁC bản cũ, đã chốt):** lõi không có luật "thông báo nổi chỉ 06:00–23:00"; mọi mốc gửi đúng giờ. Bộ ví dụ không mã hoá luật đó nên không đổi.
- walk mục 1 (ValueError khi ngày thi có giờ): lõi vẫn ném lỗi (`WalkError`, `pyType = 'ValueError'`), chờ chủ (QUESTIONS 5).
- Khác về CÁCH TỔ CHỨC, không đổi kết quả: luật riêng trường (tiền tố môn MI/PH/IT/EE/ET, miễn PE/MIL/tên, tiền tố buổi quân sự MIL) là tham số `counts` / `rule` / `prefix`, đặt ở test (QUESTIONS 48); giờ đêm lấy từ `time/quiet.ts`; giờ mặc định của cây lấy từ `DEFAULT_QUIET`; "lần nhắc cuối" của nudge là tham số.
- Phần mới không có trong bản cũ: `tree.ts treeFate` (luật héo Q5; QUESTIONS 46).
- Đi tắt: thời điểm không múi giờ coi là GMT+7 ở mọi hàm (QUESTIONS 44); đồ nghề Python đặt tạm trong `marks/py.ts` (QUESTIONS 43).


---

<!-- nguồn: P1.S nhóm 1 (áp đáp án chủ, 22/11/2026) -->
# P1.S nhóm 1 — lõi mới CỐ Ý khác bản cũ (đáp án chủ, QUESTIONS.md "TRẢ LỜI CỦA CHỦ")

Vá bộ ví dụ bằng hai tệp, mỗi dòng vá có trường `p1s` ghi câu số và lý do:
- `tools/patch_p1s.mjs` + `tools/p1s_patches.mjs`: giá trị mới tính tay, ghi cả giá trị cũ (nap, walk, focusday, late).
- `tools/regen_p1s.ts`: giá trị mới do lõi đã sửa tính lại cho ĐÚNG các dòng liệt kê, đã soát từng thay đổi (wallet, tick). Giới hạn: các dòng này giờ chỉ chống hồi quy, không còn là đối chiếu độc lập với bản cũ.
Dòng vá được ghi lại theo kiểu `json.dumps(sort_keys)`; số thực nguyên như `300.0` thành `300` (cùng giá trị khi đọc).

| Câu | Tệp lõi | Dòng ví dụ | Cũ → mới |
|---|---|---|---|
| 4 = 33 | `src/nap/nap.ts` (bỏ `NapError`) | `nap.jsonl` 111–115 (5 dòng, không phải 4) | ném TypeError → giờ tan '24:00' = 1440: khung dời 12:30–14:30, `wake_min` 14:00 |
| 5 | `src/walk/walk.ts targetFor` | `walk.jsonl` 10 | ném ValueError → 2420. Ngày thi cắt 10 ký tự ở CẢ tuần thi lẫn luật tăng (tuần 12/10 có thi nên không tăng; nếu chỉ sửa chỗ ném lỗi thì ra 2662) |
| 6 | `src/wallet/wallet.ts` (`oldDay`, `finalize`, `endFun(bookAt)`, `dayCut`) | `wallet.jsonl` 184, 330, 332, 334, 419–421, 423, 425–427, 429, 434, 436; `tick.jsonl` 31, 32, 36 | dòng sổ giải trí / thưởng phiên chốt sớm: `at` = 00:00 ngày mới hoặc `now` → `at` = giờ chốt, đúng 00:00 thì lùi 1 giây (23:59:59 ngày cũ). Chốt sớm cùng ngày (184, 330, 332, 334): thưởng ghi lúc `at` thay vì `now` |
| 7 | `src/wallet/wallet.ts mergePhone` (không phải `src/sync/`: sync không có merge_phone) | `wallet.jsonl` 516, 518, 520, 524, 529, 530, 538–543 + test tự bịa "kẹp tổng" | cắt đầu giữ tổng → trừ số phút bị cắt (làm tròn lên); phiên bị bỏ vẫn vào `phone_seen` → không vào (vẫn trả id); tổng không giới hạn → kẹp 5–480 |
| 10 | `src/focusday/focusday.ts` (`MIN_LEFT = 10`) | `focusday.jsonl` 117, 119 + test biên 21:20 / 21:21 | 21:29 còn 1 phút vẫn được → tổng phút khung học gốc còn lại < 10 thì "không còn khung học" |
| 11 = 37 | `src/late/late.ts offlineClasses` | `late.jsonl` 73, 74 | lọc `start[:10]` → ngày GMT+7 của giờ bắt đầu: buổi 23:30 UTC 01/12 thuộc 02/12, tím 06:00–06:30 |
| 29 | `wallet.ts` (bỏ `DAY_RULE_FROM`) | `wallet.jsonl` 433 | phiên 03/11 không chốt → chốt tại 00:00 như mọi ngày |
| 30 | `wallet.ts startFocus(totalMin: number)` | `wallet.jsonl` 88 | nhận chuỗi '30' → báo lỗi "Tổng thời gian từ 5 đến 480 phút." |
| 34 | `wallet.ts` (`day?: boolean \| Day`, `finalize` chép nguyên); bỏ `keepDayTag` ở `focusday.ts` | không dòng nào đổi | `focusday.jsonl` + `wallet.jsonl` vẫn khớp 100% |

Các mục cũ ở trên (nap 1, walk lỗi rõ, wallet 1–5 và 7, focusday 2, late 1) vì vậy đã lỗi thời cho lõi mới; giữ để biết bản cũ làm gì.


---

<!-- nguồn: P1.S nhóm 2 (áp đáp án chủ, 22/11/2026) -->
# P1.S nhóm 2 — lõi mới CỐ Ý khác bản cũ (đáp án chủ, QUESTIONS.md "TRẢ LỜI CỦA CHỦ")

Vá bộ ví dụ bằng `tools/regen_p1s2.ts` (cùng cách `regen_p1s.ts`: lõi đã sửa tính lại ĐÚNG các dòng liệt kê, in từng thay đổi để soát — bản in ở `.tmp/p1s2-check.txt`, `.tmp/p1s2-regen.txt`) và một dòng tính tay trong `tools/p1s_patches.mjs` (walk 112). Mỗi dòng vá có trường `p1s` (câu số, lý do). Với nudge và nap, kết quả bản cũ được GIỮ ở trường `p1s_old`.
Giới hạn: dòng vá bằng regen chỉ còn chống hồi quy, không đối chiếu độc lập — TRỪ nudge (test dựng lại đúng chữ bản cũ từ dữ liệu mới qua một vỏ mẫu, 10/10 dòng) và 13 dòng nap mới (khớp bản cũ thật).
Sinh lại nap.jsonl bằng `gen_vectors.py nap` thì PHẢI chạy tiếp `node vectors/tools/patch_p1s.mjs` rồi `node vectors/tools/regen_p1s2.ts`.

| Câu | Tệp lõi | Dòng ví dụ | Cũ → mới |
|---|---|---|---|
| 8 = 41 | `src/tick/tick.ts` (nhánh vàng) | `tick.jsonl` 5, 6 | vàng lúc đang giải trí: giải trí chạy tiếp → KẾT THÚC, trừ phút đã dùng (5 phút), báo "Đi ngủ thôi"; phiên đang giữ vẫn chốt trước (dòng 5). `ret` 'held_end' / null → 'fun_end'. (Trường `note` của hai dòng là chữ bản cũ, giữ nguyên.) |
| 9 | `src/colors/colors.ts` (`BLUE_KIND`) | `colors.jsonl` 6, 79, 97, 98, 112 | `Activity` trắng/vàng → xanh biển "giờ ngoại khoá: …". Giả định: mục `Activity` trong lịch = ngoại khoá ĐÃ đăng ký. 79 (ngủ bù) và 98 (ngủ trưa): xanh biển thắng vàng như buổi học. 112: buổi học và ngoại khoá chồng giờ, mục đứng trước trong danh sách thắng phần mô tả (màu như nhau). `plan.test.ts` 20:30 → xanh biển |
| 12 | `src/late/late.ts prepSpans` | `late.jsonl` 56, 82 | hai đoạn tím chồng → GỘP một đoạn tới giờ vào buổi sau. Chỉ chạm nhau (đầu = cuối) thì không gộp (đi tắt, ghi tại chỗ) |
| 20 | `src/sync/reconcile.ts writeRevokes`, `REVOKE_WRITE_MAX = 200` | test `sync.test.ts` "câu 20" + `random.test.ts` (1.000 lượt) | dòng thu hồi chỉ suy ra lúc xem → GHI vào sổ (`ledger`, mã `r:<ref>`, nội dung xác định) sau khi gộp. Trần: tối đa 200 dòng mỗi lần ghi (một phiên tối đa 16 khối → hơn 12 phiên bị cắt trọn mỗi lần); phần chưa ghi vẫn được suy ra nên số dư đúng ngay. Hai máy cùng ghi → một dòng (bảng chỉ thêm), gộp hai thứ tự bằng nhau từng byte, số dư không đổi |
| 38 | `src/plan/plan.ts DEFAULT_BLOCK_LEVEL` | `plan.test.ts` | mọi màu `none` → vàng commit, đỏ friction, tím remind, xanh biển/trắng none |
| 39 | `wallet.ts` (thêm `byUser`, `holdSignal`, `leftS`, `settle`), `tick.ts` import | không dòng nào đổi | `holdSignal` nay dùng đúng `holdUntil` (một luật một nơi). wallet 543/543, tick 170/170 |
| 43 | `src/time/py.ts` (xoá `marks/py.ts`); marks, nudge, walk import lại | không dòng nào đổi | chỉ chuyển chỗ |
| 44 | `src/time/py.ts parseIso` (`TzError`) | `walk.jsonl` 112 (tính tay) + `time/py.test.ts` | thời điểm thiếu múi giờ (kể cả chỉ có ngày) coi GMT+7 → ném `TzError`. walk 112 `need_new_slot` app_at '2026-11-30T06:20:30': true → `{raises: 'TzError'}`. Chỉ áp ở `parseIso` (marks, nudge, walk); chỗ khác dùng `Date.parse` (ví, đồng bộ, chống muộn) CHƯA báo lỗi — QUESTIONS 53 |
| 45 | `src/nudge/nudge.ts decide` | `nudge.jsonl` 74, 75, 77, 78, 85, 88, 89, 93, 94, 95 (chữ cũ ở `p1s_old`) | `[{title, text}]` → `{tasks: [{name \| null, est_h \| null}], focus_min, target_min, bed, bed_at, left_min}`; vỏ ghép chữ. Test dựng lại đúng chữ bản cũ ở cả 10 dòng |
| 35 | `src/nap/nap.ts` (giữ giả định), `tools/gen_nap.py` thêm khối cuối | `nap.jsonl` 341–368 (28 dòng MỚI, sinh từ bản cũ 22/11 08:43) | xem dưới |
| 36 | `src/exam/hust.test-util.ts` (mới), `focusday.test.ts` | không dòng nào đổi | bộ lọc môn thi gói HUST của focusday.test (cắt '·', so tiền tố chữ hoa) lệch exam.test (`examCode` cắt ' · ', tiền tố + chữ số, không phân biệt hoa thường) → dùng MỘT bộ lọc. Lõi `exam.ts` không đổi |

**Câu 35 — bản cũ so với giả định của lõi** (13 dòng mới khớp bản cũ; 15 dòng khác → vá theo lõi vì chủ chốt "giữ giả định", kết quả cũ ở `p1s_old`):
- (a) hoà khoảng cách tới 13:00 (10:00 và 16:00): bản cũ cũng lấy khung SỚM hơn (10:00–12:00). Khớp (341–344).
- (b) nhánh lấn: bản cũ KHÔNG cho chồng giờ ăn — khớp (349–352). Nhưng ca hai buổi trùng 16:00–16:10: bản cũ chọn 15:45–17:45 (lõi 16:00–18:00), tức bản cũ không tính "hợp các buổi < 15" như lõi (khung 15:45 bị phủ đúng 15 phút theo hợp); có vẻ bản cũ xét từng buổi, hoặc "≤ 15". Lý do trong `spans` bản cũ chỉ ghi MỘT trong hai buổi trùng giờ (lõi ghi cả hai). Dòng 345–348.
- (c) bản cũ áp khung đã chọn kể cả khi hôm đó KHÔNG có buổi chen (khung = khung đã chọn, `wake_min` 12:15); lõi bỏ qua, giữ 13:00–15:00. Dòng 354–356, 358–360.
- (d) `base`: không có buổi chen thì bản cũ trả `base` NGUYÊN VẸN (không thêm 13–15, không cắt); lõi bỏ phần 13–15 của base rồi thêm khung 13–15. Có buổi chen thì bản cũ lấy base TRỪ buổi xanh biển (còn 12:00–12:30, 15:30–16:00) và ghi buổi vào lý do; lõi bỏ phần 13–15 của base (còn 12:00–13:00, 15:00–16:00). Dòng 361, 363–365, 368. Khớp: 362, 366, 367.

**Câu chỉ xác nhận, không đổi mã:** 13 (giữ `out.signals`); 14 = 19 = 28 (lõi ví nhận `ctx.newId` từ ngoài — đã đúng; id `f:<phiên>:<k>` / `d:<hạn>:<lần>` do lớp kho M2 sinh); 16 (MARKS 3 dòng); 19 (phiên chồng: đi tắt tới M3, giới hạn ghi ở `reconcile.ts cutOverlaps`); 22 (dọn dấu xoá, M3); 23 (messenger_open ngoài lõi); 25 (giờ ăn [bắt đầu, kết thúc)); 27 (GMT+7 cố định); 42 (bản kế hoạch theo phút); 46 (cây héo khi p CUỐI ngày = −1).
**Chưa làm:** 15 và 26 (ví dụ daymode) — cần đọc mã bản cũ để viết mã sinh; theo luật chủ (câu 2) phải trình trước: QUESTIONS 54, 55.

---

<!-- nguồn: P1.S nhóm 3 (áp đáp án chủ câu 53, 55, 56, 57; 22/11/2026) -->
# P1.S nhóm 3 — lõi mới CỐ Ý khác bản cũ / thêm ví dụ (đáp án chủ, QUESTIONS.md "TRẢ LỜI CỦA CHỦ — câu 49–59")

Vá bộ ví dụ bằng `tools/regen_p1s3.ts` (chạy lại được, lần hai vá 0 dòng, sha256 không đổi). Thứ tự khi sinh lại từ đầu: `gen_vectors.py` → `patch_p1s.mjs` → `regen_p1s.ts` → `regen_p1s2.ts` → `regen_p1s3.ts`.

| Câu | Tệp lõi | Dòng ví dụ | Cũ → mới |
|---|---|---|---|
| 53 | `src/time/instant.ts instantOf` (ném `TzError`); `wallet.ts`, `sync/reconcile.ts`, `late.ts`, `colors.ts`, `marks.ts`, `nudge.ts`, `plan.ts`, `tree.ts`, `walk.ts` đọc thời điểm qua nó; `time/py.ts parseIso` gọi nó; `clock.ts weekday` dùng `Date.UTC` | **không dòng nào đổi** (mọi ví dụ đều có múi giờ) | `Date.parse` (chuỗi thiếu múi giờ hiểu theo múi của MÁY, không tất định) → `instantOf`: thiếu múi giờ ném `TzError`, sai dạng ra NaN. Test `time/instant.test.ts`: đọc đúng, `TzError` ở chống muộn và lớp màu, chốt "không còn `Date.parse` / `new Date(chuỗi)` trong mã lõi". Giới hạn: chỉ nhận ISO `YYYY-MM-DD[THH:MM[:SS[.f]]](Z\|±HH:MM)` |
| 56 = 35 (c) | `src/nap/nap.ts napWindow` (xét khung đã chọn TRƯỚC buổi chen) | `nap.jsonl` 354–356, 358–360 | THEO BẢN CŨ: khung người dùng đã chọn (đúng ngày) được tôn trọng cả khi hôm đó không còn buổi chen 13–15h. Sáu dòng nhóm 2 vá theo giả định cũ nay trở về đúng kết quả bản cũ thật (sinh 22/11 08:43, trước đó giữ ở `p1s_old`; tool kiểm lõi ra đúng giá trị đó rồi mới ghi, bỏ `p1s_old`): `window` 13:00–15:00 → 10:45–12:45 "Ngủ trưa bạn chọn…", `spans` theo khung đó, `wake_min` 14:30 → 12:15. Không chạy lại Python bản cũ. (a), (b), (d) giữ như lõi (mục nhóm 2) |
| 57 (→ 9) | `src/colors/colors.ts` (`ColorEvent.registered`, `blueEvent`) | `colors.jsonl` 28 dòng có mục `Activity` (6, 72, 73, 74, 76, 78, 79, 85, 86, 88, 93, 94, 97, 98, 100, 102, 103, 104, 106, 110, 112, 115, 121, 123, 125, 127, 128, 129): đầu vào thêm `registered: true`, **kết quả không đổi** (tool kiểm) | Thay giả định câu 9 ("mọi `Activity` trong lịch = đã đăng ký"): `Activity` chỉ tô xanh biển khi `registered === true`; thiếu cờ / `false` → như không có buổi. Test mới trong `colors.test.ts`; `plan.test.ts` thêm cờ. Lớp kho / gói trường đặt cờ (SPEC-PATCHES mục 17) |
| 55 = 26 | không đổi lõi (`src/time/daymode.ts`) | `daymode.jsonl` MỚI: 112 dòng (`mode_of` 36, `set_mode` 40, `today_view` 36), sinh bằng `tools/gen_daymode.py` từ `daymode.py` bản cũ 22/11 15:31, hai lần sha256 `744338415dc2…7679` giống nhau | xem dưới |

**Câu 55 — cách sinh và giới hạn `daymode.jsonl`:**
- `daymode.py` không có hằng đường dẫn tệp: mọi dữ liệu ở Notion qua module `academic`. Bộ sinh đặt module `academic` GIẢ (Notion trong bộ nhớ) vào `sys.modules` trước khi import, nên `academic.py` thật không được nạp (không đọc tệp, không mạng); `wallet` giả, `_week_async` không làm gì, `_today` = ngày của ví dụ. Chỉ đọc `daymode.py`, không đọc tệp nào khác của bản cũ, không đụng `school/`; chốt an toàn `gen_vectors.py` bật; không sinh `.pyc` trong bản cũ.
- Kết quả phụ thuộc Notion giả của bộ sinh (lọc ngày), không phải Notion thật. Không có nhánh "tự bịa": mọi dòng do bản cũ thật tính.
- `daymode.test.ts` so qua một VỎ MẪU (nhãn 'Bình thường'/'Camp'/'Rest' ↔ normal/camp/rest, câu "đã ghi", ghi kiểu lớp kho, dải 14 ngày) như nudge.test. `today_view` chỉ so phần chế độ ngày (today, dow, mode, hours, days[].{date, dow, mode, hours, past, today}); `items`, `doneHours`, `planHours`, `week`, `days[].done`, `days[].suggested` là Việc hôm nay / đánh giá tuần / ví — không so. `set_mode` không so phần đồng bộ sang Control (A4 n8n bản cũ).
- **Bản cũ KHÁC lõi, KHÔNG sinh ví dụ (QUESTIONS 60):** (1) giờ Camp mặc định đọc "Camp Hours" ở Control (người dùng đổi được), lõi cố định 6 — ví dụ chỉ có Control = 6 hoặc trống; (2) bản cũ nhận giờ Camp lẻ (1.5) và chuỗi số ('7'), lõi chỉ nhận số nguyên; (3) Notion có thể có hai dòng cùng ngày (bản cũ lấy dòng sửa sau cùng) hoặc Camp không giờ / Rest có giờ — lõi coi mỗi ngày một dòng hợp lệ; (4) `today_view.hours` của ngày không phải Camp hiện giờ Camp mặc định (vỏ mẫu làm lại y vậy); (5) bản cũ kiểm chế độ trước, ngày sau — lõi ngược lại (cả hai đều báo lỗi, chỉ khác câu chữ).

Mục "Chưa làm: 15, 26" của nhóm 2: 26 đã làm (trên); 15 ĐÓNG theo câu 54 (cây chỉ có nhánh mặc định, không thêm ví dụ).

- 24/11/2026 (P2.V Ví, lõi mới `core/src/confirm/`, không đổi vector cũ): Q2 — bắt đầu tập trung phải gõ lại một từ ngẫu nhiên (bộ sinh do vỏ truyền vào); Q4 — tự xoá khung đỏ thể dục cần lý do ≥ 60 chữ, mỗi ngày một lần; ngày tập trung xác nhận DD/MM/YY + từ gõ hai lần. Bản cũ không có các nhánh này nên không có dòng vector gốc; test ở `confirm.test.ts`.

- 24/11/2026 (P2.V Học tập, lõi mới `core/src/study/`, không đổi vector cũ): `certLevel` (bậc theo band; chứng chỉ nhiều kỹ năng lấy kỹ năng thấp nhất — như `cfWire` bản cũ), `certExpiry` / `certStatus` (cấp + số tháng theo kiểu `setUTCMonth` của bản cũ; quên ngày cấp dùng ngày hết hạn gõ tay; quá hạn tự sang "Đã hết hạn"), `peChoose` (luật cấp GDTC TỰ ĐẶT, bản cũ ở server chưa đối chiếu — QUESTIONS 68), `summerCheck` (công ty bắt buộc khi thực tập như bản cũ; số tín 1..trần, trần là tham số). Không có dòng vector gốc; test ở `study.test.ts` (7 test).
- 24/11/2026 (P2.V Ngoại khoá / Hành chính, lõi mới `core/src/fitness/`, `core/src/fee/`, không đổi vector cũ): `checkSteps` (0..100000 nguyên, như ô nhập bản cũ), `stepsToday` (lớn nhất các nguồn, như ghi chú bản cũ), `checkProfile` (khoảng hợp lệ TỰ ĐẶT; % mỡ, khối cơ tuỳ chọn), `derived` (BMI, kg mỡ, bước chân 0,415 × chiều cao — công thức ước phổ biến, bản cũ tính ở server chưa đối chiếu), `planWorkout` (LUẬT TỰ ĐẶT thay Gemini của bản cũ — QUESTIONS 71), `fee.checkUnitPrice` (min 50000 / step 1000 như ô nhập bản cũ; trần 10.000.000 TỰ ĐẶT — QUESTIONS 72). Không có dòng vector gốc; test ở `fitness.test.ts` (5 test), `fee.test.ts` (1 test).
