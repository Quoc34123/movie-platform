# Điều tra độ tin cậy API — 18/12/2026

## Kết luận hiện tại

**Đã sửa nguyên nhân khuếch đại 503 thành 502 tại Nginx. Chưa khắc phục hết 503 do chính API phát sinh khi quá tải hoặc Redis chậm.** Vì vậy chưa thể tuyên bố toàn bộ sự cố đã được giải quyết. Không thay đổi hợp đồng HTTP, kiểm tra xác thực, CSRF, giới hạn tốc độ hay ranh giới module.

Frontend production cục bộ chạy tại `http://localhost:8082`; cổng 8080 thuộc dự án khác. Topology: trình duyệt → Nginx `web` → một trong hai JVM API của modular monolith → PostgreSQL và Redis; worker riêng không chạy trong phép đo. Mỗi API có quota 1 CPU/512 MiB, PostgreSQL 0,75 CPU/384 MiB, Redis 0,25 CPU/128 MiB. Docker Desktop tại máy đo chỉ được cấp khoảng 3,94 GB RAM, thấp hơn mục tiêu triển khai 8 GB.

## Bằng chứng và nguyên nhân

1. Trước sửa, 40 GET hỗn hợp tuần tự trả **40/40 HTTP 200**. 120 GET hỗn hợp ở đồng thời 12 trả **120/120 HTTP 200**. Với 200 GET `/api/v1/movies?limit=20` ở đồng thời 20, kết quả là **44 HTTP 200 và 156 HTTP 502**. Một lượt lặp 150 yêu cầu cùng endpoint/đồng thời cho **141 HTTP 502, 9 HTTP 503, 0 HTTP 200**. Dữ liệu thô ở `.artifacts/reliability/before-*.json`.
2. Request ID `reliability-1797586383530-12` ghi trong API là **503, 2.195 ms**, nhưng trình gọi nhận **200, 3.390 ms**: Nginx đã thử API còn lại. Request ID `reliability-1797586386751-36` nhận **502** và không có log xử lý trong API. Nginx cùng thời điểm ghi `upstream server temporarily disabled` cho cả hai địa chỉ API rồi `no live upstreams`.
3. Cấu hình cũ liệt kê `http_503` trong `proxy_next_upstream`. Nginx xem 503 có chủ ý của backend là một lần thất bại upstream, thử peer khác và tạm loại peer trả 503. Khi cả hai peer phát ra 503 trong burst, các yêu cầu khác nhận 502 tức thì dù container API vẫn `healthy`. Đây là nguyên nhân **đã xác nhận** của đợt 502 lan rộng.
4. API 503 chưa biến mất: chỉ số `movie_catalog_cache_failure_total` cho thấy `revision_admission:capacity` là nhóm lỗi lớn (65 và 67 tích lũy ở hai API sau các phép thử); thêm timeout Redis và coordination. Thiết kế cache giới hạn admission 100 ms, tổng deadline 3 giây và cố ý trả 503 an toàn khi không thể phục vụ. Hikari có `pending=0`, PostgreSQL có 0 lock chưa cấp; container API không OOM và không khởi động lại. Đây chưa phải bằng chứng để tăng connection pool hoặc timeout.
5. Một POST `/api/v1/auth/refresh` trả 503 trong audit 64 trang sau sửa. Log API ghi `route=unmapped`, thời gian khoảng 610 ms; bộ lọc auth gọi Redis với timeout 500 ms trước khi vào controller. Đây là dấu hiệu mạnh của lỗi Redis tạm thời, **chưa xác nhận tuyệt đối** vì limiter chưa có metric phân loại riêng. Redis không hết bộ nhớ, không từ chối kết nối; slowlog có lệnh Lua auth kéo dài tới khoảng 143 ms. Tăng tạm quota Redis từ 0,25 lên 0,5 CPU chỉ đổi tỷ lệ 503 của hai workload catalog gần tương đương từ 5/120 xuống 4/120; đã hoàn nguyên quota, không đưa vào Compose.
6. Frontend dùng single-flight cho refresh/CSRF trong cùng một trang; audit cố ý tải lại toàn bộ trang nhiều lần. Không có bằng chứng frontend tạo vòng lặp refresh vô hạn. Readiness hiện kiểm tra trạng thái ứng dụng và DB, không khẳng định mọi thao tác Redis đều sẽ đạt deadline 500 ms.

