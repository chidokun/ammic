# Ammic

Trình soạn nhạc bằng code chạy hoàn toàn trong browser: viết vài dòng, nhấn Play là nghe chuông, piano và trống. Khi nhạc đang chạy, sửa code rồi Update thì bản mới vào đúng đầu ô nhịp kế tiếp, nhạc không bị đứt. Token nào đang kêu thì sáng lên ngay trong editor. Có chế độ Perform 9:16 để quay video dọc.

Ammic (tên cũ trong spec: LoopScript) cài đặt P0 theo [docs/Ammic_SPEC.md](docs/Ammic_SPEC.md). Stack: React 19, TypeScript strict, Vite, CodeMirror 6, Web Audio API, IndexedDB. Không cần backend, tài khoản, CDN, soundfont hay API key. Mọi âm thanh đều tổng hợp tại chỗ.

![Studio](docs/screenshots/studio-desktop.png)

## Chạy

```bash
npm install
```

```bash
npm run dev
```

Mở http://localhost:5173. Lần đầu app nạp `examples/first.loop` (project "First loop") ở trạng thái dừng. Nhấn **Play** (hoặc Ctrl/⌘ + Enter) để nghe. Muốn xem bản đủ 9 lớp thì vào menu **Bài ▾ → Mở demo studio**.

| Script | Việc |
|---|---|
| `npm run dev` | Dev server Vite |
| `npm run typecheck` | `tsc -b` strict cho app, test và config |
| `npm test` | Unit test (Vitest): parser, music engine, scheduler, transport, map offset, IndexedDB, WAV |
| `npm run test:e2e` | E2E Playwright trên Chromium; tự build rồi chạy `vite preview` |
| `npm run build` | Typecheck và build production vào `dist/` |

## Phím tắt

| Phím | Tác dụng |
|---|---|
| Ctrl/⌘ + Enter | Play, hoặc Update toàn bài khi đang phát (áp dụng ở đầu ô kế tiếp) |
| Ctrl/⌘ + S | Lưu code thành file `.loop`. Lần đầu hỏi chỗ lưu, các lần sau ghi đè đúng file đó |
| Ctrl/⌘ + Shift + S | Lưu thành file khác |
| Ctrl/⌘ + O | Mở file `.loop` thành project mới (không ghi đè bài đang mở) |
| Esc | Thoát Perform. Ngoài Perform thì Stop. Nếu popup gợi ý đang mở, Esc đầu tiên chỉ đóng popup |
| Ctrl/⌘ + . | Panic: ngắt master ngay, hủy mọi voice, timer và pending |
| Ctrl/⌘ + Shift + P | Bật/tắt Perform |
| Ctrl/⌘ + / | Bật/tắt comment cả dòng |
| Space | Luôn chèn dấu cách trong editor |

Click vào một token chỉ đặt caret, không phát gì. Hover lên `@n` để xem độ dài thật của nốt (ví dụ `c2@3 = 3/4 ô · 1.667 s`).

## Ngôn ngữ

```text
bells = note("c5 ~ e5 g5 ~ e5 d5 ~")
piano = chord("<C^7 [Am7 Dm7] Fadd9 G7>").voicing().spiral(place="behind")
drums = s("bd hh sd [hh bd] bd hh sd hh")
bass  = note("<c2 [a1 d2] f2 g1>")
strum = chord("<C [Am Dm] F G>").voicing().struct("x [~ x] ~ x")
```

