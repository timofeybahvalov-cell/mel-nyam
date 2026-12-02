/**
 * «Мел-Ням» — онлайн-таблица рекордов и уровни игроков.
 *
 * Этот файл целиком вставляется в редактор Apps Script, открытый из Google Таблицы
 * (меню «Расширения» → «Apps Script»), и публикуется как веб-приложение
 * («Начать развёртывание» → «Новое развёртывание» → тип «Веб-приложение»,
 *  «Запуск от имени: Я», «У кого есть доступ: Все»).
 * Листы «records», «levels», «users», «saves» и «support» скрипт создаёт сам при первом обращении.
 * Как всё это сделать по шагам (и как перейти на новую версию) — в файле ONLINE_SETUP.md.
 *
 * С версии 0.4 здесь же: аккаунты игроков (ник + пароль), список «кто в сети» и команды админки.
 * С версии 0.5: прогресс игрока хранится в его аккаунте (лист «saves»), переписка с поддержкой
 * (лист «support») и значки игроков (столбец «badge» на листе «users»).
 * С версии 0.6: «Город Мелстроев». У каждого аккаунта есть дом: номер участка, вид дома и счётчик гостей
 * лежат на листе «users» (столбцы «plot», «look», «visits»), а обстановка дома и «Мой говорящий Мел» —
 * на листе «saves» (столбцы «rev6», «data6»). Новые столбцы скрипт добавляет сам.
 * С версии 0.7: голосования (листы «polls» и «votes»), подарки создателя игры (столбец «gift» на листе «users»),
 * сообщения «всем игрокам» (на листе «support», номер игрока «*») и правка чужих уровней из админки.
 * С версии 0.8: один аккаунт — одно и то же на всех устройствах. В ответе «я здесь» игра получает номера сохранений аккаунта
 * и сама подгружает новое, если играли на другом устройстве; новые части сохранения (адвент-календарь, вторая глава,
 * свои скины Мела) не пропадают, если их перезаписала старая версия игры. Новых листов и столбцов нет.
 *   • Пароли игроков в таблицу не попадают: игра присылает только их SHA-256, а на листе «users»
 *     хранится хеш от этого хеша с «солью». Узнать пароль по таблице нельзя.
 *   • Админка (MelNyamAdmin.exe) работает только с паролем админки. Его создаёт функция
 *     melAdminPassword(): выбери её в редакторе Apps Script и нажми «Выполнить» — пароль появится
 *     в журнале выполнения. В таблице и в этом файле пароля нет, поэтому файл можно публиковать.
 *
 * Модерация: программой MelNyamAdmin.exe или прямо в таблице:
 *   • чтобы убрать чужой рекорд, удали его строку на листе «records»;
 *   • чтобы скрыть уровень игрока, впиши любой символ в столбец «hidden» на листе «levels»;
 *   • чтобы заблокировать игрока, впиши любой символ в столбец «banned» на листе «users».
 */
var SALT = 'mel-nyam/v2/4eKywka';   // тот же, что в игре (src/g_online.inc)
var PROTO = 9;                      // что умеет скрипт: игра узнаёт это по ответу на a=ping (9 — версия 0.9)
var KEEP_TAGS = 'vgyjn';                // V0.8: части сохранения, которых не знают игры до 0.8: если старая игра прислала сохранение без них, они остаются, как были
var SAVE_MAX = 6000;                // самое длинное сохранение игрока, символов
var HOME_MAX = 3000;                // самое длинное сохранение дома и говорящего Мела (V0.6), символов
var CITY_PAGE = 400;                // сколько домов города отдаётся за один запрос
var POLL_OPTS = 8;                  // самое большое число вариантов ответа в голосовании (V0.7)
var POLL_SHOW_DAYS = 3;             // сколько дней законченное голосование ещё видно игрокам
var BC_DAYS = 30;                   // сколько дней игроки видят сообщение «всем игрокам»
var BC_KEEP = 5;                    // ...и сколько последних таких сообщений
var MSG_LEN = 300;                  // самое длинное сообщение в поддержку, символов
var MSG_PER_MIN = 4;                // сообщений в поддержку от одного игрока за минуту
var MSG_PER_6H = 40;                // ...и за шесть часов
var BADGES = 3;                     // значки: 1 — создатель игры, 2 — модератор, 3 — друг игры
var MAX_TOKENS = 12;                // на скольких устройствах можно быть в аккаунте одновременно (V0.9: было 5; ключ, которым пользуются, больше не вытесняется новыми входами)
var REGS_PER_DAY = 300;             // сколько аккаунтов можно создать за сутки (защита от ботов)
var ONLINE_SEC = 150;               // игрок считается «в сети», если его игра откликалась не раньше, чем столько секунд назад
var TOP_N = 100;                    // сколько рекордов хранится на один уровень
var PAGE = 8;                       // уровней игроков на одной странице списка
var LEVELS_PER_DAY = 20;            // сколько уровней один игрок может опубликовать за сутки
var MAX_LEVELS = 5000;              // всего уровней игроков
var EXAM_FROM = 54;                 // встроенные уровни с этим номером и дальше — экзамены (10 звёзд)

// Корни слов, которые нельзя писать в нике и в названии уровня (ник заменяется на «Игрок», уровень не принимается).
var BAD = ['хуй', 'хуе', 'хуи', 'хуя', 'хую', 'пизд', 'ебат', 'ебан', 'ебуч', 'ебля', 'ебло', 'ебись', 'заеб', 'уеб', 'наеб', 'выеб', 'бляд', 'блят', 'сука', 'сучк',
           'мудак', 'мудил', 'гандон', 'гондон', 'пидор', 'пидар', 'педик', 'шлюх', 'говн', 'залуп', 'дроч', 'нигер', 'ниггер',
           'fuck', 'shit', 'bitch', 'cunt', 'nigg', 'pidor', 'pizd', 'blya', 'suka', 'ebat', 'whore', 'porn'];

function doGet(e) {
  var out;
  try { out = handleGet_((e && e.parameter) || {}); } catch (err) { out = 'err\tserver: ' + err; }
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  var out;
  try { out = handlePost_(String((e && e.postData && e.postData.contents) || '')); } catch (err) { out = 'err\tserver: ' + err; }
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.TEXT);
}

function handleGet_(p) {
  var a = String(p.a || '');
  if (a === 'top') return top_(String(p.l || ''));
  if (a === 'rep') return rep_(String(p.l || ''), String(p.p || ''));
  if (a === 'list') return list_(String(p.s || 'new'), parseInt(p.o, 10) || 0);
  if (a === 'lvl') return lvl_(parseInt(p.id, 10) || 0);
  if (a === 'hb') return hb_(p);
  if (a === 'mine') return mine_(String(p.u || ''), String(p.t || ''));
  if (a === 'load') return load_(String(p.u || ''), String(p.t || ''));
  if (a === 'mylv') return mylv_(String(p.u || ''), String(p.t || ''));
  if (a === 'city') return city_(parseInt(p.o, 10) || 0);
  if (a === 'house') return house_(parseInt(p.n, 10) || 0, String(p.u || ''));
  if (a === 'load6') return load6_(String(p.u || ''), String(p.t || ''));
  if (a === 'poll') return poll_(String(p.u || ''), String(p.t || ''));
  if (a === 'gift') return gift_(String(p.u || ''), String(p.t || ''));
  if (a === 'chat') return chat_(String(p.u || ''), String(p.k || ''), parseInt(p.after, 10) || 0, String(p.peek || '') === '1');
  if (a === 'time') return 'ok\t' + Math.floor(Date.now() / 1000);
  if (a === 'ping' || a === '') return 'ok\tmel-nyam\t' + PROTO;
  return 'err\tunknown';
}

function handlePost_(body) {
  var f = body.replace(/[\r\n]+$/, '').split('\t');
  if (f[0] === 'sub') return sub_(f, false);       // V0.2, V0.3: без аккаунта
  if (f[0] === 'sub2') return sub_(f, true);       // V0.4: от имени аккаунта
  if (f[0] === 'pub') return pub_(f, false);
  if (f[0] === 'pub2') return pub_(f, true);
  if (f[0] === 'reg') return reg_(f);
  if (f[0] === 'login') return login_(f);
  if (f[0] === 'ren') return ren_(f);
  if (f[0] === 'pw') return pw_(f);
  if (f[0] === 'out') return out_(f);
  if (f[0] === 'save') return save_(f);
  if (f[0] === 'save6') return save6_(f);
  if (f[0] === 'msg') return msg_(f);
  if (f[0] === 'vote') return vote_(f);
  if (f[0] === 'adm') return adm_(f);
  return 'err\tunknown';
}

/* ---------------------------------------------------------------- листы */
function sheet_(name, header, textCols) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    for (var i = 0; i < textCols.length; i++) sh.getRange(textCols[i]).setNumberFormat('@');   // текст остаётся текстом («007», «1-2»)
    sh.appendRow(header);
    sh.setFrozenRows(1);
  }
  return sh;
}
function recSheet_() { return sheet_('records', ['level', 'uid', 'nick', 'stars', 'ticks', 'replay', 'date'], ['A:C', 'F:F']); }
function lvlSheet_() { return sheet_('levels', ['id', 'uid', 'author', 'name', 'stars', 'bg', 'plays', 'date', 'hidden', 'data', 'replay'], ['B:D', 'I:K']); }
function userSheet_() {
  return sheet_('users', ['uid', 'nick', 'key', 'salt', 'hash', 'tokens', 'created', 'seen', 'where', 'ver', 'platform', 'banned', 'note', 'badge', 'plot', 'look', 'visits', 'gift'], ['A:F', 'I:I', 'L:M', 'R:R']);
}
function saveSheet_() { return sheet_('saves', ['uid', 'rev', 'date', 'data', 'rev6', 'data6'], ['A:A', 'D:D', 'F:F']); }
function pollSheet_() { return sheet_('polls', ['id', 'question', 'options', 'max', 'start', 'end', 'live'], ['B:C']); }
function voteSheet_() { return sheet_('votes', ['key', 'poll', 'uid', 'nick', 'picks', 'date'], ['A:E']); }
function supSheet_() { return sheet_('support', ['id', 'uid', 'nick', 'who', 'text', 'date', 'seen', 'key'], ['B:E', 'G:H']); }
function findRow_(sh, col, key) {    // номер первой строки, где в этом столбце стоит key, или 0
  var n = sh.getLastRow() - 1;
  if (n < 1) return 0;
  var v = sh.getRange(2, col, n, 1).getValues();
  for (var i = 0; i < n; i++) if (String(v[i][0]) === key) return i + 2;
  return 0;
}
function rows_(sh, cols) {
  var n = sh.getLastRow() - 1;
  return n < 1 ? [] : sh.getRange(2, 1, n, cols).getValues();
}