## Thay đổi

| Tệp | Thay đổi | Lý do |
| --- | --- | --- |
| `infrastructure/nginx/default.conf` | Bỏ `http_503` khỏi `proxy_next_upstream`; giữ retry cho lỗi truyền tải, timeout, 502 và 504. | Chuyển nguyên vẹn 503 có chủ ý từ API tới trình gọi và không đánh dấu API khỏe là peer lỗi. Không thử lại POST refresh/playback một cách mù quáng. |
| `tests/reliability/api-probe.mjs` | Thêm phép đo tuần tự/đồng thời, status, p50/p95, request ID, JSON lỗi an toàn, `Cache-Control`, và kiểm tra thất bại nếu còn 502. | Tái hiện và đo hồi quy với cùng endpoint; không lưu cookie, token hay nội dung riêng tư. |

Nginx đã qua `nginx -t` và reload tại chỗ. Không thay đổi Java backend: sửa admission hoặc deadline khi chưa xác định được điều kiện tải đại diện sẽ là điều chỉnh mù và có thể vi phạm chính sách nhất quán cache.

## Kết quả sau sửa

| Phép đo | Trước | Sau | Giới hạn so sánh |
| --- | --- | --- | --- |
| Catalog, 150 GET, đồng thời 20 | 0×200, 9×503, **141×502** | 64×200, 86×503, **0×502** | Cùng endpoint/quy mô; trạng thái cache và tải máy không được cố định. Điều chắc chắn là proxy không còn tạo 502 trong phép đo này. |
| Audit frontend production, 64 trường hợp | 4 trường hợp có lỗi 502/503 | 1 trường hợp có 503 refresh; **0 trường hợp có 502** | Audit tải lại trang liên tục; không thay thế lưu lượng người dùng thật. |
| Catalog + refresh đồng thời | Chưa có cặp trước sửa | Catalog: 113×200, 7×503; refresh không cookie nhưng có CSRF hợp lệ: 30×401, 0×503 | Xác nhận đường auth vẫn từ chối đúng khi không có session; không chứng minh refresh có cookie thật. |
| Trực tiếp từng API và qua Nginx | — | Health, CSRF, genres: 200. POST playback không CSRF: 403 cả trực tiếp và qua proxy. | Chưa tái hiện phiên playback có entitlement và media thật. |
| Hợp đồng lỗi 503 dưới tải khi kiểm thử tích hợp đang chạy | — | 80 GET catalog: 4×200, 76×503, **0×502**; mọi 503 đều có `SERVICE_UNAVAILABLE`, request ID khớp và `Cache-Control: no-store`. | Testcontainers và các container của dự án khác cùng dùng máy; chỉ dùng mẫu này để xác nhận dạng lỗi, không so sánh hiệu năng. |

Sau reload, trong cửa sổ log kiểm tra không có `no live upstreams` hoặc `upstream server temporarily disabled`; cả `api-1`, `api-2`, `web`, PostgreSQL, Redis đều báo healthy. `nginx -t` thành công. Kiểm thử unit độc lập `CatalogRevisionReadsTests` đạt **14/14** (`.artifacts/reliability/revision-unit.log`).