- Mỗi dòng `ten = nguồn("pattern").method(...)` tạo một track tự phát. Nguồn có `note`, `chord` và `s`. Method gồm `voicing()`, `struct("x ~")` (chỉ cho chord), `spiral(place="behind")`, `gain(0…2)`, `pan(-1…1)` và `sound("bell"|"keys"|"bass"|"pad"|"vocal"|"lead"|"guitar"|"kit")`. Mỗi method dùng tối đa một lần, thứ tự chain không quan trọng.
- Mini-notation: phần tử cách nhau bằng khoảng trắng, `~` là nghỉ, `[a b]` chia nhỏ một slot, `<a b>` chọn phần tử thứ `c mod n` ở ô `c`, `x@3` cho trọng số 3, `x*4` đánh 4 lần trong slot. Không ghép `*` với `@` trên cùng atom, không dùng `@` trực tiếp trong `< >`.
- Chuỗi dùng `"…"` (một dòng) hoặc `"""…"""` (nhiều dòng). Không có escape. `#` ngoài chuỗi là comment, còn trong chuỗi thì `c#4` là nốt.
- Nốt: `c4`, `F#3`, `bb2`… MIDI = 12 × (octave+1) + pitch class, A4 = 440 Hz. Trống: `bd sd hh oh cp`.
- Hợp âm: gốc viết hoa `A…G` kèm `#`/`b` tùy chọn. Hậu tố hỗ trợ: rỗng, `m aug dim 7 ^7 maj7 m7 sus sus4 sus2 add9 m9 9 13`. Voicing v1 đặt root trong MIDI 48…59. Hợp âm lạ như `A#o` bị báo lỗi chứ không tự sửa thành hợp âm trưởng.
- Giới hạn: 64 KiB, 32 track, lồng tối đa 8 nhóm, `@1…64`, `*1…32`, 512 onset/track/ô, 2048 onset toàn bài/ô. Source không bao giờ bị thực thi (không có eval, `new Function`, import hay URL).
- Mã lỗi: E01 thiếu dấu đóng, E02 token sai loại, E03 trùng track, E04 method không hợp lệ, E05 vượt giới hạn, E06 không tải được mẫu, E07 AudioContext bị treo (suspended). Thông báo kèm dòng/cột và gợi ý sửa. Click vào lỗi ở footer để đưa caret tới đó.

Grammar đầy đủ nằm ở §5 của spec.

## Kiến trúc

```
src/language  lexer, parser, mini-notation, diagnostics, worker (TS thuần, không DOM)
src/music     phân số BigInt, expandCycle, struct, preset mặc định theo tên
src/audio     clock (TempoMap), planner, scheduler cửa sổ 120 ms, graph Web Audio, voices, WAV, transport, offline
src/editor    CodeMirror: cú pháp, lint 150 ms, map span theo revision, mark đang phát, spiral, gợi ý, hover @
src/project   IndexedDB (projects, samples, settings, files), migration, lưu/mở file .loop
src/ui        React: header, mixer, footer, Perform, AppController
tests/unit    Vitest (đọc tests/fixtures.json)
tests/e2e     Playwright
```

- Scheduler dùng timer 25 ms để chuẩn bị cửa sổ `[scheduledUntil, now+0.12)`. Nốt được phát bằng `start(atSec)` theo đồng hồ audio tuyệt đối, timer JS không bao giờ tự phát nốt. Mỗi event id chỉ lên lịch một lần. Nếu main thread bị treo, onset đã lỡ thì bỏ qua (đếm vào `lateEvents`) chứ không bắn dồn.
- Update chọn biên `B` sao cho `T(B) > max(now+30 ms, scheduledUntil)`. Bản cũ chỉ phát onset trước `B`, bản mới phát từ `B`, chỉ số ô `c` không reset. Bus của bản cũ fade về 0 trong 8 ms trước biên. Đổi BPM cũng neo tại `(B, T_cũ(B))`.
- Highlight ước lượng thời điểm đang nghe bằng `getOutputTimestamp()`, có trừ độ trễ 6 ms của compressor master. Span được map qua `ChangeSet` tính từ snapshot lúc nhấn Update. Token bị sửa thì mark ẩn đi cho tới khi áp dụng bản mới. Mark là effect nên không vào lịch sử undo.
- Đường tín hiệu: voice → envelope → gain/pan track → bus revision → master compressor → master −6 dB. Track mặc định −12 dB, hợp âm giảm gain theo 1/√n, tối đa 96 voice (voice đang release bị cướp trước, fade 5 ms).

## Lưu script thành file

Bên cạnh autosave vào IndexedDB của browser, có thể lưu code ra file `.loop` (UTF-8, chỉ chứa code, không kèm sample và mixer):

- Nút **Lưu file** trên header, hoặc Ctrl/⌘ + S. Lần đầu hỏi chỗ lưu (gợi ý `<tên project>.loop`), các lần sau ghi đè đúng file đó, không hỏi lại. Header hiện tên file, có chấm vàng ● khi code đã sửa mà chưa lưu vào file.
- **Bài ▾ → Mở file .loop…** (Ctrl/⌘ + O) mở file thành project mới và gắn luôn với file đó, nên Ctrl/⌘ + S sẽ ghi về đúng file vừa mở.
- Liên kết project ↔ file được nhớ trong IndexedDB, sau reload vẫn còn. Browser có thể hỏi lại quyền ghi ở lần lưu đầu tiên sau khi mở lại trang.
- Ghi đè tại chỗ cần File System Access API (Chrome, Edge và các browser Chromium). Safari và Firefox không có API này: Ctrl/⌘ + S sẽ tải xuống một file `.loop` mới, còn Mở file dùng hộp chọn file thông thường.
- **Tải bản sao .loop** luôn tải xuống một bản riêng, không đổi file đang gắn.

