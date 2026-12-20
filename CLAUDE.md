# Scan Văn Phòng — ghi nhớ dự án (đọc trước khi làm bất cứ việc gì)

Tệp này lưu mọi chức năng, quyết định và cách triển khai để các phiên làm việc sau
**không hỏi lại** những điều đã chốt. Có thay đổi gì thì cập nhật tệp này trong cùng commit.

## Cách làm việc với chủ dự án

- Trả lời và viết giao diện bằng **tiếng Việt**, giọng dễ hiểu, hướng dẫn **từng bước bấm chuột**
  (chủ dự án không phải lập trình viên, làm trên giao diện web GitHub, không dùng dòng lệnh).
- Không hỏi lại các quyết định trong mục "Đã chốt". Chọn mặc định hợp lý, làm luôn, báo lại kết quả.
- Mỗi lần xong việc: chạy kiểm thử, đóng gói tệp zip để tải lên, cập nhật hướng dẫn, cập nhật tệp này.
- Không ghi thông tin cá nhân (email…) vào mã hay tài liệu.

## Đã chốt

| Việc | Quyết định |
|---|---|
| iPhone | **Không dùng IPA** (không cài được nếu không có tài khoản Apple Developer). Dùng **bản web (PWA)** mở bằng Safari → "Thêm vào MH chính". |
| Android | Dùng **cùng bản web** (Chrome → "Cài đặt ứng dụng"). APK Flutter là tuỳ chọn, bản cũ 1.0.1, **chưa có** các chức năng mới. |
| Kho GitHub | `lktuongbtd/LKTSCAN` để **private** (mã Flutter + khoá ký). Bản web đăng từ **kho public riêng** `lktuongbtd/scanvp` (chỉ chứa `web_pwa/`, `CLAUDE.md`, `README.md`, `.github/workflows/web.yml`). |
| Link người dùng | https://lktuongbtd.github.io/scanvp/ |
| Bản quyền / mã kích hoạt theo năm | **Hoãn** ("chưa cần, chạy được rồi tính"). Không tự làm khi chưa được yêu cầu. |
| Dữ liệu | Chỉ lưu trên máy người dùng (IndexedDB), không có máy chủ. |

## Chức năng bản web (phiên bản 1.2.1)

1. **Camera trực tiếp** (`js/camera.js`): dò khung giấy liên tục (worker riêng, ảnh 360px), khung xanh bám mép,
   **tự chụp** khi giữ yên 0,9 s, lật trang là chụp tiếp (so "chữ ký" nội dung), tự bỏ ảnh trùng (vân tay ≥ 0,92).
   Đèn flash, bật/tắt tự chụp, hoàn tác, chọn ảnh có sẵn. Lỗi camera → dùng ứng dụng Camera của máy.
1b. **Tự nhận khung thông minh** (`detectDocument`): dò trên 2 kênh — độ sáng và **độ khác màu so với nền**
   (mô hình nền k-means 3 nhóm từ viền ảnh, `backgroundModel`/`salienceMap`), nên nhận được thẻ đỏ trên vải xám,
   giấy màu trên nền cùng độ sáng. Khung bám mép ảnh bị trừ điểm. Vật nhỏ tới 4% khung hình (chế độ tài liệu), 2% (thẻ).
   Ảnh chụp bằng Camera của máy: nhận khung chắc chắn (conf ≥ 0,6) thì **lưu luôn, không hiện màn kéo góc**.
   Vật có dáng thẻ (tỉ lệ 1,47–1,72) trong tài liệu thường → tự giữ màu (`photo`) và xoay ngang.
   Ảnh thật dùng để thử có thông tin cá nhân: chỉ thử trong máy, **không** đưa vào kho/tài liệu.
2. **Không thấy mép giấy** → khung theo **vùng chữ** (khung cam nét đứt), `detectDocument(..., {textFallback})` trả `mode: 'text'`.
3. **Làm phẳng** (biến đổi phối cảnh 4 góc) + **chỉnh thẳng dòng chữ** (`residualSkew`, ±6°), tắt được trong Cài đặt.
4. **Hiệu ứng quét** (`sweepPages` trong `app.js`): ảnh gốc + khung → ảnh đã làm phẳng → thanh sáng quét qua làm sạch. Chạm để bỏ qua.
5. **Bộ lọc**: Ảnh gốc, Tự động làm đẹp, Xám, Đen trắng, Màu rõ (thẻ/ảnh).
6. **Thẻ 2 mặt** (CCCD, bằng lái, thẻ ngân hàng): nút "Thẻ 2 mặt", camera `mode:'card'` (vùng tối thiểu 2%),
   tự chụp mặt trước → mặt sau rồi tự đóng; tài liệu `kind:'card'`, bộ lọc `photo`, xoay ngang.
   PDF bố cục `cardSheets`: **mặt trước trái, mặt sau phải, cùng hàng, đúng 85,6 × 54 mm, tối đa 4 thẻ / tờ A4**.
