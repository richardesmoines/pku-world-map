(() => {
  const W = 2484, H = 1672;
  const svg = document.getElementById('map');
  const routesG = document.getElementById('routes');
  const markersG = document.getElementById('markers');
  const tooltip = document.getElementById('tooltip');
  const mapwrap = document.getElementById('mapwrap');
  const listEl = document.getElementById('list');
  const detail = document.getElementById('detail');
  const searchEl = document.getElementById('search');

  let DATA = null;
  let PEOPLE = [];
  let state = { cat: 'all', decade: 'all', q: '', personKey: null, visitIdx: 0, locFilter: null, heat: false, series: null };
  const HOME = { x: 560, y: 250, w: 1880, h: 1880 * (H / W) };
  let view = { ...HOME };

  const CAT_COLOR = { '元首': '#94070A', '政府首脑': '#b8894a', '国际组织': '#2f6f8f', '议长': '#5c7a4a', '前政要': '#7a5c99', '副总统级': '#8a6a3a', '王室成员': '#b06a4a', '部长级': '#5a7d8c' };

  const $ = (s) => document.querySelector(s);

  function applyView() {
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
    // keep labels / markers a roughly constant size on screen while zooming
    const scale = Math.min(mapwrap.clientWidth / view.w, mapwrap.clientHeight / view.h) || 1;
    const fs = Math.min(40, Math.max(6, 12.5 / scale));
    const dr = Math.min(22, Math.max(2.5, 6.5 / scale));
    document.querySelectorAll('#markers .mlabel').forEach(t => { t.style.fontSize = fs + 'px'; });
    document.querySelectorAll('#markers .dot').forEach(c => { c.style.r = dr + 'px'; });
    document.querySelectorAll('#markers .ring').forEach(c => { c.style.r = (dr * 1.7) + 'px'; });
    const sr = Math.min(30, Math.max(4, 12 / scale));
    document.querySelectorAll('#routes .stop circle').forEach(c => { c.style.r = sr + 'px'; });
    document.querySelectorAll('#routes .stop text').forEach(t => { t.style.fontSize = (sr * 1.05) + 'px'; });
    document.querySelectorAll('#routes .route-line').forEach(p => { p.style.strokeWidth = Math.max(2.5, 5 / scale) + 'px'; });
  }

  function zoomAt(factor, cx, cy) {
    const nw = Math.min(W * 1.6, Math.max(220, view.w / factor));
    const k = nw / view.w;
    const nx = cx - (cx - view.x) * k;
    const ny = cy - (cy - view.y) * k;
    view = { x: nx, y: ny, w: nw, h: view.h * k };
    clampView(); applyView();
  }
  function clampView() {
    // 只限制缩放范围；平移不再夹在底图边界内，可以自由拖动
    view.w = Math.min(W * 1.6, Math.max(220, view.w));
    view.h = view.w * (H / W);
  }
  function svgPoint(evt) {
    const r = mapwrap.getBoundingClientRect();
    const sx = r.width / view.w, sy = r.height / view.h;
    // account for letterboxing (preserveAspectRatio meet)
    const scale = Math.min(sx, sy);
    const offX = (r.width - W * scale) / 2, offY = (r.height - H * scale) / 2;
    return {
      x: (evt.clientX - r.left - offX) / scale,
      y: (evt.clientY - r.top - offY) / scale,
      clientX: evt.clientX, clientY: evt.clientY
    };
  }

  function fitTo(points, pad = 120) {
    if (!points.length) return;
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    points.forEach(p => { minx = Math.min(minx, p.x); miny = Math.min(miny, p.y); maxx = Math.max(maxx, p.x); maxy = Math.max(maxy, p.y); });
    let w = Math.max(maxx - minx + pad * 2, 520);
    let h = w * (H / W);
    if (h < maxy - miny + pad * 2) { h = maxy - miny + pad * 2; w = h * (W / H); }
    view = { x: (minx + maxx) / 2 - w / 2, y: (miny + maxy) / 2 - h / 2, w, h };
    clampView(); applyView();
  }

  // ---------- avatars ----------
  function avatarHTML(ld, cls = 'avatar') {
    if (ld.avatar) {
      return `<img class="${cls}" src="assets/avatars/${ld.avatar}" alt="${ld.name}" loading="lazy">`;
    }
    const initials = (ld.en || ld.name).split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
    const c = CAT_COLOR[ld.cat] || '#8a7b6b';
    return `<div class="${cls} mono" style="background:${c}">${initials}</div>`;
  }

  // ---------- people (merge repeat visits) ----------
  function buildPeople() {
    const map = new Map();
    DATA.leaders.forEach(v => {
      const key = v.name + '|' + v.country;
      if (!map.has(key)) map.set(key, { key, name: v.name, en: v.en, country: v.country, flag: v.flag,
        cat: v.cat, title: v.title, avatar: v.avatar, visits: [] });
      const p = map.get(key);
      p.visits.push(v);
      if (!p.avatar && v.avatar) p.avatar = v.avatar;
    });
    PEOPLE = [...map.values()].map(p => {
      p.visits.sort((a, b) => a.date.localeCompare(b.date));
      p.first = p.visits[0].date;
      p.title = p.visits[p.visits.length - 1].title;
      p.years = p.visits.map(v => v.year).join(' / ');
      return p;
    }).sort((a, b) => a.first.localeCompare(b.first));
  }

  // ---------- sidebar ----------
  function filtered() {
    return PEOPLE.filter(p => {
      const vs = p.visits.filter(ld => {
        if (state.cat !== 'all' && ld.cat !== state.cat) return false;
        if (state.decade !== 'all' && String(ld.year).slice(0, 3) !== state.decade) return false;
        if (state.locFilter && !ld.locs.includes(state.locFilter)) return false;
        if (state.series && ld.country !== state.series) return false;
        return true;
      });
      if (!vs.length) return false;
      if (state.q) {
        const hay = (`${p.name}${p.en}${p.title}${p.country}` + p.visits.map(v => v.date).join('')).toLowerCase();
        if (!hay.includes(state.q.toLowerCase())) return false;
      }
      return true;
    });
  }

  function renderList() {
    const arr = filtered();
    if (!arr.length) {
      listEl.innerHTML = `<li class="empty">该筛选条件下暂无人物${state.locFilter ? '——这个地点还没有收录到访者' : ''}</li>`;
      $('#stats').textContent = `0 位 / ${DATA.leaders.length} 人次 · ${Object.keys(DATA.locs).length} 个地点`;
      return;
    }
    listEl.innerHTML = arr.map(p => `
      <li class="card ${state.personKey === p.key ? 'active' : ''}" data-key="${p.key}">
        ${avatarHTML(p)}
        <div class="cinfo">
          <div class="cname">${p.name}</div>
          <div class="ctitle">${p.flag} ${p.title}${p.visits.length > 1 ? ' · ' + p.visits.length + ' 次来访' : ''}</div>
        </div>
        <div class="cyear">${p.years}</div>
      </li>`).join('');
    listEl.querySelectorAll('.card').forEach(el => {
      el.addEventListener('click', () => showPerson(el.dataset.key));
    });
    $('#stats').textContent = `${arr.length} 位 / ${DATA.leaders.length} 人次 · ${Object.keys(DATA.locs).length} 个地点`;
  }

  function renderDecades() {
    const ds = [...new Set(DATA.leaders.map(l => String(l.year).slice(0, 3)))].sort();
    const el = $('#decades');
    el.innerHTML = `<button class="${state.decade === 'all' ? 'active' : ''}" data-d="all">全部年代</button>` +
      ds.map(d => `<button class="${state.decade === d ? 'active' : ''}" data-d="${d}">${d}0s</button>`).join('');
    el.querySelectorAll('button').forEach(b => b.onclick = () => {
      state.decade = b.dataset.d; renderDecades(); renderList();
    });
  }

  // ---------- country series ----------
  function renderSeries() {
    const el = $('#series'); if (!el) return;
    const cnt = {};
    DATA.leaders.forEach(l => { if (l.cat === '国际组织') return; cnt[l.country] = (cnt[l.country] || 0) + 1; });
    const arr = Object.entries(cnt).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 10);
    el.innerHTML = `<span class="slab">国别系列</span>` + arr.map(([c, n]) =>
      `<button class="schip ${state.series === c ? 'active' : ''}" data-c="${c}">${c}<i>${n}</i></button>`).join('');
    el.querySelectorAll('button').forEach(b => b.onclick = () => {
      const c = b.dataset.c;
      if (state.series === c) { state.series = null; state.personKey = null; clearRoutes(); renderList(); renderSeries(); return; }
      state.series = c; state.cat = 'all'; state.decade = 'all'; state.q = ''; searchEl.value = '';
      state.personKey = null; state.locFilter = null;
      document.querySelectorAll('#filters .chip').forEach(x => x.classList.toggle('active', x.dataset.cat === 'all'));
      clearRoutes(); renderList(); renderSeries(); showSeries();
    });
  }

  function showSeries() {
    const c = state.series; if (!c) return;
    const vs = DATA.leaders.filter(l => l.country === c).sort((a, b) => a.date.localeCompare(b.date));
    const people = {}, venues = {}, tagsC = {};
    vs.forEach(v => {
      people[v.name + '|' + v.country] = 1;
      v.locs.forEach(id => { venues[id] = (venues[id] || 0) + 1; });
      (v.tags || []).forEach(t => { tagsC[t] = (tagsC[t] || 0) + 1; });
    });
    clearRoutes();
    detail.hidden = false;
    $('#davatar').style.display = 'none';
    $('#dname').textContent = `${c}系列`;
    $('#dtitle').textContent = `${vs.length} 人次 · ${Object.keys(people).length} 位 · ${vs[0].year}—${vs[vs.length - 1].year}`;
    $('#ddate').textContent = '按国家汇总的来访系列';
    $('#hroute').textContent = '系列到访地点';
    $('#droute').innerHTML = Object.entries(venues).sort((a, b) => b[1] - a[1])
      .map(([id, n]) => `<li>${DATA.locs[id].name} · ${n} 次</li>`).join('');
    $('#houtcome').textContent = '系列成果概览';
    $('#doutcome').textContent = '成果类型：' + Object.entries(tagsC).sort((a, b) => b[1] - a[1])
      .map(([t, n]) => `${t} ${n}`).join('、') + '。点击左侧人物可查看每次来访的动线与成果。';
    $('#dtagBlock').hidden = true;
    $('#dvisits').innerHTML = '';
    $('#dphotosBlock').hidden = true; $('#dnoteBlock').hidden = true; $('#dsrc').style.display = 'none';
    fitTo(Object.keys(venues).map(id => ({ x: DATA.locs[id].x, y: DATA.locs[id].y })), 260);
  }

  // ---------- map markers ----------
  function renderMarkers() {
    markersG.innerHTML = '';
    Object.entries(DATA.locs).forEach(([id, loc]) => {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      const nVisits = leadersAt(id).length;
      g.setAttribute('class', 'marker' + (nVisits ? '' : ' landmark'));
      g.dataset.loc = id;
      const off = { westgate:[-16,-16,'end'], office:[16,-14,'start'], campus:[18,26,'start'],
                    linhu:[-16,-12,'end'], library:[16,10,'start'], hall:[16,18,'start'],
                    yingjie:[18,10,'start'], zhibeizi:[-20,-16,'end'], gym:[18,10,'start'],
                    law:[18,22,'start'], langrun:[16,-10,'start'], sackler:[-16,-12,'end'],
                    packard:[-16,-18,'end'], dem:[-16,-10,'end'], physics:[16,6,'start'],
                    taigor:[-16,-14,'end'], nmr:[-16,-14,'end'],
                    saudi:[-16,-16,'end'], zhihua:[16,12,'start'], zhengda:[-16,-12,'end'], friendtree:[18,26,'start'], wprocessor:[-16,-14,'end'], yiti:[-16,-8,'end'], fangli:[-18,-14,'end'], guanghua:[18,-14,'start'], lake:[18,16,'start'], sis:[16,-12,'start'], chengzeyuan:[16,-14,'start'], yanjing:[-16,-16,'end'] }[id] || [16,6,'start'];
      const hitR = id === 'campus' ? 0 : 34;
      g.innerHTML = `
        <circle class="hit" cx="${loc.x}" cy="${loc.y}" r="${hitR}" fill="transparent"></circle>
        <circle class="ring" cx="${loc.x}" cy="${loc.y}" r="14"></circle>
        <circle class="dot" cx="${loc.x}" cy="${loc.y}" r="9"></circle>
        <text class="mlabel" x="${loc.x + off[0]}" y="${loc.y + off[1]}" text-anchor="${off[2]}">${loc.name}</text>`;
      g.addEventListener('mouseenter', (e) => showLocTooltip(id, e));
      g.addEventListener('mousemove', (e) => moveTooltip(e));
      g.addEventListener('mouseleave', hideTooltip);
      g.addEventListener('click', (e) => { e.stopPropagation(); pinLocation(id); });
      markersG.appendChild(g);
    });
  }

  function leadersAt(locId) {
    return DATA.leaders.filter(l => l.locs.includes(locId)).sort((a, b) => a.date.localeCompare(b.date));
  }

  function showLocTooltip(locId, evt) {
    const loc = DATA.locs[locId];
    const arr = leadersAt(locId);
    const shown = arr.slice(0, 7).map(l => `<div class="tl">· <b>${l.name}</b>（${l.year}，${l.title}）</div>`).join('');
    const more = arr.length > 7 ? `<div class="more">另有 ${arr.length - 7} 位…</div>` : '';
    const head = arr.length ? `${loc.name} · ${arr.length} 位到访者` : `${loc.name} · 暂无到访记录`;
    tooltip.innerHTML = `<h4>${head}</h4>${shown}${more}<div class="more">${loc.desc}</div>`;
    tooltip.classList.add('show');
    moveTooltip(evt);
    document.querySelectorAll('.marker').forEach(m => m.classList.toggle('hot', m.dataset.loc === locId));
    const ids = new Set(arr.map(l => l.id));
    document.querySelectorAll('.card').forEach(c => c.classList.toggle('dim', !ids.has(c.dataset.id)));
  }
  function moveTooltip(evt) {
    const r = mapwrap.getBoundingClientRect();
    let x = evt.clientX - r.left, y = evt.clientY - r.top - 14;
    tooltip.style.left = Math.max(160, Math.min(r.width - 160, x)) + 'px';
    tooltip.style.top = Math.max(110, y) + 'px';
  }
  function hideTooltip() {
    tooltip.classList.remove('show');
    document.querySelectorAll('.marker').forEach(m => m.classList.remove('hot'));
    document.querySelectorAll('.card').forEach(c => c.classList.remove('dim'));
  }

  function pinLocation(locId) {
    state.locFilter = locId;
    state.selected = null;
    clearRoutes();
    const loc = DATA.locs[locId];
    document.querySelectorAll('.marker').forEach(m => m.classList.toggle('hot', m.dataset.loc === locId));
    renderList();
    detail.hidden = false;
    const arr = leadersAt(locId);
    $('#davatar').style.display = 'none';
    $('#dname').textContent = loc.name;
    $('#dtitle').textContent = arr.length ? `${arr.length} 位外国政要曾到访此处` : '暂无收录的到访者（本地点仅作校园索引）';
    $('#ddate').textContent = loc.desc;
    const grouped = [];
    arr.forEach(v => {
      const k = v.name + '|' + v.country;
      let g = grouped.find(x => x.k === k);
      if (!g) { g = { k, name: v.name, title: v.title, visits: [] }; grouped.push(g); }
      g.visits.push(v);
    });
    $('#droute').innerHTML = grouped.length
      ? grouped.map(g => `<li><b>${g.name}</b> · ${g.visits.map(v => v.year).join('、')} · ${g.title}</li>`).join('')
      : '<li class="empty-li">暂无收录的到访记录</li>';
    $('#hroute').textContent = '到访动线';
    $('#houtcome').textContent = '来访成果';
    $('#doutcome').textContent = '—— 点击左侧人物，可查看其完整动线与来访成果。';
    $('#dtagBlock').hidden = true;
    $('#dnoteBlock').hidden = true;
    $('#dsrc').style.display = 'none';
    fitTo([{ x: loc.x, y: loc.y }], 260);
  }

  // ---------- routes ----------
  function clearRoutes() {
    routesG.innerHTML = '';
    detail.hidden = true;
  }

  function drawLeader(ld) {
    clearRoutes();
    const pts = ld.locs.map(id => DATA.locs[id]).filter(Boolean);
    if (!pts.length) return;

    if (pts.length > 1) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      const linePts = (ld.path && ld.path.length > 2) ? ld.path : pts.map(p => [p.x, p.y]);
      path.setAttribute('points', linePts.map(p => `${p[0]},${p[1]}`).join(' '));
      path.setAttribute('class', 'route-line');
      routesG.appendChild(path);
    } else {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', pts[0].x); c.setAttribute('cy', pts[0].y);
      c.setAttribute('r', 16); c.setAttribute('class', 'point-pulse');
      routesG.appendChild(c);
    }

    pts.forEach((p, i) => {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'stop');
      g.innerHTML = `<circle cx="${p.x}" cy="${p.y}" r="17"></circle><text x="${p.x}" y="${p.y}">${i + 1}</text>`;
      routesG.appendChild(g);
    });

    // detail panel
    detail.hidden = false;
    const av = $('#davatar');
    if (ld.avatar) {
      av.src = `assets/avatars/${ld.avatar}`;
      av.style.display = 'block';
    } else {
      av.style.display = 'none';
    }
    $('#dname').textContent = ld.name;
    $('#dtitle').textContent = `${ld.flag} ${ld.title} · ${ld.country}`;
    $('#ddate').textContent = `${ld.date}${ld.dateEnd ? ' — ' + ld.dateEnd : ''}　${ld.cat}`;
    $('#hroute').textContent = '到访动线';
    $('#houtcome').textContent = '来访成果';
    $('#droute').innerHTML = pts.map(p => `<li>${p.name}</li>`).join('');
    $('#doutcome').textContent = ld.outcome;
    const tgs = ld.tags || [];
    $('#dtagBlock').hidden = !tgs.length;
    $('#dtags').innerHTML = tgs.map(t => `<span class="tag">${t}</span>`).join('');
    if (ld.note) { $('#dnote').textContent = '注：' + ld.note; $('#dnoteBlock').hidden = false; }
    else $('#dnoteBlock').hidden = true;
    const pb = $('#dphotosBlock'), pd = $('#dphotos');
    if (ld.photos && ld.photos.length) {
      pb.hidden = false;
      pd.innerHTML = ld.photos.map(p =>
        `<a class="photo" href="${p.src}" target="_blank" rel="noopener" title="点击查看原图">
           <img src="assets/photos/${p.file}" alt="${p.caption}" loading="lazy">
           <span>${p.caption} ↗</span>
         </a>`).join('');
    } else { pb.hidden = true; pd.innerHTML = ''; }
    const a = $('#dsrc');
    if (ld.src && ld.src.startsWith('http')) { a.href = ld.src; a.style.display = 'inline-block'; }
    else a.style.display = 'none';

    const fitPts = (ld.path && ld.path.length > 2) ? ld.path.map(p => ({ x: p[0], y: p[1] })) : pts;
    fitTo(fitPts, 200);
  }

  function resetDetailCompact() {
    const panel = document.getElementById('detail');
    const btn = document.getElementById('dcollapse');
    if (!panel) return;
    panel.classList.remove('compact');
    if (btn) { btn.textContent = '▾'; btn.title = '收起信息栏'; }
  }

  function showPerson(key, idx) {
    const p = PEOPLE.find(x => x.key === key);
    if (!p) return;
    resetDetailCompact();
    state.personKey = key;
    state.visitIdx = (idx === undefined) ? p.visits.length - 1 : idx;
    state.locFilter = null;
    renderList();
    const v = p.visits[state.visitIdx];
    drawLeader(v);
    const box = document.getElementById('dvisits');
    if (p.visits.length > 1) {
      box.innerHTML = p.visits.map((vv, i) =>
        `<button class="vchip ${i === state.visitIdx ? 'on' : ''}" data-i="${i}">${vv.year}<span>${vv.cat}</span></button>`).join('');
      box.querySelectorAll('button').forEach(b => b.onclick = () => showPerson(key, +b.dataset.i));
    } else {
      box.innerHTML = '';
    }
    document.querySelectorAll('.marker').forEach(m => m.classList.remove('hot'));
  }

  // ---------- events ----------
  function bindMap() {
    let drag = null;
    svg.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.marker')) return;
      drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
      svg.classList.add('dragging');
      svg.setPointerCapture(e.pointerId);
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const r = mapwrap.getBoundingClientRect();
      const scale = Math.min(r.width / view.w, r.height / view.h);
      view.x = drag.vx - (e.clientX - drag.x) / scale;
      view.y = drag.vy - (e.clientY - drag.y) / scale;
      clampView(); applyView();
    });
    svg.addEventListener('pointerup', () => { drag = null; svg.classList.remove('dragging'); });
    svg.addEventListener('pointercancel', () => { drag = null; svg.classList.remove('dragging'); });

    svg.addEventListener('dblclick', (e) => {
      if (e.target.closest('.marker')) return;
      view = { ...HOME }; applyView();
    });
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = svgPoint(e);
      zoomAt(Math.exp(-e.deltaY * 0.0012), p.x, p.y);
    }, { passive: false });

    $('#zin').onclick = () => zoomAt(1.35, view.x + view.w / 2, view.y + view.h / 2);
    $('#zout').onclick = () => zoomAt(1 / 1.35, view.x + view.w / 2, view.y + view.h / 2);
    $('#zreset').onclick = () => { view = { ...HOME }; applyView(); };
    $('#dclose').onclick = () => { state.personKey = null; state.locFilter = null; clearRoutes(); renderList(); hideTooltip(); };

    searchEl.addEventListener('input', () => { state.q = searchEl.value.trim(); renderList(); });

    document.querySelectorAll('#filters .chip').forEach(b => {
      b.onclick = () => {
        document.querySelectorAll('#filters .chip').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
        state.cat = b.dataset.cat; renderList();
      };
    });
  }

  // ---------- insights ----------
  const VENUE_NOTES = {
    linhu: '临湖轩是燕园最私密的会客厅：来访者多在此「见人」而非「讲话」，规模小、话题实，常与随后的签约、授衔连在一起。',
    office: '办公楼礼堂是北大规格最高的演讲厅。能在西门内这栋楼里对着全校讲话的，几乎都是当年双边关系中的主角。（含少数按惯例推定场地者，见人物页注释）',
    yingjie: '2010年代北大的「外交客厅」。阳光厅、月光厅承担了绝大多数演讲与圆桌，直到2023年前后主会场迁回办公楼礼堂。',
    hall: '百周年纪念讲堂：基辛格 2001 年在此与学生座谈，卡尔扎伊 2006 年在多功能厅演讲，布莱尔 2012 年在此讲《全球化下的合作与挑战》。',
    zhibeizi: '治贝子园是签约与小范围仪式的场所：中意慈善论坛备忘录、白俄罗斯合作办学，都发生在这座四合院里。',
    langrun: '朗润园是中国经济研究中心（国发院）旧址，来访者多冲着中国的「发展经验」而来；2025 年国发院已迁往校园最西侧的承泽园。',
    gym: '邱德拔体育馆承接的是「体育外交」：冰球、乒乓球，身体语言替代了讲稿。',
    sackler: '赛克勒博物馆多出现在文化参访环节，是演讲之外的「看中国」一站。',

    law: '法学院凯原楼承接专业对话：布拉兹从这里走过国双庭院、模拟法庭与法学院图书馆。',
    physics: '物理学院的实验室是技术型访问的落点，格罗西在此看射频超导。',
    nmr: '北京核磁共振中心在燕南园最西侧：2018 年戈利科娃在此了解北大与俄方的仪器合作。',
    dem: '民主楼是外国语学院的地盘，俄语系师生在这里与切尔内申科座谈。',
    packard: '帕卡德会议室在未名湖正北的体斋（不是湖南岸）：中尾武彦在此谈亚行实习，卡梅伦 2010 年演讲后曾在此逗留约一个半小时。',
    westgate: '西门是合影机位：施泰因迈尔夫妇在此留下照片。',
    taigor: '泰戈尔铜像是中印交流的符号，慕克吉在此献花。',
    campus: '仅见于校史记载、未留下具体场所信息的来访（多为早年记录）。',
    humanities: '人文学苑在镜春园旧址上，穆拉图 2014 年在此参观并与当年师生合影——照片里“北京大学人文学苑”的石刻很清楚。',
    library: '北大图书馆（含北配殿报告厅）：曼德拉 1999 年在此演讲，瓦杰帕伊 2003 年在此为印度研究中心揭牌。',
    saudi: '阿卜杜勒·阿齐兹国王公共图书馆北大分馆：与北大图书馆相邻但为独立建筑，2017 年萨勒曼国王在此揭幕并接受名誉博士学位。',
    zhihua: '智华楼原为电教楼，正门朝西与百周年讲堂隔路相望；1994年金泳三在此演讲，2023年更名并交付数学科学学院。',
    zhengda: '勺园7号楼正大国际中心：2009年金大中以个人身份在此讲座，谈朝核问题与东北亚未来。',
    friendtree: '英杰交流中心门前的友谊树：奥巴桑乔 2005 年栽“中尼友谊树”，格里姆松同年栽“中冰友谊之树”。',
    wprocessor: '微处理器研发中心在理科楼群：2010年博科娃在此看北大自主研发微处理器的演示。',
    yiti: '第一体育馆（“一体”）在未名湖东北、东操场旁：2010年卡梅伦在此观看学生练高尔夫，还让学生演示了一杆。',
    fangli: '方李邦琴楼在校园东南角、五四运动场西侧，是对外汉语教育学院所在地；2007年约旦王后拉尼娅在此观摩留学生学汉语。',
    guanghua: '光华管理学院1号楼在智华楼北侧，内设898创新空间；2018年奥朗德在此演讲《欧洲一体化》。',
    sis: '国际关系学院在勺园·正大国际中心正对面的国关楼，秋林报告厅在此；基辛格 2006 年在此接受名誉博士，马瓦拉 2025 年在此演讲。',
    chengzeyuan: '承泽园在校园最西侧，是国家发展研究院新院区；2025年古铁雷斯在此与学者座谈“中国式现代化”。',
    yanjing: '燕京学堂在静园三院：2023年拉法兰在此受聘“徐淑希讲席教授”并演讲。',
    lake: '未名湖—博雅塔：卡梅伦 2010 年演讲后独自绕湖一周、参观博雅塔；施泰因迈尔 2026 年由德语系学生陪同沿北岸小路步行；梅德韦杰夫 2008 年演讲后也来湖边与学生交谈。',
    lakenorth: '未名湖北岸的小路：施泰因迈尔 2026 年由德语系学生陪同步行，照片里的树影与路灯就在这一段。'
  };
  function periodOf(y) {
    if (y < 1998) return 'p1';
    if (y < 2013) return 'p2';
    if (y < 2020) return 'p3';
    if (y < 2023) return 'p4';
    return 'p5';
  }
  const PERIODS = {
    p1: { name:'1978—1997', title:'破冰与试探', text:'改革开放初期，来访者以西方与拉美、非洲国家元首为主，形式多是「演讲＋名誉学位」。地点记录往往只剩一句「到北大演讲」。' },
    p2: { name:'1998—2012', title:'大国关系与全球化', text:'安理会常任理事国与主要经济体领导人密集到访：克林顿、普京、希拉克、卡梅伦。演讲场地从办公楼礼堂扩展到英杰交流中心。' },
    p3: { name:'2013—2019', title:'周边与「一带一路」', text:'亚洲邻国与中东国家领导人增多，名誉教授、联合研究中心与签约仪式成为常见成果，英杰交流中心成为主会场。' },
    p4: { name:'2020—2022', title:'疫情空档', text:'线下国事访问几乎停摆，北大与世界的连接转入线上与学术层面。' },
    p5: { name:'2023—2026', title:'后疫情重组', text:'欧洲领导人集中回归，办公楼礼堂重新成为主会场；体育、青年与人文交流的比重上升。' }
  };
  const DEV = new Set(['意大利','日本','美国','法国','挪威','德国','冰岛','丹麦','英国','捷克','新西兰','荷兰','卢森堡','韩国']);
  const IO_SET = new Set(['联合国','世界银行','国际原子能机构','世界气象组织','海牙国际私法会议','联合国教科文组织','禁止化学武器组织','亚洲开发银行']);
  const REGION = {
    '韩国':'东亚','日本':'东亚','蒙古':'东亚',
    '印度尼西亚':'东南亚','柬埔寨':'东南亚','马来西亚':'东南亚',
    '印度':'南亚','巴基斯坦':'南亚','阿富汗':'南亚','尼泊尔':'南亚',
    '吉尔吉斯斯坦':'中亚','哈萨克斯坦':'中亚','塔吉克斯坦':'中亚','土库曼斯坦':'中亚','乌兹别克斯坦':'中亚',
    '伊朗':'西亚北非','沙特阿拉伯':'西亚北非','约旦':'西亚北非','埃及':'西亚北非','阿尔及利亚':'西亚北非',
    '南非':'撒哈拉以南非洲','尼日利亚':'撒哈拉以南非洲','卢旺达':'撒哈拉以南非洲','埃塞俄比亚':'撒哈拉以南非洲','肯尼亚':'撒哈拉以南非洲',
    '意大利':'欧洲','俄罗斯':'欧洲','白俄罗斯':'欧洲','法国':'欧洲','挪威':'欧洲','德国':'欧洲','冰岛':'欧洲','丹麦':'欧洲',
    '英国':'欧洲','捷克':'欧洲','荷兰':'欧洲','卢森堡':'欧洲','罗马尼亚':'欧洲','亚美尼亚':'欧洲',
    '美国':'北美','阿根廷':'拉美','哥伦比亚':'拉美','巴西':'拉美','秘鲁':'拉美','墨西哥':'拉美','委内瑞拉':'拉美','新西兰':'大洋洲'
  };
  const typeOf = c => IO_SET.has(c) ? '国际组织' : (DEV.has(c) ? '发达国家' : '发展中国家');
  const regionOf = c => IO_SET.has(c) ? '国际组织' : (REGION[c] || '其他');
  const periodOf2 = y => y < 1998 ? '1978—1997' : y < 2013 ? '1998—2012' : y < 2020 ? '2013—2019' : y < 2023 ? '2020—2022' : '2023—2026';

  function buildInsights() {
    const el = document.getElementById('insightBody');
    if (!el) return;
    const byPeriod = {};
    DATA.leaders.forEach(l => { const p = periodOf(l.year); (byPeriod[p] = byPeriod[p] || []).push(l); });

    const venueKeys = ['linhu','office','yingjie','zhibeizi','langrun','gym','sackler','library'];
    const otherKeys = Object.keys(DATA.locs).filter(k => !venueKeys.includes(k) && leadersAt(k).length > 0);
    const venueCards = venueKeys.concat(otherKeys).map(k => {
      const arr = leadersAt(k).sort((a,b)=>a.date.localeCompare(b.date));
      if (!arr.length) return '';
      return `<div class="iv">
        <div class="ivh"><b>${DATA.locs[k].name}</b><span>${arr.length} 人次</span></div>
        <p>${VENUE_NOTES[k] || DATA.locs[k].desc}</p>
        <p class="ivn">${arr.map(l => `${l.year} ${l.name}`).join(' · ')}</p>
      </div>`;
    }).join('');

    const periodCards = Object.keys(PERIODS).map(k => {
      const arr = (byPeriod[k] || []).sort((a,b)=>a.date.localeCompare(b.date));
      return `<div class="iv">
        <div class="ivh"><b>${PERIODS[k].name}　${PERIODS[k].title}</b><span>${arr.length} 人次</span></div>
        <p>${PERIODS[k].text}</p>
        <p class="ivn">${arr.map(l => l.name).join('、') || '—'}</p>
      </div>`;
    }).join('');

    const decades = {};
    DATA.leaders.forEach(l => { const d = String(l.year).slice(0,3)+'0'; decades[d] = (decades[d]||0)+1; });
    const maxD = Math.max(...Object.values(decades));
    const bars = Object.keys(decades).sort().map(d => `
      <div class="bar"><span class="bl">${d}s</span><span class="bt"><i style="width:${Math.round(decades[d]/maxD*100)}%"></i></span><span class="bv">${decades[d]}</span></div>`).join('');

    const cats = {};
    DATA.leaders.forEach(l => { cats[l.cat] = (cats[l.cat]||0)+1; });
    const catBars = Object.keys(cats).map(c => `
      <div class="bar"><span class="bl">${c}</span><span class="bt"><i style="width:${Math.round(cats[c]/DATA.leaders.length*100)}%"></i></span><span class="bv">${cats[c]}</span></div>`).join('');

    const tCount = {}, rCount = {};
    DATA.leaders.forEach(l => {
      const t = typeOf(l.country); tCount[t] = (tCount[t] || 0) + 1;
      const r = regionOf(l.country); rCount[r] = (rCount[r] || 0) + 1;
    });
    const tTotal = DATA.leaders.length;
    const tBars = ['发达国家','发展中国家','国际组织'].map(t => `
      <div class="bar"><span class="bl">${t}</span><span class="bt"><i style="width:${Math.round((tCount[t]||0)/tTotal*100)}%"></i></span><span class="bv">${tCount[t]||0}</span></div>`).join('');
    const rOrder = ['欧洲','东亚','东南亚','南亚','中亚','西亚北非','撒哈拉以南非洲','拉美','北美','大洋洲','国际组织'];
    const rMax = Math.max(...Object.values(rCount));
    const rBars = rOrder.map(r => `
      <div class="bar"><span class="bl">${r}</span><span class="bt"><i style="width:${Math.round((rCount[r]||0)/rMax*100)}%"></i></span><span class="bv">${rCount[r]||0}</span></div>`).join('');
    const periodStats = Object.keys(PERIODS).map(k => {
      const p = PERIODS[k]; const arr = (byPeriod[p.name] || []);
      if (!arr.length) return '';
      const c = {}; arr.forEach(l => { const t = typeOf(l.country); c[t] = (c[t] || 0) + 1; });
      return `<div class="iv"><div class="ivh"><b>${p.name}　${p.title}</b><span>${arr.length} 人次</span></div>
        <p>${c['发达国家'] || 0} 个发达国家、${c['发展中国家'] || 0} 个发展中国家${c['国际组织'] ? '、' + c['国际组织'] + ' 个国际组织' : ''}的来访。${p.text}</p>
        <p class="ivn">${arr.slice(-10).map(l => l.name).join('、')}${arr.length > 10 ? ' 等' : ''}</p></div>`;
    }).join('');

    const TAG_ORDER = ['发表演讲','授予名誉博士','授予名誉教授','签署合作项目','揭牌/落成','会见座谈','参观访问','友谊树/植树','体育交流','论坛/人文交流','其他'];
    const tagCount = {}; DATA.leaders.forEach(l => (l.tags || []).forEach(t => { tagCount[t] = (tagCount[t] || 0) + 1; }));
    const tagMax = Math.max(...Object.values(tagCount));
    const tagBars = TAG_ORDER.map(t => `
      <div class="bar"><span class="bl">${t}</span><span class="bt"><i style="width:${Math.round((tagCount[t] || 0) / tagMax * 100)}%"></i></span><span class="bv">${tagCount[t] || 0}</span></div>`).join('');
    const tagRows = TAG_ORDER.map(t => {
      const arr = DATA.leaders.filter(l => (l.tags || []).includes(t));
      const names = arr.slice(0, 6).map(l => l.name).join('、') + (arr.length > 6 ? ' 等' : '');
      return `<tr><td>${t}</td><td>${arr.length}</td><td style="text-align:left">${names}</td></tr>`;
    }).join('');

    const periods = ['1978—1997','1998—2012','2013—2019','2020—2022','2023—2026'];
    const cell = (p, t) => DATA.leaders.filter(l => periodOf2(l.year) === p && typeOf(l.country) === t).length;
    const pTable = periods.map(p => `<tr><td>${p}</td><td>${cell(p,'发达国家')}</td><td>${cell(p,'发展中国家')}</td><td>${cell(p,'国际组织')}</td><td>${DATA.leaders.filter(l=>periodOf2(l.year)===p).length}</td></tr>`).join('');

    el.innerHTML = `
      <h3>一、地点的「性格」</h3>
      <div class="ivs">${venueCards}</div>
      <h3>二、时间的分期</h3>
      <div class="ivs">${periodCards}</div>
      <h3>三、结构</h3>
      <div class="stats2">
        <div><h4>按年代</h4>${bars}</div>
        <div><h4>按身份</h4>${catBars}</div>
      </div>
      <h3>四、国家类型与地理分区</h3>
      <div class="stats2">
        <div><h4>按国家类型（${tTotal} 人次）</h4>${tBars}</div>
        <div><h4>按地理分区</h4>${rBars}</div>
      </div>
      <table class="ptable">
        <thead><tr><th>时期</th><th>发达国家</th><th>发展中国家</th><th>国际组织</th><th>合计</th></tr></thead>
        <tbody>${pTable}</tbody>
      </table>
      ${periodStats}
      <h3>五、北大在中国大国外交中的角色</h3>
      <div class="ivs">
        <div class="iv"><div class="ivh"><b>① 最高规格的“讲台”</b></div>
          <p>办公楼礼堂与英杰交流中心承担了绝大多数面向全校的演讲。外国元首在这里谈的不是具体项目，而是对双边关系与世界秩序的整体判断——从克林顿 1998 年的“自由与责任”，到马塔雷拉 2024 年引用苏轼谈文明互鉴。</p></div>
        <div class="iv"><div class="ivh"><b>② 国家承认的“仪式场”</b></div>
          <p>名誉博士与名誉教授是最常见的“成果”。萨勒曼、洪森、莱希、拉赫蒙、施泰因迈尔都在北大接受名誉学位。学位不是学术评价，而是一种外交礼遇，北大提供了合法、体面、可被国内舆论接受的授予主体。</p></div>
        <div class="iv"><div class="ivh"><b>③ 合作落地的“签字桌”</b></div>
          <p>治贝子园、临湖轩承担签约与小型会见：中意慈善论坛备忘录、中白合作办学、亚行实习合作。大学把国家间协议变成可执行的项目——学生交换、联合培养、联合实验室。</p></div>
        <div class="iv"><div class="ivh"><b>④ 青年与人文的“缓冲带”</b></div>
          <p>与政府间谈判相比，校园外交的对抗性低。留学生、语言专业、区域研究让“人文交流”有具体载体。北大在外语、区域国别、国际关系上的学科结构，决定了它更适合承接文明对话、青年交流这类“慢议题”。</p></div>
      </div>
      <h3>六、来访成果的分类</h3>
      <div class="stats2">
        <div><h4>按类型（一条成果可归多类，共 ${DATA.leaders.length} 人次）</h4>${tagBars}</div>
        <div><h4>类型说明</h4>
          <p class="ivn" style="line-height:1.9">一条成果常同时包含“演讲＋授衔＋签约”多类，因此分类可重复计数；新闻里没有明确写出签约、揭牌、赠书的，统一归入“其他”或只记演讲。</p>
        </div>
      </div>
      <table class="ptable">
        <thead><tr><th>成果类型</th><th>人次</th><th>部分案例</th></tr></thead>
        <tbody>${tagRows}</tbody>
      </table>
      <h3>七、对照：去了清华却没来北大的领导人</h3>
      <div class="ivs">
        <div class="iv"><div class="ivh"><b>1966—2014 累计</b><span>北大 54 · 清华 35</span></div>
          <p>中国校友会网统计：1949 年以来共有 232 位外国领导人访问 52 所中国高校，北大 54 位居首，清华 35 位第二，外交学院 22 位第三。北大总量领先，但清华在某些国家、某些议题上有稳定的“偏好”。</p></div>
        <div class="iv"><div class="ivh"><b>美国：尼克松、小布什</b></div>
          <p>尼克松 1972 年、小布什 2002 年 2 月都在清华演讲；同年访华的普京则去了北大。美国选择清华，与其工科、科技议程以及清华作为中国领导人母校的政治象征有关。</p></div>
        <div class="iv"><div class="ivh"><b>英国：布莱尔 2003</b></div>
          <p>2003 年 7 月 22 日布莱尔在清华与近百名学生对话，谈全球化与青年。清华的工程与公共管理学科、以及“行胜于言”的校风，契合其“务实合作”的叙事。</p></div>
        <div class="iv"><div class="ivh"><b>德国：默克尔 2014</b></div>
          <p>2014 年 7 月 8 日默克尔在清华演讲“可持续发展”，并引用校风“行胜于言”。气候与能源议题是清华环境学院、核研院的强项，北大在这类议题上不占优势。</p></div>
        <div class="iv"><div class="ivh"><b>俄罗斯：普京的名誉博士在清华</b></div>
          <p>普京 2002 年在北大演讲，但 2019 年 4 月 26 日清华大学授予其名誉博士学位（仪式在友谊宾馆）。俄罗斯领导人整体偏爱北大（普京 2002、梅德韦杰夫 2008），清华承接的是“学位礼仪”而非“校园演讲”。</p></div>
        <div class="iv"><div class="ivh"><b>为什么没来北大：四条可检验的原因</b></div>
          <p>① 议题匹配：科技、能源、气候、工程、管理类访问更常落在清华；人文、文明、国际秩序、青年类演讲更常在北大。<br>② 学科与平台：清华有苏世民书院、世界和平论坛、核研院、环境学院；北大有区域国别、外国语、国际关系、法学与人文学科。<br>③ 政治象征：清华是中国多位领导人的母校，美国总统访清华带有对中方领导层的政治致意。<br>④ 场地与规模：清华主楼报告厅容量大，适合大型演讲；北大办公楼礼堂更“仪式化”，适合高规格小范围。</p></div>
      </div>`;
  }

  // ---------- heatmap ----------
  function toggleHeat() {
    state.heat = !state.heat;
    const btn = document.getElementById('heatBtn');
    const legend = document.getElementById('heatLegend');
    btn.classList.toggle('on', state.heat);
    document.getElementById('map').classList.toggle('heat-on', state.heat);
    legend.hidden = !state.heat;
    if (!state.heat) { document.getElementById('heat').innerHTML = ''; return; }
    const counts = {};
    DATA.leaders.forEach(l => l.locs.forEach(id => { if (id !== 'campus') counts[id] = (counts[id] || 0) + 1; }));
    const max = Math.max(1, ...Object.values(counts));
    const g = document.getElementById('heat');
    g.innerHTML = '';
    const NS = 'http://www.w3.org/2000/svg';
    const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    ranked.forEach(([id, n]) => {
      const loc = DATA.locs[id]; if (!loc) return;
      const k = n / max;
      const r = 130 + 190 * k;
      const op = 0.42 + 0.5 * k;
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', loc.x); c.setAttribute('cy', loc.y);
      c.setAttribute('r', r);
      c.setAttribute('fill', 'url(#heatGrad)');
      c.setAttribute('class', 'heat');
      c.setAttribute('opacity', op.toFixed(2));
      const t = document.createElementNS(NS, 'title');
      t.textContent = `${loc.name}：${n} 人次`;
      c.appendChild(t);
      g.appendChild(c);
      // hot core: make isolated strong points read clearly
      const core = document.createElementNS(NS, 'circle');
      core.setAttribute('cx', loc.x); core.setAttribute('cy', loc.y);
      core.setAttribute('r', (r * 0.34).toFixed(1));
      core.setAttribute('fill', 'url(#heatCore)');
      core.setAttribute('class', 'heat');
      core.setAttribute('opacity', (0.55 + 0.4 * k).toFixed(2));
      g.appendChild(core);
    });
    ranked.filter(([, n]) => n >= 5).forEach(([id, n]) => {
      const loc = DATA.locs[id];
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', loc.x); t.setAttribute('y', loc.y - 34);
      t.setAttribute('text-anchor', 'middle');
      t.setAttribute('class', 'heatlabel');
      t.textContent = `${loc.name.replace(/（.*?）/g, '')} ${n}`;
      g.appendChild(t);
    });
    const top = ranked.slice(0, 8)
      .map(([id, n]) => `${DATA.locs[id].name.split('（')[0]} <i>${n}</i>`).join(' · ');
    legend.innerHTML = `<b>访问地点热力图</b><span>颜色越深、半径越大 = 到访人次越多（不含“地点不详”）</span>
      <div class="heatbar"><em>少</em><u></u><em>多</em></div>
      <p class="heattop">${top}</p>`;
  }

  // ---------- detail panel resize / collapse ----------
  function initDetailResize() {
    const panel = document.getElementById('detail');
    const grip = document.getElementById('detailGrip');
    const collapse = document.getElementById('dcollapse');
    if (!panel || !grip) return;
    let drag = null;
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      try { grip.setPointerCapture(e.pointerId); } catch (err) {}
      const r = panel.getBoundingClientRect();
      drag = { y: e.clientY, h: r.height };
      document.body.classList.add('detail-dragging');
    });
    grip.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const maxH = ((panel.parentElement && panel.parentElement.clientHeight) || window.innerHeight) - 70;
      const h = Math.max(64, Math.min(maxH, drag.h + (e.clientY - drag.y)));
      panel.style.height = h + 'px';
      panel.style.maxHeight = 'none';
    });
    const end = () => { drag = null; document.body.classList.remove('detail-dragging'); };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    grip.addEventListener('dblclick', () => {
      panel.style.height = ''; panel.style.maxHeight = '';
      panel.classList.remove('compact');
      if (collapse) { collapse.textContent = '▾'; collapse.title = '收起信息栏'; }
    });
    if (collapse) collapse.addEventListener('click', () => {
      const on = panel.classList.toggle('compact');
      panel.style.height = ''; panel.style.maxHeight = '';
      collapse.textContent = on ? '▴' : '▾';
      collapse.title = on ? '展开信息栏' : '收起信息栏';
    });
  }

  // ---------- init ----------
  async function init() {
    if (window.PKU_DATA) {
      DATA = window.PKU_DATA;
    } else {
      DATA = await (await fetch('data.json')).json();
      const meta = await fetch('avatars_meta.json').then(r => r.json()).catch(() => ({}));
      DATA.leaders.forEach(ld => {
        const m = meta[ld.id];
        if (m && m.file) ld.avatar = m.file;
      });
    }
    buildPeople();
    renderMarkers(); renderSeries(); renderDecades(); renderList(); bindMap(); initDetailResize(); applyView();
    const qs = new URLSearchParams(location.search);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#dclose').click(); });
    if (qs.get('leader')) {
      const v = DATA.leaders.find(l => l.id === qs.get('leader'));
      if (v) {
        const p = PEOPLE.find(pp => pp.visits.some(x => x.id === v.id));
        if (p) showPerson(p.key, p.visits.findIndex(x => x.id === v.id));
      }
    } else if (qs.get('loc')) pinLocation(qs.get('loc'));
    else if (qs.get('series')) { state.series = qs.get('series'); renderSeries(); renderList(); showSeries(); }
    if (qs.get('heat')) toggleHeat();
    if (qs.get('insight')) document.getElementById('insights').classList.add('show');
    buildInsights();
    document.getElementById('insightBtn').onclick = () => document.getElementById('insights').classList.add('show');
    document.getElementById('insightClose').onclick = () => document.getElementById('insights').classList.remove('show');
    document.getElementById('insights').addEventListener('click', (e) => { if (e.target.id === 'insights') e.currentTarget.classList.remove('show'); });
    document.getElementById('heatBtn').onclick = toggleHeat;
    document.getElementById('aboutBtn').onclick = () => document.getElementById('about').classList.add('show');
    document.getElementById('aboutClose').onclick = () => document.getElementById('about').classList.remove('show');
    document.getElementById('about').addEventListener('click', (e) => { if (e.target.id === 'about') e.currentTarget.classList.remove('show'); });
    $('#stats').textContent = `${PEOPLE.length} 位 / ${DATA.leaders.length} 人次 · ${Object.keys(DATA.locs).length} 个地点`;
  }
  init();
})();
