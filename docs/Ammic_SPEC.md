# Ammic • Đặc tả triển khai trình soạn nhạc bằng code

Phiên bản 1.0 • Tiếng Việt • Tên tạm • Đối tượng sử dụng tài liệu là Claude Code, developer và QA.

## 1. Kết quả cần đạt

Mở ứng dụng, nhấn Play, nghe ngay chuông, piano và trống. Ngay khi bài đang phát, thêm một dòng bass, nhấn Update và nghe bass nhập cuộc ở đầu ô nhịp kế tiếp. Nhìn vào code biết chính xác ký hiệu nào tạo âm thanh. Đổi hợp âm, gõ sai, sửa lại mà nhạc đang phát không đứt. Có thể ẩn mọi thanh công cụ để quay một đoạn trình diễn dọc như video.

**Quyết định thiết kế** — App web ưu tiên desktop, chạy local trong browser, React + TypeScript + Vite, CodeMirror 6, Web Audio API, Tonal và IndexedDB. Dùng một ngôn ngữ khai báo nhỏ (DSL) có hình thức gần clip. Không cần backend, tài khoản, Python runtime hoặc DAW. Những lựa chọn này là đề xuất triển khai. Clip không cho biết công nghệ gốc. Nhịp 4/4 và BPM mặc định 108 là giá trị demo.

**Phạm vi giao hàng** — P0 hoàn thành toàn bộ trải nghiệm code → nghe → sửa → biểu diễn với chín lớp âm thanh, kể cả nạp một vocal chop. P1 thêm sắp xếp bài, thư viện, hiệu ứng và xuất WAV. P2 mở rộng thiết bị và ghi hình. Chỉ triển khai P0 trước. Đọc §9 để nghiệm thu.

## 2. Bằng chứng từ video

Nguồn do người dùng cung cấp, snaptik.vn_7718002311397707029.mp4, 119,93 giây, khung đứng 576 × 1024. Các mốc dưới đây chỉ vị trí kiểm tra, không phải timecode bắt buộc của sản phẩm. Gói ZIP có bốn khung hình gốc trong reference/ để đối chiếu.

| Mốc | Quan sát hoặc lời tác giả | Hệ quả thiết kế |
|---|---|---|
| 00:00, 00:12 | Thoáng thấy nhiều dòng code rồi chuyển sang người nói giới thiệu bài nhạc | Video có dựng, không suy ra quá trình chạy code từ từng nhát cắt |
| 00:20–00:31 | Gõ bells, tiếng chuông lặp, có nốt xen dấu nghỉ | Cho phép chạy chỉ một khai báo, đừng buộc tạo project nhiều bước |
| 00:36–00:48 | piano dùng chord, voicing, spiral, vòng đồng tâm bên phải | Đọc hợp âm, tự sinh nhiều cao độ, visual bám track |
| 00:51–01:00 | drums dùng s, nhóm [hh bd], thêm bass có @ và dấu thăng | Phân biệt trống, cao độ, trường độ có trọng số |
| 01:09–01:24 | Người nói nhắc synth, guitar, vocal chop có sẵn. Có thêm synth, chop, lead, bells_hook | Hỗ trợ sample của người dùng và nhạc cụ theo tên track |
| 01:36–01:55 | Có strum, struct, các dấu x và tên hợp âm sáng cùng lúc. Đoạn cuối nghe giọng hát | Lưu nhiều vùng highlight trên một event. Không đủ bằng chứng rằng app thu hoặc trộn giọng hát trực tiếp |

Tại 01:49 đọc được dạng `bells_hook = note("c4*4")`, `.voicing().spiral(place="behind")` và `.struct(...)`. Các biến được gán, chuỗi có ba dấu nháy kép và đối số đặt tên gợi cách viết Python. Mini-notation, voicing và spiral rất gần Strudel. Không thấy logo, tên app, đoạn khởi tạo nhạc cụ, cách tác giả bấm Run hay thiết lập tempo. Có thể là lớp bọc, trình riêng hoặc bố cục dựng cho video. **Không khẳng định đây là Strudel chuẩn hoặc Python đang chạy**. Các quy tắc cụ thể bên dưới là hợp đồng của Ammic.

## 3. Khảo sát và quyết định tái sử dụng

Đối chiếu tài liệu chính thức và repo dự án, chưa benchmark hay chạy thử từng sản phẩm. Mỗi dòng có liên kết đến nguồn để Claude có thể tra tiếp.

