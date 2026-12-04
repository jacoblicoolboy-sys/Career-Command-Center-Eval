// 评测仿真贷款数据的结构与渲染校验。
const chartCalls = global.__chartCalls;
let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) pass++;
  else { fail++; console.error('FAIL:', name, detail === undefined ? '' : detail); }
}
const near = (a, b, eps = 0.011) => Math.abs(a - b) <= eps;
const sum = (rows, key) => Math.round(rows.reduce((total, row) => total + row[key], 0) * 100) / 100;
const chainOk = (rows, opening) => {
  let previous = opening;
  return rows.every(row => {
    const valid = near(previous - row.principal, row.balance, 0.02) && near(row.principal + row.interest, row.payment, 0.011);
    previous = row.balance;
    return valid;
  });
};

ok('三笔待还贷款与一笔候选贷款', REPAY_LOANS.length === 3 && OFFER_LOANS.length === 1);
ok('候选贷款不进入待还列表', !REPAY_LOANS.some(loan => loan.id === 'js'));
ok('招联仿真计划为 24 期', LOAN_ZL.schedule.length === 24 && LOAN_ZL.remainingTerms === 24);
ok('e 分期仿真计划为 18 期', LOAN_EZ.schemes['18'].schedule.length === 18);
ok('小额贷仿真计划为完整 12 期', LOAN_WLD.schedule.length === 12 && LOAN_WLD.paidTerms === 3);
ok('候选方案为完整 12 期', LOAN_JS.schedule.length === 12 && LOAN_JS.category === 'offer');
ok('招联余额链成立', chainOk(LOAN_ZL.schedule, LOAN_ZL.remainingPrincipal));
ok('e 分期余额链成立', chainOk(LOAN_EZ.schemes['18'].schedule, LOAN_EZ.remainingPrincipal));
ok('小额贷余额链成立', chainOk(LOAN_WLD.schedule, LOAN_WLD.principal));
ok('候选方案余额链成立', chainOk(LOAN_JS.schedule, LOAN_JS.principal));
ok('所有计划末期均结清', [LOAN_ZL, LOAN_WLD, LOAN_JS].every(loan => loan.schedule.at(-1).balance === 0));
ok('e 分期末期结清', LOAN_EZ.schemes['18'].schedule.at(-1).balance === 0);
ok('招联本金合计正确', near(sum(LOAN_ZL.schedule, 'principal'), LOAN_ZL.remainingPrincipal));
ok('小额贷本金合计正确', near(sum(LOAN_WLD.schedule, 'principal'), LOAN_WLD.principal));
ok('候选方案本金合计正确', near(sum(LOAN_JS.schedule, 'principal'), LOAN_JS.principal));
ok('合同号明确为仿真占位', LOAN_ZL.contractNo === 'DEMO-CONTRACT-001');
ok('人物与机构均为虚构', META.borrower === '陈明远' && LOAN_ZL.name.includes('示例'));

let model = buildModel();
ok('模型包含月度序列', model.byMonth.length >= 24 && model.byMonth.every(row => row.month && row.due >= 0));
ok('模型合计为正数', model.totals.remainingTotal > 0 && model.totals.remainingPrincipal > 0);
ok('合计不包含候选方案本金', model.totals.remainingPrincipal < LOAN_ZL.remainingPrincipal + LOAN_EZ.remainingPrincipal + LOAN_WLD.remainingPrincipal + LOAN_JS.principal);
ok('近期日程包含多类贷款', new Set(model.upcoming.map(row => row.loan.id)).size >= 2);
ok('图表配置包含月度三系列', monthlyOption(model).series.length === 3);
ok('余额图包含三系列', balanceOption(model).series.length === 3);
ok('候选方案图包含三系列', offerOption().series.length === 3);

const html = [renderOverview(model), renderZl(model), renderEz(model), renderWld(model), renderOffer(model), renderTerms(model)];
ok('六个渲染函数均返回有效内容', html.every(value => typeof value === 'string' && value.length > 200));
ok('总览区分待还与候选', html[0].includes('需要还的贷款') && html[0].includes('不计入'));
ok('详情展示仿真合同号', html[1].includes('DEMO-CONTRACT-001'));
ok('候选页展示置换分析', html[4].includes('置换分析报告') && html[4].includes('可借未借'));
ok('条款页展示公式', html[5].includes('等额本息月供公式'));
ok('路由包含候选和小额贷', ROUTES['#/offer'] === 'offer' && ROUTES['#/loan/wld'] === 'wld');
ok('启动渲染产生图表调用', chartCalls.length >= 2);

console.log('\n==== RESULT: ' + pass + ' passed, ' + fail + ' failed ====');
process.exit(fail ? 1 : 0);