`mvnw -B verify` tổng **không đạt** và đã được dừng sau khi bắt đầu 52/55 lớp test: `CatalogPublicCacheTests.twoInstancesShareOnePositiveAndOneNegativeColdFill` nhận 503 thay vì 200 (1 lỗi), và hai test `MediaDeliveryApiTests` nhận 503 ngay ở bước POST `/auth/login` fixture (2 lỗi). Các nhóm khác đã có kết quả, ví dụ `AuthApiTests` 8/8 và `CatalogRevisionReadsTests` 14/14. `MediaUploadTests` không tiến tới kết quả trong nhiều phút; log ghi nhiều kết nối PostgreSQL đóng và cảnh báo Hikari `thread starvation or clock leap`, trong khi Docker daemon mất hơn 30 giây cho `docker ps`. Không coi đây là một suite đạt. Log đầy đủ: `.artifacts/reliability/backend-verify.log`. Việc chạy test trọng tâm Testcontainers lúc Docker daemon đang quá tải sẽ không cung cấp bằng chứng đáng tin, nên chưa chạy lại phần đó.

## Rủi ro còn lại

- **503 catalog vẫn xảy ra ở tải đồng thời cao**: 86/150 trong phép đo burst sau sửa. Đây là lỗi API thực, không phải Nginx; cần điều tra riêng chính sách admission/revision SQL, đo truy vấn và lịch CPU dưới workload đại diện trước khi chỉnh deadline hoặc quota. Không nên biến 503 thành 200 bằng dữ liệu cache cũ khi chưa đánh giá độ nhất quán.
- **503 refresh thỉnh thoảng còn xảy ra**; cần metric riêng cho limiter Redis và đo latency/cgroup throttling trong lần tái hiện. Retry lệnh tăng counter có thể đếm hai lần nếu phản hồi Redis bị mất, vì vậy chưa thêm retry.
- Request ID của báo lỗi playback trước đây không còn trong log hiện có. Hai khóa ký/delivery cần thiết đều có mặt trong môi trường API, nhưng `MediaDelivery.issueViewer` gom nhiều ngoại lệ runtime thành cùng một 503 nên chưa thể quy lỗi cũ cho cấu hình hay storage. Cần tài khoản đã xác minh, quyền Premium và asset sẵn sàng để tái hiện POST `/api/v1/playback/sessions`; POST không CSRF chỉ kiểm tra được lớp bảo vệ 403.
- Kết quả trên máy Docker Desktop 3,94 GB không chứng minh thông lượng trên máy mục tiêu 4 CPU/8 GB hoặc ở môi trường production có worker và giám sát đầy đủ.
- Suite tích hợp đầy đủ phải được chạy lại trên máy/container runtime đủ tài nguyên và không có các container của dự án khác cạnh tranh; ba test thất bại nêu trên vẫn là lỗi cần điều tra, không được bỏ qua hoặc sửa assertion cho qua.

## Lệnh tái kiểm chứng

Chạy từ gốc repo trong PowerShell, sau khi stack Compose đã khởi động trên cổng 8082:

```powershell
docker compose exec -T web nginx -t
docker compose ps
$env:PROBE_COUNT='150'; $env:PROBE_CONCURRENCY='20'
$env:PROBE_SCENARIO='movies?limit=20'; $env:PROBE_EXPECT_NO_502='1'
$env:PROBE_EXPECT_SAFE_503='1'
$env:PROBE_OUTPUT='.artifacts/reliability/recheck-catalog.json'
node tests/reliability/api-probe.mjs
$env:PROBE_COUNT='30'; $env:PROBE_CONCURRENCY='8'
$env:PROBE_SCENARIO='refresh'; $env:PROBE_OUTPUT='.artifacts/reliability/recheck-refresh.json'
node tests/reliability/api-probe.mjs
Remove-Item Env:PROBE_COUNT,Env:PROBE_CONCURRENCY,Env:PROBE_SCENARIO,Env:PROBE_EXPECT_NO_502,Env:PROBE_EXPECT_SAFE_503,Env:PROBE_OUTPUT
Push-Location frontend; node tests/final-review-live.mjs; Pop-Location
Push-Location backend; .\mvnw.cmd -B verify; Pop-Location
```

