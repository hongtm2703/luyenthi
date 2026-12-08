/* ==========================================================
   PHÒNG LUYỆN THI TRỰC TUYẾN — app.js (Giai đoạn 1)
   Sinh viên: đăng ký/đăng nhập, luyện tập, làm bài thi, lịch sử.
   Giáo viên: duyệt tài khoản, quản lý đề, xem/xuất kết quả.
   ========================================================== */
(() => {
'use strict';
const CFG = window.APP_CONFIG || {};
const $ = id => document.getElementById(id);
const app = $('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtDT = d => d ? new Date(d).toLocaleString('vi-VN', {hour:'2-digit', minute:'2-digit', day:'2-digit', month:'2-digit', year:'numeric'}) : '';
const fmtClock = s => { s = Math.max(0, s|0); const h = s/3600|0, m = (s%3600)/60|0, ss = s%60; return (h ? h + ':' + String(m).padStart(2,'0') : String(m).padStart(2,'0')) + ':' + String(ss).padStart(2,'0'); };
const clean = h => window.DOMPurify ? DOMPurify.sanitize(h || '', {FORBID_TAGS:['style','script','iframe','form','input'], FORBID_ATTR:['style']}) : esc(h);
const L4 = ['A','B','C','D'];
const EX = { active: false };   // trạng thái bài đang làm

document.title = CFG.SITE_NAME || document.title;
$('siteName').textContent = CFG.SITE_NAME || 'Phòng luyện thi trực tuyến';

// ---------- UI helpers ----------
let toastT;
function toast(msg, bad) { const t = $('toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hide'), 3500); }
function modal(html, onMount) {
  $('mbox').innerHTML = html; $('modal').classList.remove('hide');
  const close = () => $('modal').classList.add('hide');
  onMount && onMount(close);
  const f = $('mbox').querySelector('input,button.pri'); f && f.focus();
  return close;
}
function confirmBox(title, text, okText = 'Đồng ý') {
  return new Promise(res => modal(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="row"><button class="btn ghost" id="mNo">Hủy</button><button class="btn pri" id="mOk">${esc(okText)}</button></div>`,
    close => { $('mNo').onclick = () => { close(); res(false); }; $('mOk').onclick = () => { close(); res(true); }; }));
}
function promptBox(title, text, label, type = 'text') {
  return new Promise(res => modal(`<h3>${esc(title)}</h3><p>${esc(text)}</p><label class="field">${esc(label)}<input id="mIn" type="${type}"></label><div class="row"><button class="btn ghost" id="mNo">Hủy</button><button class="btn pri" id="mOk">Lưu</button></div>`,
    close => { $('mNo').onclick = () => { close(); res(null); }; $('mOk').onclick = () => { const v = $('mIn').value; close(); res(v); }; $('mIn').onkeydown = e => { if (e.key === 'Enter') $('mOk').click(); }; }));
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !EX.active) $('modal').classList.add('hide'); });
const errMsg = e => {
  const m = (e && (e.message || e.error_description || e.msg)) || String(e);
  if (/Invalid login credentials/i.test(m)) return 'Sai MSSV hoặc mật khẩu.';
  if (/already registered|already exists/i.test(m)) return 'MSSV này đã được đăng ký.';
  if (/Password should be at least/i.test(m)) return 'Mật khẩu tối thiểu 6 ký tự.';
  if (/rate limit/i.test(m)) return 'Quá nhiều yêu cầu, vui lòng thử lại sau ít phút.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Mất kết nối mạng. Kiểm tra Internet rồi thử lại.';
  return m;
};

// ---------- Supabase ----------
if (!CFG.SUPABASE_URL || /YOUR-PROJECT/.test(CFG.SUPABASE_URL) || !window.supabase) {
  app.innerHTML = `<div class="wrapn"><div class="card"><h1 class="h1">Trang chưa được cấu hình</h1><p class="lead">Mở file <b>config.js</b> và điền <b>SUPABASE_URL</b>, <b>SUPABASE_ANON_KEY</b> theo hướng dẫn cài đặt.</p></div></div>`;
  return;
}
const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
const toEmail = mssv => String(mssv).trim().toLowerCase().replace(/\s+/g,'') + '@' + (CFG.LOGIN_DOMAIN || 'sv.onthi.local');
const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) throw error; return data; };

let ME = null;       // profile
let VIEW = '';

// ---------- Navigation ----------
function setNav() {
  const n = $('nav');
  if (!ME) { n.innerHTML = ''; return; }
  const items = ME.role === 'teacher' && ME.status === 'active'
    ? [['admin-students','Sinh viên'],['admin-tests','Đề thi'],['admin-results','Kết quả'],['home','Xem như SV']]
    : ME.status === 'active' ? [['toeic','TOEIC'],['aptis','APTIS'],['history','Lịch sử']] : [];
  n.innerHTML = items.map(([v,t]) => `<button data-v="${v}" class="${VIEW === v || (v === 'home' && (VIEW === 'toeic' || VIEW === 'aptis')) ? 'on' : ''}">${t}</button>`).join('') +
    `<span class="who">${esc(ME.full_name)} · ${esc(ME.mssv)}</span><button data-v="password">Đổi mật khẩu</button><button data-v="logout">Đăng xuất</button>`;
}
$('nav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(b.dataset.v); });
$('brand').addEventListener('click', e => { e.preventDefault(); if (!EX.active) go(ME ? (ME.role === 'teacher' ? 'admin-students' : 'home') : 'login'); });

async function go(v, arg) {
  if (EX.active && v !== 'result') { toast('Đang làm bài — hãy nộp bài trước.', true); return; }
  if (v === 'logout') { await sb.auth.signOut(); ME = null; return go('login'); }
  if (v === 'password') return changePassword();
  if (v === 'home') v = LASTKIND;
  VIEW = v; setNav(); window.scrollTo(0, 0); $('exambar').classList.add('hide'); stopAudio();
  try {
    if (v === 'login' || v === 'register') return viewAuth(v);
    if (!ME) return viewAuth('login');
    if (ME.status !== 'active') return viewPending();
    if (v === 'toeic' || v === 'aptis') return viewHome(v);
    if (v === 'history') return viewHistory();
    if (v === 'result') return viewResult(arg);
    if (ME.role !== 'teacher') return viewHome(LASTKIND);
    if (v === 'admin-students') return viewStudents();
    if (v === 'admin-tests') return viewTests();
    if (v === 'admin-results') return viewResults(arg);
  } catch (e) { app.innerHTML = `<div class="wrapn"><div class="msg">${esc(errMsg(e))}</div></div>`; }
}

// ---------- Auth ----------
function viewAuth(tab) {
  app.innerHTML = `<section class="auth">
    <div class="art"><div><h1>${esc(CFG.SITE_NAME || 'Phòng luyện thi trực tuyến')}</h1><p>${esc(CFG.ORG_NAME || '')}${CFG.ORG_NAME ? '. ' : ''}Luyện tập và thi thử TOEIC, Aptis… Tài khoản do giáo viên phụ trách duyệt.</p></div>
      <div class="bubbles" aria-hidden="true">${Array.from({length:20},(_,i)=>`<span class="${[1,7,10,16,18].includes(i)?'f':''}">${L4[i%4]}</span>`).join('')}</div></div>
    <div class="form">
      <div class="tabs" role="tablist"><button data-t="login" class="${tab==='login'?'on':''}">Đăng nhập</button><button data-t="register" class="${tab==='register'?'on':''}">Đăng ký</button></div>
      ${tab === 'login' ? `
        <h2>Đăng nhập</h2>
        <form id="fLogin" class="form0" style="display:grid;gap:14px">
          <label class="field">Mã số sinh viên<input id="lId" autocomplete="username" required></label>
          <label class="field">Mật khẩu<input id="lPw" type="password" autocomplete="current-password" required></label>
          <p class="err" id="aErr"></p>
          <button class="btn pri" type="submit">Đăng nhập</button>
        </form>
        <p style="font-size:14px;color:var(--mute);margin:0">Quên mật khẩu? Liên hệ giáo viên để được đặt lại.</p>` : `
        <h2>Đăng ký tài khoản</h2>
        <form id="fReg" style="display:grid;gap:14px">
          <label class="field">Mã số sinh viên<input id="rId" autocomplete="username" required pattern="[A-Za-z0-9_.\\-]{3,20}"><small>3–20 ký tự, không dấu, không khoảng trắng</small></label>
          <label class="field">Họ và tên<input id="rName" autocomplete="name" required></label>
          <label class="field">Lớp<input id="rClass" required placeholder="VD: 22DH-QTKD1"></label>
          <label class="field">Mật khẩu<input id="rPw" type="password" autocomplete="new-password" required minlength="6"></label>
          <label class="field">Nhập lại mật khẩu<input id="rPw2" type="password" autocomplete="new-password" required minlength="6"></label>
          <p class="err" id="aErr"></p>
          <button class="btn pri" type="submit">Đăng ký</button>
        </form>`}
    </div></section>`;
  app.querySelector('.tabs').onclick = e => { const b = e.target.closest('button'); if (b) go(b.dataset.t); };
  const f = $('fLogin') || $('fReg');
  f.onsubmit = async e => {
    e.preventDefault(); const btn = f.querySelector('button[type=submit]'); btn.disabled = true; $('aErr').textContent = '';
    try {
      if (tab === 'login') {
        const { error } = await sb.auth.signInWithPassword({ email: toEmail($('lId').value), password: $('lPw').value });
        if (error) throw error;
      } else {
        if ($('rPw').value !== $('rPw2').value) throw new Error('Mật khẩu nhập lại không khớp.');
        const mssv = $('rId').value.trim();
        const { data, error } = await sb.auth.signUp({ email: toEmail(mssv), password: $('rPw').value,
          options: { data: { mssv, full_name: $('rName').value.trim(), class_name: $('rClass').value.trim() } } });
        if (error) throw error;
        if (!data.session) { // phòng khi chưa tắt xác nhận email
          const r = await sb.auth.signInWithPassword({ email: toEmail(mssv), password: $('rPw').value });
          if (r.error) throw new Error('Đã đăng ký. Giáo viên cần tắt "Confirm email" trong Supabase để đăng nhập được.');
        }
      }
      await loadMe(); go(ME && ME.role === 'teacher' && ME.status === 'active' ? 'admin-students' : 'home');
    } catch (err) { $('aErr').textContent = errMsg(err); btn.disabled = false; }
  };
}
async function loadMe() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { ME = null; return; }
  const { data, error } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (error) throw error;
  ME = data;
}
function viewPending() {
  const locked = ME.status === 'locked';
  app.innerHTML = `<div class="wrapn"><div class="card"><h1 class="h1">${locked ? 'Tài khoản đang bị khóa' : 'Tài khoản đang chờ duyệt'}</h1>
    <p class="lead">${locked ? 'Vui lòng liên hệ giáo viên phụ trách.' : 'Bạn đã đăng ký thành công. Giáo viên sẽ duyệt tài khoản; sau đó bạn tải lại trang để bắt đầu.'}</p>
    <p class="rmeta"><b>${esc(ME.full_name)}</b> · ${esc(ME.mssv)} · ${esc(ME.class_name || '')}</p>
    <div class="actions"><button class="btn pri" id="reload">Kiểm tra lại</button></div></div></div>`;
  $('reload').onclick = async () => { await loadMe(); go('home'); };
}
async function changePassword() {
  const p = await promptBox('Đổi mật khẩu', 'Nhập mật khẩu mới (tối thiểu 6 ký tự).', 'Mật khẩu mới', 'password');
  if (!p) return;
  const { error } = await sb.auth.updateUser({ password: p });
  error ? toast(errMsg(error), true) : toast('Đã đổi mật khẩu.');
}

// ---------- Student: list ----------
let TESTS = [];
let LASTKIND = 'toeic';
const kindOf = t => /aptis/i.test(t.exam_type || '') ? 'aptis' : 'toeic';
async function viewHome(kind) {
  kind = kind || LASTKIND; LASTKIND = kind;
  app.innerHTML = `<div class="wrapn">${ME.role === 'teacher' ? `<div class="tabs" style="max-width:320px;margin-bottom:18px"><button data-k="toeic" class="${kind === 'toeic' ? 'on' : ''}">TOEIC</button><button data-k="aptis" class="${kind === 'aptis' ? 'on' : ''}">APTIS</button></div>` : ''}<h1 class="h1">${kind === 'aptis' ? 'Đề APTIS' : 'Đề TOEIC'}</h1><p class="lead">Chế độ <b>Luyện tập</b>: chọn đáp án là biết đúng sai ngay. Chế độ <b>Thi</b>: tính giờ, chấm điểm khi nộp bài, có giám sát.</p><div id="tl" class="tests"><p class="loading">Đang tải…</p></div></div>`;
  app.querySelectorAll('[data-k]').forEach(b => b.onclick = () => go(b.dataset.k));
  const all = await rpc('list_tests');
  const now = all[0] ? new Date(all[0].server_now) : new Date();
  TESTS = all.filter(t => kindOf(t) === kind);
  if (!TESTS.length) { $('tl').innerHTML = `<div class="empty">${kind === 'aptis' ? 'Đề APTIS đang được cập nhật. Vui lòng quay lại sau.' : 'Chưa có đề nào được mở. Vui lòng quay lại sau.'}</div>`; return; }
  $('tl').innerHTML = TESTS.map(t => {
    const practice = t.allow_practice && !t.allow_exam;
    let exam = '', note = '';
    if (t.allow_exam) {
      const left = t.max_attempts > 0 ? t.max_attempts - t.exam_used : Infinity;
      const notYet = t.open_at && now < new Date(t.open_at), closed = t.close_at && now > new Date(t.close_at);
      if (t.open_exam) exam = `<button class="btn pri" data-a="exam" data-id="${esc(t.id)}">Tiếp tục bài thi</button>`;
      else if (notYet) note = `Mở thi lúc ${fmtDT(t.open_at)}`;
      else if (closed) note = 'Đã đóng đề thi';
      else if (left <= 0) note = 'Bạn đã dùng hết lượt thi';
      else exam = `<button class="btn pri" data-a="exam" data-id="${esc(t.id)}">Vào thi</button>`;
    }
    return `<article class="tcard"><div class="chips"><span class="chip red">${esc(t.exam_type)}</span>${t.skill ? `<span class="chip">${esc(t.skill)}</span>` : ''}${t.allow_exam ? '<span class="chip warn">Đang mở thi</span>' : ''}${t.best_score != null ? `<span class="chip ok">Điểm thi: ${t.best_score}/${t.question_count}</span>` : ''}</div>
      <h3>${esc(t.title)}</h3>
      <div class="meta">${t.question_count} câu · ${t.duration_min} phút${t.allow_exam && t.max_attempts > 0 ? ` · lượt thi: ${t.exam_used}/${t.max_attempts}` : ''}${t.close_at ? ` · đóng lúc ${fmtDT(t.close_at)}` : ''}</div>
      ${note ? `<div class="meta"><b>${esc(note)}</b></div>` : ''}
      <div class="acts">${practice ? `<button class="btn" data-a="practice" data-id="${esc(t.id)}">Luyện tập</button>` : ''}${exam}</div></article>`;
  }).join('');
  $('tl').onclick = e => { const b = e.target.closest('button[data-a]'); if (b) startTest(b.dataset.id, b.dataset.a); };
}
async function viewHistory() {
  app.innerHTML = `<div class="wrapn"><h1 class="h1">Lịch sử làm bài</h1><div id="hl"><p class="loading">Đang tải…</p></div></div>`;
  const [{ data, error }, tests] = await Promise.all([
    sb.from('attempts').select('id,test_id,mode,started_at,submitted_at,score,total,violations').eq('user_id', ME.id).order('started_at', { ascending: false }),
    rpc('list_tests')]);
  if (error) throw error;
  const title = Object.fromEntries(tests.map(t => [t.id, t.title]));
  $('hl').innerHTML = data.length ? `<div class="scroll"><table class="t stack"><thead><tr><th>Đề</th><th>Chế độ</th><th>Bắt đầu</th><th>Nộp bài</th><th class="num">Điểm</th><th></th></tr></thead><tbody>${data.map(a => `<tr>
    <td data-l="Đề">${esc(title[a.test_id] || a.test_id)}</td><td data-l="Chế độ">${a.mode === 'exam' ? 'Thi' : 'Luyện tập'}</td><td class="nw" data-l="Bắt đầu">${fmtDT(a.started_at)}</td>
    <td class="nw" data-l="Nộp bài">${a.submitted_at ? fmtDT(a.submitted_at) : '<span class="chip warn">Chưa nộp</span>'}</td><td class="num" data-l="Điểm">${a.score != null ? a.score + '/' + a.total : ''}</td>
    <td>${a.submitted_at ? `<button class="btn sm ghost" data-r="${a.id}">Xem</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">Bạn chưa làm bài nào.</div>`;
  $('hl').onclick = e => { const b = e.target.closest('[data-r]'); if (b) go('result', b.dataset.r); };
}

// ---------- Test engine (practice / exam / review) ----------
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function shuffled(arr, rnd) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
// Tạo danh sách trang từ nội dung đề; với bài thi: trộn câu (nhóm không có đoạn văn) và trộn đáp án
function buildPages(content, seed, doShuffle) {
  const rnd = mulberry(seed || 1), pages = [], qIndex = {};
  (content.sections || []).forEach(s => (s.groups || []).forEach(g => {
    let qs = (g.questions || []).map(q => {
      const keys = L4.filter(k => q.options && q.options[k] != null);
      const positional = keys.every(k => /^\s*\[?\d\]?\s*$/.test(String(q.options[k])));
      const order = doShuffle && s.shuffle_options !== false && !positional ? shuffled(keys, rnd) : keys;
      return { ...q, order };      // order[i] = chữ cái gốc hiển thị ở vị trí i
    });
    // Phần nghe (có audio) và các phần đặt shuffle_questions=false thì giữ nguyên thứ tự câu
    if (doShuffle && !g.html && s.shuffle_questions !== false && !(content.audio && content.audio.length)) qs = shuffled(qs, rnd);
    const p = { part: s.title, dir: s.directions, title: g.title, html: g.html, image: g.image, qs, gkey: (g.html || g.image || (g.questions || []).length > 1) && g.questions && g.questions[0] ? 'p' + g.questions[0].n : null };
    pages.push(p);
    qs.forEach(q => qIndex[q.n] = { page: pages.length - 1, part: s.title });
  }));
  return { pages, qIndex };
}
function sheetGroups() {
  const parts = []; Object.entries(EX.qIndex).forEach(([n, v]) => { let p = parts.find(x => x.part === v.part); if (!p) parts.push(p = { part: v.part, ns: [] }); p.ns.push(n); });
  parts.forEach(p => p.ns.sort((a, b) => (+a - +b) || a.localeCompare(b)));
  return parts;
}
function renderTestShell() {
  app.innerHTML = audioBarHtml() + `<main class="wrap"><article class="book ${EX.mode === 'exam' ? 'secure' : ''}" id="book" aria-live="polite"></article>
    <aside class="sheet" id="sheet" aria-label="Phiếu trả lời"><h2>Phiếu trả lời</h2><div class="cnt" id="cnt"></div><div id="grid"></div></aside></main>`;
  $('book').onclick = onBookClick;
  $('grid').onclick = e => { const c = e.target.closest('.cell'); if (c) gotoQ(c.dataset.n); };
  initAudio();
}
function revealFor(n) { return EX.mode === 'review' || (EX.mode === 'practice' && EX.checked[n]); }
function renderPage() {
  const p = EX.pages[EX.page];
  let h = `<div class="crumb">${esc(EX.title)} · Trang ${EX.page + 1}/${EX.pages.length}</div><h2>${esc(p.part)}${p.title ? ' — ' + esc(p.title) : ''}</h2>${p.dir ? `<p class="dirn">${esc(p.dir)}</p>` : ''}`;
  if (p.image && okSrc(p.image)) h += `<div class="passage"><img src="${esc(p.image)}" alt="Hình minh họa"></div>`;
  if (p.html) h += `<div class="passage">${clean(p.html).replace(/-{3,}\s*(\d{1,3})\s*-{3,}/g, '<span class="gapno">$1</span>')}</div>`;
  const isLC = (EX.audioList || []).length > 0;   // bài nghe: chỉ hiện script khi đã làm hết các câu của nhóm
  if (p.gkey && EX.notes && EX.notes[p.gkey] && (EX.mode === 'review' || (isLC ? p.qs.every(q => EX.checked[q.n]) : p.qs.some(q => EX.checked[q.n])))) h += noteBox(EX.notes[p.gkey], isLC ? 'Script bài nghe & từ vựng' : 'Nội dung & từ vựng của đoạn văn');
  p.qs.forEach(q => {
    const mine = EX.answers[q.n], right = EX.key ? EX.key[q.n] : EX.checked[q.n], show = revealFor(q.n);
    let tag = '';
    if (show && right) tag = !mine ? `<span class="tag skip">Bỏ trống · Đáp án ${disp(q, right)}</span>` : mine === right ? '<span class="tag ok">Đúng</span>' : `<span class="tag no">Sai · Đáp án ${disp(q, right)}</span>`;
    const blank = q.order.every(k => !String(q.options[k] || '').trim());
    const stem = q.stem || (q.image ? 'Chọn câu mô tả đúng nhất bức tranh.' : blank ? 'Chọn đáp án bạn nghe được.' : 'Chọn đáp án phù hợp cho chỗ trống ' + q.n + '.');
    h += `<div class="q" id="q${esc(q.n)}"><h3><span class="n">${esc(q.n)}.</span>${esc(stem)}${tag}</h3>${q.image && okSrc(q.image) ? `<div class="qimg"><img src="${esc(q.image)}" alt="Tranh câu ${esc(q.n)}"></div>` : ''}<div class="opts${blank ? ' row' : ''}" role="radiogroup">`;
    q.order.forEach((orig, i) => {
      let c = 'opt';
      if (show && right) { if (orig === right) c += ' right'; else if (orig === mine) c += ' wrong'; }
      else if (mine === orig) c += ' sel';
      h += `<button class="${c}" data-q="${esc(q.n)}" data-l="${orig}" role="radio" aria-checked="${mine === orig}" ${show || EX.mode === 'review' ? 'disabled' : ''}><span class="b">${L4[i]}</span><span>${esc(q.options[orig])}</span></button>`;
    });
    h += '</div>';
    if (show && EX.notes && EX.notes[q.n]) h += noteBox(EX.notes[q.n], 'Giải thích', q);
    h += '</div>';
  });
  const last = EX.page === EX.pages.length - 1;
  h += `<div class="pager"><button class="btn" data-nav="prev" ${EX.page === 0 ? 'disabled' : ''}>← Trang trước</button><span>${EX.page + 1} / ${EX.pages.length}</span>${!last ? '<button class="btn pri" data-nav="next">Trang sau →</button>' : EX.mode === 'review' ? '<button class="btn pri" data-nav="back">Về kết quả</button>' : '<button class="btn pri" data-nav="submit">Nộp bài</button>'}</div>`;
  $('book').innerHTML = h;
  renderSheet();
}
// Hộp giải thích; đổi ký hiệu (A)…(D) trong lời giải sang thứ tự đang hiển thị (khi đề đã trộn đáp án)
function noteBox(nt, title, q) {
  if (!nt || (!nt.explain && !(nt.vocab || []).length)) return '';
  let ex = esc(nt.explain || '');
  if (q) ex = ex.replace(/\(([A-D])\)/g, (m, l) => '(' + disp(q, l) + ')');
  const vb = (nt.vocab || []).map(v => `<li><b>${esc(v.w)}</b>${v.t ? ` <i>(${esc(v.t)})</i>` : ''}: ${esc(v.m)}</li>`).join('');
  return `<div class="note"><div class="nt">${esc(title)}</div>${ex ? `<p>${ex}</p>` : ''}${vb ? `<div class="nv">Từ vựng</div><ul class="vocab">${vb}</ul>` : ''}</div>`;
}
async function practiceCheck(n, l) {
  const p = EX.pages[EX.qIndex[n].page];
  try {
    const r = await rpc('practice_check', { p_attempt: EX.attemptId, p_q: n, p_choice: l, p_group: p.gkey || null });
    if (r.note) EX.notes[n] = r.note; if (r.gnote && p.gkey) EX.notes[p.gkey] = r.gnote;
    return r.key;
  } catch (e) {   // CSDL chưa chạy bản cập nhật v2 → dùng hàm cũ (không có giải thích)
    if (/practice_check|schema cache|function/i.test(e.message || '')) return rpc('check_answer', { p_attempt: EX.attemptId, p_q: n, p_choice: l });
    throw e;
  }
}
const okSrc = u => /^(media\/|https:\/\/|data:image\/)/.test(String(u || ''));
const disp = (q, orig) => L4[q.order.indexOf(orig)] || orig;
function renderSheet() {
  const total = Object.keys(EX.qIndex).length, done = Object.keys(EX.answers).filter(n => EX.qIndex[n]).length;
  let right = 0; if (EX.key) for (const n in EX.qIndex) if (EX.answers[n] && EX.answers[n] === EX.key[n]) right++;
  $('cnt').textContent = EX.mode === 'review' ? `Đúng ${right}/${total} câu` : `${done}/${total} câu đã làm`;
  $('grid').innerHTML = sheetGroups().map(g => `<h4>${esc(g.part)}</h4><div class="grid">${g.ns.map(n => {
    let c = 'cell'; const show = revealFor(n), r = EX.key ? EX.key[n] : EX.checked[n];
    if (show && r) c += EX.answers[n] ? (EX.answers[n] === r ? ' ok' : ' no') : ' skip';
    else if (EX.answers[n]) c += ' done';
    if (EX.qIndex[n].page === EX.page) c += ' here';
    return `<button class="${c}" data-n="${esc(n)}" aria-label="Câu ${esc(n)}">${esc(n)}</button>`; }).join('')}</div>`).join('');
}
function gotoPage(i, n) {
  EX.page = Math.max(0, Math.min(EX.pages.length - 1, i)); renderPage();
  const t = n ? document.getElementById('q' + n) : $('book'); t && t.scrollIntoView({ block: 'start' });
  $('sheet').classList.remove('open');
}
function gotoQ(n) { gotoPage(EX.qIndex[n].page, n); }
$('sheetToggle').onclick = () => $('sheet') && $('sheet').classList.toggle('open');

async function onBookClick(e) {
  const nav = e.target.closest('[data-nav]');
  if (nav) { const a = nav.dataset.nav; if (a === 'prev') gotoPage(EX.page - 1); else if (a === 'next') gotoPage(EX.page + 1); else if (a === 'submit') askSubmit(); else if (a === 'back') { EX.mode = null; go('result', EX.attemptId); } return; }
  const o = e.target.closest('.opt'); if (!o || o.disabled) return;
  const n = o.dataset.q, l = o.dataset.l;
  if (EX.mode === 'practice') {
    if (EX.checked[n]) return;
    EX.answers[n] = l; const y = window.scrollY;
    try { EX.checked[n] = await practiceCheck(n, l); }
    catch (err) { toast(errMsg(err), true); }
    renderPage(); window.scrollTo(0, y); return;
  }
  if (EX.mode === 'exam') {
    EX.answers[n] = l; const y = window.scrollY; renderPage(); window.scrollTo(0, y); queueSave();
  }
}
// ----- autosave -----
let saveT = null;
function setSave(s) { $('saveState').textContent = s; }
function queueSave() { setSave('Đang lưu…'); clearTimeout(saveT); saveT = setTimeout(saveNow, 1200); try { localStorage.setItem('ans-' + EX.attemptId, JSON.stringify(EX.answers)); } catch (e) {} }
async function saveNow() {
  clearTimeout(saveT);
  try { const ok = await rpc('save_answers', { p_attempt: EX.attemptId, p_answers: EX.answers }); setSave(ok ? 'Đã lưu ✓' : 'Không lưu được'); }
  catch (e) { setSave('Mất kết nối — sẽ lưu lại'); saveT = setTimeout(saveNow, 5000); }
}

// ----- Phần nghe (audio) -----
// Thi: nghe 1 lần, không dừng/tua; tải lại trang thì nghe tiếp đúng thời điểm (tính theo giờ máy chủ).
// Luyện tập / xem lại: trình phát đầy đủ, tua và nghe lại tự do.
const AU = { el: null, durs: [], cum: [], total: 0, idx: 0, done: false, timer: null };
function audioBarHtml() {
  const L = EX.audioList || []; if (!L.length) return '';
  if (EX.mode !== 'exam') return `<div class="abar"><div class="ainner"><b>Phần nghe</b>${L.map((u, i) => `<audio controls preload="metadata" src="${esc(u)}"${L.length > 1 ? ` aria-label="Tệp ${i + 1}"` : ''}></audio>`).join('')}</div></div>`;
  return `<div class="abar"><div class="ainner"><b>Phần nghe</b><div class="atrack" aria-hidden="true"><div class="afill" id="aFill"></div></div><span class="atime" id="aTime">--:--</span>
    <button class="btn sm pri" id="aBtn">Bắt đầu nghe</button><label class="avol">Âm lượng<input type="range" id="aVol" min="0" max="1" step="0.05" value="1"></label></div>
    <p class="anote" id="aNote">Phần nghe chỉ phát một lần và không thể dừng hay tua lại. Hãy đeo tai nghe, kiểm tra âm lượng rồi bấm "Bắt đầu nghe".</p></div>`;
}
function stopAudio() { if (AU.el) { AU.el.onended = AU.el.onpause = AU.el.ontimeupdate = null; AU.el.pause(); AU.el.removeAttribute('src'); AU.el.load(); AU.el = null; } clearInterval(AU.timer); }
function loadDur(u) { return new Promise(res => { const a = new Audio(); a.preload = 'metadata'; a.onloadedmetadata = () => res(a.duration || 0); a.onerror = () => res(0); a.src = u; setTimeout(() => res(0), 15000); }); }
async function initAudio() {
  if (EX.mode !== 'exam' || !(EX.audioList || []).length || !$('aBtn')) return;
  stopAudio(); AU.done = false;
  AU.durs = await Promise.all(EX.audioList.map(loadDur));
  AU.cum = []; AU.total = 0; AU.durs.forEach(d => { AU.cum.push(AU.total); AU.total += d; });
  const started = EX.answers.__audio;
  if (started) {
    const el = Math.floor((Date.now() + EX.offset - started) / 1000);
    if (AU.total && el >= AU.total) return audioFinished();
    $('aBtn').textContent = 'Nghe tiếp'; $('aNote').textContent = 'Phần nghe đang chạy. Bấm "Nghe tiếp" để nghe tiếp từ thời điểm hiện tại (phần đã trôi qua không nghe lại được).';
  }
  $('aTime').textContent = AU.total ? fmtClock(AU.total) : '--:--';
  $('aVol').oninput = e => { if (AU.el) AU.el.volume = +e.target.value; };
  $('aBtn').onclick = () => {
    if (!EX.answers.__audio) { EX.answers.__audio = Date.now() + EX.offset; queueSave(); }
    const pos = Math.max(0, (Date.now() + EX.offset - EX.answers.__audio) / 1000);
    playFrom(pos); $('aBtn').classList.add('hide');
    $('aNote').textContent = 'Đang phát phần nghe. Không thể dừng hay tua lại.';
  };
}
function playFrom(sec) {
  if (AU.total && sec >= AU.total) return audioFinished();
  let i = 0; while (i < AU.cum.length - 1 && sec >= AU.cum[i + 1]) i++;
  AU.idx = i; const a = AU.el || (AU.el = new Audio()); a.preload = 'auto';
  a.src = EX.audioList[i]; a.volume = +($('aVol') ? $('aVol').value : 1);
  const off = sec - (AU.cum[i] || 0);
  a.onloadedmetadata = () => { if (off > 0.5) a.currentTime = off; };
  a.onended = () => { if (AU.idx + 1 < EX.audioList.length) playFrom(AU.cum[AU.idx + 1]); else audioFinished(); };
  a.onpause = () => { if (EX.active && !a.ended && AU.el === a && !AU.done) a.play().catch(() => {}); };   // không cho dừng
  a.ontimeupdate = () => { const t = (AU.cum[AU.idx] || 0) + a.currentTime; if ($('aFill') && AU.total) $('aFill').style.width = Math.min(100, t / AU.total * 100) + '%'; if ($('aTime')) $('aTime').textContent = fmtClock(t) + (AU.total ? ' / ' + fmtClock(AU.total) : ''); };
  a.play().catch(() => { $('aBtn').classList.remove('hide'); $('aBtn').textContent = 'Nghe tiếp'; });
}
function audioFinished() {
  AU.done = true; if (AU.el) { AU.el.onpause = null; AU.el.pause(); }
  if ($('aBtn')) $('aBtn').classList.add('hide'); if ($('aFill')) $('aFill').style.width = '100%';
  if ($('aNote')) $('aNote').textContent = 'Phần nghe đã kết thúc. Bạn tiếp tục chọn đáp án và nộp bài.';
}

async function startTest(testId, mode) {
  if (mode === 'exam') {
    const t = TESTS.find(x => x.id === testId);
    const resume = t && t.open_exam;
    const ok = await new Promise(res => modal(`<h3>${resume ? 'Tiếp tục bài thi' : 'Quy định làm bài thi'}</h3>
      <p>${esc(t ? t.title : '')}</p>
      <ul style="margin:0;padding-left:20px;color:var(--mute);display:grid;gap:6px;font-size:15px">
        <li>Thời gian: <b>${t ? t.duration_min : ''} phút</b>, đồng hồ chạy theo máy chủ kể từ khi bắt đầu. Hết giờ hệ thống tự nộp bài.</li>
        <li>Bài làm tự động lưu. Mất mạng hay lỡ đóng trình duyệt thì đăng nhập lại để làm tiếp (đồng hồ vẫn chạy).</li>
        <li>Bài thi mở ở chế độ toàn màn hình. <b>Rời tab, thoát toàn màn hình, sao chép, chụp màn hình</b> đều bị ghi nhận và báo cho giáo viên.</li>
        ${t && t.max_attempts > 0 ? `<li>Số lượt thi: ${t.max_attempts}. Đã dùng: ${t.exam_used}.</li>` : ''}
      </ul>
      <label class="check"><input type="checkbox" id="agree"> Tôi đã đọc và cam kết tự làm bài.</label>
      <div class="row"><button class="btn ghost" id="mNo">Hủy</button><button class="btn pri" id="mOk" disabled>${resume ? 'Tiếp tục' : 'Bắt đầu làm bài'}</button></div>`,
      close => { $('agree').onchange = e => $('mOk').disabled = !e.target.checked; $('mNo').onclick = () => { close(); res(false); }; $('mOk').onclick = () => { close(); res(true); }; }));
    if (!ok) return;
    try { await document.documentElement.requestFullscreen?.(); } catch (e) {}
  }
  app.innerHTML = '<p class="loading">Đang mở đề…</p>';
  let d;
  try { d = await rpc('start_attempt', { p_test: testId, p_mode: mode }); }
  catch (e) { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); toast(errMsg(e), true); return go('home'); }
  const { pages, qIndex } = buildPages(d.content, d.seed, d.shuffle);
  Object.assign(EX, { audioList: ((d.content && d.content.audio) || []).filter(okSrc), active: mode === 'exam', mode, attemptId: d.attempt_id, title: d.title, pages, qIndex, page: 0, key: null,
    answers: d.answers || {}, checked: {}, notes: {}, violations: d.violations || 0, maxViol: d.max_violations || 0,
    deadline: d.deadline ? new Date(d.deadline).getTime() : null, offset: new Date(d.server_now).getTime() - Date.now(), submitting: false });
  if (mode === 'exam') {
    try { const local = JSON.parse(localStorage.getItem('ans-' + EX.attemptId) || 'null'); if (local) EX.answers = { ...local, ...EX.answers, ...local }; } catch (e) {}
    VIEW = 'exam'; setNav(); $('nav').classList.add('hide'); $('exambar').classList.remove('hide'); setSave('');
    armGuards(); tickClock(); EX.clockT = setInterval(tickClock, 1000);
  } else {
    VIEW = 'practice'; setNav();
    $('exambar').classList.remove('hide'); $('clock').classList.add('hide'); setSave('Chế độ luyện tập');
    // luyện tập tiếp: hiện lại các câu đã kiểm tra
    for (const n in EX.answers) EX.checked[n] = null;
    if (Object.keys(EX.answers).length) { try { const r = await Promise.all(Object.entries(EX.answers).filter(([n]) => EX.qIndex[n]).map(([n, l]) => practiceCheck(n, l).then(k => [n, k]))); r.forEach(([n, k]) => EX.checked[n] = k); } catch (e) {} }
  }
  renderTestShell(); gotoPage(0);
}
function tickClock() {
  const left = Math.floor((EX.deadline - (Date.now() + EX.offset)) / 1000);
  $('clock').classList.remove('hide'); $('clock').textContent = fmtClock(left); $('clock').classList.toggle('warn', left <= 300);
  if (left <= 0 && !EX.submitting) { toast('Hết giờ — hệ thống tự nộp bài.'); doSubmit(true); }
}
function askSubmit() {
  if (EX.mode === 'practice') return confirmBox('Kết thúc luyện tập?', 'Bạn sẽ xem điểm và toàn bộ đáp án.', 'Kết thúc').then(ok => ok && doSubmit(false));
  const total = Object.keys(EX.qIndex).length, left = total - Object.keys(EX.answers).filter(n => EX.qIndex[n]).length;
  confirmBox('Nộp bài?', left ? `Bạn còn ${left} câu chưa làm. Sau khi nộp sẽ không sửa được.` : 'Bạn đã làm hết các câu. Sau khi nộp sẽ không sửa được.', 'Nộp bài').then(ok => ok && doSubmit(false));
}
$('submitBtn').onclick = () => (EX.mode === 'exam' || EX.mode === 'practice') && askSubmit();
async function doSubmit(auto) {
  if (EX.submitting) return; EX.submitting = true; clearTimeout(saveT);
  setSave('Đang nộp bài…');
  for (let i = 0; i < 4; i++) {
    try {
      const r = await rpc('submit_attempt', { p_attempt: EX.attemptId, p_answers: EX.answers, p_auto: !!auto });
      endSession(); try { localStorage.removeItem('ans-' + EX.attemptId); } catch (e) {}
      return go('result', r.attempt_id);
    } catch (e) { setSave('Lỗi mạng, thử nộp lại…'); await new Promise(r => setTimeout(r, 2000 * (i + 1))); }
  }
  EX.submitting = false; toast('Chưa nộp được bài. Kiểm tra mạng rồi bấm Nộp bài lại. Bài làm vẫn được lưu.', true);
}
function endSession() {
  EX.active = false; clearInterval(EX.clockT); disarmGuards(); stopAudio();
  $('exambar').classList.add('hide'); $('nav').classList.remove('hide'); $('clock').classList.remove('hide');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

// ----- anti-cheating guards (exam only) -----
let lastViol = 0, wm = null;
async function violation(kind) {
  if (!EX.active || EX.submitting) return;
  const now = Date.now(); if (now - lastViol < 1500) return; lastViol = now;
  try { EX.violations = await rpc('log_violation', { p_attempt: EX.attemptId, p_kind: kind }); } catch (e) { EX.violations++; }
  const lim = EX.maxViol;
  toast(`Cảnh báo: hành vi "${kindName(kind)}" đã được ghi nhận (lần ${EX.violations}${lim ? '/' + lim : ''}).`, true);
  if (lim && EX.violations >= lim) { toast('Vượt quá số lần vi phạm cho phép — bài thi được nộp tự động.', true); doSubmit(true); }
}
const kindName = k => ({ 'tab-hidden': 'rời khỏi trang', 'blur': 'chuyển cửa sổ', 'fullscreen-exit': 'thoát toàn màn hình', 'copy': 'sao chép', 'paste': 'dán', 'printscreen': 'chụp màn hình', 'shortcut': 'phím tắt bị cấm', 'contextmenu': 'chuột phải', 'devtools': 'mở công cụ nhà phát triển' }[k] || k);
const block = e => { if (EX.active) { e.preventDefault(); if (e.type === 'copy' || e.type === 'cut') violation('copy'); if (e.type === 'paste') violation('paste'); } };
const onKey = e => {
  if (!EX.active) return;
  const k = (e.key || '').toLowerCase();
  if (k === 'printscreen') { violation('printscreen'); try { navigator.clipboard.writeText(''); } catch (_) {} e.preventDefault(); return; }
  if (k === 'f12' || ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i','j','c'].includes(k))) { e.preventDefault(); violation('devtools'); return; }
  if ((e.ctrlKey || e.metaKey) && ['c','x','v','a','p','s','u','f'].includes(k)) { e.preventDefault(); violation('shortcut'); }
};
const onVis = () => { if (document.visibilityState === 'hidden') violation('tab-hidden'); };
const onBlur = () => setTimeout(() => { if (document.visibilityState === 'visible' && !document.hasFocus()) violation('blur'); }, 300);
const onFs = () => { if (EX.active && !document.fullscreenElement && document.fullscreenEnabled) { violation('fullscreen-exit'); $('guard').classList.remove('hide'); } };
const onCtx = e => { if (EX.active) { e.preventDefault(); } };
$('guardBtn').onclick = async () => { try { await document.documentElement.requestFullscreen(); } catch (e) {} $('guard').classList.add('hide'); };
function armGuards() {
  ['copy','cut','paste','selectstart','dragstart'].forEach(t => document.addEventListener(t, block, true));
  document.addEventListener('contextmenu', onCtx, true); document.addEventListener('keydown', onKey, true);
  document.addEventListener('visibilitychange', onVis); window.addEventListener('blur', onBlur);
  document.addEventListener('fullscreenchange', onFs);
  window.onbeforeunload = () => EX.active ? 'Bạn đang làm bài thi.' : undefined;
  // Watermark họ tên + MSSV (chống phát tán ảnh chụp đề)
  const txt = `${ME.mssv} · ${ME.full_name}`.replace(/[<&>"]/g, '');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='360' height='200'><text x='10' y='120' transform='rotate(-22 180 100)' font-family='Inter,Arial' font-size='18' fill='%23c8372d'>${encodeURIComponent(txt)}</text></svg>`;
  wm = document.createElement('div'); wm.className = 'watermark'; wm.style.backgroundImage = `url("data:image/svg+xml;utf8,${svg}")`; document.body.appendChild(wm);
}
function disarmGuards() {
  ['copy','cut','paste','selectstart','dragstart'].forEach(t => document.removeEventListener(t, block, true));
  document.removeEventListener('contextmenu', onCtx, true); document.removeEventListener('keydown', onKey, true);
  document.removeEventListener('visibilitychange', onVis); window.removeEventListener('blur', onBlur);
  document.removeEventListener('fullscreenchange', onFs); window.onbeforeunload = null;
  wm && wm.remove(); wm = null; $('guard').classList.add('hide');
}

// ---------- Result ----------
async function viewResult(id) {
  app.innerHTML = '<p class="loading">Đang tải kết quả…</p>';
  const r = await rpc('get_result', { p_attempt: id });
  const parts = r.parts || [];
  app.innerHTML = `<section class="wrapn"><div class="card rcard">
      <div><div class="score">${r.score ?? 0}<small>/${r.total ?? 0}</small></div>
      <div class="rmeta"><b>${esc(r.student.full_name)}</b> · ${esc(r.student.mssv)} · ${esc(r.student.class_name || '')}<br>${esc(r.title)} · ${r.mode === 'exam' ? 'Bài thi' : 'Luyện tập'}${r.auto_submitted ? ' · tự động nộp' : ''}<br>
      Bắt đầu ${fmtDT(r.started_at)} · Nộp ${fmtDT(r.submitted_at)}${r.mode === 'exam' ? `<br>Số lần vi phạm ghi nhận: <b>${r.violations}</b>` : ''}</div></div>
      <div class="bars">${parts.map(p => `<div class="bar"><label>${esc(p.part)}<span>${p.right}/${p.total} câu</span></label><div class="track"><div class="fill" style="width:${p.total ? (p.right / p.total * 100).toFixed(1) : 0}%"></div></div></div>`).join('')}</div></div>
    <div class="actions">${r.key && r.content ? '<button class="btn pri" id="rv">Xem lại bài và đáp án</button>' : ''}<button class="btn" id="bk">${ME.role === 'teacher' && r.student.mssv !== ME.mssv ? 'Về bảng kết quả' : 'Về danh sách đề'}</button></div>
    ${!r.key ? '<p class="rmeta">Giáo viên chưa mở xem đáp án cho bài thi này.</p>' : ''}</section>`;
  $('bk').onclick = () => go(ME.role === 'teacher' && r.student.mssv !== ME.mssv ? 'admin-results' : 'home', r.test_id);
  if ($('rv')) $('rv').onclick = () => {
    const { pages, qIndex } = buildPages(r.content, r.seed, r.shuffle);
    Object.assign(EX, { audioList: ((r.content && r.content.audio) || []).filter(okSrc), active: false, mode: 'review', attemptId: r.attempt_id, title: r.title + ' — ' + r.student.mssv, pages, qIndex, page: 0, key: r.key, answers: r.answers || {}, checked: {}, notes: r.notes || {} });
    VIEW = 'review'; renderTestShell(); gotoPage(0);
  };
}

// ---------- Teacher: students ----------
let STU = [];
async function viewStudents() {
  app.innerHTML = `<div class="wrapn"><h1 class="h1">Quản lý sinh viên</h1><p class="lead">Duyệt tài khoản mới, khóa tài khoản, đặt lại mật khẩu.</p>
    <div class="stats" id="sst"></div>
    <div class="toolbar"><label class="field">Trạng thái<select id="fSt"><option value="">Tất cả</option><option value="pending">Chờ duyệt</option><option value="active">Đang hoạt động</option><option value="locked">Bị khóa</option></select></label>
      <label class="field">Lớp<select id="fCl"><option value="">Tất cả</option></select></label>
      <label class="field">Tìm<input id="fQ" placeholder="MSSV hoặc họ tên"></label>
      <button class="btn sm pri" id="bulk">Duyệt các SV đã chọn</button></div>
    <div class="scroll"><table class="t stack"><thead><tr><th><input type="checkbox" id="all" aria-label="Chọn tất cả"></th><th>MSSV</th><th>Họ tên</th><th>Lớp</th><th>Vai trò</th><th>Trạng thái</th><th>Đăng ký</th><th>Thao tác</th></tr></thead><tbody id="sb"></tbody></table></div></div>`;
  const { data, error } = await sb.from('profiles').select('*').order('created_at', { ascending: false });
  if (error) throw error; STU = data;
  const classes = [...new Set(STU.map(s => s.class_name).filter(Boolean))].sort();
  $('fCl').innerHTML += classes.map(c => `<option>${esc(c)}</option>`).join('');
  const cnt = s => STU.filter(x => x.status === s && x.role === 'student').length;
  $('sst').innerHTML = `<div><b>${STU.filter(x => x.role === 'student').length}</b><span>Sinh viên</span></div><div><b>${cnt('pending')}</b><span>Chờ duyệt</span></div><div><b>${cnt('active')}</b><span>Đang hoạt động</span></div><div><b>${cnt('locked')}</b><span>Bị khóa</span></div>`;
  if (cnt('pending')) $('fSt').value = 'pending';
  const draw = () => {
    const st = $('fSt').value, cl = $('fCl').value, q = $('fQ').value.trim().toLowerCase();
    const rows = STU.filter(s => (!st || s.status === st) && (!cl || s.class_name === cl) && (!q || (s.mssv + ' ' + s.full_name).toLowerCase().includes(q)));
    const stName = { pending: '<span class="chip warn">Chờ duyệt</span>', active: '<span class="chip ok">Hoạt động</span>', locked: '<span class="chip red">Bị khóa</span>' };
    $('sb').innerHTML = rows.map(s => `<tr><td data-l="Chọn">${s.status === 'pending' ? `<input type="checkbox" class="pick" value="${s.id}" aria-label="Chọn ${esc(s.mssv)}">` : ''}</td><td data-l="MSSV">${esc(s.mssv)}</td><td data-l="Họ tên">${esc(s.full_name)}</td><td data-l="Lớp">${esc(s.class_name || '')}</td>
      <td data-l="Vai trò">${s.role === 'teacher' ? 'Giáo viên' : 'Sinh viên'}</td><td data-l="Trạng thái">${stName[s.status]}</td><td class="nw" data-l="Đăng ký">${fmtDT(s.created_at)}</td>
      <td data-l="Thao tác"><div class="acts">${s.id === ME.id ? '<span class="meta">(bạn)</span>' : `
        ${s.status !== 'active' ? `<button class="btn sm pri" data-act="active" data-id="${s.id}">${s.status === 'pending' ? 'Duyệt' : 'Mở khóa'}</button>` : `<button class="btn sm ghost" data-act="locked" data-id="${s.id}">Khóa</button>`}
        <button class="btn sm ghost" data-act="pw" data-id="${s.id}">Đặt lại MK</button>
        <button class="btn sm ghost" data-act="edit" data-id="${s.id}">Sửa</button>`}</div></td></tr>`).join('') || `<tr><td colspan="8"><div class="empty">Không có tài khoản phù hợp.</div></td></tr>`;
  };
  ['fSt','fCl'].forEach(i => $(i).onchange = draw); $('fQ').oninput = draw; draw();
  $('all').onchange = e => document.querySelectorAll('.pick').forEach(c => c.checked = e.target.checked);
  $('bulk').onclick = async () => {
    const ids = [...document.querySelectorAll('.pick:checked')].map(c => c.value);
    if (!ids.length) return toast('Chưa chọn sinh viên nào.');
    const { error } = await sb.from('profiles').update({ status: 'active' }).in('id', ids);
    if (error) return toast(errMsg(error), true);
    toast(`Đã duyệt ${ids.length} tài khoản.`); viewStudents();
  };
  $('sb').onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b) return; const s = STU.find(x => x.id === b.dataset.id);
    if (b.dataset.act === 'pw') {
      const p = await promptBox('Đặt lại mật khẩu', `Sinh viên ${s.full_name} (${s.mssv}).`, 'Mật khẩu mới (tối thiểu 6 ký tự)');
      if (!p) return; try { await rpc('admin_set_password', { p_user: s.id, p_password: p }); toast('Đã đặt lại mật khẩu. Hãy báo mật khẩu mới cho sinh viên.'); } catch (err) { toast(errMsg(err), true); }
      return;
    }
    if (b.dataset.act === 'edit') {
      modal(`<h3>Sửa thông tin</h3><label class="field">MSSV (hiển thị)<input id="eM" value="${esc(s.mssv)}"></label><label class="field">Họ tên<input id="eN" value="${esc(s.full_name)}"></label><label class="field">Lớp<input id="eC" value="${esc(s.class_name || '')}"></label>
        <label class="field">Vai trò<select id="eR"><option value="student">Sinh viên</option><option value="teacher" ${s.role === 'teacher' ? 'selected' : ''}>Giáo viên</option></select></label>
        <p style="font-size:13px">Lưu ý: tên đăng nhập vẫn là MSSV lúc đăng ký.</p><div class="row"><button class="btn ghost" id="mNo">Hủy</button><button class="btn pri" id="mOk">Lưu</button></div>`, close => {
        $('mNo').onclick = close;
        $('mOk').onclick = async () => { const { error } = await sb.from('profiles').update({ mssv: $('eM').value.trim().toUpperCase(), full_name: $('eN').value.trim(), class_name: $('eC').value.trim(), role: $('eR').value }).eq('id', s.id); close(); error ? toast(errMsg(error), true) : (toast('Đã lưu.'), viewStudents()); };
      });
      return;
    }
    const { error } = await sb.from('profiles').update({ status: b.dataset.act }).eq('id', s.id);
    error ? toast(errMsg(error), true) : (toast(b.dataset.act === 'active' ? 'Đã kích hoạt tài khoản.' : 'Đã khóa tài khoản.'), viewStudents());
  };
}

// ---------- Teacher: tests ----------
const toLocalInput = d => { if (!d) return ''; const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
async function viewTests() {
  app.innerHTML = `<div class="wrapn"><h1 class="h1">Quản lý đề thi</h1><p class="lead">Nạp đề từ file JSON, bật/tắt chế độ luyện tập hoặc thi, đặt giờ mở đề và số lượt thi.</p>
    <div class="card" style="margin-bottom:18px"><div class="toolbar" style="margin:0"><label class="field">Nạp đề mới (file .json)<input type="file" id="up" accept=".json,application/json"></label><span class="meta" id="upMsg"></span></div></div>
    <div id="tl"><p class="loading">Đang tải…</p></div></div>`;
  $('up').onchange = importTest;
  const { data, error } = await sb.from('tests').select('id,title,exam_type,skill,duration_min,question_count,published,allow_practice,allow_exam,max_attempts,max_violations,open_at,close_at,show_answers,shuffle,sort_order,updated_at').order('sort_order').order('created_at');
  if (error) throw error;
  if (!data.length) { $('tl').innerHTML = '<div class="empty">Chưa có đề. Hãy nạp file đề .json.</div>'; return; }
  $('tl').innerHTML = data.map(t => `<div class="card" style="margin-bottom:14px" data-id="${esc(t.id)}">
    <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;justify-content:space-between">
      <div><div class="chips"><span class="chip red">${esc(t.exam_type)}</span>${t.skill ? `<span class="chip">${esc(t.skill)}</span>` : ''}${t.published ? '<span class="chip ok">Đang hiển thị</span>' : '<span class="chip">Ẩn</span>'}${t.allow_exam ? '<span class="chip warn">Chế độ thi</span>' : t.allow_practice ? '<span class="chip">Luyện tập</span>' : ''}</div>
        <h3 style="margin:8px 0 2px">${esc(t.title)}</h3><div class="meta">Mã đề: ${esc(t.id)} · ${t.question_count} câu · ${t.duration_min} phút</div></div>
      <div class="acts" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm ghost" data-a="res">Kết quả</button><button class="btn sm ghost" data-a="del">Xóa đề</button></div></div>
    <form class="settings" data-form>
      <label class="check"><input type="checkbox" name="published" ${t.published ? 'checked' : ''}> Hiển thị cho sinh viên</label>
      <label class="check"><input type="checkbox" name="allow_practice" ${t.allow_practice ? 'checked' : ''}> Cho luyện tập</label>
      <label class="check"><input type="checkbox" name="allow_exam" ${t.allow_exam ? 'checked' : ''}> Mở chế độ thi <small style="color:var(--mute)">(khi bật, luyện tập tạm khóa)</small></label>
      <label class="check"><input type="checkbox" name="show_answers" ${t.show_answers ? 'checked' : ''}> Cho xem đáp án sau khi thi</label>
      <label class="check"><input type="checkbox" name="shuffle" ${t.shuffle ? 'checked' : ''}> Trộn câu & đáp án khi thi</label>
      <label class="field">Tên đề<input name="title" value="${esc(t.title)}"></label>
      <label class="field">Loại đề (tab hiển thị)<select name="exam_type"><option value="TOEIC" ${!/aptis/i.test(t.exam_type || '') ? 'selected' : ''}>TOEIC</option><option value="Aptis" ${/aptis/i.test(t.exam_type || '') ? 'selected' : ''}>APTIS</option></select></label>
      <label class="field">Thời gian (phút)<input name="duration_min" type="number" min="1" value="${t.duration_min}"></label>
      <label class="field">Số lượt thi tối đa<input name="max_attempts" type="number" min="0" value="${t.max_attempts}"><small>0 = không giới hạn</small></label>
      <label class="field">Vi phạm tối đa<input name="max_violations" type="number" min="0" value="${t.max_violations}"><small>Vượt quá thì tự nộp bài; 0 = chỉ ghi nhận</small></label>
      <label class="field">Mở đề lúc<input name="open_at" type="datetime-local" value="${toLocalInput(t.open_at)}"></label>
      <label class="field">Đóng đề lúc<input name="close_at" type="datetime-local" value="${toLocalInput(t.close_at)}"></label>
      <label class="field">Thứ tự hiển thị<input name="sort_order" type="number" value="${t.sort_order}"></label>
      <div style="display:flex;align-items:end"><button class="btn pri" type="submit">Lưu cài đặt</button></div>
    </form></div>`).join('');
  $('tl').onsubmit = async e => {
    e.preventDefault(); const f = e.target, id = f.closest('[data-id]').dataset.id, v = n => f.elements[n];
    const row = { published: v('published').checked, allow_practice: v('allow_practice').checked, allow_exam: v('allow_exam').checked, show_answers: v('show_answers').checked, shuffle: v('shuffle').checked,
      title: v('title').value.trim(), exam_type: v('exam_type').value, duration_min: +v('duration_min').value || 1, max_attempts: +v('max_attempts').value || 0, max_violations: +v('max_violations').value || 0,
      open_at: v('open_at').value ? new Date(v('open_at').value).toISOString() : null, close_at: v('close_at').value ? new Date(v('close_at').value).toISOString() : null,
      sort_order: +v('sort_order').value || 0, updated_at: new Date().toISOString() };
    const { error } = await sb.from('tests').update(row).eq('id', id);
    error ? toast(errMsg(error), true) : (toast('Đã lưu cài đặt.'), viewTests());
  };
  $('tl').onclick = async e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const id = b.closest('[data-id]').dataset.id;
    if (b.dataset.a === 'res') return go('admin-results', id);
    if (b.dataset.a === 'del' && await confirmBox('Xóa đề này?', 'Toàn bộ đáp án và kết quả làm bài của đề cũng bị xóa. Không thể hoàn tác.', 'Xóa đề')) {
      const { error } = await sb.from('tests').delete().eq('id', id); error ? toast(errMsg(error), true) : (toast('Đã xóa đề.'), viewTests());
    }
  };
}
async function importTest(e) {
  const f = e.target.files[0]; if (!f) return; $('upMsg').textContent = 'Đang nạp…';
  try {
    const j = JSON.parse(await f.text());
    if (j.format !== 'onthi-test-v1' || !j.test || !j.key) throw new Error('File không đúng định dạng đề (onthi-test-v1).');
    const t = j.test, qs = (t.content.sections || []).flatMap(s => (s.groups || []).flatMap(g => g.questions || []));
    const missing = qs.filter(q => !j.key[q.n]).map(q => q.n);
    if (missing.length) throw new Error('Thiếu đáp án các câu: ' + missing.slice(0, 10).join(', '));
    const { data: exist } = await sb.from('tests').select('id').eq('id', t.id).maybeSingle();
    if (exist && !await confirmBox('Đề đã tồn tại', `Mã đề "${t.id}" đã có. Ghi đè nội dung và đáp án? (giữ nguyên cài đặt và kết quả cũ)`, 'Ghi đè')) { $('upMsg').textContent = ''; return; }
    const row = { id: t.id, title: t.title, exam_type: t.exam_type || 'TOEIC', skill: t.skill || null, content: t.content, question_count: qs.length, updated_at: new Date().toISOString() };
    if (!exist) row.duration_min = t.duration_min || 60;
    const r1 = exist ? await sb.from('tests').update(row).eq('id', t.id) : await sb.from('tests').insert(row);
    if (r1.error) throw r1.error;
    let r2 = await sb.from('test_keys').upsert({ test_id: t.id, key: j.key, notes: j.notes || {} });
    if (r2.error && /notes/i.test(r2.error.message || '')) {   // CSDL chưa cập nhật v2
      r2 = await sb.from('test_keys').upsert({ test_id: t.id, key: j.key });
      if (!r2.error && j.notes) toast('Đã nạp đề nhưng CHƯA nạp phần giải thích: hãy chạy file update_v2_giai_thich.sql trong Supabase rồi nạp lại.', true);
    }
    if (r2.error) throw r2.error;
    const nNotes = j.notes ? Object.keys(j.notes).length : 0;
    toast(`Đã nạp đề "${t.title}" (${qs.length} câu${nNotes ? `, ${nNotes} ghi chú giải thích` : ''}). Đề đang ẩn — bật "Hiển thị" để sinh viên thấy.`); viewTests();
  } catch (err) { $('upMsg').textContent = ''; toast(errMsg(err), true); }
}

// ---------- Teacher: results ----------
async function viewResults(testId) {
  const { data: tests, error } = await sb.from('tests').select('id,title,question_count').order('sort_order').order('created_at');
  if (error) throw error;
  testId = testId || (tests[0] && tests[0].id);
  app.innerHTML = `<div class="wrapn"><h1 class="h1">Kết quả làm bài</h1>
    <div class="toolbar"><label class="field">Đề<select id="rT">${tests.map(t => `<option value="${esc(t.id)}" ${t.id === testId ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}</select></label>
      <label class="field">Chế độ<select id="rM"><option value="exam">Bài thi</option><option value="practice">Luyện tập</option><option value="">Tất cả</option></select></label>
      <label class="field">Lớp<select id="rC"><option value="">Tất cả</option></select></label>
      <label class="field">Tìm<input id="rQ" placeholder="MSSV hoặc họ tên"></label>
      <button class="btn sm" id="csv">Xuất Excel (CSV)</button></div>
    <div class="stats" id="rs"></div><div id="rb"><p class="loading">Đang tải…</p></div></div>`;
  if (!testId) { $('rb').innerHTML = '<div class="empty">Chưa có đề.</div>'; return; }
  const { data, error: e2 } = await sb.from('attempts').select('id,user_id,mode,started_at,submitted_at,score,total,part_scores,violations,violation_log,auto_submitted,profiles(mssv,full_name,class_name)').eq('test_id', testId).order('started_at', { ascending: false });
  if (e2) throw e2;
  const classes = [...new Set(data.map(a => a.profiles && a.profiles.class_name).filter(Boolean))].sort();
  $('rC').innerHTML += classes.map(c => `<option>${esc(c)}</option>`).join('');
  let rows = [];
  const draw = () => {
    const m = $('rM').value, c = $('rC').value, q = $('rQ').value.trim().toLowerCase();
    rows = data.filter(a => (!m || a.mode === m) && (!c || (a.profiles && a.profiles.class_name === c)) && (!q || ((a.profiles?.mssv || '') + ' ' + (a.profiles?.full_name || '')).toLowerCase().includes(q)));
    const sub = rows.filter(a => a.submitted_at), sc = sub.map(a => a.score);
    $('rs').innerHTML = `<div><b>${sub.length}</b><span>Bài đã nộp</span></div><div><b>${rows.length - sub.length}</b><span>Đang làm / chưa nộp</span></div><div><b>${sc.length ? (sc.reduce((a, b) => a + b, 0) / sc.length).toFixed(1) : '–'}</b><span>Điểm trung bình</span></div><div><b>${sc.length ? Math.max(...sc) + ' / ' + Math.min(...sc) : '–'}</b><span>Cao nhất / thấp nhất</span></div>`;
    $('rb').innerHTML = rows.length ? `<div class="scroll"><table class="t stack"><thead><tr><th>MSSV</th><th>Họ tên</th><th>Lớp</th><th>Chế độ</th><th>Bắt đầu</th><th>Nộp</th><th class="num">Điểm</th><th>Theo phần</th><th class="num">Vi phạm</th><th>Thao tác</th></tr></thead><tbody>${rows.map(a => `<tr>
      <td data-l="MSSV">${esc(a.profiles?.mssv)}</td><td data-l="Họ tên">${esc(a.profiles?.full_name)}</td><td data-l="Lớp">${esc(a.profiles?.class_name || '')}</td><td data-l="Chế độ">${a.mode === 'exam' ? 'Thi' : 'Luyện tập'}</td>
      <td class="nw" data-l="Bắt đầu">${fmtDT(a.started_at)}</td><td class="nw" data-l="Nộp">${a.submitted_at ? fmtDT(a.submitted_at) + (a.auto_submitted ? ' (tự động)' : '') : '<span class="chip warn">Chưa nộp</span>'}</td>
      <td class="num" data-l="Điểm">${a.score != null ? `<b>${a.score}</b>/${a.total}` : ''}</td><td data-l="Theo phần">${(a.part_scores || []).map(p => `${esc(p.part)}: ${p.right}/${p.total}`).join(' · ')}</td>
      <td class="num" data-l="Vi phạm">${a.violations ? `<button class="btn sm ghost" data-v="${a.id}">${a.violations}</button>` : '0'}</td>
      <td data-l="Thao tác"><div class="acts">${a.submitted_at ? `<button class="btn sm ghost" data-r="${a.id}">Xem bài</button>` : ''}<button class="btn sm ghost" data-d="${a.id}">Cho làm lại</button></div></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Chưa có lượt làm bài.</div>';
  };
  ['rT'].forEach(i => $(i).onchange = () => viewResults($('rT').value));
  ['rM','rC'].forEach(i => $(i).onchange = draw); $('rQ').oninput = draw; draw();
  $('rb').onclick = async e => {
    const r = e.target.closest('[data-r]'), d = e.target.closest('[data-d]'), v = e.target.closest('[data-v]');
    if (r) return go('result', r.dataset.r);
    if (v) { const a = data.find(x => x.id === v.dataset.v); return modal(`<h3>Nhật ký vi phạm</h3><p>${esc(a.profiles?.full_name)} · ${esc(a.profiles?.mssv)}</p><div class="scroll"><table class="t"><thead><tr><th>Thời điểm</th><th>Hành vi</th></tr></thead><tbody>${(a.violation_log || []).map(x => `<tr><td class="nw">${new Date(x.t).toLocaleTimeString('vi-VN')}</td><td>${esc(kindName(x.k))}</td></tr>`).join('')}</tbody></table></div><div class="row"><button class="btn pri" id="mOk">Đóng</button></div>`, close => $('mOk').onclick = close); }
    if (d && await confirmBox('Cho làm lại?', 'Lượt làm bài này sẽ bị xóa (kể cả điểm), sinh viên được làm lại thêm một lượt.', 'Xóa lượt làm')) {
      const { error } = await sb.from('attempts').delete().eq('id', d.dataset.d); error ? toast(errMsg(error), true) : (toast('Đã xóa lượt làm bài.'), viewResults(testId));
    }
  };
  $('csv').onclick = () => {
    const head = ['MSSV','Họ tên','Lớp','Chế độ','Bắt đầu','Nộp','Điểm','Tổng','Theo phần','Vi phạm'];
    const lines = [head, ...rows.map(a => [a.profiles?.mssv, a.profiles?.full_name, a.profiles?.class_name, a.mode === 'exam' ? 'Thi' : 'Luyện tập', fmtDT(a.started_at), fmtDT(a.submitted_at), a.score ?? '', a.total ?? '', (a.part_scores || []).map(p => `${p.part}: ${p.right}/${p.total}`).join('; '), a.violations])];
    const csv = '﻿' + lines.map(r => r.map(x => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const aEl = document.createElement('a'); aEl.href = url; aEl.download = `ket-qua-${testId}.csv`; document.body.appendChild(aEl); aEl.click(); aEl.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
}

// ---------- Boot ----------
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT' && !EX.active) { ME = null; go('login'); } });
(async () => {
  try { await loadMe(); } catch (e) { ME = null; }
  if (!ME) return go('login');
  go(ME.role === 'teacher' && ME.status === 'active' ? 'admin-students' : 'home');
})();
// ---------- Cài ứng dụng lên điện thoại (PWA) ----------
(() => {
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  const btn = $('installBtn'); if (!btn) return;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) return;                                   // đang chạy như app rồi
  const ua = navigator.userAgent, isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let deferred = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; btn.classList.remove('hide'); });
  window.addEventListener('appinstalled', () => { btn.classList.add('hide'); toast('Đã cài ứng dụng. Mở biểu tượng "Luyện thi" trên màn hình chính.'); });
  if (isIOS) btn.classList.remove('hide');
  btn.onclick = async () => {
    if (deferred) { deferred.prompt(); const r = await deferred.userChoice; if (r.outcome === 'accepted') btn.classList.add('hide'); deferred = null; return; }
    const close = modal(`<h3>Cài ứng dụng lên điện thoại</h3>${isIOS
      ? '<ol class="steps"><li>Mở trang này bằng <b>Safari</b>.</li><li>Bấm nút <b>Chia sẻ</b> (ô vuông có mũi tên ↑) ở thanh dưới cùng.</li><li>Kéo xuống, chọn <b>Thêm vào MH chính</b> (Add to Home Screen) → <b>Thêm</b>.</li></ol>'
      : '<ol class="steps"><li>Mở trang này bằng <b>Chrome</b>.</li><li>Bấm nút <b>⋮</b> ở góc trên bên phải.</li><li>Chọn <b>Cài đặt ứng dụng</b> hoặc <b>Thêm vào màn hình chính</b>.</li></ol>'}
      <p>Sau đó mở biểu tượng <b>Luyện thi</b> trên màn hình chính để vào học như một ứng dụng.</p><div class="row"><button class="btn pri" id="mOk">Đã hiểu</button></div>`,
      () => { $('mOk').onclick = () => close(); });
  };
})();
})();
