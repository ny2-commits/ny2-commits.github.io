// Record 공통 코드 — index.html(사이트)과 widget.html(위젯)이 함께 써요.
// 여기만 고치면 두 화면에 똑같이 반영돼요.

// ---------- 대한민국 공휴일 ----------
// 새 연도는 아래에 한 덩어리만 추가하면 돼요. 예: 2028: { '01-01': '신정', ... }
// (기준: 우주항공청 월력요항 · 관공서의 공휴일에 관한 규정)
const HOLIDAYS_BY_YEAR = {
    2025: {
      '01-01': '신정',
      '01-27': '임시공휴일',
      '01-28': '설날 연휴',
      '01-29': '설날',
      '01-30': '설날 연휴',
      '03-01': '삼일절',
      '03-03': '대체공휴일 (삼일절)',
      '05-05': '어린이날 · 부처님오신날',
      '05-06': '대체공휴일 (어린이날·부처님오신날)',
      '06-03': '제21대 대통령선거',
      '06-06': '현충일',
      '08-15': '광복절',
      '10-03': '개천절',
      '10-05': '추석 연휴',
      '10-06': '추석',
      '10-07': '추석 연휴',
      '10-08': '대체공휴일 (추석)',
      '10-09': '한글날',
      '12-25': '크리스마스 (기독탄신일)'
    },
    2026: {
      '01-01': '신정',
      '02-16': '설날 연휴',
      '02-17': '설날',
      '02-18': '설날 연휴',
      '03-01': '삼일절',
      '03-02': '대체공휴일 (삼일절)',
      '05-01': '노동절',
      '05-05': '어린이날',
      '05-24': '부처님오신날',
      '05-25': '대체공휴일 (부처님오신날)',
      '06-03': '제9회 전국동시지방선거',
      '06-06': '현충일',
      '07-17': '제헌절',
      '08-15': '광복절',
      '08-17': '대체공휴일 (광복절)',
      '09-24': '추석 연휴',
      '09-25': '추석',
      '09-26': '추석 연휴',
      '10-03': '개천절',
      '10-05': '대체공휴일 (개천절)',
      '10-09': '한글날',
      '12-25': '크리스마스 (기독탄신일)'
    },
    2027: {
      '01-01': '신정',
      '02-06': '설날 연휴',
      '02-07': '설날',
      '02-08': '설날 연휴',
      '02-09': '대체공휴일 (설날)',
      '03-01': '삼일절',
      '05-01': '노동절',
      '05-03': '대체공휴일 (노동절)',
      '05-05': '어린이날',
      '05-13': '부처님오신날',
      '06-06': '현충일',
      '07-17': '제헌절',
      '07-19': '대체공휴일 (제헌절)',
      '08-15': '광복절',
      '08-16': '대체공휴일 (광복절)',
      '09-14': '추석 연휴',
      '09-15': '추석',
      '09-16': '추석 연휴',
      '10-03': '개천절',
      '10-04': '대체공휴일 (개천절)',
      '10-09': '한글날',
      '10-11': '대체공휴일 (한글날)',
      '12-25': '크리스마스 (기독탄신일)',
      '12-27': '대체공휴일 (크리스마스)'
    }
};
const HOLIDAYS = Object.fromEntries(Object.entries(HOLIDAYS_BY_YEAR).flatMap(([y, list]) => Object.entries(list).map(([md, n]) => [`${y}-${md}`, n])));

// ---------- 날짜 (대한민국 기준) ----------
function seoulToday() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const g = t => p.find(x => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}
const pad = n => String(n).padStart(2, '0');
const ds = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return { y, m: m - 1, d, w: new Date(y, m - 1, d).getDay() }; };
const dayNum = s => { const p = parse(s); return Date.UTC(p.y, p.m, p.d) / 86400000; };
const short = s => { const p = parse(s); return `${p.m + 1}.${p.d}`; };
const shiftDate = (d, n) => { const p = parse(d), x = new Date(p.y, p.m, p.d + n); return ds(x.getFullYear(), x.getMonth(), x.getDate()); };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ---------- 저장소 (브라우저 안의 IndexedDB) ----------
let dbp = null;
function openDB() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('my-record-book', 2);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
// 브라우저가 디스크가 부족할 때 이 사이트 기록을 지우지 않도록 요청해요 (한 번 허용되면 계속 유지)
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persisted().then(ok => { if (!ok) navigator.storage.persist(); }).catch(() => {});
}

// ---------- 반복 일정 ----------
function occursOn(s, date) {
  if (!s.repeat) return s.date <= date && (s.end || s.date) >= date;
  if (date < s.date) return false;
  if (s.repeat.until && date > s.repeat.until) return false;
  if ((s.skip || []).includes(date)) return false;
  const p = parse(date);
  switch (s.repeat.freq) {
    case 'daily': return true;
    case 'weekly': return s.repeat.days.includes(p.w);
    case 'biweekly': {
      const wk = x => Math.floor((dayNum(x) - parse(x).w) / 7);
      return s.repeat.days.includes(p.w) && (wk(date) - wk(s.date)) % 2 === 0;
    }
    case 'monthly': return p.d === parse(s.date).d;
  }
  return false;
}
function nextOccurrence(s, from) {
  let d = from > s.date ? from : s.date;
  for (let i = 0; i < 800; i++) {
    if (s.repeat.until && d > s.repeat.until) return null;
    if (occursOn(s, d)) return d;
    d = shiftDate(d, 1);
  }
  return null;
}
function occursIn(s, start, end) {
  if (!s.repeat) return s.date <= end && (s.end || s.date) >= start;
  const n = nextOccurrence(s, start); return !!n && n <= end;
}