| Công cụ | Điểm phù hợp | Tính năng lấy cảm hứng và giới hạn |
|---|---|---|
| [Strudel](https://strudel.cc/) • [mini-notation](https://strudel.cc/learn/mini-notation/) • [visual](https://strudel.cc/learn/visual-feedback/) • [reference](https://strudel.cc/reference/) | Gần nhất. Viết pattern trong browser, luân phiên chu kỳ, voicing, hiển thị spiral và piano roll | P0 dùng ký pháp rút gọn và phản hồi trên code. Thử Strudel trước để đánh giá UX. Ví dụ gán biến của clip không nên dán nguyên vào REPL JS |
| [TidalCycles](https://tidalcycles.org/docs/getting-started/tutorial/) | Live coding bằng Haskell, nhiều luồng pattern, thường dùng SuperDirt | P0 dùng đồng hồ chu kỳ chung. P1 thêm biến đổi tốc độ. Không yêu cầu cài hệ sinh thái audio ngoài browser |
| [Sonic Pi](https://sonic-pi.net/examples.html) | Các live_loop, sample, hiệu ứng và ví dụ chạy được | P0 template theo từng lớp, P1 effect send. Cú pháp loop kiểu Ruby khác clip |
| [FoxDot](https://github.com/Qirky/FoxDot) | Python điều khiển các player với SuperCollider | Tham khảo track có tên, thay từng lớp độc lập. Cần runtime khác nếu tích hợp trực tiếp |
| [Gibber](https://gibber.cc/) | Sequencing âm thanh và hình ảnh bằng JavaScript | Đồng bộ visual với event, P1 cho chọn kiểu visual. Không cần dựng cả môi trường đồ họa |
| [Tone.js](https://github.com/Tonejs/Tone.js/) • [Transport](https://github.com/Tonejs/Tone.js/wiki/Transport) | Synth, sampler, effect, callback nhận thời điểm âm thanh | Phương án rút ngắn phần nhạc cụ. Vẫn phải làm parser, source map và vòng đời revision. P0 dùng Web Audio trực tiếp để chỉ có một scheduler |
| [Tonal](https://github.com/tonaljs/tonal) | Hàm lý thuyết nhạc, note, interval, chord | Dùng trong P0 cho chuyển cao độ và kiểm tra hợp âm. Cần tự chọn thế bấm, trường độ và cách phát |
| [CodeMirror 6](https://codemirror.net/docs/ref/) | Mark decoration, state, change mapping | Editor P0. Giữ con trỏ, undo, mark nhiều vùng. Không có music engine |

**Hai hướng xây dựng.** Nếu mục tiêu là demo nhanh và chấp nhận cú pháp JS, thử [các package Strudel](https://strudel.cc/technical-manual/packages/) và đọc [hướng dẫn tích hợp AGPL-3.0](https://live.strudel.cc/technical-manual/project-start/) trước khi quyết định phân phối. Nếu cần bám cú pháp và giao diện clip, chọn DSL độc lập như tài liệu này. Chi phí chính là tự kiểm thử nhịp và voicing, đổi lại quản lý được offset, giới hạn tài nguyên và thay code an toàn. Không dùng cả hai engine trong P0. Dùng tài liệu làm tham chiếu hành vi, không sao chép mã hay sample từ nền tảng khác.

## 4. Luồng sử dụng và giao diện

### 4.1 Lần đầu và mỗi lần chỉnh sửa

1. Lần đầu nạp ví dụ ba track ở §5, project “First loop”. Hiện Play, BPM, chú thích phím. Không tự phát. Lần sau mở bản nháp gần nhất ở trạng thái dừng.
2. Play từ thao tác người dùng mở AudioContext, compile toàn văn bản, chuẩn bị nhạc cụ. Khi sẵn sàng bắt đầu ô 1, phách 1. Hủy được khi đang tải. Thiếu sample bắt buộc thì chỉ rõ track và cho chọn lại hoặc dùng preset.
3. Gõ code chỉ lint sau 150 ms. Khi khác bản chạy, hiện “Đã sửa”. Cmd/Ctrl + Enter chạy hoặc cập nhật toàn bài. Khi đang phát, hiện “Áp dụng ở ô N”. Tiếp tục nghe bản trước đến đúng ranh giới. Không chạy khi chỉ click vào một token.
4. Nếu sai, gạch chân, chỉ dòng/cột, nguyên nhân và ví dụ sửa. Click lỗi đưa caret tới vùng lỗi. Giữ nhạc cũ và cho phép khôi phục bản đang phát. Update mới hủy lần chờ trước, cả khi lần mới bị lỗi. Sửa nháp sau khi đã xếp lịch không tự hủy lần đã bấm.
5. Stop dừng tất cả, bỏ pending, reset vị trí, giữ code và mixer. Esc thoát trình diễn trước. Khi ngoài trình diễn, Esc gọi Stop. Cmd/Ctrl + . luôn gọi Panic, ngắt master ngay, hủy voice, timer và pending, lần Play sau dựng lại bus. Space trong editor luôn chèn dấu cách.

### 4.2 Studio

- Ở 1440 × 900, header cao 52 px gồm tên project, Play/Update, Stop, BPM có thể nhập 40–240, vị trí ô.phách, trạng thái và Perform. Footer 26 px hiện trạng thái lưu, lỗi, tải audio. Nội dung chia editor linh hoạt và mixer 288 px. Dưới 960 px mixer thành drawer, dưới 600 px header hai hàng. Không có thanh cuộn ngang trang.
- Editor padding 24 px, monospace 16/24 px, tab 2, wrap mềm. Số dòng tùy chọn. Gợi ý note, chord, s, method và drum token theo vị trí. Hover ký hiệu @ hiện phân số độ dài thật của nốt. Cmd/Ctrl + / bật tắt comment toàn dòng. Không thay nội dung editor mỗi frame.
- Mixer đúng thứ tự khai báo. Mỗi hàng có màu, tên, preset, Mute, Solo, volume −60…+6 dB, pan −1…1, meter. Solo nhiều hàng được, Mute thắng Solo. Gain về 0 trong 8 ms khi mute, vẫn chạy đúng pha khi bật lại. Nhấn preset mở danh sách có nút nghe thử 0,5 s ở mức nhỏ, tách khỏi transport. Nút Import trên track note mở file picker.
- Dùng màu kèm nhãn, focus ring và tooltip phím tắt. Không đọc từng nốt qua screen reader. Hỗ trợ reduced motion bằng cách tắt quét vòng, giữ màu nền tĩnh khi nốt bật.

### 4.3 Perform — khớp cảnh quay

- Cmd/Ctrl + Shift + P bật/tắt. Ẩn header, gutter, mixer, footer, giữ nguyên editor có thể gõ, âm thanh và vị trí cuộn. Nút thoát nổi khi di chuột. Chọn Full hoặc Portrait 9:16 căn giữa, viền ngoài đen. P0 không truy cập webcam. Hình người tròn, logo và lời hát trong clip là nội dung tham khảo, không nhúng vào UI.
- Ở khung chuẩn 576 × 1024, vùng than chì #1E1E1E từ khoảng y=133 đến 890. Khối chữ bắt đầu x=57, y=149, rộng khoảng 458 px, font mono 16 px, line-height 24 px. Màu biến #9CDCFE, hàm #DCDCAA, chuỗi #CE9178, toán tử #D4D4D4. Scale theo khung, cho zoom và cuộn thủ công. Khi chiều rộng thực dưới 400 px ưu tiên font đọc được từ 13 px và wrap sớm. Chừa khoảng dưới cho người quay tự chèn camera.
- Mark đang phát dùng nền theo track 55–75% opacity, chữ sáng, radius 3 px. Piano đỏ gạch, drums và bass hổ phách, strum xanh lá. Chỉ tô token liên quan, không tô cả hàng. Giữ từ onset tới hết slot, không kéo theo đuôi reverb. Dấu nghỉ không sáng.
- Spiral là Canvas trong layer riêng, pointer-events none, đường kính 72 px tại kích thước chuẩn, gần mép phải dòng đầu piano. Vẽ 3 vòng mảnh màu xám, cung sáng màu track quét theo pha ô nhịp, tăng sáng lúc onset rồi giảm trong 180 ms. Neo theo tọa độ document, cập nhật khi wrap, scroll, zoom. Với behind đặt dưới chữ, opacity tối đa 0,45. Thu nhỏ nếu che chữ. Visual không quyết định khi phát âm.

## 5. Ngôn ngữ Ammic v1

Ví dụ khởi động, cũng là file examples/first.loop trong ZIP.

```text
bells = note("c5 ~ e5 g5 ~ e5 d5 ~")
piano = chord("<C^7 [Am7 Dm7] Fadd9 G7>").voicing().spiral(place="behind")
drums = s("bd hh sd [hh bd] bd hh sd hh")
```

Thêm `bass = note("<c2 [a1 d2] f2 g1>")` và Update. Nếu đang ở ô 2, bass vào F2 tại ô 3. Dùng bản phối sau để kiểm tra đủ lớp mà không cần file nhạc ngoài.

```text
bells = note("""e5 ~ g5 ~
a5 g5 ~ d5""")
piano = chord("""<C^7 [Am7 Dm7] Fadd9 G7
Em7 [A7 Dm7] Gsus G7>""").voicing().spiral(place="behind")
drums = s("bd hh sd [hh bd] bd [hh hh] sd hh")
bass = note("<[c2@3 g2] [a1 d2] f2 [g1@3 d2] e2 [a1 d2] g1 g1>")
synth = chord("<C Am F G Em Dm Gsus G>").voicing().gain(0.25)
chop = note("<~ [~@2 e4 g4] ~ [a4 g4 e4 ~]>")
lead = note("<~ ~ [a4@2 g4 e4] [d4 ~ g4 ~]>")
bells_hook = note("<~ ~ ~ c5*4>")
strum = chord("<C [Am Dm] F G Em [A7 Dm] Gsus G>").voicing().struct(
  "x [~ x] ~ x x ~ [x x] ~")
```

### 5.1 Grammar ràng buộc

```ebnf
program    = { blank | comment | assignment } ;
assignment = id "=" source "(" string ")" { "." method "(" [ args ] ")" } EOL ;
source     = "note" | "chord" | "s" ;
method     = "voicing" | "struct" | "spiral" | "gain" | "pan" | "sound" ;
args       = string | number | "place" "=" string ;
id         = /[A-Za-z_][A-Za-z_0-9]*/ ;
number     = /-?[0-9]+(\.[0-9]+)?/ ;
pattern    = item { whitespace item } ;
item       = atom [ "@" uint | "*" uint ] ;
atom       = token | "~" | "[" pattern "]" | "<" pattern ">" ;
uint       = /[1-9][0-9]*/ ;
```

- EOL gồm EOF. Cho phép whitespace quanh toán tử và xuống dòng trong ngoặc hàm. Chuỗi nháy kép một dòng hoặc ba nháy kép đa dòng, không escape, không interpolation. Khoảng trắng đầu/cuối pattern được bỏ khi parse nhưng giữ nguyên offset. Comment bắt đầu bằng # ngoài string tới hết dòng. Bên trong string, c#4 là nốt. Dùng LF nội bộ, UTF-16 offset từ 0, khoảng [from,to), dòng và cột hiển thị từ 1. Tên phân biệt hoa thường và duy nhất. Mỗi assignment tạo một track tự phát. Tài liệu rỗng hợp lệ và im lặng.
- note nhận A–G không phân biệt hoa thường, tùy chọn # hoặc b và octave nguyên −1…9. MIDI = 12 × (octave+1) + pitchClass + accidental, C=0, D=2, E=4, F=5, G=7, A=9, B=11. Từ chối ngoài 0…127. A4=440 Hz. s chỉ nhận bd, sd, hh, oh, cp tương ứng kick, snare, closed hat, open hat, clap.
- chord nhận gốc A…G viết hoa kèm # hoặc b tùy chọn. Bảng bắt buộc dưới đây là chuẩn khi alias thư viện khác nhau. Không tự sửa hợp âm lạ thành trưởng. Dùng voicing mặc định cả khi bỏ .voicing(). Một track chord phát nhiều nốt đồng thời.

| Hậu tố | Semitone kể từ gốc |
|---|---|
| rỗng / m / aug / dim | 0 4 7 / 0 3 7 / 0 4 8 / 0 3 6 |
| 7 / ^7 / maj7 / m7 | 0 4 7 10 / 0 4 7 11 / 0 4 7 11 / 0 3 7 10 |
| sus hoặc sus4 / sus2 / add9 | 0 5 7 / 0 2 7 / 0 4 7 14 |
| m9 / 9 / 13 | 0 3 7 10 14 / 0 4 7 10 14 / 0 4 7 10 14 21 |

**Voicing v1.** Lấy root MIDI trong 48…59 rồi cộng interval, giữ thứ tự tăng. Khi tên track là strum, mỗi nốt sau trễ thêm min(12 ms, 0,25 × slotSeconds / số nốt), cùng thời điểm kết thúc. P1 mới thêm voice leading tối thiểu hóa khoảng cách với hợp âm trước. Ví dụ C^7 → [48,52,55,59], Baug → [59,63,67], A#o không thuộc tập hỗ trợ. Trong clip `A#@3` nghĩa là A thăng trưởng có trọng số 3.

### 5.2 Thời gian và phép biến đổi

- Chu kỳ c đánh số từ 0 nội bộ, UI hiện ô c+1. Một chu kỳ = 4 phách đen = 240/BPM giây. Tại 120 BPM một chu kỳ là 2 s. Không có dấu phân cách bar ngầm ở newline.
- Root và nhóm vuông là sequence. Với slot [t,t+d), tổng trọng số W, item trọng số w nhận độ dài d×w/W, bắt đầu sau tổng phần các item trước. Mặc định w=1. Nhóm vuông chiếm một slot ngoài, chia lại bên trong. `~` chiếm thời gian nhưng không tạo voice. `a4@3 b4` tương ứng 3/4 và 1/4 ô. `c4*4` chia slot thành bốn lần đánh đều, cùng source span. Không ghép * và @ trên cùng atom.
- Nhóm góc chọn đúng một con trực tiếp tại chỉ số c mod số con, lấp đầy slot. Cùng chỉ số c cho mọi cấp kể cả khi nhóm lồng hoặc lặp. `<C [Dm G7]>` chơi C suốt ô 1, Dm và G7 mỗi hợp âm nửa ô 2 rồi lặp. P0 cấm @ trực tiếp trên phần tử con tức thời của nhóm góc để tránh nhập nhằng, dùng nhóm vuông bên trong. Cho phép * trên con trực tiếp. Cấm nhóm rỗng.
- .struct("...") chỉ cho chord, nhận pattern x và ~. Biên dịch độc lập harmony và mask trên cùng ô. Mỗi x tra hợp âm chứa onset của x theo khoảng nửa mở, phát lại hợp âm đó tới min(cuối x, cuối hợp âm). Không có onset mới nếu hợp âm đổi giữa slot x. Không tạo event khi harmony đang nghỉ. Tô đồng thời span của tên hợp âm và x. Các event thường tô token gốc, không gồm @n hoặc *n.
- .sound("preset") ghi đè preset của note/chord, .gain(0…2) nhân linear với mixer, .pan(−1…1) cộng với pan mixer rồi clamp. .spiral(place="behind") hoặc .spiral() dùng cùng giá trị mặc định. .voicing() chỉ chord. Mỗi method tối đa một lần, không tùy thuộc thứ tự chain. Chuẩn hóa trước khi render theo thứ tự pattern → struct → voicing → instrument → gain/pan → visual. Sai kiểu hoặc trùng trả lỗi.
- Tối đa 64 KiB UTF-8, 32 track, sâu 8 nhóm, @1…64, *1…32, 512 onset/track/ô, 2048 onset toàn bài/ô. Giới hạn trước khi bung lặp bằng ước lượng đệ quy (sum sequence, max alternate, nhân repeat, tính cả mask). Không cho chạy code máy chủ, eval, new Function, import hoặc URL trong source.

### 5.3 Diagnostics

| Mã | Tình huống | Thông báo mẫu |
|---|---|---|
| E01 | Thiếu dấu đóng | Thiếu ] cho nhóm mở ở dòng 3, cột 14 |
| E02 | Token sai loại | h4 không phải nốt. Thử g4 hoặc a4 |
| E03 | Trùng track | bass đã được khai báo ở dòng 2 |
| E04 | Method không hợp lệ | struct cần chord và một chuỗi nhịp x, ~ |
| E05 | Vượt giới hạn | Pattern vượt 512 lần đánh mỗi ô. Giảm số lần lặp |
| E06 | Không tải được âm | Không đọc được mẫu của chop. Chọn WAV khác hoặc dùng preset |
| E07 | AudioContext suspended | Nhấn Tiếp tục để mở lại âm thanh |

## 6. Kiến trúc và đồng bộ

```mermaid
flowchart TD
  E[CodeMirror] --> W[Worker phân tích]
  W --> D[Chẩn đoán]
  W --> P[Program bất biến]
  P --> S[Scheduler]
  S --> A[Web Audio]
  S --> V[Hàng đợi highlight]
  A --> C[Đồng hồ đầu ra]
  C --> V
  V --> E
  V --> R[Canvas]
  E --> I[IndexedDB]
```

Tách src/language (lexer, parser, diagnostics, worker), src/music (phân chia thời gian, pitch, voicing, struct), src/audio (clock, planner, voice, graph, samples), src/editor (decoration, lint), src/project (repository, migration), src/ui và tests. Hai module language và music thuần TypeScript, không DOM hay AudioContext. Worker trả AST clone được. Chỉ main thread giữ node âm thanh. React render state thao tác, không setState từng sample hoặc tick.

```ts
type Span = { from: number; to: number }
type Diagnostic = { code: string; message: string; span: Span }
type MusicEvent = {
  id: string; revision: number; track: string; cycle: number
  start: number; length: number // fraction of cycle, 0 <= start < 1
  midi?: number[]; drum?: 'bd'|'sd'|'hh'|'oh'|'cp'
  spans: Span[]; preset: string; gain: number; pan: number
}
type RenderEvent = MusicEvent & { atSec: number; endSec: number }
type Mixer = { mute: boolean; solo: boolean; db: number; pan: number;
               preset?: string; sampleId?: string; rootMidi?: number }
type ProjectV1 = {
  schema: 1; id: string; title: string; bpm: number; draft: string
  lastGood: string; mixer: Record<string,Mixer>; updatedAt: number
}
```

APIs nội bộ gồm compile(source, revision) → {program, diagnostics}, expandCycle(program, c) → MusicEvent[], plan(events, clock) → RenderEvent[], schedule(event, bus), stop(), dispose(). Kết quả compile lỗi có program=null. Mỗi event chứa đúng một trong midi hoặc drum, id = revision/cycle/track/ordinal. Sắp theo start, thứ tự khai báo rồi ordinal. Dùng phân số chính xác trong lúc chia nhịp, chuyển sang giây khi plan. Không làm tròn từng bước thành millisecond.

### 6.1 Transport và thay bản khi đang phát

1. Trạng thái stopped → preparing → playing → stopped. pending và diagnostics là state độc lập. Tăng requestId mỗi Play, Update, Stop, Panic. Bỏ kết quả async đã cũ. Tách requestId của lint khỏi lệnh thực thi.
2. Chọn t0 = audioContext.currentTime + 0,08 khi assets sẵn sàng. Với đoạn tempo có anchor (c0,t0,bpm), T(c)=t0+(c−c0)×240/bpm. atSec=T(c)+start×240/bpm. endSec tương tự với start+length. Timer 25 ms chỉ chuẩn bị cửa sổ 120 ms tới, gọi start(atSec) và AudioParam theo thời gian audio tuyệt đối. Không dùng timer JS để phát từng nốt ngay tại callback.
3. Cache ô hiện tại và ô tới. Lịch theo khoảng [scheduledUntil, now+0,120), mỗi id lên lịch tối đa một lần. Nếu main thread bị treo, bỏ onset đã qua và đếm lateEvents, không bắn dồn. Giải phóng cache và node onended. Khi background bị khóa âm, hiện Resume, khởi động lại từ đầu ô đang dở với anchor mới.
4. Khi compile và nạp mẫu xong, chọn biên ô đầu tiên B sao cho T(B) > max(now+0,030, scheduledUntil). Nếu đã lên lịch sát biên thì lùi sang ô sau và hiển thị đúng số ô. Chia cửa sổ tại B. Bản cũ chỉ nhận onset trước B, bản mới từ B, không reset c. Thay BPM cũng dùng B, neo tempo mới tại (B,T_cũ(B)). Tách bus cho từng revision. Fade bus cũ về 0 trong 8 ms trước biên, ngắt voice cũ ở biên. Không phát hai kick trùng tại B.
5. Nếu pending đã được schedule một phần mà Update khác tới trước B, hủy các source tương lai của pending, hủy automation fade cũ, khôi phục bus cũ, xóa visual có revision bị hủy, đặt lại scheduledUntil=B và lập lại phần còn thiếu từ B. Nếu B đã qua, coi bản đó đã chạy. Stop/Panic luôn dọn mọi revision, kể cả đang chờ tải.
6. Highlight dùng requestAnimationFrame và [getOutputTimestamp](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/getOutputTimestamp) để ước lượng thời gian đang nghe bằng contextTime + (performance.now()−performanceTime)/1000 khi timestamp hợp lệ. Fallback currentTime trừ độ trễ đầu ra ước lượng, hiệu chỉnh hình trong ±200 ms. Chọn event có atSec ≤ thời gian nghe < endSec, bỏ track không nghe được. Coalesce span trùng.
7. Dùng [CodeMirror Decoration.mark](https://codemirror.net/docs/ref/) theo revision, map span qua ChangeDesc từ snapshot khi nhấn Update. Nếu nội dung token bị sửa, ẩn mark đó tới khi áp dụng phiên bản mới, không tô nhầm token kế bên. Ví dụ chèn dòng trước bass đang phát thì mark bass phải dịch xuống. Không đẩy thay đổi decoration vào undo history.

### 6.2 Âm thanh P0

Đường tín hiệu một voice → envelope → gain/pan track → bus revision → master compressor → master gain −6 dB → destination. Mặc định track −12 dB. Giảm gain hợp âm theo 1/√số nốt. Giới hạn 96 voice, ưu tiên giải phóng voice đang release rồi voice lâu nhất bằng fade 5 ms. Gate nốt 85% slot, release tối đa 250 ms. Mọi thời gian dưới đây là preset khởi điểm để nghe và tinh chỉnh.

| Tên track / preset | Cách tạo âm khi cài mới |
|---|---|
| bells, bells_hook / bell | Sine cơ bản và partial 2,01×, 3,98×, gain 1/0,35/0,15, attack 3 ms, decay 450 ms |
| piano / keys | Triangle + sine 2× và 3×, transient 5 ms, decay 650 ms, sustain 0,18. Dùng âm tổng hợp gần piano |
| bass / bass | Triangle trộn saw nhỏ, lowpass 420 Hz, attack 8 ms, release 60 ms |
| synth / pad | Hai saw lệch ±6 cent, lowpass 1,8 kHz, attack 60 ms, release 220 ms |
| chop / vocal | Khi chưa có file, dùng saw qua hai bandpass 750 và 1200 Hz, decay 140 ms. Ghi nhãn Vocal synth |
| lead / lead | Square trộn triangle, lowpass 2,4 kHz, attack 8 ms |
| strum / guitar | Pluck tổng hợp triangle với transient noise ngắn, decay 260 ms và rải nốt theo §5 |
| s / kit | bd sine giảm 140→48 Hz trong 80 ms, sd noise + sine 180 Hz, hh/oh noise highpass 7 kHz dài 55/300 ms, cp ba burst noise cách 12 ms |

Track lạ dùng keys cho note/chord và kit cho s. Thứ tự chọn âm là .sound rõ ràng → sample người dùng → preset mixer → mặc định theo tên. Khi bị code ghi đè, hiển thị lý do trong mixer. Noise dùng seed cố định để có thể so sánh bản xuất. Bỏ partial vượt Nyquist. Demo phải phát được không cần CDN, soundfont hoặc API key.

**Vocal chop.** Chọn file WAV PCM 16 bit mono/stereo, tối đa 10 MB, dài tối đa 20 s. Decode và nghe thử trước khi thay mẫu cũ. Chọn root note mặc định C4, playbackRate=2^((midi−rootMidi)/12). Mỗi onset tạo BufferSource mới, phát từ đầu, kết thúc khi hết mẫu hoặc hết gate, có fade tránh click. Cách này thay cả độ dài khi đổi cao độ. Lưu Blob và metadata theo sampleId. Nếu thay file khi đang phát thì chuyển ở biên giống Update. Không tải bản thu của người dùng lên server. P0 chưa có time stretch hoặc clone giọng.

### 6.3 Dữ liệu

IndexedDB gồm projects keyed by id, samples keyed by id chứa projectId, blob, mime, rootMidi, settings lưu lastProjectId, theme và visualOffsetMs. Autosave debounce 500 ms, flush khi đổi project. lastGood chỉ thay khi bản thực sự được áp dụng. Khi quota đầy, báo “Chưa lưu” và vẫn cho tải source .loop UTF-8. Import .loop mở thành project mới, không ghi đè bài hiện tại. Export .loop chỉ chứa code, hiển thị rõ không kèm sample và mixer. Rename track tạo mixer mới, dữ liệu cũ chỉ dọn khi người dùng xóa project có xác nhận. Tên track là dữ liệu, dùng Map hoặc dictionary không prototype. Không render source thành HTML.

## 7. Mở rộng sau P0

| Ưu tiên | Chức năng và hành vi nghiệm thu | Tham khảo |
|---|---|---|
| P1.1 | Scene lưu tên, snapshot code và mixer, số ô 1…128. Timeline phát Intro 4 → Verse 8 → Hook 8, mỗi scene reset c nội bộ về 0, tổng 20 ô. Chuyển thủ công ở đầu ô, cho lặp đoạn. Solo khi nghe thử không ghi vào scene nếu chưa Save | Live loop, player độc lập |
| P1.2 | Library cho nghe trước, cắt start/end theo waveform, khai báo root, gán sample vào track. Đóng gói project.json, assets theo hash, thông tin nguồn và quyền sử dụng vào ZIP. Mở trên profile browser mới ra đúng âm | Sonic Pi, sampler |
| P1.3 | Reverb và delay send theo track, lowpass, thanh wet/dry, bypass. Delay mặc định 1/4 phách đen, feedback tối đa 0,85. Piano roll 4 ô tới và oscilloscope. Click nốt đưa về span trong editor | Strudel, Gibber, Tone.js |
| P1.4 | Xuất WAV stereo PCM16 48 kHz, chọn 1…64 ô hoặc sequence tối đa 64 ô, tail 0…4 s. Dùng [OfflineAudioContext](https://developer.mozilla.org/en-US/docs/Web/API/OfflineAudioContext/startRendering) với cùng planner, graph và seed. Chụp snapshot trước khi xuất, không làm đổi nhạc live. Báo lỗi thiếu asset. 8 ô ở 120 BPM, tail=0 phải dài 16 s, 768000 frame mỗi kênh | Web Audio |
| P1.5 | .fast(n) và .slow(n) với n nguyên 1…8, biến đổi trục thời gian toàn pattern, test qua biên ô. Preset voicing gần nhất và keyboard hiển thị nốt thật | TidalCycles, Tonal |
| P2 | MIDI out khi trình duyệt hỗ trợ, xuất MIDI file, stem từng track, webcam tùy chọn có xin phép, quay màn hình dọc, desktop wrapper nếu cần | Nhu cầu biểu diễn và hậu kỳ |

P0 không gồm AI soạn nhạc, tài khoản, cộng tác cloud, nhận dạng bài hát, plugin VST, microphone, ghi màn hình hay tái tạo bản thu của tác giả. Chỉ mở rộng sau khi kiểm thử P0 đạt.

## 8. Kế hoạch cho Claude Code

1. **Parser và music engine.** Khởi tạo Vite React TypeScript strict, lockfile, Vitest. Viết test cho §5 trước khi UI. Dùng lexer có offset, parser đệ quy giới hạn sâu, AST bất biến. Nạp fixture mục 9. Hoàn thành khi expandCycle ra đúng onset, duration, pitch và span.
2. **Lát cắt phát được.** Dựng Play/Stop, clock kiểm thử bằng fake time, Web Audio thật, chạy ví dụ first.loop. Kiểm tra âm thanh có tín hiệu bằng render offline. Không dùng audio thu sẵn thay engine.
3. **Editor và live update.** CodeMirror, compile worker, revision, lint, map offset, Update ở biên. Thêm spiral, Perform và kiểm thử ảnh ở desktop và portrait. So bố cục với reference/109.png, bỏ qua camera của người nói.
4. **Phối khí và lưu trữ.** Hoàn tất kit, preset, mixer, WAV import, IndexedDB, tải/lưu .loop và demo studio.loop. Đảm bảo reload không tự gây tiếng.
5. **Kiểm chứng.** Chạy typecheck, unit, e2e, build. README gồm cách khởi động, shortcut, grammar, giới hạn, cách chạy test, tương thích đã kiểm tra. Báo riêng test đã chạy, test chưa chạy và việc cần nghe thử.

## 9. Nghiệm thu P0

Các mốc dưới đây là tiêu chí mục tiêu, chưa phải số đo app thực tế. ZIP có fixtures.json. Mỗi hàng expected là [token, start, length] theo tỷ lệ ô. Với struct, token là tên hợp âm, phải kiểm thêm span x.

| ID | Thao tác | Kết quả bắt buộc |
|---|---|---|
| T01 | 120 BPM, s("bd hh sd [hh bd]") | Onset giây 0, 0,5, 1, 1,5, 1,75. Hai hit cuối mỗi hit 0,25 s |
| T02 | note("c4@2 ~ d4") | C4 MIDI 60 từ 0 đến 1 s, nghỉ 0,5 s, D4 MIDI 62 ở 1,5 s. Slot tính trước gate |
| T03 | chord("<C^7 [Baug B7] Em9 [Dm G]>").voicing() | Ô 1 có bốn nốt, ô 2 hai hợp âm nối tiếp, ô 3 năm nốt, ô 5 quay về C^7 |
| T04 | chord("[C G]").voicing().struct("x ~ x x") | C ở 0, G ở 1/2 và 3/4 ô. Mỗi lần sáng tên hợp âm và đúng x |
| T05 | note("c#4*4") và comment ở cuối | Bốn lần MIDI 61 cùng vùng c#4. Dấu # trong chuỗi không mở comment |
| T06 | Update từ ô 2 lúc 3,20 s, 120 BPM, t0=0, thêm bass luân phiên bốn ô | Chuyển ở 4 s, chọn phần tử thứ ba. Không có nốt bass sớm. Đổi BPM sang 60 tại cùng biên thì ô kế nữa bắt đầu ở 8 s |
| T07 | Gửi hai update liên tiếp, worker lần đầu về sau. Sau đó gửi dấu [ thiếu ] | Chỉ revision mới hợp lệ được dùng. Lỗi không tắt bản đang nghe. Stop khi đang load không làm nhạc tự chạy lại |
| T08 | Chèn dòng trống, sửa token đang sáng, undo rồi Update | Offset dòng sau dịch đúng. Không có mark sai chữ hoặc mất caret. Undo bỏ thay đổi văn bản, không undo animation |
| T09 | Mở studio.loop, solo drums và bass, mute bass rồi bỏ solo | Ban đầu chỉ trống nghe được sau mute, bỏ solo nghe mọi track trừ bass. Bật bass trở lại đúng pha |
| T10 | Import WAV root C4, phát C5, reload rồi Play | playbackRate=2, còn đúng sample và source. File lỗi không thay mẫu cũ |
| T11 | Panic và Play/Stop 20 lần, sau đó chạy demo 10 phút ở foreground | Không nhân đôi âm, không tăng vô hạn cache/voice. Sau Stop 300 ms không còn source live. Ghi log lateEvents và max active voices |
| T12 | 1440×900, 576×1024 và 390×844 | Không tràn ngang, Perform ẩn chrome, code vẫn sửa được, spiral không chặn click, Esc thoát |
| T13 | Render offline 8 ô ở 120 BPM với kick test không fade-in | Buffer có tín hiệu hữu hạn, không NaN, onset kick lệch tối đa 1 sample so với planner. Kiểm riêng scheduler bằng fake clock với 1000 ô không trôi tích lũy |
| T14 | Đo visual với clock giả và kiểm tra thật trên desktop Chromium foreground 60 Hz | Đo 100 onset, p95 lệch giữa mark và mốc audio đầu ra ước tính ≤50 ms. Báo browser, thiết bị, cỡ buffer, không suy ra độ trễ vật lý từ log JS |
| T15 | Nhập nhóm sâu 9, *0, tên trùng, mã JS tùy ý | Từ chối có vị trí, không thực thi, không treo editor, bản cũ vẫn chạy |

**Bài demo bàn giao** — Bắt đầu chỉ bells, thêm piano và spiral, thêm drums và bass, mở bản 9 track, thay chop bằng WAV, sửa sai một nốt rồi sửa đúng, chuyển Perform và dừng. Không cần kết nối mạng sau khi app và assets đã được tải. Kiểm thử chính trên Chromium desktop, smoke test Safari macOS khi có môi trường. Không ghi đạt trình duyệt chưa chạy.