/* ---------------------------------------------------------------- подпись и проверки */
function utf8_(s) {
  var out = [];
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c >= 0xD800 && c < 0xDC00 && i + 1 < s.length) { c = 0x10000 + ((c - 0xD800) << 10) + (s.charCodeAt(++i) - 0xDC00); }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}
function fnv_(h, s) {
  var b = utf8_(s);
  for (var i = 0; i < b.length; i++) {
    h = (h ^ b[i]) >>> 0;
    h = (((h & 0xFFFF) * 16777619) + ((((h >>> 16) * 16777619) & 0xFFFF) * 65536)) % 4294967296;      // h * 16777619 по модулю 2^32
  }
  return h;
}
function sig_(parts) {               // всегда пять полей, как в игре
  var h = fnv_(2166136261, SALT);
  for (var i = 0; i < 5; i++) { h = fnv_(h, '|'); h = fnv_(h, parts[i] || ''); }
  return ('0000000' + h.toString(16)).slice(-8);
}
function pid_(uid, level) { return sig_(['p', String(uid), level, '', '']); }      // открытый номер записи: по нему нельзя узнать uid
function isBad_(s) {
  var t = String(s).toLowerCase().replace(/ё/g, 'е').replace(/[_\-\s.!?,]/g, '');
  t = t.replace(/0/g, 'о').replace(/3/g, 'з').replace(/1/g, 'и').replace(/4/g, 'ч').replace(/6/g, 'б');
  for (var i = 0; i < BAD.length; i++) if (t.indexOf(BAD[i]) >= 0) return true;
  return false;
}
function cleanNick_(s) {
  s = String(s || '');
  if (!/^[0-9A-Za-zА-Яа-яЁё_\-]{2,12}$/.test(s) || isBad_(s)) return 'Игрок';
  return s;
}
function cleanName_(s) {
  s = String(s || '').replace(/\s+/g, ' ').replace(/^ | $/g, '');
  if (!/^[0-9A-Za-zА-Яа-яЁё_\- !?.,]{2,20}$/.test(s) || isBad_(s)) return null;
  return s;
}
function replayInfo_(rep) {          // «тики_звёзды_шестнадцатеричные действия»
  var m = /^(\d{1,6})_(\d{1,2})_((?:[0-9a-f]{8}){0,1500})$/.exec(String(rep));
  if (!m) return null;
  var ticks = parseInt(m[1], 10), stars = parseInt(m[2], 10), last = 0;
  if (ticks < 1 || ticks > 131071 || stars > 10) return null;
  for (var i = 0; i < m[3].length; i += 8) {
    var t = parseInt(m[3].substr(i, 8), 16) >>> 15;
    if (t < last || t > ticks) return null;
    last = t;
  }
  return { ticks: ticks, stars: stars };
}
function better_(s1, t1, s2, t2) { return s1 > s2 || (s1 === s2 && t1 < t2); }
function levelOk_(level) { return /^(b\d\d-[0-9a-f]{4}|k\d\d-[0-9a-f]{4}|u\d{1,9})$/.test(level); }      // b: уровни главы 1, u: уровни игроков, k (V0.9): уровни главы 2 (локация и уровень)
function findLevelRow_(sh, id) {     // номер строки уровня игрока на листе или 0
  var n = sh.getLastRow() - 1;
  if (n < 1) return 0;
  var ids = sh.getRange(2, 1, n, 1).getValues();
  for (var i = 0; i < n; i++) if (Number(ids[i][0]) === id) return i + 2;
  return 0;
}

/* ---------------------------------------------------------------- рекорды */
function levelRecs_(all, level) {
  var out = [];
  for (var i = 0; i < all.length; i++) {
    if (String(all[i][0]) !== level) continue;
    out.push({ row: i + 2, uid: String(all[i][1]), nick: String(all[i][2]), stars: Number(all[i][3]) || 0, ticks: Number(all[i][4]) || 0 });
  }
  out.sort(function (a, b) { return b.stars - a.stars || a.ticks - b.ticks || a.row - b.row; });
  return out;
}
function top_(level) {
  if (!levelOk_(level)) return 'err\tlevel';
  var cache = CacheService.getScriptCache(), key = kTop_(level), hit = cache.get(key);
  if (hit) return hit;
  var U = usersSafe_(), all = levelRecs_(rows_(recSheet_(), 5), level), r = [], i;
  for (i = 0; i < all.length && r.length < TOP_N; i++) if (!isBanned_(U, all[i].uid)) r.push(all[i]);       // заблокированных в таблице не видно
  var n = r.length, out = ['ok\t' + n];
  for (i = 0; i < n; i++) out.push((i + 1) + '\t' + showNick_(U, r[i].uid, r[i].nick) + '\t' + r[i].stars + '\t' + r[i].ticks + '\t' + pid_(r[i].uid, level) + '\t' + badge_(U, r[i].uid));
  var text = out.join('\n');
  cache.put(key, text, 60);
  return text;
}
function rep_(level, p) {
  if (!levelOk_(level) || !/^[0-9a-f]{8}$/.test(p)) return 'err\tformat';
  var sh = recSheet_(), r = levelRecs_(rows_(sh, 5), level), U = usersSafe_();
  for (var i = 0; i < r.length; i++) {
    if (pid_(r[i].uid, level) !== p) continue;
    if (isBanned_(U, r[i].uid)) break;
    return 'ok\t' + showNick_(U, r[i].uid, r[i].nick) + '\t' + String(sh.getRange(r[i].row, 6).getValue());
  }
  return 'err\tnot found';
}
function sub_(f, v4) {               // sub, уровень, uid, ник, звёзды, тики, запись, подпись   |   sub2: вместо ника — ключ аккаунта
  if (f.length < 8) return 'err\tformat';
  var level = f[1], uid = f[2], nick, stars = parseInt(f[4], 10), ticks = parseInt(f[5], 10), rep = f[6];
  if (!levelOk_(level) || !/^\d{1,10}$/.test(uid)) return 'err\tformat';
  if ((v4 ? sig_(['sub2', level, uid, rep, '']) : sig_([level, uid, f[3], rep, ''])) !== f[7]) return 'err\tsig';
  var U = usersSafe_();
  if (isBanned_(U, uid)) return 'err\tban';
  if (v4) { var acc = auth_(U, uid, f[3]); if (!acc) return U.bad ? 'err\tbusy' : 'err\tauth'; nick = acc.nick; }
  else { if (U.byUid[uid] && U.byUid[uid].hash) return 'err\tauth'; nick = legacyNick_(U, f[3]); }      // у аккаунта есть пароль: старая игра от его имени писать не может
  var info = replayInfo_(rep);
  if (!info || info.ticks !== ticks || info.stars !== stars) return 'err\treplay';
  var maxStars = 3;
  if (level.charAt(0) === 'b') { if (parseInt(level.substr(1, 2), 10) >= EXAM_FROM) maxStars = 10; }
  else if (level.charAt(0) === 'k') maxStars = 5;                                      // V0.9: глава 2: на каждом уровне пять звёзд
  else {
    var ls = lvlSheet_(), lr = findLevelRow_(ls, parseInt(level.substr(1), 10));
    if (!lr) return 'err\tno level';
    maxStars = Number(ls.getRange(lr, 5).getValue()) || 0;
  }
  if (stars > maxStars) return 'err\tstars';
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = recSheet_(), r = levelRecs_(rows_(sh, 5), level), mine = null, now = new Date(), i;
    for (i = 0; i < r.length; i++) if (r[i].uid === uid) { mine = r[i]; break; }
    if (mine) {
      if (better_(stars, ticks, mine.stars, mine.ticks)) sh.getRange(mine.row, 3, 1, 5).setValues([[nick, stars, ticks, rep, now]]);
      else { if (mine.nick !== nick) sh.getRange(mine.row, 3).setValue(nick); stars = mine.stars; ticks = mine.ticks; }
    } else if (r.length < TOP_N) {
      sh.appendRow([level, uid, nick, stars, ticks, rep, now]);
    } else {
      var worst = r[r.length - 1];
      if (!better_(stars, ticks, worst.stars, worst.ticks)) return 'ok\t0';          // не попал в первую сотню
      sh.getRange(worst.row, 1, 1, 7).setValues([[level, uid, nick, stars, ticks, rep, now]]);
    }
    CacheService.getScriptCache().remove(kTop_(level));
    var rank = 1;
    for (i = 0; i < r.length; i++) if (r[i].uid !== uid && better_(r[i].stars, r[i].ticks, stars, ticks)) rank++;
    return 'ok\t' + rank;
  } finally { lock.releaseLock(); }
}

/* ---------------------------------------------------------------- уровни игроков */
function list_(sort, off) {
  sort = sort === 'top' ? 'top' : 'new';
  if (off < 0) off = 0;
  var cache = CacheService.getScriptCache(), key = kList_(sort, off), hit = cache.get(key);
  if (hit) return hit;
  var all = rows_(lvlSheet_(), 9), r = [], U = usersSafe_();
  for (var i = 0; i < all.length; i++) {
    if (String(all[i][8]) !== '' || isBanned_(U, String(all[i][1]))) continue;         // скрыт владельцем таблицы или автор заблокирован
    r.push({ id: Number(all[i][0]), author: showNick_(U, String(all[i][1]), all[i][2]), name: String(all[i][3]), stars: Number(all[i][4]) || 0, bg: Number(all[i][5]) || 0, plays: Number(all[i][6]) || 0, badge: badge_(U, String(all[i][1])) });
  }
  if (sort === 'top') r.sort(function (a, b) { return b.plays - a.plays || b.id - a.id; });
  else r.sort(function (a, b) { return b.id - a.id; });
  var out = ['ok\t' + r.length];
  for (var k = off; k < r.length && k < off + PAGE; k++) out.push(r[k].id + '\t' + r[k].name + '\t' + r[k].author + '\t' + r[k].stars + '\t' + r[k].plays + '\t' + r[k].bg + '\t' + r[k].badge);
  var text = out.join('\n');
  cache.put(key, text, 30);
  return text;
}
function lvl_(id) {
  if (id < 1) return 'err\tformat';
  var sh = lvlSheet_(), row = findLevelRow_(sh, id);
  if (!row) return 'err\tnot found';
  var v = sh.getRange(row, 1, 1, 11).getValues()[0], U = usersSafe_();
  if (String(v[8]) !== '' || isBanned_(U, String(v[1]))) return 'err\tnot found';
  sh.getRange(row, 7).setValue((Number(v[6]) || 0) + 1);                              // счётчик «сыграно»
  return 'ok\t' + id + '\t' + String(v[3]) + '\t' + showNick_(U, String(v[1]), v[2]) + '\t' + String(v[9]) + '\t' + String(v[10]) + '\t' + badge_(U, String(v[1]));
}
function pub_(f, v4) {               // pub, uid, ник, название, уровень, запись прохождения, подпись   |   pub2: вместо ника — ключ аккаунта
  if (f.length < 7) return 'err\tformat';
  var uid = f[1], nick, name = cleanName_(f[3]), data = f[4], rep = f[5];
  if (!/^\d{1,10}$/.test(uid)) return 'err\tformat';
  if (sig_([v4 ? 'pub2' : 'pub', uid, f[3], data, rep]) !== f[6]) return 'err\tsig';
  var U = usersSafe_();
  if (isBanned_(U, uid)) return 'err\tban';
  if (v4) { var acc = auth_(U, uid, f[2]); if (!acc) return U.bad ? 'err\tbusy' : 'err\tauth'; nick = acc.nick; }
  else { if (U.byUid[uid] && U.byUid[uid].hash) return 'err\tauth'; nick = legacyNick_(U, f[2]); }
  if (name === null) return 'err\tname';
  if (data.length > 4000 || !/^1;\d{1,2}(;\d{1,2}(,-?\d{1,6}){2,7}){2,48}$/.test(data)) return 'err\tdata';
  var info = replayInfo_(rep);
  if (!info) return 'err\treplay';
  var objs = data.split(';').slice(2), count = {}, i;
  for (i = 0; i < objs.length; i++) { var t = parseInt(objs[i], 10); count[t] = (count[t] || 0) + 1; }
  if (count[1] !== 1 || count[8] !== 1 || (count[4] || 0) > 10 || info.stars > (count[4] || 0)) return 'err\tdata';
  var bg = parseInt(data.split(';')[1], 10) % 10;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = lvlSheet_(), all = rows_(sh, 9), now = new Date(), today = 0, maxId = 0;
    if (all.length >= MAX_LEVELS) return 'err\tfull';
    for (i = 0; i < all.length; i++) {
      maxId = Math.max(maxId, Number(all[i][0]) || 0);
      if (String(all[i][1]) === uid && all[i][7] && now.getTime() - new Date(all[i][7]).getTime() < 86400000) today++;
    }
    if (today >= LEVELS_PER_DAY) return 'err\tlimit';
    var id = maxId + 1;
    sh.appendRow([id, uid, nick, name, count[4] || 0, bg, 0, now, '', data, rep]);
    recSheet_().appendRow(['u' + id, uid, nick, info.stars, info.ticks, rep, now]);   // автор — первый в таблице своего уровня
    var cache = CacheService.getScriptCache();
    cache.remove(kList_('new', 0)); cache.remove(kList_('top', 0));
    return 'ok\t' + id;
  } finally { lock.releaseLock(); }
}