Đọc `.artifacts/final-review/live-audit.json` và các JSON probe để xem từng status/độ trễ/request ID. Nếu `PROBE_EXPECT_NO_502=1` hoặc `PROBE_EXPECT_SAFE_503=1` thất bại, script trả exit code 1. `postman status` không có trong bản CLI cài đặt (`unknown command 'status'`); phép đo này không dựa vào workspace Postman.

## Tái kiểm tra ngày 18/12/2026

Lần tái kiểm tra đầu tiên cho thấy thay đổi chỉ bỏ `http_503` chưa đủ. Trong audit 64 lượt trang, Nginx ghi `upstream timed out while reading response header` đối với cả hai API; sau đó ghi `no live upstreams` và trả 502 ngay cho CSRF, genres và search. Cả hai API vẫn báo healthy. Theo [tài liệu Nginx](https://nginx.org/en/docs/http/ngx_http_upstream_module.html), mặc định `max_fails=1`, `fail_timeout=10s`; timeout là một lần thử thất bại. Vì vậy đã đặt `max_fails=0` cho hai peer API để timeout riêng lẻ không đưa cả cụm ra khỏi vòng phục vụ. Đây là thay đổi thứ hai trong `infrastructure/nginx/default.conf`; đã chạy `nginx -t` và reload thành công.

| Phép đo | Trước thay đổi peer | Sau thay đổi peer |
| --- | --- | --- |
| Audit trình duyệt, 32 trang tại 390px và 1440px | Có 502 ở CSRF, genres và search; cũng có 503 | 64 lượt: 0 lỗi 502, 2 lượt có lỗi: 2 lần auth refresh 503 và 1 lần movies 503 |
| Probe hỗn hợp health/CSRF/genres/movies, 80 yêu cầu, đồng thời 12 | 42×200, 38×503, 0×502; p95 9692 ms | 63×200, 17×503, 0×502; p95 3190 ms |
| Log Nginx sau reload | Có `no live upstreams` | Không ghi nhận `no live upstreams` hay upstream timeout trong khoảng kiểm tra |
| Test tập trung `CatalogPublicCacheTests,MediaDeliveryApiTests` | Từng có ba test thất bại trong suite đầy đủ | 21 test đạt, 0 fail/error; `BUILD SUCCESS` |

Hai phép probe không chạy trên cùng trạng thái cache/tải máy, nên chênh lệch 503 và độ trễ không chứng minh cải thiện hiệu năng. `max_fails=0` cũng khiến Nginx tiếp tục đưa lưu lượng tới một peer thực sự bị treo cho đến khi readiness/deployment xử lý; cần giám sát timeout và trạng thái peer. 503 vẫn tái hiện cả ở tải tuần tự (1/24) và đồng thời (17/80), nên **không tuyên bố đã khắc phục hoàn toàn lỗi dịch vụ**. Chưa chạy lại toàn bộ `mvnw verify` sau lần sửa thứ hai; kết quả suite trước đó vẫn là giới hạn mở. Các artefact: `.artifacts/reliability/recheck-sequential.json`, `recheck-mixed.json`, `recheck-mixed-after-peer-change.json`, `recheck-focused-tests.log`, và `.artifacts/final-review/live-audit.json`.

Lệnh kiểm chứng thay đổi peer: `docker compose exec -T web nginx -t`, `docker compose exec -T web nginx -s reload`, `node tests/reliability/api-probe.mjs` với `PROBE_COUNT=80`, `PROBE_CONCURRENCY=12`, `PROBE_SCENARIO=mixed`, `PROBE_EXPECT_NO_502=1`, `PROBE_EXPECT_SAFE_503=1`; audit từ `frontend`: `node tests/final-review-live.mjs`; test từ `backend`: `.\mvnw.cmd -B '-Dtest=CatalogPublicCacheTests,MediaDeliveryApiTests' test`.

