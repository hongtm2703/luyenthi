// Service worker của Phòng luyện thi — chỉ lưu "vỏ" ứng dụng để mở nhanh.
// Không bao giờ lưu dữ liệu Supabase (đề, đáp án, bài làm) hay file media (audio phải phát trực tiếp).
const CACHE = 'luyenthi-shell-v1';
const SHELL = ['./', 'index.html', 'app.js', 'style.css', 'config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;           // Supabase, CDN: đi thẳng mạng
  if (url.pathname.includes('/media/') || req.headers.has('range')) return;     // audio/ảnh đề: không can thiệp
  // Mạng trước (luôn lấy bản mới nhất), mất mạng mới dùng bản đã lưu
  e.respondWith(fetch(req).then(res => {
    if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
