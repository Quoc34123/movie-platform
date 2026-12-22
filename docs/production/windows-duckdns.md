# Triển khai trên máy Windows với DuckDNS

Trạng thái kiểm tra ngày 2026-12-19: **chưa triển khai công khai**. Tên miền `movie-platform.duckdns.org` đã có bản ghi A `27.74.144.242` và AAAA trỏ tới IPv6 của máy Windows. Ứng dụng hiện chạy trong Docker tại `127.0.0.1:8082`. IP LAN hiện tại của máy là `192.168.1.23`; cần dùng IP này khi cấu hình chuyển tiếp cổng, và cần đặt DHCP reservation để nó không đổi.

## Điều kiện đang thiếu

1. Chủ mạng cần xác nhận WAN IPv4 của router có đúng `27.74.144.242` hay không. Nếu không khớp, cần xử lý CGNAT với nhà mạng hoặc dùng một máy chủ có IP công khai. Chỉ cập nhật DuckDNS không tạo đường kết nối vào máy.
2. Chủ router cần chuyển tiếp TCP 80 và 443 vào `192.168.1.23`. Người dùng đã thử mở tên miền từ điện thoại bằng 4G/5G và nhận lỗi chờ kết nối. Một phép thử TCP từ 5 nút bên ngoài tới IPv4 cổng 80 ngày 2026-12-19 cũng đều hết thời gian chờ; đây chưa phải bằng chứng về cổng 443 hay đường IPv6. Truy vấn UPnP trên máy Windows cho thấy router không cung cấp danh sách chuyển tiếp cổng tự động, nên không thể cấu hình cổng từ máy này bằng cơ chế đó.
3. IIS (`W3SVC`) đang chiếm cổng 80 của máy. Phải chuyển ứng dụng IIS đang dùng cổng này sang cổng khác hoặc đưa Movie Platform lên máy riêng. Không dừng IIS trước khi xác định ứng dụng khác phụ thuộc vào nó.
4. Cần chứng chỉ TLS hợp lệ cho tên miền và đường vào 80/443 hoạt động để cấp/gia hạn chứng chỉ. Không dùng chứng chỉ tự ký cho người dùng thật.
5. Điền thông tin R2/media, SMTP và backup vào `.env.production.local` trên chính máy; không gửi khóa bí mật qua chat hoặc commit tệp này. Tệp đã được tạo với tên miền và các khóa nội bộ ngẫu nhiên, nhưng các trường nhà cung cấp còn trống. `python scripts/production/preflight.py --env-file .env.production.local` sẽ liệt kê các trường còn thiếu.
6. Stack production dùng project Compose riêng (`movie-platform-production`) để không ghi đè volume development. Tuy nhiên các cổng loopback của PostgreSQL, Redis và công cụ giám sát vẫn trùng với stack development hiện tại; cần dừng stack development có kiểm soát sau khi backup, hoặc sửa ánh xạ cổng trước khi chạy hai stack song song. Dữ liệu development không tự xuất hiện trong database production.
7. Báo cáo độ tin cậy API gần nhất vẫn có phản hồi 503. Phải chạy lại kiểm tra trực tiếp và qua tên miền, xử lý lỗi trước khi coi là sẵn sàng cho người dùng thật.

## Khi các điều kiện trên đã xong

Chạy trong thư mục gốc của dự án bằng PowerShell:

```powershell
python scripts/production/preflight.py --env-file .env.production.local
docker compose --env-file .env.production.local -p movie-platform-production -f docker-compose.yml -f compose.production.yml up -d --build --wait
python scripts/production/preflight.py --env-file .env.production.local --live
docker compose --env-file .env.production.local -p movie-platform-production -f docker-compose.yml -f compose.production.yml ps
```

Chỉ công bố `https://movie-platform.duckdns.org` sau khi kiểm tra HTTPS, đăng ký/đăng nhập, media, email, backup/restore và các API quan trọng qua kết nối bên ngoài đều đạt. Xem [hướng dẫn production](handover.md) để biết các điều kiện nghiệm thu còn lại.
