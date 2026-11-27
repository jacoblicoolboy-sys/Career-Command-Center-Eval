'use strict';
/* ===== 评测专用仿真贷款数据：所有人物、机构、合同与金额均为虚构 ===== */
const roundMoney = n => Math.round(n * 100) / 100;
const sumMoney = (rows, key) => roundMoney(rows.reduce((sum, row) => sum + row[key], 0));
function monthSeries(year, month, day, count) {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 + i, day));
    return d.toISOString().slice(0, 10);
  });
}
function amortize(principal, terms, annualRate, dates = null) {
  const monthlyRate = annualRate / 100 / 12;
  const basePayment = monthlyRate === 0 ? principal / terms : principal * monthlyRate * Math.pow(1 + monthlyRate, terms) / (Math.pow(1 + monthlyRate, terms) - 1);
  let balance = principal;
  return Array.from({ length: terms }, (_, i) => {
    const interest = roundMoney(balance * monthlyRate);
    const principalPart = i === terms - 1 ? roundMoney(balance) : roundMoney(basePayment - interest);
    const payment = roundMoney(principalPart + interest);
    balance = roundMoney(balance - principalPart);
    const row = { n: i + 1, payment, principal: principalPart, interest, balance };
    if (dates) row.date = dates[i];
    if (i === terms - 1) row.note = '末期结清';
    return row;
  });
}

const META = { source: '评测专用仿真贷款数据', compiled: '2026-11-01', borrower: '陈明远' };
const zlSchedule = amortize(42000, 24, 7.6, monthSeries(2026, 11, 18, 24));
const ezSchedule = amortize(20000, 18, 4.6);
const wldSchedule = amortize(16000, 12, 6.8, monthSeries(2026, 8, 22, 12));
const jsSchedule = amortize(24000, 12, 4.2, monthSeries(2026, 12, 16, 12)).map(row => ({ ...row, saved: 96 + row.n * 3 }));

