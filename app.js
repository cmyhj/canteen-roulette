/* 今天吃什么 · 食堂随机机
   权重 = 0.18^净计数，抽中 +1，每轮结算时按"目标频率"扣减：
   喜欢 L 级每轮扣 1 + L/2（每两轮比普通菜多吃 L 次），不喜欢扣 0.5（少一次）。
   —— 讨厌则权重归零。 */
(function () {
  'use strict';

  var STORE_KEY = 'canteen-roulette-v1';

  var DEFAULT_SETTINGS = {
    residual: 0.35,     // 净计数每 +1，权重乘 0.35
    ver: 2
  };

  // 示例菜单：南航将军路校区常见窗口。价格与楼层请按自己校区的实际情况改。
  var SEED = [
    ['红烧肉盖饭', 15, '一食堂 · 二楼', '将军路校区 一食堂'],
    ['番茄鸡蛋面', 10, '一食堂 · 一楼', '将军路校区 一食堂'],
    ['小馄饨', 8, '一食堂 · 一楼', '将军路校区 一食堂'],
    ['鸡蛋灌饼', 6, '一食堂 · 一楼', '将军路校区 一食堂'],
    ['凉皮 + 肉夹馍', 13, '一食堂 · 一楼', '将军路校区 一食堂'],
    ['黄焖鸡米饭', 16, '二食堂 · 二楼', '将军路校区 二食堂'],
    ['麻辣香锅', 22, '二食堂 · 三楼', '将军路校区 二食堂'],
    ['小笼包 + 豆浆', 9, '二食堂 · 一楼', '将军路校区 二食堂'],
    ['蛋炒饭 + 紫菜汤', 11, '二食堂 · 一楼', '将军路校区 二食堂'],
    ['烤鱼饭', 26, '二食堂 · 三楼', '将军路校区 二食堂'],
    ['铁板饭', 15, '三食堂 · 一楼', '将军路校区 三食堂'],
    ['石锅拌饭', 18, '三食堂 · 二楼', '将军路校区 三食堂'],
    ['酸菜鱼套餐', 24, '三食堂 · 二楼', '将军路校区 三食堂'],
    ['卤肉饭', 14, '三食堂 · 一楼', '将军路校区 三食堂'],
    ['鸡排饭', 14, '四食堂 · 一楼', '将军路校区 四食堂'],
    ['砂锅粥', 12, '四食堂 · 一楼', '将军路校区 四食堂'],
    ['猪脚饭', 17, '四食堂 · 二楼', '将军路校区 四食堂'],
    ['麻辣烫', 18, '五食堂 · 二楼', '将军路校区 五食堂'],
    ['冒菜', 20, '五食堂 · 二楼', '将军路校区 五食堂'],
    ['咖喱鸡饭', 15, '五食堂 · 一楼', '将军路校区 五食堂'],
    ['牛肉拉面', 14, '清真食堂', '将军路校区 清真食堂'],
    ['手抓饭', 16, '清真食堂', '将军路校区 清真食堂'],
    ['兰州炒面片', 15, '清真食堂', '将军路校区 清真食堂'],
    ['自助套餐', 18, '教工餐厅', '将军路校区 教工餐厅']
  ];

  /* ── 工具 ─────────────────────────────────────── */
  function $(id) { return document.getElementById(id); }
  function uid() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }
  function fmtPrice(p) {
    var n = Number(p) || 0;
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
  }
  function relTime(ts) {
    var s = (Date.now() - ts) / 1000;
    if (s < 60) return '刚刚';
    if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
    if (s < 86400 * 7) return Math.floor(s / 86400) + ' 天前';
    return new Date(ts).toLocaleDateString('zh-CN');
  }

  /* ── 状态 ─────────────────────────────────────── */
  var state = loadState();

  function seedDishes() {
    return SEED.map(function (r) {
      return {
        id: uid(),
        name: r[0],
        price: r[1],
        shop: r[2],
        address: r[3],
        affinity: 0,   // 0 一般 | 1 喜欢 | -1 不喜欢 | -2 讨厌
        lastPick: 0,
        picks: 0,      // 历史抽中总次数
        count: 0       // 净计数：每轮结束整体 -1，多余次数保留
      };
    });
  }

  function seedState() {
    return { version: 1, roundNo: 1, dishes: seedDishes(), history: [], settings: Object.assign({}, DEFAULT_SETTINGS) };
  }

  function normalizeDish(d) {
    var picks = Number(d.picks) || 0;
    var count;
    if (d.count != null) count = clamp(Number(d.count) || 0, -10, 50);
    else if (d.round != null) count = d.round ? 1 : 0;   // 上一版用 round 布尔
    else count = picks > 0 ? 1 : 0;                       // 更早的版本只有 picks
    var aff = Math.round(Number(d.affinity) || 0);
    if (aff > 10) aff = 10;
    if (aff < -2) aff = -2;
    return {
      id: d.id || uid(),
      name: String(d.name || '').trim(),
      price: Number(d.price) || 0,
      shop: String(d.shop || '').trim(),
      address: String(d.address || '').trim(),
      affinity: aff,          // -2 讨厌 | -1 不喜欢 | 0 一般 | ≥1 喜欢 N 级
      lastPick: Number(d.lastPick) || 0,
      picks: picks,
      count: count
    };
  }

  function normalizeSettings(raw) {
    var st = Object.assign({}, DEFAULT_SETTINGS, raw || {});
    // 旧版本存的是 decay(0.82)，换算成 residual(0.18)
    if (st.residual == null && typeof st.decay === 'number') st.residual = clamp(1 - st.decay, 0.02, 0.95);
    // v1 的默认 0.18 太陡，喜欢菜吃完一次会掉到普通菜以下，统一升级到 0.35
    if (!(raw && raw.ver) && Math.abs(Number(st.residual) - 0.18) < 1e-6) st.residual = DEFAULT_SETTINGS.residual;
    st.ver = 2;
    delete st.decay;
    delete st.tauHours;
    delete st.freqPenalty;
    delete st.likeBoost;      // 态度改用"目标频率 + 倍数"，不再用单个权重系数
    delete st.dislikePenalty;
    return st;
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return seedState();
      var s = JSON.parse(raw);
      if (!s || !Array.isArray(s.dishes) || !s.dishes.length) return seedState();
      return {
        version: 1,
        roundNo: Number(s.roundNo) || 1,
        dishes: s.dishes.map(normalizeDish).filter(function (d) { return d.name; }),
        history: Array.isArray(s.history) ? s.history.slice(0, 300) : [],
        settings: normalizeSettings(s.settings)
      };
    } catch (e) {
      return seedState();
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      /* 存储满了也不该让界面卡死 */
    }
  }

  /* ── 概率模型 ─────────────────────────────────── */
  var W_MAX = 30;       // 权重上限（喜欢高等级 + 负计数时可能很大）
  var W_MIN = 0.0002;

  // 态度倍数：喜欢 L 级 = (1 + 3L) 倍（4×、7×、10×…），不喜欢 = 0.5 倍，讨厌 = 0
  function affBoost(a) {
    if (a >= 1) return 1 + 3 * a;
    if (a === -1) return 0.5;
    return 1;
  }

  function weightOf(d) {
    if (d.affinity === -2) return 0;            // 讨厌：归零
    var residual = Number(state.settings.residual);
    if (isNaN(residual)) residual = 0.18;
    return clamp(affBoost(d.affinity) * Math.pow(clamp(residual, 0.01, 1), d.count || 0), W_MIN, W_MAX);
  }

  // 每轮结算扣多少 = 目标频率：喜欢 L 级 1+L/2，一般 1，不喜欢 0.5
  function settleAmount(d) {
    var a = d.affinity;
    if (a >= 1) return 1 + a / 2;
    if (a === -1) return 0.5;
    return 1;
  }

  // 所有可抽的菜都至少抽中过一次 → 各自按目标频率扣减计数
  function settleRound() {
    var pool = state.dishes.filter(function (d) { return d.affinity !== -2; });
    if (!pool.length) return false;
    for (var i = 0; i < pool.length; i++) if ((pool[i].count || 0) < 1) return false;
    pool.forEach(function (d) { d.count = (d.count || 0) - settleAmount(d); });
    state.roundNo = (Number(state.roundNo) || 1) + 1;
    return true;
  }

  function countStats() {
    var pool = state.dishes.filter(function (d) { return d.affinity !== -2; });
    var pending = pool.filter(function (d) { return (d.count || 0) < 1; }).length;
    return { total: pool.length, pending: pending };
  }

  function resetCounts() {
    state.dishes.forEach(function (d) { d.count = 0; });
    state.roundNo = 1;
    save();
    renderPool();
  }

  function weightsNow() {
    var now = Date.now();
    var list = state.dishes.map(function (d) { return { d: d, w: weightOf(d, now) }; });
    var total = list.reduce(function (a, x) { return a + x.w; }, 0);
    return { list: list, total: total, now: now };
  }

  function pctOf(w, total) {
    if (total <= 0) return 0;
    return (w / total) * 100;
  }

  function fmtPct(p) {
    if (p <= 0) return '0%';
    if (p < 0.1) return '<0.1%';
    return (p < 1 ? p.toFixed(1) : p.toFixed(0)) + '%';
  }

  /* ── 抽取 ─────────────────────────────────────── */
  var rolling = false;
  var rollToken = 0;
  var currentId = null;

  function available() {
    return state.dishes.filter(function (d) { return weightOf(d, Date.now()) > 0; });
  }

  function pick(list) {
    var now = Date.now();
    var ws = list.map(function (d) { return weightOf(d, now); });
    var total = ws.reduce(function (a, b) { return a + b; }, 0);
    if (total <= 0) return null;
    var r = Math.random() * total;
    for (var i = 0; i < list.length; i++) {
      r -= ws[i];
      if (r <= 0) return list[i];
    }
    return list[list.length - 1];
  }

  function roll() {
    if (rolling) return;
    var list = available();
    // 残留权重设成 0 时，一轮抽满会没有候选：先结算再重试
    if (!list.length && settleRound()) {
      save();
      renderPool();
      list = available();
    }
    if (!list.length) {
      if (!state.dishes.length) { setTip('菜单是空的，先去「编辑菜单」加几个菜。'); openEditor(); }
      else setTip('所有菜都被标成「讨厌」了，先在下面放开几个。');
      return;
    }
    rolling = true;
    var btn = $('btnDraw');
    btn.disabled = true;
    var slot = $('slot');
    slot.dataset.state = 'rolling';
    $('slotTag').textContent = '抽取中';
    $('slotFoot').textContent = '';
    $('quick').hidden = true;

    var t0 = performance.now();
    var dur = 1100;
    var token = ++rollToken;

    function tick() {
      if (token !== rollToken) return;
      var el = performance.now() - t0;
      if (el >= dur) { finish(list); return; }
      var p = el / dur;
      var d = list[Math.floor(Math.random() * list.length)];
      $('slotName').textContent = d.name;
      $('slotShop').textContent = d.shop || '—';
      $('slotAddr').textContent = d.address || '';
      $('slotPrice').textContent = '¥' + fmtPrice(d.price);
      setTimeout(tick, 38 + 300 * Math.pow(p, 3.2));
    }
    // 用定时器而不是 rAF：切到后台标签页时 rAF 会停，定时器仍会走完
    setTimeout(tick, 16);
  }

  function finish(list) {
    var d = pick(list);
    rolling = false;
    $('btnDraw').disabled = false;
    if (!d) { setTip('这一轮没抽出来，再点一次。'); $('slot').dataset.state = 'idle'; return; }

    d.lastPick = Date.now();
    d.picks = (d.picks || 0) + 1;
    d.count = (d.count || 0) + 1;
    state.history.unshift({ id: d.id, name: d.name, shop: d.shop, ts: d.lastPick });
    state.history = state.history.slice(0, 300);

    // 全部菜都至少抽中过一次 → 全体计数 -1
    var settled = settleRound();
    save();

    currentId = d.id;
    showDish(d, true);
    renderQuick(d);
    renderPool();
    renderRecent();

    var p = pctAfter(d);
    var cs = countStats();
    if (settled) {
      setTip('这 ' + cs.total + ' 个菜都抽过一遍了，按各自频率扣减计数（喜欢扣得多，多吃的保留）。现在第 ' + state.roundNo + ' 轮。');
    } else {
      var shown = Math.max(0, d.count);
      shown = (shown % 1) ? shown.toFixed(1) : String(shown);
      setTip('计数 +1（现为 ' + shown + '），概率 ' + fmtPct(p) + '；还差 ' + cs.pending + ' 个没结清。');
    }
    $('btnDraw').querySelector('span').textContent = '再抽一个';
  }

  function pctAfter(d) {
    var now = Date.now();
    var total = 0;
    state.dishes.forEach(function (x) { total += weightOf(x, now); });
    return pctOf(weightOf(d, now), total);
  }

  function affLabel(a) {
    if (a === -2) return '讨厌';
    if (a === -1) return '不喜欢';
    if (a >= 1) return '喜欢 ×' + a;
    return '一般';
  }

  function showDish(d, picked) {
    var slot = $('slot');
    slot.dataset.state = picked ? 'picked' : 'idle';
    $('slotTag').textContent = picked ? '今天就吃' : '待机';
    $('slotName').textContent = d.name;
    $('slotShop').textContent = d.shop || '—';
    $('slotAddr').textContent = d.address || '';
    $('slotPrice').textContent = '¥' + fmtPrice(d.price);
    var note = '';
    if (d.affinity === -2) note = '已排除';
    else {
      var p = pctAfter(d);
      note = p > 0 ? '下次概率 ' + fmtPct(p) : '本轮已抽过';
    }
    $('slotFoot').textContent = picked ? '态度：' + affLabel(d.affinity) + ' · ' + note : '';
  }

  /* ── 抽中后的态度快捷键 ───────────────────────── */
  var AFF = [
    { v: 1, ico: '♥', label: '喜欢' },
    { v: 0, ico: '·', label: '一般' },
    { v: -1, ico: '↓', label: '不喜欢' },
    { v: -2, ico: '✕', label: '讨厌' }
  ];

  function renderQuick(d) {
    var box = $('quick');
    box.hidden = false;
    box.innerHTML = '';
    AFF.forEach(function (a) {
      var b = document.createElement('button');
      b.className = 'qbtn';
      b.type = 'button';
      var on = a.v === 1 ? d.affinity >= 1 : d.affinity === a.v;
      b.setAttribute('aria-pressed', String(on));
      var label = a.label;
      if (a.v === 1 && d.affinity >= 1) label = '喜欢 ×' + d.affinity;
      b.innerHTML = '<span class="ico">' + a.ico + '</span><span>' + label + '</span>';
      b.addEventListener('click', function () {
        if (a.v === 1) setAffinity(d.id, d.affinity >= 1 ? Math.min(10, d.affinity + 1) : 1);
        else setAffinity(d.id, a.v);
      });
      box.appendChild(b);
    });
  }

  function setAffinity(id, v) {
    var d = state.dishes.find(function (x) { return x.id === id; });
    if (!d) return;
    d.affinity = v;
    save();
    if (currentId === id) {
      showDish(d, true);
      renderQuick(d);
      if (v === -2) setTip('「' + d.name + '」已排除，不会再抽到。');
      else if (v === -1) setTip('「' + d.name + '」每两轮吃 1 次（普通菜 2 次）。');
      else if (v >= 1) setTip('「' + d.name + '」喜欢 ×' + v + '：每两轮吃 ' + (2 + v) + ' 次（普通菜 2 次）。');
      else setTip('「' + d.name + '」回到常规：每两轮 2 次。');
    }
    renderPool();
  }

  /* ── 概率榜 ───────────────────────────────────── */
  function renderPool() {
    var ul = $('pool');
    var q = ($('search').value || '').trim().toLowerCase();
    var W = weightsNow();
    var rows = W.list.slice().sort(function (a, b) { return b.w - a.w; });

    // 刚抽中的那一个置顶，让「降温」看得见
    if (currentId) {
      rows.sort(function (a, b) {
        if (a.d.id === currentId) return -1;
        if (b.d.id === currentId) return 1;
        return b.w - a.w;
      });
    }

    var visible = rows.filter(function (x) {
      if (!q) return true;
      return (x.d.name + ' ' + x.d.shop + ' ' + x.d.address).toLowerCase().indexOf(q) >= 0;
    });

    var cs = countStats();
    $('poolCount').textContent = '第 ' + (Number(state.roundNo) || 1) + ' 轮 · 待抽 ' + cs.pending + ' 个';
    ul.innerHTML = '';

    if (!visible.length) {
      var li = document.createElement('li');
      li.className = 'empty';
      li.textContent = q ? '没有匹配的菜' : '菜单是空的';
      ul.appendChild(li);
      return;
    }

    visible.forEach(function (x) {
      var d = x.d;
      var pct = pctOf(x.w, W.total);
      var li = document.createElement('li');
      li.className = 'pitem';
      if (x.w <= 0) li.dataset.off = '1';
      if (d.id === currentId) li.dataset.last = '1';

      var tags = '';
      if (d.id === currentId) tags += '<i class="p-cur">刚抽中</i>';
      var cn = Math.max(0, d.count || 0);
      if (cn >= 0.05) {
        var num = (cn % 1) ? cn.toFixed(1) : String(Math.round(cn));
        tags += '<i class="p-cnt" title="净计数（欠账部分按 0 显示）">+' + num + '</i>';
      }
      if (d.affinity >= 1) tags += '<i class="p-like">喜欢 ×' + d.affinity + '</i>';
      else if (d.affinity === -2) tags += '<i class="p-hate">讨厌</i>';
      else if (d.affinity === -1) tags += '<i class="p-hate" style="color:#9aa1af">不喜欢</i>';

      var barW = x.w <= 0 ? 0 : Math.min(1, x.w) * 100;

      li.innerHTML =
        '<div class="p-top"><span class="p-name"></span>' + tags + '</div>' +
        '<div class="p-pct">' + (x.w <= 0 ? '排除' : fmtPct(pct)) + '</div>' +
        '<div class="p-sub"></div>' +
        '<div class="p-bar" title="当前权重 ' + Math.round(x.w * 100) + '%（常规为 100%）"><i style="width:' + barW.toFixed(1) + '%"></i></div>';

      li.querySelector('.p-name').textContent = d.name;
      li.querySelector('.p-sub').textContent = '¥' + fmtPrice(d.price) + ' · ' + (d.shop || '—');
      ul.appendChild(li);
    });
  }

  /* ── 最近抽到 ─────────────────────────────────── */
  function renderRecent() {
    var box = $('recent');
    var items = state.history.slice(0, 3);
    if (!items.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = '<div class="recent-title">最近抽到</div>';
    items.forEach(function (h) {
      var row = document.createElement('div');
      row.className = 'rc';
      var n = document.createElement('span');
      n.className = 'rc-name';
      n.textContent = h.name;
      var t = document.createElement('span');
      t.className = 'rc-time';
      t.textContent = relTime(h.ts);
      row.appendChild(n);
      row.appendChild(t);
      box.appendChild(row);
    });
  }

  /* ── 提示 ─────────────────────────────────────── */
  var tipTimer = null;
  function setTip(text) {
    $('tip').textContent = text;
  }

  /* ── 编辑菜单 ─────────────────────────────────── */
  var dlgEdit = $('dlgEdit');

  function openEditor() {
    var wrap = $('editList');
    wrap.innerHTML = '';
    state.dishes.forEach(function (d) { wrap.appendChild(editRow(d)); });
    var s = state.settings;
    $('setResidual').value = s.residual;
    dlgEdit.showModal();
  }

  function editRow(d) {
    var row = document.createElement('div');
    row.className = 'edit-row';
    row.dataset.id = d.id || '';

    function input(cls, ph, val, type) {
      var el = document.createElement('input');
      el.className = cls;
      el.placeholder = ph;
      el.value = val == null ? '' : val;
      if (type) { el.type = type; if (type === 'number') { el.min = '0'; el.step = '0.5'; } }
      return el;
    }

    row.appendChild(input('f-name', '菜名', d.name));
    row.appendChild(input('f-price', '价格', d.price, 'number'));
    row.appendChild(input('f-shop', '店名 / 窗口', d.shop));
    row.appendChild(input('f-addr', '地址', d.address));

    var sel = document.createElement('select');
    sel.className = 'f-aff';
    var opts = [['-2', '讨厌'], ['-1', '不喜欢'], ['0', '一般']];
    for (var lv = 1; lv <= 6; lv++) opts.push([String(lv), '喜欢 ×' + lv]);
    opts.forEach(function (o) {
      var opt = document.createElement('option');
      opt.value = o[0];
      opt.textContent = o[1];
      if (String(d.affinity) === o[0]) opt.selected = true;
      sel.appendChild(opt);
    });
    row.appendChild(sel);

    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'del';
    del.textContent = '×';
    del.title = '删除';
    del.addEventListener('click', function () { row.remove(); });
    row.appendChild(del);

    return row;
  }

  function saveEditor() {
    var rows = [].slice.call($('editList').querySelectorAll('.edit-row'));
    var byId = {};
    state.dishes.forEach(function (d) { byId[d.id] = d; });
    var next = [];

    rows.forEach(function (row) {
      var name = row.querySelector('.f-name').value.trim();
      if (!name) return;
      var old = byId[row.dataset.id];
      next.push(normalizeDish({
        id: old ? old.id : uid(),
        name: name,
        price: row.querySelector('.f-price').value,
        shop: row.querySelector('.f-shop').value.trim(),
        address: row.querySelector('.f-addr').value.trim(),
        affinity: Number(row.querySelector('.f-aff').value),
        lastPick: old ? old.lastPick : 0,
        picks: old ? old.picks : 0,
        count: old ? old.count : 0
      }));
    });

    if (!next.length) {
      alert('至少要留一个菜，不然没法抽。');
      return;
    }

    var s = state.settings;
    s.residual = clamp(Number($('setResidual').value), 0.01, 1);

    state.dishes = next;
    save();
    renderPool();

    if (currentId && !next.some(function (d) { return d.id === currentId; })) {
      currentId = null;
      $('quick').hidden = true;
      $('slot').dataset.state = 'idle';
      $('slotTag').textContent = '待机';
      $('slotName').textContent = '准备好了吗';
      $('slotShop').textContent = '点下面的大按钮，交给运气';
      $('slotAddr').textContent = '';
      $('slotPrice').textContent = '';
      $('slotFoot').textContent = '';
    } else if (currentId) {
      var cur = next.find(function (d) { return d.id === currentId; });
      showDish(cur, true);
      renderQuick(cur);
    }
    setTip('菜单已保存：' + next.length + ' 个菜。');
    dlgEdit.close();
  }

  /* ── 计数归零 ─────────────────────────────────── */
  function resetCooldown() {
    if (!confirm('把所有菜的计数清零、回到第 1 轮？抽取记录保留。')) return;
    resetCounts();
    if (currentId) {
      var cur = state.dishes.find(function (d) { return d.id === currentId; });
      if (cur) { showDish(cur, true); renderQuick(cur); }
    }
    setTip('计数已清零，所有菜回到常规权重。');
    dlgEdit.close();
  }

  /* ── 导入导出 ─────────────────────────────────── */
  function doExport() {
    var data = { version: 1, exportedAt: new Date().toISOString(), dishes: state.dishes, settings: state.settings };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '今天吃什么-菜单.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  function doImport(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var raw = JSON.parse(String(reader.result));
        var arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.dishes) ? raw.dishes : null);
        if (!arr || !arr.length) throw new Error('empty');
        var list = arr.map(normalizeDish).filter(function (d) { return d.name; });
        if (!list.length) throw new Error('empty');
        state.dishes = list;
        if (raw && raw.settings) state.settings = normalizeSettings(raw.settings);
        currentId = null;
        save();
        renderPool();
        openEditor();
        setTip('已导入 ' + list.length + ' 个菜。');
      } catch (e) {
        alert('这个 JSON 读不出来，检查一下格式。');
      }
    };
    reader.readAsText(file);
  }

  /* ── 记录 ─────────────────────────────────────── */
  function openHistory() {
    var ul = $('historyList');
    ul.innerHTML = '';
    if (!state.history.length) {
      var li = document.createElement('li');
      li.className = 'empty';
      li.textContent = '还没有记录，先抽一个。';
      ul.appendChild(li);
    } else {
      state.history.slice(0, 60).forEach(function (h) {
        var li = document.createElement('li');
        li.className = 'hitem';
        var left = document.createElement('span');
        left.textContent = h.name;
        var shop = document.createElement('span');
        shop.className = 'h-shop';
        shop.textContent = h.shop || '';
        left.appendChild(shop);
        var right = document.createElement('span');
        right.className = 'h-time';
        right.textContent = relTime(h.ts);
        li.appendChild(left);
        li.appendChild(right);
        ul.appendChild(li);
      });
    }
    $('dlgHistory').showModal();
  }

  /* ── 事件绑定 ─────────────────────────────────── */
  function bind() {
    $('btnDraw').addEventListener('click', roll);
    $('btnEdit').addEventListener('click', openEditor);
    $('btnHistory').addEventListener('click', openHistory);
    $('btnAddRow').addEventListener('click', function () {
      var row = editRow({ name: '', price: '', shop: '', address: '', affinity: 0 });
      $('editList').appendChild(row);
      row.querySelector('.f-name').focus();
    });
    $('btnSaveEdit').addEventListener('click', saveEditor);
    $('btnExport').addEventListener('click', doExport);
    $('btnResetCool').addEventListener('click', resetCooldown);
    $('btnImport').addEventListener('click', function () { $('fileImport').click(); });
    $('fileImport').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) doImport(f);
      e.target.value = '';
    });
    $('btnSeed').addEventListener('click', function () {
      if (!confirm('用示例菜单覆盖现在的数据？记录也会清掉。')) return;
      state = seedState();
      currentId = null;
      save();
      renderPool();
      renderRecent();
      $('quick').hidden = true;
      $('slot').dataset.state = 'idle';
      $('slotTag').textContent = '待机';
      $('slotName').textContent = '准备好了吗';
      $('slotShop').textContent = '点下面的大按钮，交给运气';
      $('slotAddr').textContent = '';
      $('slotPrice').textContent = '';
      $('slotFoot').textContent = '';
      setTip('已恢复示例菜单（' + state.dishes.length + ' 个菜），记得改成你自己的窗口。');
      openEditor();
    });
    $('btnClearHistory').addEventListener('click', function () {
      if (!confirm('清空抽取记录？计数也会一起清零。')) return;
      state.history = [];
      state.dishes.forEach(function (d) { d.lastPick = 0; d.picks = 0; d.count = 0; });
      state.roundNo = 1;
      save();
      openHistory();
      renderPool();
      renderRecent();
      setTip('记录与冷却状态已重置。');
    });
    $('search').addEventListener('input', renderPool);

    document.addEventListener('keydown', function (e) {
      if (document.querySelector('dialog[open]')) return;
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space' || e.code === 'Enter' || e.key === 'Enter') {
        e.preventDefault();
        roll();
      }
    });
  }

  /* ── 启动 ─────────────────────────────────────── */
  function init() {
    bind();
    renderPool();
    renderRecent();
    setTip('第 ' + (Number(state.roundNo) || 1) + ' 轮 · 共 ' + state.dishes.length + ' 个候选，按空格或点按钮开始。');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
