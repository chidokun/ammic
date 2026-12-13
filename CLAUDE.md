# Nhiệm vụ cho Claude Code

Hãy triển khai Ammic P0 trong repo hiện tại theo docs/Ammic_SPEC.md. Đọc toàn bộ spec trước khi code. Ảnh tham chiếu (reference/*.png trong gói gốc) là tư liệu giao diện có hình người thật, không commit và không đặt vào sản phẩm. Nếu repo đã có code thì khảo sát và giữ thay đổi hiện có. Nếu trống, khởi tạo Vite React TS mà không xóa tài liệu.

Thực hiện lần lượt §8, ghi tiến độ trong TASKS.md và tiếp tục đến khi P0 hoàn thành. Không dừng ở mockup. Tạo npm scripts dev, typecheck, test, test:e2e, build. Giữ engine độc lập, không dùng eval hoặc chèn nguyên REPL ngoài. Dùng examples/first.loop cho lần mở đầu và examples/studio.loop cho demo đủ lớp. Đọc fixtures.json trong unit test và bổ sung đầy đủ test §9. Giữ nguyên expected nếu không có bằng chứng về lỗi trong spec.

Ưu tiên âm thanh đúng nhịp, cập nhật không mất pha, token sáng đúng và preset hoạt động trước hiệu ứng trang trí. Giữ P1 và P2 trong backlog. Mọi tài nguyên phát kèm phải có quyền sử dụng. Không gửi source hoặc mẫu nhạc ra ngoài. Chạy test và build, sửa lỗi trong phạm vi P0. Báo cáo tiếng Việt gồm cách chạy, file chính, bằng chứng kiểm thử, giới hạn và phần chưa thể xác minh. Không tự nhận đã nghe thử nếu mới đo buffer.