/* ---------------------------------------------------------------- V0.4: общие мелочи */
function hex_(bytes) {               // байты Apps Script — числа от -128 до 127
  var o = '';
  for (var i = 0; i < bytes.length; i++) { var v = (bytes[i] + 256) % 256; o += (v < 16 ? '0' : '') + v.toString(16); }
  return o;
}
function sha_(s) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }
function hmac_(msg, key) { return hex_(Utilities.computeHmacSha256Signature(String(msg), String(key), Utilities.Charset.UTF_8)); }
function rnd_() { return sha_(Utilities.getUuid() + ':' + Utilities.getUuid() + ':' + Date.now() + ':' + Math.random()).substr(0, 32); }
function safeEq_(a, b) {             // сравнение без «подсказок» по времени
  a = String(a); b = String(b);
  var d = a.length ^ b.length;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return d === 0;
}
function ts_(d) { var t = d ? new Date(d).getTime() : NaN; return isNaN(t) ? 0 : Math.floor(t / 1000); }
function nickKey_(s) { return String(s).toLowerCase().replace(/ё/g, 'е'); }       // «Вася» и «вася» — один и тот же ник
function tokHash_(token) { return sha_('t:' + token).substr(0, 32); }              // сами ключи устройств в таблице не лежат
function gen_() { return CacheService.getScriptCache().get('gen') || '0'; }        // «поколение» кеша: меняется, когда меняются ники и блокировки
function bump_() { CacheService.getScriptCache().put('gen', String(Date.now()), 21600); }
function kTop_(level) { return 'top:' + gen_() + ':' + level; }
function kList_(sort, off) { return 'list:' + gen_() + ':' + sort + ':' + off; }

/* ---------------------------------------------------------------- V0.4: игроки */
function users_(sh) {
  var v = rows_(sh, 18), U = { byUid: {}, byKey: {}, list: [] };
  for (var i = 0; i < v.length; i++) {
    var u = { row: i + 2, uid: String(v[i][0]), nick: String(v[i][1]), key: String(v[i][2]), salt: String(v[i][3]), hash: String(v[i][4]),
              tokens: String(v[i][5]) ? String(v[i][5]).split(',') : [], created: v[i][6], seen: v[i][7], where: String(v[i][8]),
              ver: Number(v[i][9]) || 0, pf: Number(v[i][10]) || 0, banned: String(v[i][11]) !== '', note: String(v[i][12]), badge: Number(v[i][13]) || 0,
              plot: Number(v[i][14]) || 0, look: String(v[i][15]), visits: Number(v[i][16]) || 0, gift: String(v[i][17] === undefined ? '' : v[i][17]) };
    if (!u.uid) continue;
    U.byUid[u.uid] = u; U.list.push(u);
    if (u.hash && u.key) U.byKey[u.key] = u;
  }
  return U;
}
function usersSafe_() {              // для старых команд: если с листом «users» что-то не так, рекорды всё равно работают
  // V0.9: лист иногда не читается с первого раза (Google отвечает ошибкой, когда запросов много). Раньше пустой список игроков превращался в ответ
  // «неверный ключ», и игра молча выходила из аккаунта. Теперь: вторая попытка, а если и она не удалась — ответ «busy» (игра просто спросит позже).
  for (var k = 0; k < 2; k++) { try { return users_(userSheet_()); } catch (e) { if (!k) Utilities.sleep(250); } }
  return { byUid: {}, byKey: {}, list: [], bad: 1 };
}
function noAuth_(U, uid) { return U.bad ? 'err\tbusy' : (isBanned_(U, uid) ? 'err\tban' : 'err\tauth'); }
function isBanned_(U, uid) { var u = U.byUid[String(uid)]; return !!(u && u.banned); }
function badge_(U, uid) { var u = U.byUid[String(uid)]; return u && u.hash && u.badge > 0 && u.badge <= BADGES ? u.badge : 0; }      // значок есть только у аккаунта
function legacyNick_(U, nick) {      // ник игрока без аккаунта: чужой ник с паролем занять нельзя
  var n = cleanNick_(nick);
  return U.byKey[nickKey_(n)] ? 'Игрок' : n;
}
function showNick_(U, uid, rowNick) {
  var u = U.byUid[String(uid)];
  return u && u.hash && u.nick ? cleanNick_(u.nick) : legacyNick_(U, rowNick);
}
function auth_(U, uid, token) {      // игрок с таким номером и таким ключом устройства или null
  var u = U.byUid[String(uid)];
  if (!u || !u.hash || !token || u.banned) return null;
  return u.tokens.indexOf(tokHash_(token)) >= 0 ? u : null;
}
function nickOk_(nick) { return cleanNick_(nick) === nick && nickKey_(nick) !== 'игрок'; }

function reg_(f) {                   // reg, uid, ник, хеш пароля, версия игры, подпись
  if (f.length < 6) return 'err\tformat';
  var uid = f[1], nick = f[2], ph = f[3];
  if (!/^[1-9]\d{0,9}$/.test(uid) || !/^[0-9a-f]{64}$/.test(ph)) return 'err\tformat';
  if (sig_(['reg', uid, nick, ph, '']) !== f[5]) return 'err\tsig';
  if (!nickOk_(nick)) return 'err\tbadnick';
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = userSheet_(), U = users_(sh), u = U.byUid[uid], key = nickKey_(nick), now = new Date(), cache = CacheService.getScriptCache();
    if (u && u.banned) return 'err\tban';
    if (u && u.hash) return 'err\texists';
    if (U.byKey[key]) return 'err\ttaken';
    var day = 'regs:' + Math.floor(now.getTime() / 86400000), made = parseInt(cache.get(day), 10) || 0;
    if (made >= REGS_PER_DAY) return 'err\tlimit';
    cache.put(day, String(made + 1), 21600);
    var salt = rnd_().substr(0, 16), token = rnd_();
    var row = [uid, nick, key, salt, sha_(salt + ':' + ph), tokHash_(token), now, now, '', parseInt(f[4], 10) || 0, '', '', ''];
    var plot = plots_(sh, U) + 1;                                                // V0.6: дом в Городе Мелстроев строится сразу
    if (u) { sh.getRange(u.row, 1, 1, 13).setValues([row]); sh.getRange(u.row, 15, 1, 3).setValues([[plot, '', 0]]); }
    else sh.appendRow(row.concat(['', plot, '', 0]));
    bump_();
    return 'ok\t' + uid + '\t' + nick + '\t' + token;
  } finally { lock.releaseLock(); }
}
function login_(f) {                 // login, ник, хеш пароля, версия игры, подпись
  if (f.length < 5) return 'err\tformat';
  var nick = f[1], ph = f[2];
  if (!/^[0-9a-f]{64}$/.test(ph)) return 'err\tformat';
  if (sig_(['login', nick, ph, '', '']) !== f[4]) return 'err\tsig';
  var key = nickKey_(nick), cache = CacheService.getScriptCache(), fk = 'lf:' + sha_(key).substr(0, 24), fails = parseInt(cache.get(fk), 10) || 0;
  if (fails >= 6) return 'err\twait';                                                 // подбор пароля: шесть промахов — и 10 минут тишины
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = userSheet_(), U = users_(sh), u = U.byKey[key];
    if (!u || !safeEq_(sha_(u.salt + ':' + ph), u.hash)) { cache.put(fk, String(fails + 1), 600); return 'err\tauth'; }
    if (u.banned) return 'err\tban';
    var token = rnd_(), toks = u.tokens.concat([tokHash_(token)]);
    while (toks.length > MAX_TOKENS) toks.shift();
    sh.getRange(u.row, 6).setValue(toks.join(','));
    sh.getRange(u.row, 8).setValue(new Date());
    cache.remove(fk);
    return 'ok\t' + u.uid + '\t' + u.nick + '\t' + token;
  } finally { lock.releaseLock(); }
}
function ren_(f) {                   // ren, uid, ключ, новый ник, подпись
  if (f.length < 5) return 'err\tformat';
  var uid = f[1], nick = f[3];
  if (sig_(['ren', uid, nick, '', '']) !== f[4]) return 'err\tsig';
  if (!nickOk_(nick)) return 'err\tbadnick';
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = userSheet_(), U = users_(sh), u = auth_(U, uid, f[2]), key = nickKey_(nick);
    if (!u) return noAuth_(U, uid);
    if (U.byKey[key] && U.byKey[key].uid !== u.uid) return 'err\ttaken';
    sh.getRange(u.row, 2, 1, 2).setValues([[nick, key]]);
    bump_();
    return 'ok\t' + nick;
  } finally { lock.releaseLock(); }
}
function pw_(f) {                    // pw, uid, ключ, хеш старого пароля, хеш нового, подпись
  if (f.length < 6) return 'err\tformat';
  var uid = f[1], oldph = f[3], newph = f[4];
  if (!/^[0-9a-f]{64}$/.test(newph)) return 'err\tformat';
  if (sig_(['pw', uid, oldph, newph, '']) !== f[5]) return 'err\tsig';
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = userSheet_(), U = users_(sh), u = auth_(U, uid, f[2]);
    if (!u || !safeEq_(sha_(u.salt + ':' + oldph), u.hash)) return 'err\tauth';
    var salt = rnd_().substr(0, 16), token = rnd_();
    sh.getRange(u.row, 4, 1, 3).setValues([[salt, sha_(salt + ':' + newph), tokHash_(token)]]);      // остальные устройства из аккаунта выходят
    return 'ok\t' + token;
  } finally { lock.releaseLock(); }
}
function out_(f) {                   // out, uid, ключ, подпись: это устройство вышло из аккаунта
  if (f.length < 4) return 'err\tformat';
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = userSheet_(), U = users_(sh), u = auth_(U, f[1], f[2]);
    if (!u) return 'err\tauth';
    var h = tokHash_(f[2]), toks = [];
    for (var i = 0; i < u.tokens.length; i++) if (u.tokens[i] !== h) toks.push(u.tokens[i]);
    sh.getRange(u.row, 6).setValue(toks.join(','));
    return 'ok';
  } finally { lock.releaseLock(); }
}
function mine_(uid, token) {         // прогресс игрока по встроенным уровням: уровень, звёзды, тики
  var U = usersSafe_();
  if (!auth_(U, uid, token)) return noAuth_(U, uid);
  var all = rows_(recSheet_(), 5), out = [];
  for (var i = 0; i < all.length; i++) {
    var level = String(all[i][0]);
    if (String(all[i][1]) !== uid || !/^b\d\d-[0-9a-f]{4}$/.test(level)) continue;
    out.push(level + '\t' + (Number(all[i][3]) || 0) + '\t' + (Number(all[i][4]) || 0));
  }
  return 'ok\t' + out.length + (out.length ? '\n' + out.join('\n') : '');
}