## Mẫu vocal chop

Trên track `note`, nút **Import** nhận WAV PCM 16 bit mono hoặc stereo, tối đa 10 MB và 20 s. App decode và cho nghe thử trước khi thay mẫu cũ. File lỗi thì báo E06 và giữ nguyên mẫu cũ. Root mặc định là C4, `playbackRate = 2^((midi−root)/12)`. Mẫu được lưu dạng Blob trong IndexedDB của chính browser, không gửi lên đâu cả. Nếu thay mẫu khi nhạc đang phát, mẫu mới vào ở biên ô kế tiếp. File `.loop` chỉ chứa code, không kèm sample và mixer.

## Kiểm thử

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run test:e2e
```

Bảng ánh xạ tiêu chí nghiệm thu §9 sang test:

| ID | Test |
|---|---|
| T01–T05 | `tests/unit/timing.test.ts`, `tests/unit/fixtures.test.ts` (8 fixture giữ nguyên expected) |
| T06 | `tests/unit/scheduler.test.ts` (fake clock: chuyển ở 4 s, chọn f2, BPM 60 cho ô kế tiếp bắt đầu ở 8 s) |
| T07 | `tests/unit/transport.test.ts` + e2e "T07/T15" |
| T08 | `tests/unit/editor.test.ts` + e2e "T08" |
| T09 | `tests/unit/transport.test.ts` + e2e "T09" |
| T10 | `tests/unit/storage.test.ts`, `tests/unit/timing.test.ts` + e2e "T10" |
| T11 | `tests/unit/scheduler.test.ts` (10 phút fake clock) + e2e "T11" (20 vòng Play/Stop/Panic) + e2e "giới hạn 96 voice" |
| T12 | e2e "T12" và "Perform portrait ở khung chuẩn 576×1024" |
| T13 | e2e "T13" (OfflineAudioContext) + unit "1000 ô không trôi" |
| T14 | e2e "T14" (100 onset, p95) |
| T15 | `tests/unit/language.test.ts` + e2e "T07/T15" |
| Lưu file | `tests/unit/files.test.ts` + `tests/e2e/files.spec.ts` (hộp thoại giả lập và nhánh tải xuống) |

### Tương thích đã kiểm tra

- Chromium 153 headless (Playwright 1.63), Linux x86_64, AudioContext 44,1 kHz, `baseLatency` 0,01 s, `outputLatency` 0,032 s do browser báo. Đây là môi trường e2e duy nhất đã chạy.
- Hộp thoại lưu/mở file thật của hệ điều hành chưa được bấm thử: e2e headless dùng File System Access API giả lập, còn nhánh tải xuống thì chạy thật.
- **Chưa chạy**: Safari macOS, Firefox, Chrome có giao diện với loa thật, thiết bị di động. Không ghi đạt cho các browser này.

## Giới hạn đã biết

- Chuông, piano, pad, guitar… đều là âm tổng hợp đơn giản. Thông số theo §6.2 chỉ là preset khởi điểm, vẫn cần người nghe thử và tinh chỉnh.
- `DynamicsCompressorNode` của Chromium có lookahead cố định khoảng 6 ms (đo được 289 sample @ 48 kHz trong render offline). Highlight đã bù khoảng trễ này. Nhịp giữa các track không bị ảnh hưởng, nhưng file render đầy đủ sẽ trễ đều 6 ms so với planner.
- Khi tab chạy nền, browser bóp timer nên có thể lỡ onset (được đếm vào `lateEvents`). Nếu AudioContext bị khóa, footer hiện E07 cùng nút **Tiếp tục**, bấm vào thì nhạc chạy lại từ đầu ô đang dở.
- P1/P2 (scene, library, effect send, xuất WAV, `.fast/.slow`, MIDI…) vẫn nằm trong backlog, xem [TASKS.md](TASKS.md).
