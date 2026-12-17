# Bảng chấm công theo đợt làm việc

- Mỗi tài khoản chỉ có một đợt đang mở trong `attendance_periods`.
- Ngày bắt đầu được tính công; ngày nghỉ là ngày đầu tiên không còn làm tại nhà máy.
- Xác nhận nghỉ khóa bảng ngay lập tức, kể cả chọn ngày nghỉ trong tương lai. Phải nhập đủ công trước khi xác nhận.
- Không cho đóng bảng nếu còn ngày công từ ngày nghỉ trở đi; người dùng cần kiểm tra và điều chỉnh trước.
- Đợt mới không được trùng thời gian với đợt cũ. Có thể quay lại cùng nhà máy bằng một đợt mới.
- Lương, phụ cấp và ngày chốt công được chụp lại khi mở đợt, không phụ thuộc thay đổi hồ sơ về sau.
- Công chưa có `period` vẫn được giữ trong mục dữ liệu cũ, chỉ xem. Không tự suy đoán nhà máy để gán dữ liệu cũ.

## PocketBase

Áp dụng `1790457200_company_leave_reports.js` và `1790457300_attendance_periods.js` trước khi dùng frontend mới. Collection `attendance_periods` có quan hệ `user`, `factory`, tên nhà máy và mức lương được lưu riêng; `attendance` có thêm `period` và `company`.

Unique index và SQLite triggers ngăn hai đợt mở đồng thời, khoảng làm việc chồng nhau, ngày công trùng, ghi vào bảng đã đóng hoặc chuyển ngày công sang đợt khác. API rules chỉ cho chủ tài khoản mở/đóng đợt của mình; Admin xem và xuất báo cáo. Các ràng buộc SQL cũng áp dụng cho thao tác quản trị trực tiếp.

Migration không xóa dữ liệu khi rollback. Không rollback frontend về luồng ghi công không có `period` khi các ràng buộc này còn hoạt động.

Local đã áp dụng ngày 17/12/2026 tại `D:\My App\pocket-chamcong\pb_data`. Bản sao trước cập nhật: `D:\My App\pocket-chamcong\backups\attendance-periods-20261217-085629\data.db`. Chưa áp dụng lên máy chủ khác.

## Kiểm tra

`python scripts/test-attendance-periods.py <đường-dẫn-pocketbase.exe>` tạo database tạm và kiểm tra qua API thật: một đợt đang mở, quyền sở hữu, ngày công, đóng bảng, lịch sử chỉ xem và chuyển đợt. Không ghi vào dữ liệu đang sử dụng.

Build và 7 kiểm thử lương đã đạt. Bộ kiểm thử local attendance còn một lỗi về giờ mặc định của hồ sơ cũ; kiểm tra TypeScript toàn repo còn lỗi ngoài các file của luồng này. Chưa kiểm tra tương tác bằng trình duyệt.