/* ---------------------------------------------------------------- V0.4: кто в сети */
function hb_(p) {                    // a=hb, u — номер игрока, t — ключ (если есть аккаунт), w — где он сейчас, v — версия игры, p — платформа, g — номер подарка, который игра уже получила (V0.9)
  var uid = String(p.u || ''), w = String(p.w || '').replace(/[^0-9a-z]/g, '').substr(0, 12), v = parseInt(p.v, 10) || 0, pf = parseInt(p.p, 10) || 0, t = String(p.t || ''), g = parseInt(p.g, 10) || 0;
  if (!/^[1-9]\d{0,9}$/.test(uid)) return 'err\tformat';
  var cache = CacheService.getScriptCache(), U = usersSafe_(), u = U.byUid[uid], nick = '', now = Math.floor(Date.now() / 1000);
  if (u && u.banned) return 'err\tban';
  if (t) { if (U.bad) return 'err\tbusy'; if (!auth_(U, uid, t)) return 'err\tauth'; nick = u.nick; }
  // V0.9: «сейчас играют» — по устройствам (номер игрока и платформа): телефон и компьютер одного аккаунта видны оба.
  // В записи: время, ник (пусто — игра прислала отклик без ключа аккаунта, то есть на этом устройстве игрок НЕ в аккаунте), где, версия, платформа, номер полученного подарка
  var dev = uid + '.' + (pf >= 0 && pf < 10 ? pf : 0);
  cache.put('on:' + dev, [now, nick, w, v, pf, g].join('|'), 300);
  var idx = cache.get('online') || '', list = idx ? idx.split(',') : [];
  if (list.indexOf(dev) < 0) { list.push(dev); if (list.length > 4000) list = list.slice(-4000); cache.put('online', list.join(','), 21600); }
  if (nick) cache.put('ga:' + dev, g + '|' + now + '|' + v, 21600);                   // какой подарок дошёл до этого устройства: это видит админка
  if (nick && !cache.get('ls:' + dev)) {                                              // на листе «users» время обновляется не чаще раза в 5 минут
    cache.put('ls:' + dev, '1', 300);
    try {
      var sh = userSheet_();
      if (String(sh.getRange(u.row, 1).getValue()) === uid) {
        sh.getRange(u.row, 8, 1, 4).setValues([[new Date(), w, v, pf]]);
        var th = tokHash_(t), ti = u.tokens.indexOf(th);                              // ключ, которым пользуются, уходит в конец списка: вытесняются только давно забытые
        if (ti >= 0 && ti < u.tokens.length - 1 && !cache.get('tk:' + th)) { u.tokens.splice(ti, 1); u.tokens.push(th); sh.getRange(u.row, 6).setValue(u.tokens.join(',')); }
        cache.put('tk:' + th, '1', 21600);
      }
    } catch (e) {}
  }
  // время, непрочитанные ответы поддержки, значок; V0.7: номер подарка создателя, номер последнего сообщения «всем игрокам», метка голосования
  // V0.8: номера сохранений аккаунта (прогресс и дом): игра на другом устройстве видит, что они выросли, и загружает новое
  var rv = nick ? revs_(uid) : ['0', '0'];
  return 'ok\t' + now + '\t' + (parseInt(cache.get('su:' + uid), 10) || 0) + '\t' + (nick ? badge_(U, uid) : 0) + '\t' + (nick ? giftOf_(u).n : 0) + '\t' + stamp_('BC_LAST') + '\t' + stamp_('POLL_STAMP') + '\t' + rv[0] + '\t' + rv[1] + '\t' + stamp_('SCALE_SUM');      // V1.0: + общая шкала чекушек
}
function revs_(uid) {                // номера сохранений аккаунта: [прогресс, дом]. Лежат в кеше, чтобы отклик «я здесь» не читал лист «saves» каждый раз
  var cache = CacheService.getScriptCache(), v = cache.get('rv:' + uid);
  if (v === null || v === undefined || v === '') {
    var r = [0, 0];
    try { var sh = saveSheet_(), row = findRow_(sh, 1, uid); if (row) { var x = sh.getRange(row, 1, 1, 5).getValues()[0]; r = [Number(x[1]) || 0, Number(x[4]) || 0]; } } catch (e) {}
    v = r.join('|'); cache.put('rv:' + uid, v, 21600);
  }
  return String(v).split('|');
}
function revsForget_(uid) { CacheService.getScriptCache().remove('rv:' + uid); }      // сохранение изменилось: номера прочитаются с листа заново
function keepTags_(oldData, newData) {      // V0.8: части из KEEP_TAGS, которые были в таблице и которых нет в присланном сохранении, дописываются в его конец
  var o = String(oldData || '').split('|'), n = String(newData || ''), have = {}, parts = n.split('|'), add = '';
  for (var i = 1; i < parts.length; i++) if (parts[i]) have[parts[i].charAt(0)] = 1;
  for (var j = 1; j < o.length; j++) { var t = o[j].charAt(0); if (t && KEEP_TAGS.indexOf(t) >= 0 && !have[t]) { add += '|' + o[j]; have[t] = 1; } }
  return n + add;
}

/* ---------------------------------------------------------------- V0.5: прогресс в аккаунте */
/* Игра хранит прогресс (пройденные уровни, чекушки, скины, достижения, задания) одной строкой и кладёт её сюда.
   Скрипт строку не разбирает. У каждого сохранения есть номер: если с другого устройства успели сохранить раньше,
   игра получает «conflict» вместе с тем, что лежит в таблице, складывает оба сохранения и присылает снова. */
function load_(uid, token) {
  var U = usersSafe_();
  if (!auth_(U, uid, token)) return noAuth_(U, uid);
  var sh = saveSheet_(), row = findRow_(sh, 1, uid);
  if (!row) return 'ok\t0\t';
  var v = sh.getRange(row, 1, 1, 4).getValues()[0];
  return 'ok\t' + (Number(v[1]) || 0) + '\t' + String(v[3]);
}
/* V1.0: общая шкала чекушек (до 31 декабря 2026 по Москве). Игра каждого аккаунта пишет в строке сохранения, в теге «n», тринадцатым числом,
   сколько чекушек этот игрок заработал с начала шкалы. При сохранении скрипт прибавляет к общей сумме то, на сколько это число выросло
   (не больше SCALE_STEP за одно сохранение). Сумма лежит в свойстве скрипта SCALE_SUM; игра узнаёт её из ответа «я здесь» (hb).
   Поправить сумму руками: Настройки проекта → Свойства скрипта → SCALE_SUM (игры увидят новое число в течение шести часов). */
var SCALE_END = Date.UTC(2026, 11, 31, 21, 0, 0), SCALE_STEP = 5000;      // 1 января 2027, 00:00 по Москве
function scaleQ_(data) {
  var m = /\|n([0-9.]*)/.exec(String(data || '')); if (!m) return 0;
  var a = m[1].split('.'); return a.length > 12 ? (parseInt(a[12], 10) || 0) : 0;
}
function scaleAdd_(oldData, newData) {
  if (Date.now() >= SCALE_END) return;
  var d = scaleQ_(newData) - scaleQ_(oldData); if (d <= 0) return;
  if (d > SCALE_STEP) d = SCALE_STEP;
  setStamp_('SCALE_SUM', (parseInt(stamp_('SCALE_SUM'), 10) || 0) + d);
}
function save_(f) {                  // save, uid, ключ, номер сохранения, которое игра видела, данные, подпись
  if (f.length < 6) return 'err\tformat';
  var uid = f[1], base = parseInt(f[3], 10) || 0, data = f[4];
  if (!/^\d{1,10}$/.test(uid) || data.length > SAVE_MAX || !/^v5\|[0-9a-z.,:|\-]*$/.test(data)) return 'err\tformat';
  if (sig_(['save', uid, f[3], data, '']) !== f[5]) return 'err\tsig';
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var U = users_(userSheet_());
    if (!auth_(U, uid, f[2])) return noAuth_(U, uid);
    var sh = saveSheet_(), row = findRow_(sh, 1, uid), now = new Date();
    if (!row) { sh.appendRow([uid, 1, now, data]); revsForget_(uid); scaleAdd_('', data); return 'ok\t1'; }
    var v = sh.getRange(row, 1, 1, 4).getValues()[0], rev = Number(v[1]) || 0;
    if (rev !== base) return 'err\tconflict\t' + rev + '\t' + String(v[3]);
    data = keepTags_(v[3], data); if (data.length > SAVE_MAX + 2000) return 'err\tformat';
    sh.getRange(row, 2, 1, 3).setValues([[rev + 1, now, data]]); revsForget_(uid);
    scaleAdd_(String(v[3]), data);
    return 'ok\t' + (rev + 1);
  } finally { lock.releaseLock(); }
}
function mylv_(uid, token) {         // уровни, которые опубликовал этот игрок: номер, сколько раз сыграли, когда опубликован, скрыт ли
  var U = usersSafe_();
  if (!auth_(U, uid, token)) return noAuth_(U, uid);
  var all = rows_(lvlSheet_(), 9), out = [];
  for (var i = 0; i < all.length; i++) if (String(all[i][1]) === uid) out.push([Number(all[i][0]), Number(all[i][6]) || 0, ts_(all[i][7]), String(all[i][8]) !== '' ? 1 : 0].join('\t'));
  return 'ok\t' + out.length + (out.length ? '\n' + out.join('\n') : '');
}

