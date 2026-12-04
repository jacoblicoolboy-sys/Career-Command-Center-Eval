/* ===== 工具 ===== */
const fmt = n => Number(n).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (a, b, d) => b ? (a / b * 100).toFixed(d == null ? 2 : d) + '%' : '—';
const r2 = n => Math.round(n * 100) / 100;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const mIdx = m => { const p = m.split('-'); return (+p[0]) * 12 + (+p[1]) - 1; };
const mStr = i => Math.floor(i / 12) + '-' + String(i % 12 + 1).padStart(2, '0');
const mLabel = m => m.split('-')[0] + '年' + (+m.split('-')[1]) + '月';
const mShort = m => m.slice(2);
const NOW = new Date();
const CUR_MONTH = NOW.getFullYear() + '-' + String(NOW.getMonth() + 1).padStart(2, '0');
const TODAY_STR = CUR_MONTH + '-' + String(NOW.getDate()).padStart(2, '0');
const REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const C = { zl: '#A63D2A', zlSoft: '#DFA08C', ez: '#2C6478', ezSoft: '#9DC3CF', paid: '#3E6B54', ink: '#1C2B2A', ink2: '#5A6B67', ink3: '#8A9793', line: '#DFE4DF', split: '#EDF0EC' };
const FONT = '"Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif';

/* ===== e 分期已固化：18 期方案，首期还款月 2026-12（不再提供假设调整） ===== */
const EZ_FIRST_MONTH = '2026-12';

/* ===== 总览顶部账单卡片：当前查看月份（默认本月，可前后翻月至结清） ===== */
let billViewMonth = CUR_MONTH;

/* ===== 派生模型：所有页面数字统一从这里取 ===== */
function buildModel() {
  const zl = LOAN_ZL, ez = LOAN_EZ, wld = LOAN_WLD, sc = ez.schemes['18'];
  const ezStart = mIdx(EZ_FIRST_MONTH);
  const zlRows = zl.schedule.map(r => Object.assign({}, r, { month: r.date.slice(0, 7) }));
  const ezRows = sc.schedule.map(r => Object.assign({}, r, { month: mStr(ezStart + r.n - 1) }));
  const wldAll = wld.schedule.map(r => Object.assign({}, r, { month: r.date.slice(0, 7) }));
  const wldRows = wldAll;
  const wldStart = mIdx(wldAll[0].month), wldEnd = mIdx(wldAll[wldAll.length - 1].month);
  const lo = Math.min(mIdx(zlRows[0].month), ezStart, wldStart);
  const hi = Math.max(mIdx(zlRows[zlRows.length - 1].month), ezStart + sc.terms - 1, wldEnd);
  const sum = (arr, k) => r2(arr.reduce((s, r) => s + r[k], 0));
  const byMonth = [];
  for (let i = lo; i <= hi; i++) {
    const m = mStr(i);
    const z = zlRows.filter(r => r.month === m), e = ezRows.filter(r => r.month === m), w = wldRows.filter(r => r.month === m);
    const zlBal = z.length ? z[z.length - 1].balance : (i < mIdx(zlRows[0].month) ? zl.remainingPrincipal : 0);
    const ezBal = e.length ? e[e.length - 1].balance : (i < ezStart ? ez.remainingPrincipal : 0);
    const wldBal = w.length ? w[w.length - 1].balance : (i < wldStart ? wld.remainingPrincipal : 0);
    byMonth.push({
      month: m,
      zl: z.length ? { payment: sum(z, 'payment'), principal: sum(z, 'principal'), interest: sum(z, 'interest') } : null,
      ez: e.length ? { payment: sum(e, 'payment'), principal: sum(e, 'principal'), interest: sum(e, 'interest') } : null,
      wld: w.length ? { payment: sum(w, 'payment'), principal: sum(w, 'principal'), interest: sum(w, 'interest') } : null,
      zlBal, ezBal, wldBal, totalBal: r2(zlBal + ezBal + wldBal),
      due: r2((z.length ? sum(z, 'payment') : 0) + (e.length ? sum(e, 'payment') : 0) + (w.length ? sum(w, 'payment') : 0))
    });
  }
  const prepaid = sum(zl.prepayments, 'amount');
  const paidPrincipal = r2((zl.principal - zl.remainingPrincipal) + (wld.principal - wld.remainingPrincipal));
  const zlRemTotal = r2(zl.remainingPrincipal + zl.remainingInterest);
  const wldRemTotal = r2(wld.remainingPrincipal + wld.remainingInterest);
  const remainingPrincipal = r2(zl.remainingPrincipal + ez.remainingPrincipal + wld.remainingPrincipal);
  const totals = {
    original: r2(zl.principal + ez.principal + wld.principal),
    remainingPrincipal,
    remainingInterest: r2(zl.remainingInterest + sc.interest + wld.remainingInterest),
    remainingTotal: r2(zlRemTotal + sc.total + wldRemTotal),
    zlRemTotal, wldRemTotal, paidPrincipal,
    regularPaid: r2(paidPrincipal - prepaid), prepaid,
    weightedRate: (zl.remainingPrincipal * zl.rates.actualAnnual + ez.remainingPrincipal * sc.irr + wld.remainingPrincipal * wld.rates.derivedAnnual) / remainingPrincipal
  };
  const cur = byMonth.find(x => x.month === CUR_MONTH) || null;
  const next = byMonth.find(x => mIdx(x.month) > mIdx(CUR_MONTH) && x.due > 0) || null;
  const lastMonth = byMonth[byMonth.length - 1].month;
  const monthsLeft = Math.max(0, mIdx(lastMonth) - mIdx(CUR_MONTH) + 1);
  const upcoming = [];
  zlRows.filter(r => r.date >= TODAY_STR).forEach(r => upcoming.push({ loan: zl, sort: r.date, dateLabel: r.date, n: zl.paidTerms + r.n, row: r }));
  ezRows.filter(r => mIdx(r.month) >= mIdx(CUR_MONTH)).forEach(r => upcoming.push({ loan: ez, sort: r.month + '-31', dateLabel: mLabel(r.month) + '（扣款日以账单为准）', n: r.n, row: r }));
  wldRows.filter(r => r.date >= TODAY_STR).forEach(r => upcoming.push({ loan: wld, sort: r.date, dateLabel: r.date, n: r.n, row: r }));
  upcoming.sort((a, b) => a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0);
  const nextDue = upcoming[0] || null;
  return { zl, ez, wld, sc, zlRows, ezRows, wldRows, wldAll, byMonth, totals, cur, next, lastMonth, monthsLeft, upcoming, ezFirstMonth: EZ_FIRST_MONTH, scheme: '18' };
}

/* ===== 图表 ===== */
const charts = {};
function disposeAllCharts() { for (const id in charts) { if (!charts[id].isDisposed()) charts[id].dispose(); delete charts[id]; } }
function mountChart(id, option) {
  const el = document.getElementById(id);
  if (!el) return;
  if (!window.echarts) { el.innerHTML = '<div class="chart-fallback">图表组件未能加载（需联网加载 ECharts）。表格与数字不受影响。</div>'; return; }
  if (charts[id] && !charts[id].isDisposed()) charts[id].dispose();
  charts[id] = echarts.init(el);
  charts[id].setOption(option);
}
let ecTries = 0;
function ensureECharts(cb) {
  if (window.echarts || ecTries > 50) { cb(); return; }
  ecTries++; setTimeout(() => ensureECharts(cb), 200);
}
window.addEventListener('resize', () => { for (const id in charts) if (!charts[id].isDisposed()) charts[id].resize(); });

