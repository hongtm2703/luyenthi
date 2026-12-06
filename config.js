// ================= CẤU HÌNH TRANG WEB =================
// Lấy 2 giá trị dưới đây trong Supabase: Project Settings → API
//   - Project URL         → SUPABASE_URL
//   - anon public key     → SUPABASE_ANON_KEY   (khóa công khai, được phép để ở đây)
// TUYỆT ĐỐI KHÔNG dán khóa "service_role" vào file này.
window.APP_CONFIG = {
  SUPABASE_URL: 'https://uohivdlsxbifgvviobde.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_1i9-GMN08g3yTCYdZqaEYQ_3iceWaHr',
  SITE_NAME: 'Phòng luyện thi trực tuyến',
  ORG_NAME: 'Trường ĐH Tài nguyên và Môi trường TP.HCM',
  // Tên miền nội bộ để ghép tài khoản (MSSV@LOGIN_DOMAIN). Không gửi email thật.
  LOGIN_DOMAIN: 'sv.hcmunre.edu.vn'
};