/* ---------------------------------------------------------------- V0.6: Город Мелстроев */
/* У каждого аккаунта есть дом. Его участок — число в столбце «plot»: оно выдаётся один раз и больше не меняется,
   поэтому дома не переезжают, даже если кого-то удалили. Вид дома на карте («look») и всё, что внутри («data6»),
   присылает игра хозяина. Скрипт эти строки не разбирает. По номеру участка нельзя узнать номер игрока. */
function plots_(sh, U) {             // раздать участки аккаунтам, у которых их ещё нет (по порядку строк); возвращает самый большой номер участка
  var max = 0, need = 0, i;
  for (i = 0; i < U.list.length; i++) { if (U.list[i].plot > max) max = U.list[i].plot; if (U.list[i].hash && !U.list[i].plot) need++; }
  if (String(sh.getRange(1, 15).getValue()) !== 'plot') sh.getRange(1, 15, 1, 3).setValues([['plot', 'look', 'visits']]);      // таблица от прошлой версии: подписать новые столбцы
  if (!need) return max;
  var n = sh.getLastRow() - 1, col = sh.getRange(2, 15, n, 1).getValues();
  for (i = 0; i < U.list.length; i++) {
    var u = U.list[i];
    if (u.hash && !u.plot && u.row - 2 < n) { u.plot = ++max; col[u.row - 2][0] = max; }
  }
  sh.getRange(2, 15, n, 1).setValues(col);
  return max;
}
function withPlots_(sh) {            // список игроков, в котором у каждого аккаунта уже есть участок
  var U = users_(sh), need = false;
  for (var i = 0; i < U.list.length && !need; i++) need = !!U.list[i].hash && !U.list[i].plot;
  if (!need) return U;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { U = users_(sh); plots_(sh, U); bump_(); } finally { lock.releaseLock(); }
  return U;
}
function city_(off) {                // a=city&o=N: дома по порядку участков, по CITY_PAGE за раз: участок, ник, вид дома, значок
  if (off < 0) off = 0;
  var cache = CacheService.getScriptCache(), key = 'city:' + gen_() + ':' + off, hit = cache.get(key);
  if (hit) return hit;
  var U = withPlots_(userSheet_()), list = [], max = 0, out = [];
  for (var i = 0; i < U.list.length; i++) {
    var u = U.list[i];
    if (u.plot > max) max = u.plot;
    if (u.hash && u.plot && !u.banned) list.push(u);
  }
  list.sort(function (a, b) { return a.plot - b.plot; });
  for (var k = off; k < list.length && k < off + CITY_PAGE; k++) out.push([list[k].plot, cleanNick_(list[k].nick), /^\d{1,6}$/.test(list[k].look) ? list[k].look : '0', badge_(U, list[k].uid)].join('\t'));
  var res = 'ok\t' + list.length + '\t' + max + '\t' + out.length + (out.length ? '\n' + out.join('\n') : '');
  cache.put(key, res, 60);
  return res;
}
function house_(n, vis) {            // a=house&n=участок&u=кто пришёл: ник хозяина, значок, сколько было гостей, что в доме
  if (n < 1) return 'err\tformat';
  var U = usersSafe_(), u = null;
  for (var i = 0; i < U.list.length; i++) if (U.list[i].plot === n && U.list[i].hash) { u = U.list[i]; break; }
  if (!u || u.banned) return 'err\tnone';
  var sh = saveSheet_(), row = findRow_(sh, 1, u.uid), data = row ? String(sh.getRange(row, 6).getValue()) : '', visits = u.visits;
  if (/^[1-9]\d{0,9}$/.test(vis) && vis !== u.uid) {                                  // гость считается не чаще раза в час
    var cache = CacheService.getScriptCache(), k = 'vis:' + vis + ':' + n;
    if (!cache.get(k)) {
      cache.put(k, '1', 3600); visits++;
      try { var us = userSheet_(); if (String(us.getRange(u.row, 1).getValue()) === u.uid) us.getRange(u.row, 17).setValue(visits); } catch (e) {}
    }
  }
  return 'ok\t' + n + '\t' + cleanNick_(u.nick) + '\t' + badge_(U, u.uid) + '\t' + visits + '\t' + data;
}
function load6_(uid, token) {        // свой дом: номер сохранения, участок, сколько было гостей, данные
  var us = userSheet_(), U = withPlots_(us), u = auth_(U, uid, token);
  if (!u) return noAuth_(U, uid);
  var sh = saveSheet_(), row = findRow_(sh, 1, uid);
  if (!row) return 'ok\t0\t' + u.plot + '\t' + u.visits + '\t';
  var v = sh.getRange(row, 1, 1, 6).getValues()[0];
  return 'ok\t' + (Number(v[4]) || 0) + '\t' + u.plot + '\t' + u.visits + '\t' + String(v[5]);
}
function save6_(f) {                 // save6, uid, ключ, номер сохранения, которое игра видела, вид дома на карте, данные, подпись
  if (f.length < 7) return 'err\tformat';
  var uid = f[1], base = parseInt(f[3], 10) || 0, look = f[4], data = f[5];
  if (!/^\d{1,10}$/.test(uid) || !/^\d{1,6}$/.test(look) || data.length > HOME_MAX || !/^v6\|[0-9a-z.,:|\-]*$/.test(data)) return 'err\tformat';
  if (sig_(['save6', uid, f[3], look, data]) !== f[6]) return 'err\tsig';
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var us = userSheet_(), U = users_(us), u = auth_(U, uid, f[2]);
    if (!u) return noAuth_(U, uid);
    var sh = saveSheet_(), row = findRow_(sh, 1, uid), now = new Date();
    if (!row) { sh.appendRow([uid, 0, now, '', 1, data]); }
    else {
      var v = sh.getRange(row, 1, 1, 6).getValues()[0], rev = Number(v[4]) || 0;
      if (rev !== base) return 'err\tconflict\t' + rev + '\t' + String(v[5]);
      data = keepTags_(v[5], data);
      sh.getRange(row, 5, 1, 2).setValues([[rev + 1, data]]);
    }
    revsForget_(uid);
    if (u.look !== look) us.getRange(u.row, 16).setValue(look);                       // дом на карте города выглядит по-новому (карта обновится в течение минуты)
    return 'ok\t' + (row ? rev + 1 : 1);
  } finally { lock.releaseLock(); }
}

/* ---------------------------------------------------------------- V0.5: поддержка */
/* Переписка игрока с разработчиком. У каждого игрока одна переписка (по его номеру). Игрок с аккаунтом подтверждает себя
   ключом устройства, игрок без аккаунта — случайным ключом, который его игра придумала при первом сообщении.
   Текст хранится с приставкой «t:», чтобы таблица никогда не приняла его за формулу или число. */
function cleanMsg_(s) {
  s = String(s || '').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').replace(/^ | $/g, '');
  return s.length > MSG_LEN ? s.substr(0, MSG_LEN) : s;
}
function supWho_(U, uid, key, rows) { // кто пишет: 'acc' — аккаунт, 'guest' — игрок без аккаунта, '' — чужой, 'ban' — заблокирован
  var u = U.byUid[uid];
  if (u && u.banned) return 'ban';
  if (u && u.hash) return auth_(U, uid, key) ? 'acc' : '';
  if (!/^[0-9a-f]{32}$/.test(key)) return '';
  var kh = sha_('g:' + key).substr(0, 32);
  for (var i = 0; i < rows.length; i++) if (String(rows[i][1]) === uid && String(rows[i][7]) !== '') return String(rows[i][7]) === kh ? 'guest' : '';
  return 'guest';
}
function msg_(f) {                   // msg, uid, ключ, текст, версия игры, подпись
  if (f.length < 6) return 'err\tformat';
  var uid = f[1], text = cleanMsg_(f[3]);
  if (!/^[1-9]\d{0,9}$/.test(uid) || !text) return 'err\tformat';
  if (sig_(['msg', uid, f[3], '', '']) !== f[5]) return 'err\tsig';
  var cache = CacheService.getScriptCache(), k1 = 'm1:' + uid + ':' + Math.floor(Date.now() / 60000), k6 = 'm6:' + uid;
  var n1 = parseInt(cache.get(k1), 10) || 0, n6 = parseInt(cache.get(k6), 10) || 0;
  if (n1 >= MSG_PER_MIN || n6 >= MSG_PER_6H) return 'err\tslow';
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var U = usersSafe_(), sh = supSheet_(), rows = rows_(sh, 8), who = supWho_(U, uid, f[2], rows);
    if (who === 'ban') return 'err\tban';
    if (!who) return U.bad ? 'err\tbusy' : 'err\tauth';
    if (rows.length >= 20000) return 'err\tfull';
    var id = 0, first = true, i;
    for (i = 0; i < rows.length; i++) { id = Math.max(id, Number(rows[i][0]) || 0); if (String(rows[i][1]) === uid) first = false; }
    var u = U.byUid[uid];
    sh.appendRow([id + 1, uid, u && u.hash ? u.nick : '', 'p', 't:' + text, new Date(), '', who === 'guest' && first ? sha_('g:' + f[2]).substr(0, 32) : '']);
    cache.put(k1, String(n1 + 1), 120); cache.put(k6, String(n6 + 1), 21600);
    return 'ok\t' + (id + 1);
  } finally { lock.releaseLock(); }
}
function chat_(uid, key, after, peek) {    // сообщения переписки с номером больше after: номер, кто (p — игрок, a — разработчик), время, текст
  // peek: игра только проверяет при запуске, нет ли ответа; прочитанным он станет, когда игрок откроет переписку
  if (!/^[1-9]\d{0,9}$/.test(uid)) return 'err\tformat';
  var U = usersSafe_(), sh = supSheet_(), rows = rows_(sh, 8), who = supWho_(U, uid, key, rows), out = [], seen = [], i;
  if (who === 'ban') return 'err\tban';
  if (!who) return U.bad ? 'err\tbusy' : 'err\tauth';
  var bc = {}, bn = 0, nowS = Math.floor(Date.now() / 1000);                          // V0.7: последние сообщения «всем игрокам» видны в каждой переписке
  for (i = rows.length - 1; i >= 0 && bn < BC_KEEP; i--) if (String(rows[i][1]) === '*' && nowS - ts_(rows[i][5]) <= BC_DAYS * 86400) { bc[i] = 1; bn++; }
  for (i = 0; i < rows.length; i++) {
    if (String(rows[i][1]) !== uid && !bc[i]) continue;
    var id = Number(rows[i][0]) || 0, w = String(rows[i][3]);
    if (w === 'a' && String(rows[i][6]) === '' && !bc[i]) seen.push(i + 2);
    if (id > after) out.push([id, w === 'a' ? 'a' : 'p', ts_(rows[i][5]), String(rows[i][4]).replace(/^t:/, '')].join('\t'));
  }
  if (out.length > 80) out = out.slice(-80);
  if (seen.length && !peek) {        // ответы разработчика прочитаны
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try { for (i = 0; i < seen.length; i++) if (String(sh.getRange(seen[i], 2).getValue()) === uid) sh.getRange(seen[i], 7).setValue('x'); } finally { lock.releaseLock(); }
  }
  if (!peek) CacheService.getScriptCache().remove('su:' + uid);
  return 'ok\t' + out.length + (out.length ? '\n' + out.join('\n') : '');
}
function onlineNow_() {              // V0.9: по устройствам: uid — номер игрока, signed — отклик пришёл с ключом аккаунта, gift — номер подарка, который есть у игры
  var cache = CacheService.getScriptCache(), idx = cache.get('online') || '', list = idx ? idx.split(',') : [], out = [], keep = [], now = Math.floor(Date.now() / 1000);
  var keys = [];
  for (var k = 0; k < list.length; k++) keys.push('on:' + list[k]);
  var got = keys.length ? cache.getAll(keys) : {};
  for (var i = 0; i < list.length; i++) {
    var s = got['on:' + list[i]];
    if (!s) continue;
    keep.push(list[i]);
    var f = s.split('|'), age = now - (parseInt(f[0], 10) || 0);
    if (age <= ONLINE_SEC) out.push({ uid: String(list[i]).split('.')[0], nick: f[1] || '', where: f[2] || '', ver: f[3] || '0', pf: f[4] || '0', age: age, signed: f[1] ? 1 : 0, gift: f[5] || '0' });
  }
  if (keep.length !== list.length) cache.put('online', keep.join(','), 21600);
  return out;
}
function onForget_(uid) { var c = CacheService.getScriptCache(), k = []; for (var i = 0; i < 10; i++) k.push('on:' + uid + '.' + i); c.removeAll(k); }
function giftSeen_(uid) {            // что о подарке знают устройства игрока: «платформа,номер подарка,секунд назад,версия; ...» (за последние 6 часов)
  var c = CacheService.getScriptCache(), k = [], out = [], now = Math.floor(Date.now() / 1000);
  for (var i = 0; i < 10; i++) k.push('ga:' + uid + '.' + i);
  var got = c.getAll(k);
  for (i = 0; i < 10; i++) { var s = got['ga:' + uid + '.' + i]; if (s) { var f = s.split('|'); out.push([i, f[0], Math.max(0, now - (parseInt(f[1], 10) || 0)), f[2] || 0].join(',')); } }
  return out.join(';');
}