function axisBase() { return { axisLine: { lineStyle: { color: '#C9D2CC' } }, axisTick: { show: false }, axisLabel: { color: C.ink2, fontSize: 11, fontFamily: FONT } }; }
function tipBase() {
  return { trigger: 'axis', confine: true, backgroundColor: '#fff', borderColor: C.line, padding: [8, 12], textStyle: { color: C.ink, fontSize: 12, fontFamily: FONT }, axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(28,43,42,.05)' } } };
}
const dotHtml = c => '<span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:' + c + ';margin-right:6px"></span>';
const wan = v => v === 0 ? '0' : (v / 10000).toFixed(1) + '万';

function monthlyOption(model) {
  const ms = model.byMonth;
  return {
    animation: !REDUCED, animationDuration: 400, textStyle: { fontFamily: FONT },
    tooltip: Object.assign(tipBase(), {
      formatter: ps => {
        const d = ms[ps[0].dataIndex];
        let h = '<b>' + mLabel(d.month) + '</b>';
        if (d.zl) h += '<br>' + dotHtml(C.zl) + '示例消费贷：' + fmt(d.zl.payment) + ' <span style="color:#8A9793">（本金 ' + fmt(d.zl.principal) + ' / 利息 ' + fmt(d.zl.interest) + '）</span>';
        if (d.ez) h += '<br>' + dotHtml(C.ez) + 'e 分期：' + fmt(d.ez.payment) + ' <span style="color:#8A9793">（本金 ' + fmt(d.ez.principal) + ' / 利息 ' + fmt(d.ez.interest) + '）</span>';
        if (d.wld) h += '<br>' + dotHtml(LOAN_WLD.color) + '惠民小额贷：' + fmt(d.wld.payment) + ' <span style="color:#8A9793">（本金 ' + fmt(d.wld.principal) + ' / 利息 ' + fmt(d.wld.interest) + '）</span>';
        if (!d.zl && !d.ez && !d.wld) h += '<br>无计划还款';
        else h += '<br><b>合计：' + fmt(d.due) + ' 元</b>';
        return h;
      }
    }),
    grid: { left: 58, right: 16, top: 26, bottom: 30 },
    xAxis: Object.assign(axisBase(), { type: 'category', data: ms.map(x => mShort(x.month)), axisLabel: { color: C.ink2, fontSize: 11, interval: ms.length > 16 ? 1 : 0 } }),
    yAxis: Object.assign(axisBase(), { type: 'value', axisLine: { show: false }, splitLine: { lineStyle: { color: C.split } }, axisLabel: { color: C.ink2, fontSize: 11, formatter: v => v.toLocaleString('zh-CN') } }),
    series: [
      { name: '示例消费金融', type: 'bar', stack: 'due', data: ms.map(x => x.zl ? x.zl.payment : 0), itemStyle: { color: C.zl }, barMaxWidth: 26 },
      { name: '招行 e 分期', type: 'bar', stack: 'due', data: ms.map(x => x.ez ? x.ez.payment : 0), itemStyle: { color: C.ez }, barMaxWidth: 26 },
      { name: '惠民小额贷', type: 'bar', stack: 'due', data: ms.map(x => x.wld ? x.wld.payment : 0), itemStyle: { color: LOAN_WLD.color }, barMaxWidth: 26 }
    ]
  };
}

function balanceOption(model) {
  const ms = model.byMonth;
  return {
    animation: !REDUCED, animationDuration: 400, textStyle: { fontFamily: FONT },
    tooltip: Object.assign(tipBase(), {
      axisPointer: { type: 'line', lineStyle: { color: '#C9D2CC' } },
      formatter: ps => {
        const d = ms[ps[0].dataIndex];
        return '<b>' + mLabel(d.month) + '（还款后）</b><br>' + dotHtml(C.zl) + '示例消费贷剩余本金：' + fmt(d.zlBal) + '<br>' + dotHtml(C.ez) + 'e 分期剩余本金：' + fmt(d.ezBal) + '<br>' + dotHtml(LOAN_WLD.color) + '惠民小额贷剩余本金：' + fmt(d.wldBal) + '<br><b>合计：' + fmt(d.totalBal) + ' 元</b>';
      }
    }),
    grid: { left: 58, right: 16, top: 26, bottom: 30 },
    xAxis: Object.assign(axisBase(), { type: 'category', boundaryGap: false, data: ms.map(x => mShort(x.month)), axisLabel: { color: C.ink2, fontSize: 11, interval: ms.length > 16 ? 1 : 0 } }),
    yAxis: Object.assign(axisBase(), { type: 'value', axisLine: { show: false }, splitLine: { lineStyle: { color: C.split } }, axisLabel: { color: C.ink2, fontSize: 11, formatter: wan } }),
    series: [
      { name: '示例消费贷剩余本金', type: 'line', stack: 'bal', data: ms.map(x => x.zlBal), symbol: 'none', lineStyle: { width: 1.5, color: C.zl }, itemStyle: { color: C.zl }, areaStyle: { color: 'rgba(166,61,42,.55)' }, emphasis: { focus: 'series' } },
      { name: 'e 分期剩余本金', type: 'line', stack: 'bal', data: ms.map(x => x.ezBal), symbol: 'none', lineStyle: { width: 1.5, color: C.ez }, itemStyle: { color: C.ez }, areaStyle: { color: 'rgba(44,100,120,.5)' }, emphasis: { focus: 'series' } },
      { name: '惠民小额贷剩余本金', type: 'line', stack: 'bal', data: ms.map(x => x.wldBal), symbol: 'none', lineStyle: { width: 1.5, color: LOAN_WLD.color }, itemStyle: { color: LOAN_WLD.color }, areaStyle: { color: 'rgba(138,90,43,.5)' }, emphasis: { focus: 'series' } }
    ]
  };
}

function detailOption(model, loanId) {
  const loan = model[loanId];
  const rows = loanId === 'zl' ? model.zlRows : loanId === 'ez' ? model.ezRows : model.wldRows;
  const labels = rows.map(r => mShort(r.month));
  const titles = rows.map(r => loanId === 'zl' ? ('第' + (loan.paidTerms + r.n) + '期 · ' + r.date) : loanId === 'ez' ? ('第' + r.n + '期 · ' + mLabel(r.month)) : ('第' + r.n + '期 · ' + r.date));
  const areaColor = loanId === 'zl' ? 'rgba(166,61,42,.12)' : loanId === 'ez' ? 'rgba(44,100,120,.12)' : 'rgba(138,90,43,.12)';
  return {
    animation: !REDUCED, animationDuration: 400, textStyle: { fontFamily: FONT },
    tooltip: Object.assign(tipBase(), {
      formatter: ps => {
        const i = ps[0].dataIndex, r = rows[i];
        return '<b>' + titles[i] + '</b><br>月供：' + fmt(r.payment) + '<br>' + dotHtml(loan.color) + '本金：' + fmt(r.principal) + '<br>' + dotHtml(loan.soft) + '利息：' + fmt(r.interest) + '<br>还款后剩余本金：' + fmt(r.balance);
      }
    }),
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    grid: [
      { left: 62, right: 18, top: 28, height: '48%' },
      { left: 62, right: 18, top: '72%', height: '19%' }
    ],
    xAxis: [
      Object.assign(axisBase(), { type: 'category', gridIndex: 0, data: labels, axisLabel: { show: false } }),
      Object.assign(axisBase(), { type: 'category', gridIndex: 1, data: labels, axisLabel: { color: C.ink2, fontSize: 11, interval: rows.length > 16 ? 1 : 0 } })
    ],
    yAxis: [
      Object.assign(axisBase(), { type: 'value', gridIndex: 0, name: '月供（元）', nameTextStyle: { color: C.ink3, fontSize: 11 }, axisLine: { show: false }, splitLine: { lineStyle: { color: C.split } } }),
      Object.assign(axisBase(), { type: 'value', gridIndex: 1, name: '剩余本金', nameTextStyle: { color: C.ink3, fontSize: 11 }, axisLine: { show: false }, splitLine: { lineStyle: { color: C.split } }, axisLabel: { color: C.ink2, fontSize: 11, formatter: wan } })
    ],
    series: [
      { name: '本金', type: 'bar', stack: 'pi', xAxisIndex: 0, yAxisIndex: 0, data: rows.map(r => r.principal), itemStyle: { color: loan.color }, barMaxWidth: 22 },
      { name: '利息', type: 'bar', stack: 'pi', xAxisIndex: 0, yAxisIndex: 0, data: rows.map(r => r.interest), itemStyle: { color: loan.soft }, barMaxWidth: 22 },
      { name: '剩余本金', type: 'line', xAxisIndex: 1, yAxisIndex: 1, data: rows.map(r => r.balance), symbol: 'none', lineStyle: { width: 1.8, color: loan.color }, itemStyle: { color: loan.color }, areaStyle: { color: areaColor } }
    ]
  };
}
/* ===== 渲染组件 ===== */
const chip = (text, cls) => `<span class="chip ${cls || ''}">${text}</span>`;
const kpi = (k, v, d) => `<div class="kpi"><div class="k">${k}</div><div class="v num">${v}</div>${d ? `<div class="d">${d}</div>` : ''}</div>`;
const secHead = (title, sub) => `<div class="sec-head"><h2>${title}</h2><span class="sub">${sub || ''}</span></div>`;
const dot = c => `<span class="dot" style="background:${c}"></span>`;

function ratioBlock(name, color, interest, lines, barPct) {
  return `<div class="ratio-row">
    <div class="k"><span>${dot(color)} ${name}</span><b class="num">${fmt(interest)} 元</b></div>
    <div class="ratio-bar"><i style="width:${Math.max(barPct, 1.2)}%;background:${color}"></i></div>
    <div class="note">${lines}</div>
  </div>`;
}

function zlScheduleTable(model) {
  const zl = model.zl, t = model.totals;
  let h = `<div class="tblwrap"><table class="tbl">
    <colgroup><col style="width:12%"><col style="width:14%"><col style="width:13%"><col style="width:13%"><col style="width:13%"><col style="width:16%"><col style="width:19%"></colgroup>
    <thead><tr><th>期次</th><th>还款日期</th><th class="r">月供（元）</th><th class="r">本金（元）</th><th class="r">利息（元）</th><th class="r">剩余本金（元）</th><th>状态 / 备注</th></tr></thead><tbody>`;
  model.zlRows.forEach(r => {
    const now = r.month === CUR_MONTH, past = r.date < TODAY_STR;
    const status = r.note ? chip(r.note, r.n === 1 ? 'warn' : 'ok') : (now ? chip('本期', 'zl') : (past ? chip('日期已过') : '<span class="soft">待还</span>'));
    h += `<tr class="${now ? 'now' : (past ? 'past' : '')}">
      <td>第${zl.paidTerms + r.n}期<br><span class="soft">剩余第${r.n}期</span></td>
      <td class="num">${r.date}</td><td class="r">${fmt(r.payment)}</td><td class="r">${fmt(r.principal)}</td>
      <td class="r">${fmt(r.interest)}</td><td class="r">${fmt(r.balance)}</td><td>${status}</td></tr>`;
  });
  h += `</tbody><tfoot><tr><td>合计</td><td>剩余${zl.remainingTerms}期</td><td class="r">${fmt(t.zlRemTotal)}</td>
    <td class="r">${fmt(zl.remainingPrincipal)}</td><td class="r">${fmt(zl.remainingInterest)}</td><td class="r">0.00</td><td></td></tr></tfoot></table></div>`;
  return h;
}

function ezScheduleTable(model) {
  const sc = model.sc;
  let h = `<div class="tblwrap"><table class="tbl">
    <colgroup><col style="width:9%"><col style="width:18%"><col style="width:14%"><col style="width:14%"><col style="width:13%"><col style="width:16%"><col style="width:16%"></colgroup>
    <thead><tr><th>期次</th><th>还款月份</th><th class="r">月供（元）</th><th class="r">本金（元）</th><th class="r">利息（元）</th><th class="r">剩余本金（元）</th><th>备注</th></tr></thead><tbody>`;
  model.ezRows.forEach(r => {
    const now = r.month === CUR_MONTH, past = mIdx(r.month) < mIdx(CUR_MONTH);
    h += `<tr class="${now ? 'now' : (past ? 'past' : '')}"><td>第${r.n}期</td><td class="num">${mLabel(r.month)}</td>
      <td class="r">${fmt(r.payment)}</td><td class="r">${fmt(r.principal)}</td><td class="r">${fmt(r.interest)}</td>
      <td class="r">${fmt(r.balance)}</td><td>${r.note ? chip(r.note, 'ok') : (now ? chip('本月', 'ez') : (past ? chip('月份已过') : '<span class="soft">待还</span>'))}</td></tr>`;
  });
  h += `</tbody><tfoot><tr><td>方案合计</td><td>${sc.terms}期</td><td class="r">${fmt(sc.total)}</td>
    <td class="r">${fmt(model.ez.principal)}</td><td class="r">${fmt(sc.interest)}</td><td class="r">0.00</td><td></td></tr></tfoot></table></div>`;
  return h;
}

function prepayTimeline(zl) {
  let h = '<div class="tline">';
  zl.prepayments.forEach(p => {
    h += `<div class="t-item"><div class="t-date">${p.date}</div><div class="t-axis"><i></i></div>
      <div class="t-body"><b>提前还本 ${fmt(p.amount)} 元</b>
      <p>本金 ${p.beforeApprox ? '约' : ''}${fmt(p.before)} → ${fmt(p.after)} 元 · ${esc(p.note)}</p></div></div>`;
  });
  return h + '</div>';
}

function highlightBoxes(list) {
  return list.map(x => `<div class="keybox ${x.tone === 'green' ? 'green' : ''}" style="margin-bottom:10px">${md(x.text)}</div>`).join('');
}

function contactPanel(loan) {
  let h = `<div class="panel"><h3>平台联系方式</h3><table class="tbl tbl-mini" style="min-width:0"><colgroup><col style="width:32%"><col style="width:68%"></colgroup><tbody>`;
  loan.contact.forEach(([k, v]) => { h += `<tr><td class="soft">${esc(k)}</td><td>${esc(v)}</td></tr>`; });
  return h + '</tbody></table></div>';
}

function loanCardZl(model) {
  const zl = model.zl, t = model.totals;
  const wReg = t.regularPaid / zl.principal * 100, wPre = t.prepaid / zl.principal * 100, wRem = zl.remainingPrincipal / zl.principal * 100;
  return `<article class="lcard" style="--lc:${C.zl}">
    <div class="lcard-head">${dot(C.zl)}<h3>示例消费金融</h3><span class="lcard-type">个人消费贷 · 装修</span>${chip('还款中', 'ok')}</div>
    <div class="lcard-nums">
      <div><div class="k">剩余本金</div><div class="v num">${fmt(zl.remainingPrincipal)}</div></div>
      <div><div class="k">剩余待还</div><div class="v num">${fmt(t.zlRemTotal)}</div></div>
      <div><div class="k">实际年利率</div><div class="v num">≈${zl.rates.actualAnnual}%</div></div>
    </div>
    <div class="pbar"><i style="width:${wReg}%;background:${C.paid}"></i><i style="width:${wPre}%;background:#7FA892"></i><i style="width:${wRem}%;background:${C.zlSoft}"></i></div>
    <div class="plegend"><span>${dot(C.paid)}常规已还 ${fmt(t.regularPaid)}</span><span>${dot('#7FA892')}提前已还 ${fmt(t.prepaid)}</span><span>${dot(C.zlSoft)}剩余 ${fmt(zl.remainingPrincipal)}</span></div>
    <div class="lcard-meta">
      <div class="row"><span>当前月供</span><b class="num">${fmt(zl.monthlyPayment)} 元（2026-11 期 ${fmt(model.zlRows[0].payment)}）</b></div>
      <div class="row"><span>期限 / 还款日</span><b>${zl.startDate} → ${zl.endDate} · 每月18日</b></div>
      <div class="row"><span>期数进度</span><b>已还 ${zl.paidTerms} / ${zl.totalTerms} 期 · 剩余 ${zl.remainingTerms} 期</b></div>
      <div class="row"><span>剩余利息占比</span><b class="num">${fmt(zl.remainingInterest)} 元 · 占剩余待还 ${pct(zl.remainingInterest, t.zlRemTotal)}</b></div>
    </div>
    <div class="lcard-foot">${chip('提前还款免违约金', 'ok')}<a class="btn-link" href="#/loan/zl">查看详情与逐期计划</a></div>
  </article>`;
}

function loanCardEz(model) {
  const ez = model.ez, sc = model.sc;
  const endMonth = mStr(mIdx(model.ezFirstMonth) + sc.terms - 1);
  return `<article class="lcard" style="--lc:${C.ez}">
    <div class="lcard-head">${dot(C.ez)}<h3>招商银行 e 分期</h3><span class="lcard-type">信用卡分期 / 消费贷</span>${chip('18期方案', 'ok')}</div>
    <div class="lcard-nums">
      <div><div class="k">剩余本金</div><div class="v num">${fmt(ez.remainingPrincipal)}</div></div>
      <div><div class="k">总还款（${sc.terms}期）</div><div class="v num">${fmt(sc.total)}</div></div>
      <div><div class="k">实际年化 IRR</div><div class="v num">≈${sc.irr}%</div></div>
    </div>
    <div class="pbar"><i style="width:100%;background:${C.ezSoft}"></i></div>
    <div class="plegend"><span>${dot(C.ezSoft)}尚未开始还款 · 剩余本金为全额 15,000.00</span></div>
    <div class="lcard-meta">
      <div class="row"><span>月供（${sc.terms}期）</span><b class="num">${fmt(sc.monthly)} 元</b></div>
      <div class="row"><span>期限</span><b>${mLabel(model.ezFirstMonth)} 起 → ${mLabel(endMonth)} · 共 ${sc.terms} 期</b></div>
      <div class="row"><span>总利息</span><b class="num">${fmt(sc.interest)} 元 · 名义费率 ${sc.nominal}%</b></div>
      <div class="row"><span>利息占比</span><b class="num">占总还款 ${pct(sc.interest, sc.total)} · 占本金 ${pct(sc.interest, ez.principal)}</b></div>
    </div>
    <div class="lcard-foot">${chip('提前结清违约金 3%', 'warn')}<a class="btn-link" href="#/loan/ez">查看详情与逐期计划</a></div>
  </article>`;
}

/* ===== 视图：总览 ===== */
function renderOverview(model) {
  const t = model.totals, zl = model.zl, ez = model.ez, wld = model.wld, sc = model.sc;
  const viewM = billViewMonth;
  const isCurView = viewM === CUR_MONTH;
  const isPastView = mIdx(viewM) < mIdx(CUR_MONTH);
  const viewData = model.byMonth.find(x => x.month === viewM) || null;
  const viewZl = viewData && viewData.zl ? viewData.zl.payment : 0;
  const viewEz = viewData && viewData.ez ? viewData.ez.payment : 0;
  const viewWld = viewData && viewData.wld ? viewData.wld.payment : 0;
  const viewDue = viewData ? viewData.due : 0;
  const zlViewRow = model.zlRows.find(r => r.month === viewM);
  const ezViewRow = model.ezRows.find(r => r.month === viewM);
  const wldViewRow = model.wldAll.find(r => r.month === viewM);
  const zlPaid = !!zlViewRow && (isPastView || TODAY_STR > zlViewRow.date);
  const wldPaid = !!wldViewRow && (isPastView || TODAY_STR > wldViewRow.date);
  const ezPaid = !!ezViewRow && isPastView;
  const breakdownItems = [];
  if (viewZl) breakdownItems.push({ name: '示例消费金融', color: C.zl, amount: viewZl, day: zl.repayDay, date: zlViewRow ? zlViewRow.date : '', paid: zlPaid, note: zlViewRow && zlViewRow.note ? zlViewRow.note : '' });
  if (viewWld) breakdownItems.push({ name: '惠民小额贷', color: wld.color, amount: viewWld, day: wld.repayDay, date: wldViewRow ? wldViewRow.date : '', paid: wldPaid, note: '' });
  if (viewEz) breakdownItems.push({ name: 'e 分期', color: C.ez, amount: viewEz, day: 22, date: '', paid: ezPaid, note: '' });
  let breakdownHtml = '';
  if (breakdownItems.length) {
    breakdownHtml = '<div style="margin-top:14px;padding-top:14px;border-top:1px solid ' + C.split + '">';
    breakdownItems.forEach(function(item) {
      var statusColor = item.paid ? C.paid : '#B45309';
      var statusText = item.paid ? '已还' : '待还';
      var dateText = item.date ? item.date.slice(5).replace('-', '/') + '日' : '每月' + item.day + '日';
      breakdownHtml += '<div style="display:flex;align-items:center;padding:7px 0;font-size:13px">';
      breakdownHtml += '<span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:' + item.color + ';margin-right:8px;flex-shrink:0"></span>';
      breakdownHtml += '<span style="flex:1;min-width:0">' + item.name + '</span>';
      breakdownHtml += '<span class="num" style="font-weight:700;margin:0 10px">' + fmt(item.amount) + ' 元</span>';
      breakdownHtml += '<span style="color:' + C.ink3 + ';font-size:12px;margin-right:10px;white-space:nowrap">' + dateText + '</span>';
      breakdownHtml += '<span style="display:inline-block;padding:1px 7px;border-radius:4px;font-size:11px;font-weight:600;color:' + statusColor + ';background:' + statusColor + '14;white-space:nowrap">' + statusText + '</span>';
      if (item.note) breakdownHtml += '<span style="color:' + C.ink3 + ';font-size:11px;margin-left:6px">（' + item.note + '）</span>';
      breakdownHtml += '</div>';
    });
    breakdownHtml += '</div>';
  }
  const nextDue = model.upcoming[0];
  const nextLabel = nextDue ? (nextDue.loan.id === 'ez' ? mLabel(nextDue.row.month) : nextDue.row.date) : '—';
  const firstM = model.byMonth[0].month, lastM = model.lastMonth;
  const loanShort = id => id === 'zl' ? '示例消费贷' : id === 'ez' ? 'e 分期' : '惠民小额贷';
  const atStart = mIdx(viewM) <= mIdx(CUR_MONTH);
  const atEnd = mIdx(viewM) >= mIdx(lastM);
  const prevM = atStart ? '' : mStr(mIdx(viewM) - 1);
  const nextM = atEnd ? '' : mStr(mIdx(viewM) + 1);
  let h = `
  <div class="bill">
    <div>
      <div class="bill-label">
        <span class="bill-nav">
          <button type="button" class="bill-nav-btn" data-bill-month="${prevM}" ${atStart?'disabled':''} aria-label="上一月">‹</button>
          <span class="bill-month-name">${mLabel(viewM)}</span>
          <button type="button" class="bill-nav-btn" data-bill-month="${nextM}" ${atEnd?'disabled':''} aria-label="下一月">›</button>
        </span>
        ${isCurView?'本期应还':'当月应还'}（按还款计划）${chip('数据整理 2026-10-30', 'dark')}
      </div>
      <div class="bill-big num"><small>¥</small>${fmt(viewDue)}</div>
      <div class="bill-sub">${breakdownHtml || '本月无计划还款'}</div>
      ${isCurView?'':`<button type="button" class="bill-back" data-bill-month="${CUR_MONTH}">回到本月（${mLabel(CUR_MONTH)}）</button>`}
    </div>
    <div class="bill-right">
      <div class="bill-row"><span class="k">剩余待还总额</span><span class="v num">${fmt(t.remainingTotal)}<small>元</small></span></div>
      <div class="bill-row"><span class="k">其中本金 / 利息</span><span class="v num">${fmt(t.remainingPrincipal)}<small>/</small>${fmt(t.remainingInterest)}</span></div>
      <div class="bill-row"><span class="k">预计全部结清</span><span class="v num">${mLabel(lastM)}<small>还有 ${model.monthsLeft} 个月供月</small></span></div>
      <div class="bill-row"><span class="k">下个还款日</span><span class="v num">${nextLabel}<small>${nextDue ? nextDue.loan.name : ''}</small></span></div>
    </div>
  </div>
  <div class="kpis">
    ${kpi('剩余待还总额', `<small>¥</small>${fmt(t.remainingTotal)}`, `示例消费贷 ${fmt(t.zlRemTotal)} + e 分期 ${fmt(sc.total)} + 惠民小额贷 ${fmt(t.wldRemTotal)}`)}
    ${kpi('剩余本金合计', `<small>¥</small>${fmt(t.remainingPrincipal)}`, `原始借款合计 ${fmt(t.original)}`)}
    ${kpi('剩余利息合计', `<small>¥</small>${fmt(t.remainingInterest)}`, `占剩余待还 ${pct(t.remainingInterest, t.remainingTotal)}`)}
    ${kpi('已还本金（仅本金口径）', `<small>¥</small>${fmt(t.paidPrincipal)}`, `含提前还款 ${fmt(t.prepaid)} · 已还利息未提供`)}
    ${kpi('加权实际年利率', `≈${t.weightedRate.toFixed(2)}%`, `示例消费贷 8.2% / e 分期 ${sc.irr}% / 惠民小额贷 ≈7.2%（推算）`)}
  </div>
  <div class="sec">
    ${secHead('每月还款计划', `三笔贷款合并 · ${mLabel(firstM)} 至 ${mLabel(lastM)} · 单位：元`)}
    <div class="panel">
      <div class="legend-inline"><span>${dot(C.zl)}示例消费金融</span><span>${dot(C.ez)}招行 e 分期（18期）</span><span>${dot(wld.color)}惠民小额贷</span></div>
      <div class="chart" id="ov-monthly"></div>
      <p class="note">2026-11 为示例消费贷纯利息期（108.77 元）；惠民小额贷每月22日还 1,039.39 元至 2027-06；2026-12 起示例消费贷月供 2,434.39 元。e 分期自 ${mLabel(model.ezFirstMonth)} 起按 ${sc.terms} 期方案、月供 ${fmt(sc.monthly)} 元计入。</p>
    </div>
  </div>
  <div class="sec grid-2-1">
    <div class="panel">
      <h3>剩余本金递减</h3><p class="p-sub">每月还款后余额 · 单位：元</p>
      <div class="legend-inline"><span>${dot(C.zl)}示例消费贷</span><span>${dot(C.ez)}e 分期</span><span>${dot(wld.color)}惠民小额贷</span></div>
      <div class="chart" id="ov-balance"></div>
    </div>
    <div class="panel">
      <h3>利息成本与占比</h3><p class="p-sub">剩余（未还）口径</p>
      ${ratioBlock('示例消费贷 · 剩余利息', C.zl, zl.remainingInterest, `占剩余待还 <b>${pct(zl.remainingInterest, t.zlRemTotal)}</b> · 占剩余本金 <b>${pct(zl.remainingInterest, zl.remainingPrincipal)}</b>`, zl.remainingInterest / t.zlRemTotal * 100)}
      ${ratioBlock(`e 分期 · 总利息（${sc.terms}期）`, C.ez, sc.interest, `占总还款 <b>${pct(sc.interest, sc.total)}</b> · 占本金 <b>${pct(sc.interest, ez.principal)}</b>（即名义费率）`, sc.interest / sc.total * 100)}
      ${ratioBlock('惠民小额贷 · 剩余利息', wld.color, wld.remainingInterest, `占剩余待还 <b>${pct(wld.remainingInterest, t.wldRemTotal)}</b> · 占剩余本金 <b>${pct(wld.remainingInterest, wld.remainingPrincipal)}</b>（利率推算）`, wld.remainingInterest / t.wldRemTotal * 100)}
      <p class="note">合计剩余利息 <b>${fmt(t.remainingInterest)} 元</b>，占剩余待还 <b>${pct(t.remainingInterest, t.remainingTotal)}</b>。示例消费贷历史已还利息未提供，全周期利息占比暂无法计算。</p>
    </div>
  </div>
  <div class="sec">${secHead('需要还的贷款', '共 3 笔 · 点击卡片查看逐期计划')}
    <div class="loancards">${loanCardZl(model)}${loanCardEz(model)}${loanCardWld(model)}</div>
  </div>
  <div class="sec grid2">
    <div class="panel">
      <h3>近期还款日程</h3><p class="p-sub">按计划日期排序 · 未来 6 笔</p>
      <div class="tblwrap" style="border:none"><table class="tbl tbl-mini">
        <colgroup><col style="width:27%"><col style="width:21%"><col style="width:12%"><col style="width:21%"><col style="width:19%"></colgroup>
        <thead><tr><th>日期</th><th>贷款</th><th>期次</th><th class="r">月供（元）</th><th class="r">其中利息</th></tr></thead><tbody>
        ${model.upcoming.slice(0, 6).map(u => `<tr><td class="num">${u.loan.id === 'ez' ? mLabel(u.row.month) : u.row.date}</td>
          <td>${dot(u.loan.color)} ${loanShort(u.loan.id)}</td><td>第${u.n}期</td>
          <td class="r">${fmt(u.row.payment)}</td><td class="r">${fmt(u.row.interest)}</td></tr>`).join('')}
        </tbody></table></div>
    </div>
    <div class="panel">
      <h3>提前还款动态（示例消费贷）</h3><p class="p-sub">2026年10月 · 三笔合计 ${fmt(t.prepaid)} 元</p>
      ${prepayTimeline(zl)}
      <p class="note">三笔提前还本后，剩余本金降至 <b>53,713.90 元</b>，月供重算为 <b>2,434.39 元</b>，结清日期不变（2028-11-18）。合同约定提前还款<b>不收违约金</b>。</p>
    </div>
  </div>
  <div class="sec">${secHead('可借未借 · 置换候选', '独立板块 · 不计入上方需要还合计')}
    <div class="keybox green">江州银行信用贷（30,000 元 · 年化 4.5%）为<b>可借来置换的候选</b>，尚未借款，<b>不计入</b>上方「需要还的贷款」与每月应还。已单独整理为「可借置换」板块，含逐期方案、条款与<b>置换分析报告</b>。<a class="btn-link" href="#/offer" style="margin-left:8px">前往可借置换板块</a></div>
  </div>
  <div class="sec">${secHead('数据与扩展说明')}
    <div class="panel"><p class="note">
      <b>来源：</b>《贷款信息汇总》（整理于 2026-10-30）；惠民小额贷来自还款计划截图；江州银行来自《江州银行信用贷-案例文档》。<br>
      <b>口径：</b>已还金额仅按本金统计（历史已还利息未提供）；示例消费贷剩余 25 期合计已校验（58,534.18 = 本金 53,713.90 + 利息 4,820.28）。<br>
      <b>惠民小额贷：</b>截图含完整 12 期明细，前 4 期按已还处理；平台名与合同利率待确认（利率按明细推算约 7.2%）；末期月供存在 0.03 元舍入差，剩余合计以本金+利息口径 8,315.12 元为准。<br>
      <b>e 分期：</b>已确定按 18 期方案执行，首期还款月为 ${mLabel(model.ezFirstMonth)}。<br>
      <b>区分：</b>「需要还」仅含示例消费贷、e 分期、惠民小额贷；江州银行为可借未借置换候选，单独列示、不计入合计。
    </p></div>
  </div>`;
  return h;
}

/* ===== 视图：示例消费贷详情 ===== */
function renderZl(model) {
  const zl = model.zl, t = model.totals;
  const wReg = t.regularPaid / zl.principal * 100, wPre = t.prepaid / zl.principal * 100, wRem = zl.remainingPrincipal / zl.principal * 100;
  const info = [
    ['合同编号', zl.contractNo], ['签署日期', zl.signDate], ['签署地点', zl.signPlace],
    ['借款人', zl.borrower], ['借款金额', fmt(zl.principal) + ' 元'], ['借款用途', zl.purpose],
    ['借款期限', zl.startDate + ' 至 ' + zl.endDate], ['分期期数', zl.totalTerms + ' 期（已还 ' + zl.paidTerms + ' 期）'], ['还款日', '每月 ' + zl.repayDay + ' 日（首期 ' + zl.firstRepayDate + '）'],
    ['还款方式', zl.method], ['支付方式', zl.payMethod], ['收款账户', zl.receiveBank]
  ];
  return `
  <div class="detail-head">
    <div><h1>${dot(C.zl)} 示例消费金融</h1>
      <div class="sub">${zl.product} ${chip('还款中', 'ok')} ${chip('等额还本付息')} ${chip('实际年利率 ≈8.2%', 'zl')}</div></div>
    <a class="btn-link" href="#/terms">查看合同条款节选</a>
  </div>
  <div class="kpis">
    ${kpi('剩余本金', `<small>¥</small>${fmt(zl.remainingPrincipal)}`, `原始借款 ${fmt(zl.principal)}`)}
    ${kpi('剩余待还', `<small>¥</small>${fmt(t.zlRemTotal)}`, `本金 + 剩余利息`)}
    ${kpi('剩余利息', `<small>¥</small>${fmt(zl.remainingInterest)}`, `占剩余待还 ${pct(zl.remainingInterest, t.zlRemTotal)} · 占剩余本金 ${pct(zl.remainingInterest, zl.remainingPrincipal)}`)}
    ${kpi('当前月供', `<small>¥</small>${fmt(zl.monthlyPayment)}`, `2026-11 期为 ${fmt(model.zlRows[0].payment)}（纯利息）`)}
    ${kpi('剩余期数', `${zl.remainingTerms}<small> / ${zl.totalTerms} 期</small>`, `预计结清 ${zl.endDate}`)}
  </div>
  <div class="sec">${secHead('基础信息', '合同编号 ' + LOAN_ZL.contractNo)}
    <div class="info-grid">${info.map(([k, v]) => `<div class="cell"><div class="k">${k}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>
  </div>
  <div class="sec grid2">
    <div class="panel">
      <h3>利率信息</h3><p class="p-sub">合同约定 vs 实际执行（优惠后）</p>
      <table class="tbl tbl-mini" style="min-width:0"><colgroup><col style="width:34%"><col style="width:33%"><col style="width:33%"></colgroup>
        <thead><tr><th>项目</th><th class="r">合同约定</th><th class="r">实际执行</th></tr></thead><tbody>
        <tr><td>日利率</td><td class="r">${zl.rates.contractDaily}%</td><td class="r"><b>${zl.rates.actualDaily}%</b>（优惠后）</td></tr>
        <tr><td>年利率（单利）</td><td class="r">${zl.rates.contractAnnual}%</td><td class="r"><b>约 ${zl.rates.actualAnnual}%</b></td></tr>
        <tr><td>日罚息利率</td><td class="r">${zl.rates.penaltyDaily}%</td><td class="r">—</td></tr>
        </tbody></table>
      <p class="note" style="margin-top:8px">利率形成：${zl.rates.formation}；计息：${zl.rates.basis}。</p>
      <div class="keybox" style="margin-top:10px">优惠利率并非锁定：如提前还款、逾期或其他违约情形，平台有权取消优惠，按优惠前利率（年 <b>19.1625%</b>）计息。</div>
    </div>
    <div class="panel">
      <h3>还款进度</h3><p class="p-sub">本金口径 · 已还利息未提供</p>
      <div class="pbar" style="height:14px"><i style="width:${wReg}%;background:${C.paid}"></i><i style="width:${wPre}%;background:#7FA892"></i><i style="width:${wRem}%;background:${C.zlSoft}"></i></div>
      <div class="plegend" style="margin-bottom:10px"><span>${dot(C.paid)}常规已还 ${fmt(t.regularPaid)}</span><span>${dot('#7FA892')}提前已还 ${fmt(t.prepaid)}</span><span>${dot(C.zlSoft)}剩余 ${fmt(zl.remainingPrincipal)}</span></div>
      <div class="lcard-meta" style="border-top:none;padding-top:0;margin-top:0">
        <div class="row"><span>已还本金合计</span><b class="num">${fmt(t.paidPrincipal)} 元（占借款 ${pct(t.paidPrincipal, zl.principal)}）</b></div>
        <div class="row"><span>期数进度</span><b>已还 ${zl.paidTerms} / ${zl.totalTerms} 期</b></div>
        <div class="row"><span>预计结清日期</span><b>${zl.endDate}</b></div>
        <div class="row"><span>已还利息</span><b>未提供（待补充账单数据）</b></div>
      </div>
    </div>
  </div>
  <div class="sec">${secHead('提前还款记录', '2026年10月 · 合计 ' + fmt(t.prepaid) + ' 元 · 免违约金')}
    <div class="panel">${prepayTimeline(zl)}
      <p class="note">注：2026-10-27 还款前本金为约数；10-30 还款后本金 53,714 元与当前剩余本金 53,713.90 元为同一数值的不同精度。</p>
    </div>
  </div>
  <div class="sec">${secHead('剩余 25 期还款计划', '2026-11-18 至 2028-11-18 · 单位：元')}
    <div class="panel" style="margin-bottom:14px">
      <div class="legend-inline"><span>${dot(C.zl)}本金</span><span>${dot(C.zlSoft)}利息</span><span style="color:var(--ink3)">下图为还款后剩余本金</span></div>
      <div class="chart chart-tall" id="zl-chart"></div>
    </div>
    ${zlScheduleTable(model)}
    <p class="note" style="margin-top:8px">${zl.scheduleNote}</p>
  </div>
  <div class="sec grid2">
    <div class="panel"><h3>关键条款提醒</h3><p class="p-sub">完整节选见「条款档案」</p>${highlightBoxes(zl.highlights)}</div>
    ${contactPanel(zl)}
  </div>`;
}

/* ===== 视图：e 分期详情 ===== */
function renderEz(model) {
  const ez = model.ez, sc = model.sc;
  const endMonth = mStr(mIdx(model.ezFirstMonth) + sc.terms - 1);
  return `
  <div class="detail-head">
    <div><h1>${dot(C.ez)} 招商银行 e 分期</h1>
      <div class="sub">${ez.product} ${chip('18期方案', 'ok')} ${chip('尚未开始扣款')} ${chip('等额本息')}</div></div>
    <a class="btn-link" href="#/terms">查看合同条款节选</a>
  </div>
  <div class="kpis">
    ${kpi('剩余本金', `<small>¥</small>${fmt(ez.remainingPrincipal)}`, `借款全额 · 尚未开始还款`)}
    ${kpi(`月供（${sc.terms}期）`, `<small>¥</small>${fmt(sc.monthly)}`, `${mLabel(model.ezFirstMonth)} 起扣款`)}
    ${kpi('总还款', `<small>¥</small>${fmt(sc.total)}`, `本金 ${fmt(ez.principal)} + 利息 ${fmt(sc.interest)}`)}
    ${kpi('总利息', `<small>¥</small>${fmt(sc.interest)}`, `占本金 ${pct(sc.interest, ez.principal)} · 占总还款 ${pct(sc.interest, sc.total)}`)}
    ${kpi('实际年化 IRR', `≈${sc.irr}%`, `名义费率 ${sc.nominal}%（约为其 1.8 倍）`)}
  </div>
  <div class="sec">${secHead('方案要点', `已确定执行 ${sc.terms} 期方案 · ${sc.scheduleSource}`)}
    <div class="keybox">${md(ez.rateNote)}</div>
    <div class="tblwrap" style="margin-top:12px"><table class="tbl">
      <colgroup><col style="width:34%"><col style="width:66%"></colgroup>
      <tbody>
        <tr><td>月供</td><td class="r num">${fmt(sc.monthly)} 元</td></tr>
        <tr><td>总还款 / 总利息</td><td class="r num">${fmt(sc.total)} / ${fmt(sc.interest)} 元</td></tr>
        <tr><td>名义费率 / 实际年化（IRR）</td><td class="r">${sc.nominal}% / ≈${sc.irr}%</td></tr>
        <tr><td>还款区间</td><td class="r">${mLabel(model.ezFirstMonth)} → ${mLabel(endMonth)} · 共 ${sc.terms} 期</td></tr>
      </tbody>
    </table></div>
  </div>
  <div class="sec">${secHead(`还款计划（${sc.terms}期 · ${sc.scheduleSource}）`, `${mLabel(model.ezFirstMonth)} 起 → ${mLabel(endMonth)} 结清 · 单位：元`)}
    <div class="panel" style="margin-bottom:14px">
      <div class="legend-inline"><span>${dot(C.ez)}本金</span><span>${dot(C.ezSoft)}利息</span><span style="color:var(--ink3)">下图为还款后剩余本金</span></div>
      <div class="chart chart-tall" id="ez-chart"></div>
    </div>
    ${ezScheduleTable(model)}
    <p class="note" style="margin-top:8px">${sc.scheduleNote} 首期还款月为 ${mLabel(model.ezFirstMonth)}，具体扣款日以账单为准。</p>
  </div>
  <div class="sec grid2">
    <div class="panel"><h3>关键条款提醒</h3><p class="p-sub">完整节选见「条款档案」</p>${highlightBoxes(ez.highlights)}</div>
    ${contactPanel(ez)}
  </div>`;
}

/* ===== 惠民小额贷卡片 / 明细表 / 详情；江州银行可借置换板块；条款档案 ===== */
function loanCardWld(model) {
  const wld = model.wld, t = model.totals;
  const paid = r2(wld.principal - wld.remainingPrincipal);
  const wPaid = paid / wld.principal * 100, wRem = wld.remainingPrincipal / wld.principal * 100;
  return `<article class="lcard" style="--lc:${wld.color}">
    <div class="lcard-head">${dot(wld.color)}<h3>惠民小额贷</h3><span class="lcard-type">个人消费贷 · 等额本息</span>${chip('名称待确认', 'warn')}</div>
    <div class="lcard-nums">
      <div><div class="k">剩余本金</div><div class="v num">${fmt(wld.remainingPrincipal)}</div></div>
      <div><div class="k">剩余待还</div><div class="v num">${fmt(t.wldRemTotal)}</div></div>
      <div><div class="k">推算年利率</div><div class="v num">≈${wld.rates.derivedAnnual}%</div></div>
    </div>
    <div class="pbar"><i style="width:${wPaid}%;background:${C.paid}"></i><i style="width:${wRem}%;background:${wld.soft}"></i></div>
    <div class="plegend"><span>${dot(C.paid)}已还本金 ${fmt(paid)}</span><span>${dot(wld.soft)}剩余 ${fmt(wld.remainingPrincipal)}</span></div>
    <div class="lcard-meta">
      <div class="row"><span>当前月供</span><b class="num">${fmt(wld.monthlyPayment)} 元（末期 1,039.42）</b></div>
      <div class="row"><span>期限 / 还款日</span><b>${wld.firstRepayDate} → ${wld.endDate} · 每月22日</b></div>
      <div class="row"><span>期数进度</span><b>已还 ${wld.paidTerms} / ${wld.totalTerms} 期 · 剩余 ${wld.remainingTerms} 期</b></div>
      <div class="row"><span>剩余利息占比</span><b class="num">${fmt(wld.remainingInterest)} 元 · 占剩余待还 ${pct(wld.remainingInterest, t.wldRemTotal)}</b></div>
    </div>
    <div class="lcard-foot">${chip('利率推算 · 待确认', 'warn')}<a class="btn-link" href="#/loan/wld">查看详情与逐期计划</a></div>
  </article>`;
}

function wldScheduleTable(model) {
  const wld = model.wld, t = model.totals;
  let h = `<div class="tblwrap"><table class="tbl">
    <colgroup><col style="width:10%"><col style="width:16%"><col style="width:14%"><col style="width:14%"><col style="width:13%"><col style="width:16%"><col style="width:17%"></colgroup>
    <thead><tr><th>期次</th><th>还款日期</th><th class="r">月供（元）</th><th class="r">本金（元）</th><th class="r">利息（元）</th><th class="r">剩余本金（元）</th><th>状态</th></tr></thead><tbody>`;
  model.wldAll.forEach(r => {
    const now = r.month === CUR_MONTH, past = r.date < TODAY_STR;
    const status = r.note ? chip(r.note, 'ok') : (past ? chip('已还', 'ok') : (now ? chip('本期', 'ok') : '<span class="soft">待还</span>'));
    const style = now ? ` style="background:${wld.bg}"` : '';
    h += `<tr class="${now ? 'now' : (past ? 'past' : '')}"${style}><td>第${r.n}期</td><td class="num">${r.date}</td>
      <td class="r">${fmt(r.payment)}</td><td class="r">${fmt(r.principal)}</td><td class="r">${fmt(r.interest)}</td>
      <td class="r">${fmt(r.balance)}</td><td>${status}</td></tr>`;
  });
  h += `</tbody><tfoot><tr><td>合计</td><td>剩余${wld.remainingTerms}期</td><td class="r">${fmt(t.wldRemTotal)}</td>
    <td class="r">${fmt(wld.remainingPrincipal)}</td><td class="r">${fmt(wld.remainingInterest)}</td><td class="r">0.00</td><td></td></tr></tfoot></table></div>`;
  return h;
}

function renderWld(model) {
  const wld = model.wld, t = model.totals;
  const paid = r2(wld.principal - wld.remainingPrincipal);
  const wPaid = paid / wld.principal * 100, wRem = wld.remainingPrincipal / wld.principal * 100;
  const info = [
    ['原始本金（反推）', fmt(wld.principal) + ' 元'], ['当前剩余本金', fmt(wld.remainingPrincipal) + ' 元'], ['还款方式', wld.method],
    ['每月还款日', wld.repayDay + ' 日'], ['总期数 / 已还 / 剩余', wld.totalTerms + ' / ' + wld.paidTerms + ' / ' + wld.remainingTerms], ['首期 / 末期', wld.firstRepayDate + ' / ' + wld.endDate]
  ];
  return `
  <div class="detail-head">
    <div><h1>${dot(wld.color)} 惠民小额贷</h1>
      <div class="sub">${wld.product} ${chip('名称待确认', 'warn')} ${chip('等额本息')} ${chip('推算年化 ≈7.2%', 'warn')}</div></div>
    <a class="btn-link" href="#/terms">查看条款档案</a>
  </div>
  <div class="kpis">
    ${kpi('剩余本金', `<small>¥</small>${fmt(wld.remainingPrincipal)}`, `原始本金 ${fmt(wld.principal)}`)}
    ${kpi('剩余待还', `<small>¥</small>${fmt(t.wldRemTotal)}`, `本金 + 剩余利息`)}
    ${kpi('剩余利息', `<small>¥</small>${fmt(wld.remainingInterest)}`, `占剩余待还 ${pct(wld.remainingInterest, t.wldRemTotal)}`)}
    ${kpi('当前月供', `<small>¥</small>${fmt(wld.monthlyPayment)}`, `末期 1,039.42（舍入差 0.03）`)}
    ${kpi('剩余期数', `${wld.remainingTerms}<small> / ${wld.totalTerms} 期</small>`, `预计结清 ${wld.endDate}`)}
  </div>
  <div class="sec">${secHead('基础信息', '截图仅含还款计划表 · 平台名与合同利率待确认')}
    <div class="info-grid">${info.map(([k, v]) => `<div class="cell"><div class="k">${k}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>
  </div>
  <div class="sec grid2">
    <div class="panel">
      <h3>利率（推算 · 待确认）</h3><p class="p-sub">截图未含合同利率</p>
      <table class="tbl tbl-mini" style="min-width:0"><colgroup><col style="width:50%"><col style="width:50%"></colgroup>
        <thead><tr><th>口径</th><th class="r">推算值</th></tr></thead><tbody>
        <tr><td>月利率</td><td class="r">≈0.599%</td></tr>
        <tr><td>日利率</td><td class="r">≈0.02%</td></tr>
        <tr><td>年化（单利）</td><td class="r"><b>≈7.2%</b></td></tr>
        </tbody></table>
      <div class="keybox" style="margin-top:10px">${esc(wld.rates.note)}</div>
    </div>
    <div class="panel">
      <h3>还款进度</h3><p class="p-sub">本金口径 · 已还利息未提供</p>
      <div class="pbar" style="height:14px"><i style="width:${wPaid}%;background:${C.paid}"></i><i style="width:${wRem}%;background:${wld.soft}"></i></div>
      <div class="plegend" style="margin-bottom:10px"><span>${dot(C.paid)}已还本金 ${fmt(paid)}</span><span>${dot(wld.soft)}剩余 ${fmt(wld.remainingPrincipal)}</span></div>
      <div class="lcard-meta" style="border-top:none;padding-top:0;margin-top:0">
        <div class="row"><span>已还本金合计</span><b class="num">${fmt(paid)} 元（占借款 ${pct(paid, wld.principal)}）</b></div>
        <div class="row"><span>期数进度</span><b>已还 ${wld.paidTerms} / ${wld.totalTerms} 期</b></div>
        <div class="row"><span>预计结清日期</span><b>${wld.endDate}</b></div>
        <div class="row"><span>已还利息</span><b>未提供（前 4 期利息合计 252.79 元，按明细）</b></div>
      </div>
    </div>
  </div>
  <div class="sec">${secHead('逐期还款计划', `完整 ${wld.totalTerms} 期 · 灰色为已还 · 剩余 ${wld.remainingTerms} 期 · 单位：元`)}
    <div class="panel" style="margin-bottom:14px">
      <div class="legend-inline"><span>${dot(wld.color)}本金</span><span>${dot(wld.soft)}利息</span><span style="color:var(--ink3)">下图为剩余 8 期还款后剩余本金</span></div>
      <div class="chart chart-tall" id="wld-chart"></div>
    </div>
    ${wldScheduleTable(model)}
    <p class="note" style="margin-top:8px">${esc(wld.scheduleNote)}</p>
  </div>
  <div class="sec grid2">
    <div class="panel"><h3>要点与待确认</h3><p class="p-sub">完整条款待补充</p>${highlightBoxes(wld.highlights)}</div>
    ${contactPanel(wld)}
  </div>`;
}

/* ===== 江州银行信用贷：可借未借 · 置换候选（独立板块，不计入需要还） ===== */
function offerOption() {
  const o = LOAN_JS, rows = o.schedule;
  const labels = rows.map(r => mShort(r.date.slice(0, 7)));
  const titles = rows.map(r => '第' + r.n + '期 · ' + r.date);
  return {
    animation: !REDUCED, animationDuration: 400, textStyle: { fontFamily: FONT },
    tooltip: Object.assign(tipBase(), { formatter: ps => { const i = ps[0].dataIndex, r = rows[i]; return '<b>' + titles[i] + '</b><br>月供：' + fmt(r.payment) + '<br>' + dotHtml(o.color) + '本金：' + fmt(r.principal) + '<br>' + dotHtml(o.soft) + '利息：' + fmt(r.interest) + '<br>已优惠：' + fmt(r.saved) + '<br>还款后剩余本金：' + fmt(r.balance); } }),
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    grid: [{ left: 62, right: 18, top: 28, height: '48%' }, { left: 62, right: 18, top: '72%', height: '19%' }],
    xAxis: [
      Object.assign(axisBase(), { type: 'category', gridIndex: 0, data: labels, axisLabel: { show: false } }),
      Object.assign(axisBase(), { type: 'category', gridIndex: 1, data: labels, axisLabel: { color: C.ink2, fontSize: 11, interval: 0 } })
    ],
    yAxis: [
      Object.assign(axisBase(), { type: 'value', gridIndex: 0, name: '月供（元）', nameTextStyle: { color: C.ink3, fontSize: 11 }, axisLine: { show: false }, splitLine: { lineStyle: { color: C.split } } }),
      Object.assign(axisBase(), { type: 'value', gridIndex: 1, name: '剩余本金', nameTextStyle: { color: C.ink3, fontSize: 11 }, axisLine: { show: false }, splitLine: { lineStyle: { color: C.split } }, axisLabel: { color: C.ink2, fontSize: 11, formatter: wan } })
    ],
    series: [
      { name: '本金', type: 'bar', stack: 'pi', xAxisIndex: 0, yAxisIndex: 0, data: rows.map(r => r.principal), itemStyle: { color: o.color }, barMaxWidth: 22 },
      { name: '利息', type: 'bar', stack: 'pi', xAxisIndex: 0, yAxisIndex: 0, data: rows.map(r => r.interest), itemStyle: { color: o.soft }, barMaxWidth: 22 },
      { name: '剩余本金', type: 'line', xAxisIndex: 1, yAxisIndex: 1, data: rows.map(r => r.balance), symbol: 'none', lineStyle: { width: 1.8, color: o.color }, itemStyle: { color: o.color }, areaStyle: { color: 'rgba(47,125,110,.12)' } }
    ]
  };
}

function renderOffer(model) {
  const o = LOAN_JS, sc = o.schedule, ezsc = model.sc;
  const sumP = r2(sc.reduce((a, r) => a + r.principal, 0)), sumI = r2(sc.reduce((a, r) => a + r.interest, 0)), sumPay = r2(sc.reduce((a, r) => a + r.payment, 0)), sumS = r2(sc.reduce((a, r) => a + r.saved, 0));
  const info = [
    ['借款本金', fmt(o.principal) + ' 元'], ['期数 / 还款方式', o.totalTerms + ' 期 · ' + o.method], ['首期 / 末期', o.firstRepayDate + ' / ' + o.endDate],
    ['收款账户', o.receiveBank], ['资金用途', o.purpose], ['申请渠道', o.channel]
  ];
  const rows = sc.map(r => `<tr class="${r.date.slice(0, 7) === CUR_MONTH ? 'now' : ''}"><td>第${r.n}期</td><td class="num">${r.date}</td>
    <td class="r">${fmt(r.payment)}</td><td class="r">${fmt(r.principal)}</td><td class="r">${fmt(r.interest)}</td><td class="r">${fmt(r.saved)}</td><td class="r">${fmt(r.balance)}</td></tr>`).join('');

  /* 置换分析报告数值 */
  const d = o.decision;
  const jsAvg = r2(o.total / o.totalTerms);
  const peakMonthly = r2(LOAN_ZL.monthlyPayment + jsAvg + ezsc.monthly + LOAN_WLD.monthlyPayment);
  const nowMonthly = r2(LOAN_ZL.monthlyPayment + ezsc.monthly + LOAN_WLD.monthlyPayment);
  const baseline = model.totals.remainingInterest;
  const replaceInterest = r2(d.replaceZl.zlAfterInterest + o.interest + ezsc.interest + LOAN_WLD.remainingInterest);
  const netSave = r2(baseline - replaceInterest);
  const ezPenalty = r2(LOAN_EZ.principal * 0.03);
  const ezJsInterest = r2(o.interest * LOAN_EZ.principal / o.principal);
  const ezNet = r2(ezsc.interest - ezJsInterest - ezPenalty);
  const clauseHtml = loan => loan.terms.map(c => `<div class="clause"><h4>${esc(c.title)}</h4><ol>${c.items.map(i => `<li>${md(i)}</li>`).join('')}</ol></div>`).join('');

  return `
  <div class="detail-head">
    <div><h1>${dot(o.color)} 江州银行信用贷</h1>
      <div class="sub">${o.product} ${chip('可借未借', 'ok')} ${chip('置换候选', 'ok')} ${chip('待借款', 'warn')}</div></div>
    <a class="btn-link" href="#/terms">查看条款档案</a>
  </div>
  <div class="keybox green" style="margin-bottom:16px"><b>独立板块 · 不计入「需要还」：</b>本笔为可借来置换的候选（尚未借款），不计入总览「需要还的贷款」合计与每月应还。下方为方案明细、条款与置换分析报告（决策参考，非投资建议）。</div>
  <div class="kpis">
    ${kpi('可借额度', `<small>¥</small>${fmt(o.principal)}`, `已获授信 · 待借款`)}
    ${kpi('优惠后年化', `${o.rates.afterAnnual}<small>%</small>`, `优惠前 ${o.rates.beforeAnnual}% · IRR≈${o.rates.irr}%`)}
    ${kpi('总利息', `<small>¥</small>${fmt(o.interest)}`, `优惠前 ${fmt(o.rates.beforeInterest)}`)}
    ${kpi('总还款', `<small>¥</small>${fmt(o.total)}`, `本金 ${fmt(o.principal)} + 利息 ${fmt(o.interest)}`)}
    ${kpi('累计已优惠', `<small>¥</small>${fmt(o.coupon.save)}`, `${o.coupon.validity}`)}
  </div>
  <div class="sec grid2">
    <div class="panel">
      <h3>利率与优惠券</h3><p class="p-sub">优惠前后对比</p>
      <table class="tbl tbl-mini" style="min-width:0"><colgroup><col style="width:46%"><col style="width:27%"><col style="width:27%"></colgroup>
        <thead><tr><th>口径</th><th class="r">年化</th><th class="r">总利息</th></tr></thead><tbody>
        <tr><td>优惠前</td><td class="r">${o.rates.beforeAnnual}%</td><td class="r">${fmt(o.rates.beforeInterest)}</td></tr>
        <tr><td>优惠后（页面）</td><td class="r"><b>${o.rates.afterAnnual}%</b></td><td class="r"><b>${fmt(o.interest)}</b></td></tr>
        <tr><td>名义费率</td><td class="r">${o.rates.nominal}%</td><td class="r">—</td></tr>
        <tr><td>IRR 复算</td><td class="r">≈${o.rates.irr}%</td><td class="r">—</td></tr>
        </tbody></table>
      <div class="keybox" style="margin-top:10px">${esc(o.coupon.type)}：${esc(o.coupon.effect)}，省 ${fmt(o.coupon.save)} 元；<b>${esc(o.coupon.validity)}</b>。过期后利率可能恢复至 ${o.rates.beforeAnnual}%，借款前务必核实券是否仍有效。</div>
    </div>
    <div class="panel">
      <h3>方案信息</h3><p class="p-sub">${esc(o.status)}</p>
      <div class="info-grid" style="grid-template-columns:1fr 1fr">${info.map(([k, v]) => `<div class="cell"><div class="k">${k}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>
    </div>
  </div>
  <div class="sec">${secHead('逐期还款明细（假设借款后）', `${o.totalTerms} 期 · 含已优惠列 · 单位：元`)}
    <div class="panel" style="margin-bottom:14px">
      <div class="legend-inline"><span>${dot(o.color)}本金</span><span>${dot(o.soft)}利息</span><span style="color:var(--ink3)">下图为还款后剩余本金</span></div>
      <div class="chart chart-tall" id="offer-chart"></div>
    </div>
    <div class="tblwrap"><table class="tbl">
      <colgroup><col style="width:9%"><col style="width:16%"><col style="width:14%"><col style="width:14%"><col style="width:13%"><col style="width:14%"><col style="width:20%"></colgroup>
      <thead><tr><th>期次</th><th>还款日</th><th class="r">月供（元）</th><th class="r">本金（元）</th><th class="r">利息（元）</th><th class="r">已优惠（元）</th><th class="r">剩余本金（元）</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td>合计</td><td>${o.totalTerms}期</td><td class="r">${fmt(sumPay)}</td><td class="r">${fmt(sumP)}</td><td class="r">${fmt(sumI)}</td><td class="r">${fmt(sumS)}</td><td class="r">0.00</td></tr></tfoot></table></div>
    <p class="note" style="margin-top:8px">${esc(o.scheduleNote)}</p>
  </div>

  <div class="sec">${secHead('置换分析报告', '借这笔来替换值不值 · 怎样替换收益最大 · 决策参考')}
    <div class="keybox green" style="margin-bottom:14px"><b>结论摘要：</b>在现金流可承受的前提下，借 3 万<b>置换示例消费贷</b>收益最大——示例消费贷利率最高（约 8.2%）且提前还款免违约金，置换后净省利息约 <b>${fmt(netSave)} 元</b>。<b>e 分期不宜置换</b>（提前结清收 3% 违约金，利率又与江州银行接近）。务必注意优惠券时效、资金用途合规与征信新增负债。</div>
    <div class="panel" style="margin-bottom:14px">
      <h3>三种方案对比</h3><p class="p-sub">利息口径为持有至结清 · 含现有 e 分期（${model.scheme}期）与惠民小额贷 · 单位：元</p>
      <div class="tblwrap" style="border:none"><table class="tbl">
        <colgroup><col style="width:15%"><col style="width:27%"><col style="width:15%"><col style="width:14%"><col style="width:15%"><col style="width:14%"></colgroup>
        <thead><tr><th>方案</th><th>操作</th><th class="r">剩余总利息</th><th class="r">较不借净省</th><th class="r">前12月月供峰值</th><th>现金流</th></tr></thead><tbody>
        <tr><td><b>置换示例消费贷</b></td><td>借3万提前还示例消费贷本金（免违约金）</td><td class="r">${fmt(replaceInterest)}</td><td class="r" style="color:${C.paid}"><b>+${fmt(netSave)}</b></td><td class="r">≈${fmt(peakMonthly)}</td><td>压力较大</td></tr>
        <tr><td>保留现金流</td><td>借3万留存备用，不提前还贷</td><td class="r">${fmt(r2(baseline + o.interest))}</td><td class="r" style="color:${C.zl}">−${fmt(o.interest)}</td><td class="r">≈${fmt(peakMonthly)}</td><td>手头多3万</td></tr>
        <tr><td>不借（现状）</td><td>维持现有三笔还款</td><td class="r">${fmt(baseline)}</td><td class="r">0</td><td class="r">≈${fmt(nowMonthly)}</td><td>无新增</td></tr>
        </tbody></table></div>
      <p class="note" style="margin-top:8px">置换示例消费贷方案中示例消费贷剩余利息由 ${fmt(d.replaceZl.zlOrigInterest)} 降至约 ${fmt(d.replaceZl.zlAfterInterest)}。前12月月供峰值为四笔同时还款估算（示例消费贷 ${fmt(LOAN_ZL.monthlyPayment)} + 江苏约 ${fmt(jsAvg)} + e 分期 ${fmt(ezsc.monthly)} + 惠民小额贷 ${fmt(LOAN_WLD.monthlyPayment)}）。</p>
    </div>
    <div class="keybox" style="margin-bottom:14px"><b>真实现金流提示（叠加现有贷款）：</b>案例文档原口径「前12月月供约 ${fmt(d.replaceZl.first12Monthly)} 元」<b>仅含示例消费贷+江州银行</b>。叠加你现有的 e 分期与惠民小额贷后，2026-12 至 2027-06 四笔同时还款，<b>实际峰值月供约 ${fmt(peakMonthly)} 元</b>，现金流压力显著更高。2027-06 惠民小额贷结清、2027-11 江州银行结清后月供才大幅下降，请据此评估承受能力。</div>
    <div class="grid2" style="margin-bottom:14px">
      <div class="panel"><h3>为什么置换示例消费贷，而不是 e 分期？</h3>
        <div class="clause" style="border:none;padding:0;margin:8px 0 0"><ul>
          <li><b>示例消费贷</b>：实际年化约 8.2%，比江州银行 4.5% 高约 3.7 个百分点，且提前还款<b>免违约金</b> → 置换划算，净省约 ${fmt(netSave)} 元。</li>
          <li><b>e 分期</b>：IRR 约 ${ezsc.irr}%，与江州银行 4.5% 仅差约 0.3 个百分点，但提前结清收<b>未偿本金 × 3% 违约金</b>。以 15,000 元计违约金约 ${fmt(ezPenalty)} 元，置换节省利息仅约 ${fmt(r2(ezsc.interest - ezJsInterest))} 元，<b>净亏约 ${fmt(Math.abs(ezNet))} 元</b> → 不划算。</li>
          <li><b>惠民小额贷</b>：剩余本金仅 ${fmt(LOAN_WLD.remainingPrincipal)} 元、2027-06 即结清，置换收益有限，可不置换。</li>
        </ul></div>
      </div>
      <div class="panel"><h3>怎样置换收益最大（建议步骤）</h3>
        <div class="clause" style="border:none;padding:0;margin:8px 0 0"><ol>
          <li><b>核实优惠券</b>：券有效期仅剩 3 天（以 2026-10-30 计），现在可能已过期，借款前确认仍可享 4.5%。</li>
          <li><b>评估现金流</b>：确认能承受前 12 个月峰值约 ${fmt(peakMonthly)} 元/月。</li>
          <li><b>借 3 万</b>：江州银行信用贷（年化 4.5%，随借随还、提前还款无违约金）。</li>
          <li><b>立即提前还示例消费贷本金 3 万</b>：示例消费贷免违约金，剩余利息由 ${fmt(d.replaceZl.zlOrigInterest)} 降至约 ${fmt(d.replaceZl.zlAfterInterest)}。</li>
          <li><b>不要置换 e 分期</b>：3% 违约金不划算。</li>
          <li><b>备足前 12 月月供</b>：2027-06 惠民小额贷、2027-11 江州银行结清后月供大幅下降。</li>
        </ol></div>
      </div>
    </div>
    <div class="keybox" style="margin-bottom:10px"><b>风险提示：</b><ul style="padding-left:20px;margin-top:6px">${o.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>
    <p class="note">本报告为<b>决策参考，非投资建议</b>；数字来自《江州银行信用贷-案例文档》与平台复算，实际利率、额度与审批以银行合同为准。资金用途须符合合同约定（日常消费），直接用于偿还其他贷款存在合规风险。</p>
  </div>

  <div class="sec">${secHead('贷款条款节选', '完整条款以银行官方合同文本为准')}
    ${clauseHtml(o)}
  </div>
  <div class="sec grid2">
    <div class="panel"><h3>与现有贷款对比</h3><p class="p-sub">案例文档所载</p>
      <table class="tbl tbl-mini" style="min-width:0"><colgroup><col style="width:28%"><col style="width:24%"><col style="width:24%"><col style="width:24%"></colgroup>
        <thead><tr><th>维度</th><th>示例消费贷</th><th>江州银行</th><th>e 分期</th></tr></thead>
        <tbody>${o.comparison.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td></tr>`).join('')}</tbody></table>
    </div>
    ${contactPanel(o)}
  </div>`;
}

/* ===== 视图：条款档案（需要还 + 可借未借，分区） ===== */
function renderTerms(model) {
  const clauseHtml = loan => loan.terms.map(c => `<div class="clause"><h4>${esc(c.title)}</h4><ol>${c.items.map(i => `<li>${md(i)}</li>`).join('')}</ol></div>`).join('');
  return `
  <div class="detail-head">
    <div><h1>条款档案</h1><div class="sub">借款合同关键条款节选存档 · 完整条款以各平台官方合同文本为准</div></div>
  </div>
  <div class="terms-nav">
    <button type="button" class="chip zl" data-scroll="terms-zl">示例消费金融条款</button>
    <button type="button" class="chip ez" data-scroll="terms-ez">招行 e 分期条款</button>
    <button type="button" class="chip" data-scroll="terms-wld">惠民小额贷条款</button>
    <button type="button" class="chip ok" data-scroll="terms-js">江州银行（可借）条款</button>
    <button type="button" class="chip" data-scroll="terms-appendix">附录 · 计算规则</button>
  </div>
  <div id="terms-zl" style="scroll-margin-top:72px">
    ${secHead(LOAN_ZL.name + ' · 合同条款节选', '合同编号 ' + LOAN_ZL.contractNo + ' · 仿真条款')}
    ${clauseHtml(model.zl)}
  </div>
  <div id="terms-ez" style="scroll-margin-top:72px;margin-top:30px">
    ${secHead('招商银行 e 分期 · 条款节选', '以《e 分期授权协议》及《e 分期条款及细则》为准')}
    ${clauseHtml(model.ez)}
  </div>
  <div id="terms-wld" style="scroll-margin-top:72px;margin-top:30px">
    ${secHead('惠民小额贷 · 条款（待补充）', '截图仅含还款计划表 · 平台名与合同利率待确认')}
    ${clauseHtml(model.wld)}
  </div>
  <div id="terms-js" style="scroll-margin-top:72px;margin-top:30px">
    ${secHead('江州银行信用贷 · 条款节选', '可借未借 · 置换候选 · 不计入需要还')}
    <div class="keybox green" style="margin-bottom:12px">本笔为<b>可借未借的置换候选</b>，尚未借款，不计入「需要还」合计。条款来源《江州银行信用贷-案例文档》。</div>
    ${clauseHtml(LOAN_JS)}
  </div>
  <div id="terms-appendix" style="scroll-margin-top:72px;margin-top:30px">
    ${secHead('附录 · 计算规则', '文档附录所载公式与规则')}
    <div class="grid2">
      <div class="panel"><h3>计算公式</h3>
        ${APPENDIX.formulas.map(f => `<div style="margin-top:10px"><p class="note"><b>${f.name}</b>${f.desc ? ' · ' + f.desc : ''}</p><div class="formula">${esc(f.code)}</div></div>`).join('')}
      </div>
      <div class="panel"><h3>提前还款规则</h3>
        <table class="tbl tbl-mini" style="min-width:0;margin-top:8px"><colgroup><col style="width:44%"><col style="width:56%"></colgroup>
          <thead><tr><th>情况</th><th>利息计算</th></tr></thead>
          <tbody>${APPENDIX.prepayRules.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</tbody></table>
        <p class="note" style="margin-top:8px">${APPENDIX.prepayNote}</p>
      </div>
    </div>
  </div>
  <div class="sec grid2">${contactPanel(model.zl)}${contactPanel(model.ez)}${contactPanel(model.wld)}${contactPanel(LOAN_JS)}</div>`;
}

/* ===== 路由与初始化 ===== */
const ROUTES = { '#/': 'overview', '#/loan/zl': 'zl', '#/loan/ez': 'ez', '#/loan/wld': 'wld', '#/offer': 'offer', '#/terms': 'terms' };
const RENDERERS = { overview: renderOverview, zl: renderZl, ez: renderEz, wld: renderWld, offer: renderOffer, terms: renderTerms };
const VIEWS = ['overview', 'zl', 'ez', 'wld', 'offer', 'terms'];
function currentRoute() { return ROUTES[location.hash] || 'overview'; }

function renderCharts(route, model) {
  if (route === 'overview') { mountChart('ov-monthly', monthlyOption(model)); mountChart('ov-balance', balanceOption(model)); }
  else if (route === 'zl') mountChart('zl-chart', detailOption(model, 'zl'));
  else if (route === 'ez') mountChart('ez-chart', detailOption(model, 'ez'));
  else if (route === 'wld') mountChart('wld-chart', detailOption(model, 'wld'));
  else if (route === 'offer') mountChart('offer-chart', offerOption());
}

function bindControls() {
  document.querySelectorAll('[data-scroll]').forEach(b => b.addEventListener('click', () => {
    const el = document.getElementById(b.dataset.scroll);
    if (el) el.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
  }));
  document.querySelectorAll('[data-bill-month]').forEach(b => b.addEventListener('click', () => {
    const v = b.dataset.billMonth;
    if (v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) && v !== billViewMonth) { billViewMonth = v; render(true); }
  }));
}

function render(keepScroll) {
  const y = window.scrollY;
  const route = currentRoute();
  const model = buildModel();
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.route === route));
  VIEWS.forEach(k => document.getElementById('view-' + k).classList.toggle('active', k === route));
  disposeAllCharts();
  document.getElementById('view-' + route).innerHTML = RENDERERS[route](model);
  bindControls();
  ensureECharts(() => renderCharts(route, model));
  if (keepScroll) window.scrollTo(0, y); else window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => { billViewMonth = CUR_MONTH; render(false); });
render(false);
