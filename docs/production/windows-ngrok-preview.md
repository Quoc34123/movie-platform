# Bản dùng thử công khai trên Windows với ngrok và MinIO

Trạng thái 2026-12-19: cấu hình và image đã sẵn sàng, **ứng dụng chưa mở ra Internet**. Địa chỉ ngrok của tài khoản là `https://disloyal-victory-sphere.ngrok-free.dev`.

## Đường đi của yêu cầu

Ngrok nhận HTTPS và chuyển tới web Nginx tại `127.0.0.1:8083`. Project Compose `movie-platform-tunnel` có API, worker, PostgreSQL, Redis và MinIO riêng. Trang quản trị MinIO, PostgreSQL và Redis không mở cổng ra Internet. Browser upload dùng URL có chữ ký S3, đi qua đúng origin ngrok tới MinIO; Nginx chỉ nhận PUT vào đường dẫn `originals/<movie UUID>/<asset UUID>.mp4`. API và worker dùng mạng Docker để truy cập MinIO trực tiếp. Dữ liệu của bản development không tự chuyển sang project này.

## Thông tin cần điền

Mở tệp `.env.tunnel.local` tại thư mục gốc trên máy này. Tệp đã có URL ngrok, khóa nội bộ, cấu hình MinIO và đường dẫn backup, và được Git bỏ qua. **Không gửi mật khẩu qua chat.** Chỉ điền cấu hình SMTP từ nhà cung cấp email của bạn:

- `MOVIE_SMTP_HOST`
- `MOVIE_SMTP_SERVER_PORT`
- `MOVIE_SMTP_USERNAME`
- `MOVIE_SMTP_PASSWORD`
- `MOVIE_EMAIL_FROM`

Giữ `MOVIE_SMTP_AUTH=true` và `MOVIE_SMTP_STARTTLS=true` nếu nhà cung cấp hỗ trợ STARTTLS ở cổng đã chọn. Bản này không cần Cloudflare R2 hoặc thẻ thanh toán. Stripe có thể để trống nếu chưa chạy checkout.

## Khởi chạy sau khi preflight đạt

```powershell
python scripts/production/preflight.py --tunnel --env-file .env.tunnel.local
docker compose --env-file .env.tunnel.local -p movie-platform-tunnel -f docker-compose.yml -f compose.tunnel.yml up -d --build --wait
ngrok http 8083
```

Giữ cửa sổ ngrok đang chạy. Trong cửa sổ PowerShell khác:

```powershell
python scripts/production/preflight.py --tunnel --env-file .env.tunnel.local --live
docker compose --env-file .env.tunnel.local -p movie-platform-tunnel -f docker-compose.yml -f compose.tunnel.yml ps
```

Preflight live kiểm tra 40 phản hồi JSON HTTP 200 qua HTTPS cho các route sức khỏe, CSRF, thể loại và phim. Trước khi chia sẻ link, kiểm tra thêm đăng ký, email, upload, playback và khôi phục backup thực tế. Báo cáo API trước đó có lỗi 503; không coi bản dùng thử ổn định cho người dùng thật cho tới khi kiểm tra live đạt.

## Sao lưu

Tệp `.env.tunnel.local` đặt `MOVIE_TUNNEL_BACKUP_DIR` ngoài repository. Lệnh sau tạo bản dump PostgreSQL trong thư mục này và giữ 7 ngày:

```powershell
python scripts/production/backup_postgres.py --tunnel --env-file .env.tunnel.local
python scripts/production/restore_drill.py C:\path\to\backup.dump --tunnel --env-file .env.tunnel.local
```

Đây là **backup cục bộ của cơ sở dữ liệu**, chưa bao gồm các tệp phim trong volume MinIO. Hãy chép cả thư mục backup và dữ liệu MinIO sang ổ khác định kỳ; mất máy/ổ hệ thống có thể làm mất toàn bộ dữ liệu. Không sử dụng cấu hình này cho dữ liệu khách hàng quan trọng nếu chưa có sao lưu ngoài máy và kiểm tra khôi phục.

## Giới hạn

[Ngrok miễn phí](https://ngrok.com/docs/pricing-limits/free-plan-limits) có giới hạn lưu lượng và số yêu cầu, và có thể hiện trang cảnh báo trước khi vào ứng dụng. Xem phim sẽ nhanh hết quota. Đây là bản dùng thử cho ít người, không phải production thương mại. Máy Windows, Docker Desktop và ngrok cần chạy liên tục.