/* ---------------------------------------------------------------- V0.7: метки, подарки, голосования */
/* Метка — число, которое игры получают вместе с откликом «я здесь»: по нему игра видит, что появилось новое сообщение всем игрокам
   или изменилось голосование, и только тогда спрашивает подробности. */
function stamp_(name) {
  var cache = CacheService.getScriptCache(), v = cache.get('st:' + name);
  if (v === null || v === undefined || v === '') { v = PropertiesService.getScriptProperties().getProperty(name) || '0'; cache.put('st:' + name, String(v), 21600); }
  return String(v);
}
function setStamp_(name, v) {
  PropertiesService.getScriptProperties().setProperty(name, String(v));
  CacheService.getScriptCache().put('st:' + name, String(v), 21600);
}
/* Подарок создателя игры — строка в столбце «gift» листа «users»: «номер|данные». Данные скрипт не разбирает, их пишет админка и читает игра:
   сколько чекушек прибавить или отнять, какие скины, мебель и костюмы выданы, какие скины забраны. Номер растёт с каждой правкой. */
function giftOf_(u) {
  var m = /^(\d{1,9})\|(.*)$/.exec(String((u && u.gift) || ''));
  return m ? { n: parseInt(m[1], 10), data: m[2] } : { n: 0, data: '' };
}
function gift_(uid, token) {         // a=gift&u=&t=: подарок своего аккаунта
  var U = usersSafe_(), u = auth_(U, uid, token);
  if (!u) return noAuth_(U, uid);
  var g = giftOf_(u);
  return 'ok\t' + g.n + '\t' + g.data;
}
/* Голосование создаёт админка. Игроки видят самое новое: пока оно идёт и ещё POLL_SHOW_DAYS дней после конца.
   Голосовать может только аккаунт, один раз (выбор можно изменить, пока голосование идёт). */
function cleanPoll_(t, max) {
  t = String(t || '').replace(/[\u0000-\u001f\u007f\u2028\u2029|]/g, ' ').replace(/\s+/g, ' ').replace(/^ | $/g, '');
  return t.length > max ? t.substr(0, max) : t;
}
function pollRows_() {
  var v = rows_(pollSheet_(), 7), out = [];
  for (var i = 0; i < v.length; i++) {
    var id = Number(v[i][0]) || 0;
    if (!id) continue;
    out.push({ row: i + 2, id: id, q: String(v[i][1]).replace(/^t:/, ''), opts: String(v[i][2]).replace(/^t:/, '').split('\n'), max: Number(v[i][3]) || 1,
               start: ts_(v[i][4]), end: ts_(v[i][5]), live: Number(v[i][6]) === 1 });
  }
  return out;
}
function pollNow_() {                // голосование, которое сейчас видят игроки, или null
  var all = pollRows_(), now = Math.floor(Date.now() / 1000), p = null;
  for (var i = 0; i < all.length; i++) if (!p || all[i].id > p.id) p = all[i];
  if (!p) return null;
  p.over = now >= p.end; p.left = p.over ? 0 : p.end - now;
  return p.over && now - p.end > POLL_SHOW_DAYS * 86400 ? null : p;
}
function pollCounts_(p) {            // сколько голосов у каждого варианта и сколько игроков проголосовало
  var cache = CacheService.getScriptCache(), key = 'pc:' + p.id, hit = cache.get(key);
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  var v = rows_(voteSheet_(), 5), c = [], n = 0, i, k;
  for (i = 0; i < p.opts.length; i++) c.push(0);
  for (i = 0; i < v.length; i++) {
    if (Number(v[i][1]) !== p.id) continue;
    n++;
    var pk = String(v[i][4]).split(',');
    for (k = 0; k < pk.length; k++) { var o = parseInt(pk[k], 10); if (o >= 0 && o < c.length) c[o]++; }
  }
  var res = { c: c, n: n };
  cache.put(key, JSON.stringify(res), 60);
  return res;
}
function poll_(uid, token) {         // a=poll&u=&t=: номер, идёт (1) или закончено (2), секунд до конца, сколько вариантов можно выбрать, видны ли итоги, проголосовало, мой выбор, вопрос; ниже варианты и голоса (-1: пока скрыты)
  var p = pollNow_();
  if (!p) return 'ok\t0';
  var my = '';
  if (/^[1-9]\d{0,9}$/.test(uid) && token && auth_(usersSafe_(), uid, token)) {
    var vs = voteSheet_(), r = findRow_(vs, 1, p.id + ':' + uid);
    if (r) my = String(vs.getRange(r, 5).getValue());
  }
  var show = p.over || p.live, cn = pollCounts_(p), out = ['ok', p.id, p.over ? 2 : 1, p.left, p.max, p.live ? 1 : 0, cn.n, my, p.q].join('\t');
  for (var i = 0; i < p.opts.length; i++) out += '\n' + p.opts[i] + '\t' + (show ? cn.c[i] : -1);
  return out;
}
function vote_(f) {                  // vote, uid, ключ, номер голосования, выбор («0,2»: номера вариантов с нуля), подпись
  if (f.length < 6) return 'err\tformat';
  var uid = f[1], pid = parseInt(f[3], 10) || 0, picks = f[4];
  if (!/^[1-9]\d{0,9}$/.test(uid) || !/^\d{1,2}(,\d{1,2}){0,7}$/.test(picks)) return 'err\tformat';
  if (sig_(['vote', uid, f[3], picks, '']) !== f[5]) return 'err\tsig';
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var U = usersSafe_(), u = auth_(U, uid, f[2]);
    if (!u) return noAuth_(U, uid);
    var p = pollNow_();
    if (!p || p.id !== pid) return 'err\tnone';
    if (p.over) return 'err\tover';
    var pk = picks.split(','), seen = {}, i;
    if (pk.length > p.max) return 'err\tmany';
    for (i = 0; i < pk.length; i++) { var o = parseInt(pk[i], 10); if (o >= p.opts.length || seen[o]) return 'err\tformat'; seen[o] = 1; }
    var sh = voteSheet_(), key = pid + ':' + uid, r = findRow_(sh, 1, key);
    if (r) sh.getRange(r, 4, 1, 3).setValues([[u.nick, picks, new Date()]]);
    else sh.appendRow([key, pid, uid, u.nick, picks, new Date()]);
    CacheService.getScriptCache().remove('pc:' + pid);
    return 'ok';
  } finally { lock.releaseLock(); }
}

/* ---------------------------------------------------------------- V0.4: админка */
/* Каждая команда подписана паролем админки (HMAC-SHA256), с временем и одноразовым числом: чужую команду нельзя ни подделать, ни повторить.
   Сам пароль по сети не ходит и в таблице не лежит: в свойствах скрипта хранится только его SHA-256. */