const LOAN_ZL = {
  id: 'zl', name: '示例消费金融', product: '安心消费贷 · 个人消费借款', type: '个人消费贷',
  color: '#A63D2A', soft: '#DFA08C', bg: '#F7EBE6',
  principal: 120000, remainingPrincipal: 42000,
  contractNo: 'DEMO-CONTRACT-001', signDate: '2025-04-10', signPlace: '云城市示例区',
  borrower: '陈明远', currency: '人民币', purpose: '家庭消费', payMethod: '自主支付', receiveBank: '示例银行',
  startDate: '2025-04-10', endDate: '2028-10-18', firstRepayDate: '2025-05-18',
  totalTerms: 32, paidTerms: 8, remainingTerms: 24, repayDay: 18,
  method: '等额本息', monthlyPayment: zlSchedule[0].payment, remainingInterest: sumMoney(zlSchedule, 'interest'),
  rates: { contractDaily: 0.03, actualDaily: 0.0208, contractAnnual: 10.95, actualAnnual: 7.6, penaltyDaily: 0.045,
    formation: '示例利率，仅用于界面测试', basis: '按日计息，日利率 = 年利率 / 365' },
  prepayments: [
    { date: '2026-08-20', amount: 18000, before: 72000, after: 54000, note: '仿真提前还款记录一' },
    { date: '2026-09-20', amount: 12000, before: 54000, after: 42000, note: '仿真提前还款记录二' }
  ],
  scheduleNote: '剩余 24 期仿真还款计划，用于验证月份切换、图表和明细展示。',
  schedule: zlSchedule,
  highlights: [
    { tone: 'green', text: '示例产品支持提前结清，**不收取提前还款违约金**。' },
    { tone: 'warn', text: '本页不是金融建议，所有条款仅用于产品功能评测。' }
  ],
  terms: [
    { title: '第一条 借款基本信息', items: ['贷款人：示例消费金融；借款人：陈明远', '借款金额：120,000 元；合同编号：DEMO-CONTRACT-001', '还款方式：等额本息；还款日：每月 18 日'] },
    { title: '第十六条 提前还款', items: ['支持提前结清或部分提前还款，示例规则为不收取违约金。'] },
    { title: '第四条 息费计收方式', items: ['按剩余本金与示例利率计息，日利率 = 年利率 / 365。'] },
    { title: '第五条 优惠措施', items: ['优惠利率与活动均为虚构，用于验证条款展示。'] },
    { title: '第六条 借款用途', items: ['仅限合法消费，不得用于投资或其他违规用途。'] },
    { title: '第七条 还款', items: ['支持自动还款和手动还款两种示例方式。'] },
    { title: '第八条 违约事件', items: ['逾期将产生示例罚息并影响后续服务。'] },
    { title: '第九条 信息披露', items: ['此处为隐私条款展示样例，不对应真实机构。'] },
    { title: '第十二条 争议解决', items: ['争议解决条款为界面占位样例。'] }
  ],
  contact: [['客服热线', '400-000-0001'], ['官方网站', 'example.com'], ['APP', '示例金融']]
};
const LOAN_EZ = {
  id: 'ez', name: '云城银行 e 分期', product: 'e 分期（信用卡消费分期）', type: '信用卡分期 / 消费贷',
  color: '#2C6478', soft: '#9DC3CF', bg: '#E8F1F4',
  principal: 20000, remainingPrincipal: 20000, paidTerms: 0,
  currency: '人民币', purpose: '日常消费', channel: '云城银行信用卡额度', method: '等额本息',
  statusNote: '仿真方案按 18 期执行，用于验证方案切换与还款计划展示。',
  schemes: {
    '18': {
      terms: 18, monthly: ezSchedule[0].payment, total: sumMoney(ezSchedule, 'payment'),
      interest: sumMoney(ezSchedule, 'interest'), nominal: 4.6, irr: 5.18,
      scheduleSource: '评测仿真明细', scheduleNote: '18 期等额本息仿真计划。', schedule: ezSchedule
    }
  },
  rateNote: '名义费率与实际利率仅作界面演示，不构成任何贷款建议。',
  highlights: [{ tone: 'warn', text: '示例提前结清违约金为剩余本金的 **2%**。' }],
  terms: [
    { title: '第一条 息费计收', items: ['分期利息按仿真年化利率计算。'] },
    { title: '第三条 提前还款', items: ['示例提前结清违约金为剩余本金的 2%。'] },
    { title: '第四条 资金用途限制', items: ['不得用于投资、购房或其他违规用途。'] },
    { title: '其他条款', items: ['其他条款为评测占位内容。'] }
  ],
  contact: [['客服热线', '400-000-0002'], ['手机银行', '云城银行 App → 示例分期']]
};
const LOAN_WLD = {
  id: 'wld', name: '惠民小额贷', nameNote: '评测专用虚构平台', product: '惠民小额贷 · 消费借款', type: '个人消费贷',
  color: '#8A5A2B', soft: '#D9B48F', bg: '#F4E9DC',
  principal: 16000, remainingPrincipal: wldSchedule[2].balance,
  totalTerms: 12, paidTerms: 3, remainingTerms: 9, repayDay: 22,
  method: '等额本息', monthlyPayment: wldSchedule[0].payment,
  remainingInterest: sumMoney(wldSchedule.slice(3), 'interest'),
  firstRepayDate: '2026-08-22', endDate: '2027-07-22',
  rates: { actualAnnual: null, derivedAnnual: 6.8, note: '评测专用仿真利率。' },
  scheduleNote: '完整 12 期仿真计划，前 3 期作为已还记录，后 9 期作为待还记录。',
  schedule: wldSchedule,
  highlights: [{ tone: 'ok', text: '已还 3 期、剩余 9 期，用于验证部分还款状态。' }],
  terms: [{ title: '条款待补充', items: ['此模块用于验证条款为空或待补充时的界面状态。'] }],
  contact: [['平台', '惠民小额贷'], ['还款日', '每月 22 日'], ['原始本金', '16,000 元']]
};
const LOAN_JS = {
  id: 'js', category: 'offer', name: '江州银行信用贷', product: '江州银行信用贷（示例渠道）', type: '个人消费贷 · 置换候选',
  color: '#2F7D6E', soft: '#A7D3C8', bg: '#E7F1EE',
  principal: 24000, totalTerms: 12, method: '等额本息', repayDay: 16,
  firstRepayDate: '2026-12-16', endDate: '2027-11-16', receiveBank: '示例银行', purpose: '日常消费', channel: '示例金融 App',
  status: '待借款（仿真授信方案）', total: sumMoney(jsSchedule, 'payment'), interest: sumMoney(jsSchedule, 'interest'),
  rates: { beforeAnnual: 12, afterAnnual: 4.2, nominal: 4.2, irr: 4.2, beforeInterest: 1680, afterInterest: sumMoney(jsSchedule, 'interest') },
  coupon: { type: '示例利率券', effect: '年化从 12% 降至 4.2%', save: 1164, validity: '长期有效的测试数据', beforeTotal: 25680, afterTotal: sumMoney(jsSchedule, 'payment') },
  scheduleNote: '可借未借候选方案，不计入需要还的贷款合计。', schedule: jsSchedule,
  highlights: [{ tone: 'green', text: '候选贷款独立展示，**不计入待还合计**。' }],
  terms: [
    { title: '计息方式', items: ['按仿真年化利率计息，支持提前还款。'] },
    { title: '资金用途', items: ['仅用于合法日常消费。'] },
    { title: '关键优势', items: ['用于验证候选方案、优惠券与置换分析界面。'] }
  ],
  decision: {
    replaceZl: { zlOrigInterest: 3200, zlAfterInterest: 1900, zlSave: 1300, jsInterest: sumMoney(jsSchedule, 'interest'), netSave: 920, first12Monthly: 3200, after13ZlMonthly: 1100, note: '仿真置换分析，不构成金融建议。' },
    keepCash: { cashAfter2m: 24000, extraInterest: 880, first12Monthly: 3200, note: '仿真现金流分析。' }
  },
  comparison: [
    ['本金', '42,000 元', '24,000 元', '20,000 元'], ['实际年化', '约 7.6%', '约 4.2%', '约 5.2%'],
    ['提前还款违约金', '无', '无', '2%'], ['计息方式', '等额本息', '等额本息', '等额本息']
  ],
  notes: ['候选方案为虚构数据，不对应真实授信。'],
  contact: [['申请渠道', '示例金融 App'], ['放款机构', '江州银行'], ['客服', '400-000-0003']]
};
const APPENDIX = {
  formulas: [
    { name: '等额本息月供公式', code: 'M = P × r × (1+r)^n / ((1+r)^n − 1)', desc: 'M = 月供；P = 本金；r = 月利率；n = 期数' },
    { name: '日利率换算', code: '日利率 = 年利率 / 365', desc: '评测通用示例公式' }
  ],
  prepayRules: [['提前还部分本金', '剩余本金与后续计划重新计算'], ['提前结清', '按示例规则展示违约金或免除条款']],
  prepayNote: '本附录仅用于验证公式与规则展示。'
};
const LOANS = [LOAN_ZL, LOAN_EZ, LOAN_WLD];
const REPAY_LOANS = LOANS;
const OFFER_LOANS = [LOAN_JS];