7. **Nhiều trang → một PDF**, khổ A4/Letter/theo ảnh, 3 mức chất lượng; chia sẻ / tải / in. Gộp nhiều tài liệu.
8. **Kiểm tra lỗi trước khi xuất** (tuỳ chọn): mờ, tối, trắng, trùng, khác chiều; đọc chữ để tìm thiếu trang / sai thứ tự.
9. **Lấy văn bản** (màn `text`): Tesseract tiếng Việt, sửa được, Sao chép / Chia sẻ / .txt / Word (.doc dạng HTML).
   Vùng công thức được tô trắng trước khi đọc chữ, công thức chèn đúng vị trí dạng `$$ … $$`.
10. **Công thức toán → LaTeX** (`js/math-worker.js`): khoanh vùng → LaTeX-OCR (pix2tex, MIT; ONNX của RapidLaTeXOCR, Apache-2.0)
    nén int8, onnxruntime-web, thử 5 tỉ lệ rồi bỏ phiếu; xem trước bằng KaTeX; lưu vào `page.formulas`.
    Tải ~34 MB lần đầu, cần iOS 16.4+.
11. **Offline**: service worker `sw.js`; thư viện lớn ở cache riêng `svp-vendor-1` (không tải lại khi cập nhật).
    Đổi `VERSION` trong `sw.js` và `VERSION` trong `js/app.js` mỗi lần phát hành.

## Cấu trúc mã (`web_pwa/`)

- `js/app.js` giao diện, điều hướng (home, doc, page, check, export, text, settings), hàng đợi xử lý ảnh.
- `js/imaging.js` thuật toán ảnh (dò khung Hough + Otsu, vùng chữ, làm phẳng, bộ lọc, đánh giá chất lượng).
- `js/worker.js` web worker xử lý ảnh; `js/camera.js` máy quét; `js/pdf.js` tạo PDF (`buildPdf`, `buildPdfSheets`, `cardSheets`);
  `js/checker.js` báo lỗi; `js/ocr.js` đọc chữ; `js/db.js` IndexedDB; `js/math-worker.js` công thức.
- `tools/prepare_math.py` tải và nén mô hình công thức vào `.cache/math` (cần `pip install onnx onnxruntime numpy`).
- `build.mjs` tạo `dist/` (chép tesseract, onnxruntime, KaTeX, mô hình công thức).

## Lệnh

```bash
cd web_pwa && npm ci && python3 tools/prepare_math.py && npm test && npm run build
```

Xem thử: `cd web_pwa/dist && python3 -m http.server 8765`. Kiểm thử giao diện bằng Playwright (Chromium có sẵn),
camera giả bằng `--use-fake-device-for-media-stream --use-file-for-fake-video-capture=<tệp .y4m>`.

## Triển khai

- `.github/workflows/web.yml`: Node 22 + Python 3.12 → chuẩn bị mô hình (có cache) → `npm test` → build → GitHub Pages.
  Pages phải chọn Source = **GitHub Actions**; kho phải **public** (tài khoản miễn phí).
- `.github/workflows/build.yml` (chỉ trong LKTSCAN): build APK Flutter, cần 4 secret khoá ký Android.
- Hướng dẫn cho chủ dự án: `HUONG-DAN-TRIEN-KHAI-DAY-DU.md`.

## Còn để ngỏ / ý tưởng sau

- Mã kích hoạt theo năm (đã hoãn).
- Nắn phẳng trang sách cong gáy (chưa làm).
- Đưa chức năng mới (thẻ 2 mặt, văn bản, công thức) vào bản Flutter Android (chưa làm; hiện khuyên Android dùng bản web).

## Nhật ký phiên bản

- 1.0.x Flutter: quét, làm đẹp, gộp, kiểm tra lỗi, PDF; APK ký sẵn.
- Web 1.0: PWA cho iPhone. Web 1.1: camera trực tiếp, tự chụp liên tục.
- Web 1.2: thẻ 2 mặt cùng hàng A4, khung theo vùng chữ, chỉnh thẳng, hiệu ứng quét, lấy văn bản, công thức → LaTeX.
- Web 1.2.1: nhận khung theo màu (thẻ màu trên vải/gỗ cùng độ sáng), bỏ màn kéo góc khi đã chắc chắn, tự nhận dáng thẻ.