function melAdminPassword() {        // ЗАПУСТИ ЭТУ ФУНКЦИЮ В РЕДАКТОРЕ: «Выполнить» → новый пароль админки появится в журнале выполнения
  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', p = '', h = sha_(Utilities.getUuid() + Utilities.getUuid() + Date.now() + Math.random());
  for (var i = 0; i < 20; i++) p += abc.charAt(parseInt(h.substr(i * 3, 3), 16) % abc.length) + (i % 5 === 4 && i < 19 ? '-' : '');
  PropertiesService.getScriptProperties().setProperty('ADMIN_KEY', sha_('mel-nyam/admin/v1:' + p));
  Logger.log('Пароль админки (запиши и никому не показывай): ' + p);
  Logger.log('Старый пароль, если он был, больше не работает. Вводи новый в программе MelNyamAdmin.exe.');
  return p;
}
function adm_(f) {                   // adm, время, одноразовое число, команда, аргумент 1, аргумент 2, подпись
  if (f.length < 7) return 'err\tformat';
  var props = PropertiesService.getScriptProperties(), key = props.getProperty('ADMIN_KEY') || '';
  if (!key) return 'err\tnoadmin';
  var ts = parseInt(f[1], 10) || 0, nonce = f[2], now = Math.floor(Date.now() / 1000), cache = CacheService.getScriptCache();
  if (!/^[0-9a-f]{16,64}$/.test(nonce) || !safeEq_(hmac_(['adm', f[1], nonce, f[3], f[4], f[5]].join('|'), key), f[6])) {
    props.setProperty('ADMIN_FAILS', String((parseInt(props.getProperty('ADMIN_FAILS'), 10) || 0) + 1));      // сколько раз в админку стучались с неверным паролем
    Utilities.sleep(1000);
    return 'err\tdenied';
  }
  if (Math.abs(now - ts) > 600) return 'err\ttime\t' + now;
  if (cache.get('an:' + nonce)) return 'err\treplay';
  cache.put('an:' + nonce, '1', 1500);
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try { return admRun_(f[3], f[4], f[5], props); } finally { lock.releaseLock(); }
}
function admRun_(cmd, a1, a2, props) {
  var sh = userSheet_(), U = users_(sh), u = U.byUid[a1], i, out;
  if (cmd === 'hello') {
    var fails = parseInt(props.getProperty('ADMIN_FAILS'), 10) || 0;
    props.setProperty('ADMIN_FAILS', '0');
    var sup = rows_(supSheet_(), 7), unread = 0;
    for (i = 0; i < sup.length; i++) if (String(sup[i][3]) === 'p' && String(sup[i][6]) === '') unread++;
    return 'ok\t' + PROTO + '\t' + fails + '\t' + U.list.length + '\t' + Math.max(0, recSheet_().getLastRow() - 1) + '\t' + Math.max(0, lvlSheet_().getLastRow() - 1) + '\t' + onlineNow_().length + '\t' + unread;
  }
  if (cmd === 'threads') {           // переписки поддержки: у кого, сколько непрочитанных, последнее сообщение
    var sr = rows_(supSheet_(), 7), th = {}, ord = [], t;
    for (i = 0; i < sr.length; i++) {
      var su = String(sr[i][1]);
      if (!th[su]) { th[su] = { uid: su, nick: '', unread: 0, total: 0, ts: 0, who: '', text: '', last: 0 }; ord.push(su); }
      t = th[su]; t.total++;
      if (String(sr[i][3]) === 'p') { if (String(sr[i][6]) === '') t.unread++; if (String(sr[i][2])) t.nick = String(sr[i][2]); }
      if ((Number(sr[i][0]) || 0) >= t.last) { t.last = Number(sr[i][0]) || 0; t.ts = ts_(sr[i][5]); t.who = String(sr[i][3]); t.text = String(sr[i][4]).replace(/^t:/, '').substr(0, 80); }
    }
    ord.sort(function (a, b) { return th[b].last - th[a].last; });
    out = ['ok\t' + ord.length];
    for (i = 0; i < ord.length; i++) { t = th[ord[i]]; var tu = U.byUid[t.uid]; out.push([t.uid, t.uid === '*' ? 'Всем игрокам' : (tu && tu.hash ? tu.nick : t.nick), t.unread, t.total, t.ts, t.who, t.text, tu && tu.hash ? 1 : 0].join('\t')); }
    return out.join('\n');
  }
  if (cmd === 'sayall') {            // V0.7: сообщение от поддержки всем игрокам сразу (a2 — текст)
    var bt = cleanMsg_(a2);
    if (!bt) return 'err\tformat';
    var bs = supSheet_(), bv = rows_(bs, 1), bid = 0;
    for (i = 0; i < bv.length; i++) bid = Math.max(bid, Number(bv[i][0]) || 0);
    bs.appendRow([bid + 1, '*', '', 'a', 't:' + bt, new Date(), 'x', '']);
    setStamp_('BC_LAST', bid + 1);
    return 'ok\t' + (bid + 1);
  }
  if (cmd === 'thread' || cmd === 'reply' || cmd === 'delthread') {
    if (!/^[1-9]\d{0,9}$/.test(a1) && !(a1 === '*' && cmd !== 'reply')) return 'err\tformat';
    var ss = supSheet_(), sv = rows_(ss, 7), maxId = 0;
    if (cmd === 'reply') {
      var txt = cleanMsg_(a2);
      if (!txt) return 'err\tformat';
      for (i = 0; i < sv.length; i++) maxId = Math.max(maxId, Number(sv[i][0]) || 0);
      ss.appendRow([maxId + 1, a1, u && u.hash ? u.nick : '', 'a', 't:' + txt, new Date(), '', '']);
      var cc = CacheService.getScriptCache(); cc.put('su:' + a1, String((parseInt(cc.get('su:' + a1), 10) || 0) + 1), 21600);
      return 'ok\t' + (maxId + 1);
    }
    if (cmd === 'delthread') {
      var cnt = 0;
      for (i = sv.length - 1; i >= 0; i--) if (String(sv[i][1]) === a1) { ss.deleteRow(i + 2); cnt++; }
      return 'ok\t' + cnt;
    }
    out = [];
    for (i = 0; i < sv.length; i++) {
      if (String(sv[i][1]) !== a1) continue;
      if (String(sv[i][3]) === 'p' && String(sv[i][6]) === '') ss.getRange(i + 2, 7).setValue('x');       // прочитано разработчиком
      out.push([Number(sv[i][0]) || 0, String(sv[i][3]) === 'a' ? 'a' : 'p', ts_(sv[i][5]), String(sv[i][4]).replace(/^t:/, ''), String(sv[i][6]) !== '' ? 1 : 0].join('\t'));
    }
    if (out.length > 200) out = out.slice(-200);
    return 'ok\t' + out.length + (out.length ? '\n' + out.join('\n') : '');
  }
  if (cmd === 'scale') {             // V1.0: общая шкала чекушек: a1 пусто — узнать сумму, a1 число — поставить её (игры увидят новое число при следующем «я здесь»)
    if (a1 !== '') { var sv = parseInt(a1, 10); if (!(sv >= 0 && sv <= 2000000000)) return 'err\tformat'; setStamp_('SCALE_SUM', sv); }
    return 'ok\t' + stamp_('SCALE_SUM');
  }
  if (cmd === 'online') {
    var on = onlineNow_(); out = ['ok\t' + on.length];
    for (i = 0; i < on.length; i++) {
      var ou = U.byUid[on[i].uid];
      out.push([on[i].uid, on[i].nick || (ou && ou.nick) || '', on[i].where, on[i].ver, on[i].pf, on[i].age, ou && ou.hash ? 1 : 0, on[i].signed, on[i].gift].join('\t'));      // V0.9: + отклик с ключом аккаунта (1) или без (0), номер подарка у игры
    }
    return out.join('\n');
  }
  if (cmd === 'users') {             // все, кого знает таблица: и с аккаунтом, и без (по рекордам и уровням)
    var rs = recSheet_(), recs = rows_(rs, 3), lv = rows_(lvlSheet_(), 8), m = {}, order = [], e;
    var rd = recs.length ? rs.getRange(2, 7, recs.length, 1).getValues() : [];             // когда поставлен каждый рекорд
    var get = function (uid) { if (!m[uid]) { m[uid] = { uid: uid, nick: '', reg: 0, ban: 0, created: 0, seen: 0, where: '', ver: 0, pf: 0, recs: 0, lvls: 0, note: '', badge: 0, plot: 0, look: '0', visits: 0 }; order.push(uid); } return m[uid]; };
    for (i = 0; i < U.list.length; i++) {
      var x = U.list[i]; e = get(x.uid);
      e.nick = x.nick; e.reg = x.hash ? 1 : 0; e.ban = x.banned ? 1 : 0; e.created = ts_(x.created); e.seen = ts_(x.seen); e.where = x.where; e.ver = x.ver; e.pf = x.pf; e.note = x.note; e.badge = badge_(U, x.uid);
      e.plot = x.hash ? x.plot : 0; e.look = /^\d{1,6}$/.test(x.look) ? x.look : '0'; e.visits = x.visits;      // V0.6: дом в городе
    }
    // «был в игре»: последний отклик игры, а у тех, кто играл до V0.4, — день последнего рекорда или уровня
    for (i = 0; i < recs.length; i++) { e = get(String(recs[i][1])); e.recs++; if (!e.nick) e.nick = String(recs[i][2]); e.seen = Math.max(e.seen, ts_(rd[i][0])); }
    for (i = 0; i < lv.length; i++) { e = get(String(lv[i][1])); e.lvls++; if (!e.nick) e.nick = String(lv[i][2]); e.seen = Math.max(e.seen, ts_(lv[i][7])); }
    out = ['ok\t' + order.length];
    for (i = 0; i < order.length; i++) { e = m[order[i]]; out.push([e.uid, e.nick, e.reg, e.ban, e.created, e.seen, e.where, e.ver, e.pf, e.recs, e.lvls, String(e.note).replace(/[\t\n\r]/g, ' '), e.badge, e.plot, e.look, e.visits].join('\t')); }
    return out.join('\n');
  }
  if (cmd === 'levels') {
    var all = rows_(lvlSheet_(), 9); out = ['ok\t' + all.length];
    for (i = 0; i < all.length; i++) out.push([Number(all[i][0]), String(all[i][1]), showNick_(U, String(all[i][1]), all[i][2]), String(all[i][3]), Number(all[i][4]) || 0, Number(all[i][6]) || 0, String(all[i][8]) !== '' ? 1 : 0, ts_(all[i][7])].join('\t'));
    return out.join('\n');
  }
  if (cmd === 'hide') {              // скрыть уровень игрока (a2 = 1) или показать снова (a2 = 0)
    var ls = lvlSheet_(), lr = findLevelRow_(ls, parseInt(a1, 10) || 0);
    if (!lr) return 'err\tnot found';
    ls.getRange(lr, 9).setValue(a2 === '1' ? 'x' : '');
    bump_();
    return 'ok';
  }
  if (cmd === 'pollnew') {           // V0.7: a1 — «сколько вариантов можно выбрать;сколько часов;видны ли итоги до конца (1/0)», a2 — «вопрос|вариант|вариант…»
    var pa = String(a1).split(';'), pt = String(a2).split('|'), pq = cleanPoll_(pt[0], 120), po = [];
    for (i = 1; i < pt.length; i++) { var pc1 = cleanPoll_(pt[i], 40); if (pc1) po.push(pc1); }
    var pmax = parseInt(pa[0], 10) || 0, phours = parseFloat(pa[1]) || 0;
    if (!pq || po.length < 2 || po.length > POLL_OPTS || pmax < 1 || pmax > po.length || !(phours >= 0.01 && phours <= 24 * 366)) return 'err\tformat';
    var ps = pollSheet_(), pall = pollRows_(), pid = 0, pnow = new Date(), pnowS = Math.floor(pnow.getTime() / 1000);
    for (i = 0; i < pall.length; i++) { pid = Math.max(pid, pall[i].id); if (pall[i].end > pnowS) ps.getRange(pall[i].row, 6).setValue(pnow); }      // прежнее голосование на этом заканчивается
    ps.appendRow([pid + 1, 't:' + pq, 't:' + po.join('\n'), pmax, pnow, new Date(pnow.getTime() + Math.round(phours * 3600000)), pa[2] === '1' ? 1 : 0]);
    setStamp_('POLL_STAMP', pnowS);
    return 'ok\t' + (pid + 1);
  }
  if (cmd === 'pollend' || cmd === 'polldel') {      // закончить голосование сейчас / удалить его вместе с голосами
    var qs = pollSheet_(), qall = pollRows_(), qid = parseInt(a1, 10) || 0, qp = null, qnow = new Date();
    for (i = 0; i < qall.length; i++) if (qall[i].id === qid) qp = qall[i];
    if (!qp) return 'err\tnot found';
    if (cmd === 'pollend') { if (qp.end > Math.floor(qnow.getTime() / 1000)) qs.getRange(qp.row, 6).setValue(qnow); }
    else { qs.deleteRow(qp.row); delRows_(voteSheet_(), 2, String(qid)); }
    CacheService.getScriptCache().remove('pc:' + qid);
    setStamp_('POLL_STAMP', Math.floor(qnow.getTime() / 1000));
    return 'ok';
  }
  if (cmd === 'polls') {             // все голосования, новые сверху: номер, начало, конец, закончено ли, сколько можно выбрать, видны ли итоги, проголосовало, вопрос, потом «вариант, голоса» по кругу
    var rall = pollRows_(), rnow = Math.floor(Date.now() / 1000);
    rall.sort(function (a, b) { return b.id - a.id; });
    out = ['ok\t' + rall.length];
    for (i = 0; i < rall.length; i++) {
      var rp = rall[i], rc = pollCounts_(rp), rl = [rp.id, rp.start, rp.end, rnow >= rp.end ? 1 : 0, rp.max, rp.live ? 1 : 0, rc.n, rp.q];
      for (var rk = 0; rk < rp.opts.length; rk++) { rl.push(rp.opts[rk]); rl.push(rc.c[rk]); }
      out.push(rl.join('\t'));
    }
    return out.join('\n');
  }
  if (cmd === 'pollvotes') {         // кто как проголосовал: номер игрока, ник, выбор, когда
    var wid = parseInt(a1, 10) || 0, wv = rows_(voteSheet_(), 6);
    out = [];
    for (i = 0; i < wv.length; i++) if (Number(wv[i][1]) === wid) out.push([String(wv[i][2]), showNick_(U, String(wv[i][2]), wv[i][3]), String(wv[i][4]), ts_(wv[i][5])].join('\t'));
    return 'ok\t' + out.length + (out.length ? '\n' + out.join('\n') : '');
  }
  if (cmd === 'lvlget' || cmd === 'lvlname' || cmd === 'lvlbg' || cmd === 'lvlplays' || cmd === 'lvldel' || cmd === 'lvlset') {      // V0.7: правка уровня игрока (a1 — номер уровня)
    var es = lvlSheet_(), eid = parseInt(a1, 10) || 0, er = findLevelRow_(es, eid);
    if (!er) return 'err\tnot found';
    var ev = es.getRange(er, 1, 1, 11).getValues()[0];
    if (cmd === 'lvlget') return ['ok', eid, String(ev[3]), showNick_(U, String(ev[1]), ev[2]), String(ev[9]), String(ev[10]), Number(ev[6]) || 0, String(ev[8]) !== '' ? 1 : 0].join('\t');      // без счётчика «сыграно» и даже если уровень скрыт
    if (cmd === 'lvlname') { var en = cleanName_(a2); if (en === null) return 'err\tname'; es.getRange(er, 4).setValue(en); }
    else if (cmd === 'lvlbg') {      // другая локация для фона
      var eb = parseInt(a2, 10), ed = String(ev[9]).split(';');
      if (!(eb >= 0 && eb <= 9) || ed.length < 3) return 'err\tformat';
      ed[1] = String(eb); es.getRange(er, 6).setValue(eb); es.getRange(er, 10).setValue(ed.join(';'));
    }
    else if (cmd === 'lvlplays') { var ep = parseInt(a2, 10); if (!(ep >= 0 && ep <= 99999999)) return 'err\tformat'; es.getRange(er, 7).setValue(ep); }
    else if (cmd === 'lvldel') { es.deleteRow(er); delRows_(recSheet_(), 1, 'u' + eid); }
    else {                           // lvlset: a2 — «уровень~запись прохождения»; рекорды прежнего уровня стираются, первым в таблице снова стоит автор
      var ex = String(a2).split('~'), edata = ex[0] || '', erep = ex[1] || '', einfo = replayInfo_(erep);
      if (edata.length > 4000 || !/^1;\d{1,2}(;\d{1,2}(,-?\d{1,6}){2,7}){2,48}$/.test(edata) || !einfo) return 'err\tdata';
      var eo = edata.split(';').slice(2), ec = {};
      for (i = 0; i < eo.length; i++) { var et = parseInt(eo[i], 10); ec[et] = (ec[et] || 0) + 1; }
      if (ec[1] !== 1 || ec[8] !== 1 || (ec[4] || 0) > 10 || einfo.stars > (ec[4] || 0)) return 'err\tdata';
      es.getRange(er, 5, 1, 2).setValues([[ec[4] || 0, parseInt(edata.split(';')[1], 10) % 10]]);
      es.getRange(er, 10, 1, 2).setValues([[edata, erep]]);
      delRows_(recSheet_(), 1, 'u' + eid);
      recSheet_().appendRow(['u' + eid, String(ev[1]), String(ev[2]), einfo.stars, einfo.ticks, erep, new Date()]);
    }
    bump_();
    return 'ok';
  }
  if (!/^[1-9]\d{0,9}$/.test(a1)) return 'err\tformat';
  if (cmd === 'gift') {              // V0.7: подарок игроку (a2 — данные, их пишет админка); у гостя без аккаунта подарков нет
    if (!u || !u.hash) return 'err\tnot found';
    if (!/^[0-9a-z|.\-]{0,300}$/.test(a2)) return 'err\tformat';
    if (String(sh.getRange(1, 18).getValue()) === '') sh.getRange(1, 18).setValue('gift');      // таблица от прошлой версии: подписать новый столбец
    var gn = giftOf_(u).n + 1;
    sh.getRange(u.row, 18).setValue(gn + '|' + a2);
    return 'ok\t' + gn;
  }
  if (cmd === 'peek') {              // V0.7: что хранится у игрока — прогресс, дом, подарок (чтобы админка могла посчитать его чекушки)
    if (!u || !u.hash) return 'err\tnot found';
    var ks = saveSheet_(), kr = findRow_(ks, 1, a1), kv = kr ? ks.getRange(kr, 1, 1, 6).getValues()[0] : ['', 0, '', '', 0, ''], kg = giftOf_(u);
    return ['ok', Number(kv[1]) || 0, String(kv[3]), Number(kv[4]) || 0, String(kv[5]), kg.n, kg.data, giftSeen_(a1), u.tokens.length, ts_(u.seen), u.ver, u.pf].join('\t');      // V0.9: + что знают устройства, сколько ключей, когда и откуда был последний отклик с ключом
  }
  if (cmd === 'ban' || cmd === 'unban') {
    var mark = cmd === 'ban' ? 'x' : '', note = cmd === 'ban' ? String(a2).substr(0, 200) : '';
    if (u) sh.getRange(u.row, 12, 1, 2).setValues([[mark, note]]);
    else if (cmd === 'ban') sh.appendRow([a1, '', '', '', '', '', new Date(), '', '', 0, '', mark, note]);       // игрок без аккаунта: строка только ради блокировки
    onForget_(a1);
    bump_();
    return 'ok';
  }
  if (cmd === 'badge') {             // значок рядом с ником (a2: 0 — убрать, 1 — создатель игры, 2 — модератор, 3 — друг игры)
    if (!u || !u.hash) return 'err\tnot found';
    var b = parseInt(a2, 10) || 0;
    if (b < 0 || b > BADGES) return 'err\tformat';
    if (String(sh.getRange(1, 14).getValue()) === '') sh.getRange(1, 14).setValue('badge');      // таблица, созданная версией 0.4: у неё ещё нет такого столбца
    sh.getRange(u.row, 14).setValue(b ? b : '');
    bump_();
    return 'ok';
  }
  if (cmd === 'del') {               // удалить игрока совсем: аккаунт, рекорды, уровни, сохранение, переписку с поддержкой
    var n = delRows_(recSheet_(), 2, a1) + delRows_(lvlSheet_(), 2, a1);
    delRows_(saveSheet_(), 1, a1); delRows_(supSheet_(), 2, a1); delRows_(voteSheet_(), 3, a1); revsForget_(a1);
    if (u) sh.deleteRow(u.row);
    onForget_(a1);
    bump_();
    return 'ok\t' + n + '\t' + (u ? 1 : 0);
  }
  if (cmd === 'delhome') {           // V0.6: очистить дом игрока (обстановку и говорящего Мела); участок остаётся за ним
    if (!u || !u.hash) return 'err\tnone';
    var hs = saveSheet_(), hr = findRow_(hs, 1, a1);
    if (hr) hs.getRange(hr, 5, 1, 2).setValues([[(Number(hs.getRange(hr, 5).getValue()) || 0) + 1, '']]);
    revsForget_(a1);
    sh.getRange(u.row, 16).setValue('');
    bump_();
    return 'ok\t' + (hr ? 1 : 0);
  }
  if (cmd === 'resetpw') {           // новый пароль игроку (a2 — SHA-256 пароля, как его прислала бы игра); со всех устройств он выходит
    if (!u || !u.hash) return 'err\tnot found';
    if (!/^[0-9a-f]{64}$/.test(a2)) return 'err\tformat';
    var salt = rnd_().substr(0, 16);
    sh.getRange(u.row, 4, 1, 3).setValues([[salt, sha_(salt + ':' + a2), '']]);
    return 'ok';
  }
  if (cmd === 'nick') {              // сменить ник игроку
    if (!u || !u.hash) return 'err\tnot found';
    if (!nickOk_(a2)) return 'err\tbadnick';
    if (U.byKey[nickKey_(a2)] && U.byKey[nickKey_(a2)].uid !== u.uid) return 'err\ttaken';
    sh.getRange(u.row, 2, 1, 2).setValues([[a2, nickKey_(a2)]]);
    bump_();
    return 'ok';
  }
  return 'err\tunknown';
}
function delRows_(sh, col, uid) {    // удалить все строки игрока, снизу вверх
  var n = sh.getLastRow() - 1, cnt = 0;
  if (n < 1) return 0;
  var v = sh.getRange(2, col, n, 1).getValues();
  for (var i = n - 1; i >= 0; i--) if (String(v[i][0]) === uid) { sh.deleteRow(i + 2); cnt++; }
  return cnt;
}
