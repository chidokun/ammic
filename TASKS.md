# TASKS — Ammic P0

Tiến độ theo §8 của [docs/Ammic_SPEC.md](docs/Ammic_SPEC.md).

## §8.1 Parser và music engine — xong

- [x] Vite + React + TypeScript strict, lockfile, Vitest
- [x] Lexer có offset UTF-16, chuỗi `"…"` và `"""…"""`, comment `#`
- [x] Parser đệ quy giới hạn độ sâu (8 nhóm), AST bất biến (`Object.freeze`), không eval
- [x] Mini-notation: sequence, `[ ]`, `< >`, `~`, `@n`, `*n`, cấm `@` trực tiếp trong `< >`, cấm nhóm rỗng
- [x] Pitch (MIDI, A4=440), bảng hợp âm bắt buộc, voicing v1 (root 48…59), drum token
- [x] `expandCycle` dùng phân số BigInt, struct (harmony + mask, span kép), id = revision/cycle/track/ordinal
- [x] Diagnostics E01–E05 kèm dòng/cột và gợi ý. Ước lượng onset đệ quy (E05)
- [x] Nạp `tests/fixtures.json` (8/8 pass, giữ nguyên expected)

## §8.2 Lát cắt phát được — xong

- [x] TempoMap `T(c)=t0+(c−c0)×240/bpm`, không trôi tích lũy (1000 ô)
- [x] Scheduler cửa sổ 120 ms, timer 25 ms, mỗi id một lần, `lateEvents`
- [x] Graph Web Audio: voice → env → track gain/pan → bus revision → compressor → master −6 dB
- [x] Preset tổng hợp bell/keys/bass/pad/vocal/lead/guitar/kit, noise seed cố định, bỏ partial vượt Nyquist
- [x] Giới hạn 96 voice, cướp voice đang release trước, fade 5 ms
- [x] Render offline (OfflineAudioContext) dùng cùng planner/graph: tín hiệu hữu hạn, kick lệch ≤ 1 sample (nhánh không compressor)

## §8.3 Editor và live update — xong

- [x] CodeMirror 6, tô màu theo clip (#9CDCFE/#DCDCAA/#CE9178/#D4D4D4), wrap mềm, tab 2
- [x] Worker biên dịch, lint sau 150 ms với requestId tách khỏi lệnh chạy
- [x] Update ở biên ô B, "Áp dụng ở ô N", "Đã sửa", hủy pending khi có Update mới (kể cả khi bản mới lỗi)
- [x] Đổi BPM neo tại (B, T_cũ(B))
- [x] Mark đang phát theo revision, map qua ChangeSet, ẩn khi token bị sửa, không vào undo history
- [x] Spiral canvas, pointer-events none, behind opacity ≤ 0,45, flash 180 ms, reduced motion
- [x] Perform Full / Portrait 9:16 (khớp khung 576×1024: than chì 133→890, chữ x=57 y=149, 16/24 px)
- [x] Gợi ý theo ngữ cảnh, hover `@n`, Ctrl/⌘ + / comment, số dòng tùy chọn
- [x] Ảnh chụp desktop và portrait (docs/screenshots)

## §8.4 Phối khí và lưu trữ — xong

- [x] Mixer: màu, tên, preset (có nghe thử 0,5 s), Mute/Solo (Mute thắng Solo), −60…+6 dB, pan, meter
- [x] Lý do khi `.sound()` trong code ghi đè preset
- [x] Import WAV (PCM16, ≤10 MB, ≤20 s), nghe thử trước khi thay, root note, đổi mẫu ở biên ô khi đang phát
- [x] IndexedDB: projects, samples, settings. Autosave 500 ms, flush khi đổi project, xử lý quota
- [x] Import/Export `.loop`, demo studio.loop, xóa project có xác nhận
- [x] Lưu script thành file: Ctrl/⌘+S ghi đè file đã gắn (File System Access API), Lưu thành…, Mở file (Ctrl/⌘+O), nhớ liên kết sau reload, fallback tải xuống
- [x] Reload không tự phát

## §8.5 Kiểm chứng — xong (trong phạm vi môi trường có sẵn)

- [x] `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run build` đều chạy và pass
- [x] README: cách chạy, phím tắt, grammar, giới hạn, test, tương thích
- [ ] Nghe thử bằng tai trên loa/tai nghe thật — **chưa làm** (môi trường CI không có thiết bị âm thanh)
- [ ] Smoke test Safari macOS — **chưa làm** (không có môi trường)
- [ ] Demo 10 phút trên browser thật ở foreground (T11) — đã thay bằng 10 phút fake clock và 8 s trên Chromium headless

## Backlog P1

- [ ] P1.1 Scene (snapshot code + mixer, 1…128 ô), timeline Intro 4 → Verse 8 → Hook 8
- [ ] P1.2 Library mẫu: waveform, cắt start/end, root, đóng gói ZIP kèm nguồn và giấy phép
- [ ] P1.3 Reverb/delay send, lowpass, piano roll 4 ô, oscilloscope, click nốt → span
- [ ] P1.4 Xuất WAV PCM16 48 kHz (1…64 ô, tail 0…4 s) bằng renderOffline có sẵn
- [ ] P1.5 `.fast(n)`, `.slow(n)`, voice leading tối thiểu khoảng cách

## Backlog P2

- [ ] MIDI out, xuất MIDI file, stem từng track
- [ ] Webcam tùy chọn (có xin phép), quay màn hình dọc, desktop wrapper
