// 贷款可视化平台 逻辑校验 runner（node 运行：DOM stub + fake echarts + vm 共享作用域）
// 用法：node tests/test_platform.cjs  （自动读取上级目录的 贷款可视化平台.html）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const htmlPath = path.join(__dirname, '..', '贷款可视化平台.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (scripts.length !== 2) { console.error('expect 2 inline scripts, got', scripts.length); process.exit(1); }

function makeEl() {
  return {
    innerHTML: '', textContent: '', value: '', dataset: {}, style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, appendChild() {}, scrollIntoView() {},
    querySelector() { return makeEl(); }, querySelectorAll() { return []; },
    closest() { return null; }, getAttribute() { return null; }
  };
}
const elements = {};
global.document = {
  readyState: 'complete',
  querySelector(sel) { if (!elements[sel]) elements[sel] = makeEl(); return elements[sel]; },
  querySelectorAll() { return []; },
  getElementById(id) { if (!elements['#' + id]) elements['#' + id] = makeEl(); return elements['#' + id]; },
  createElement() { return makeEl(); },
  addEventListener() {}, head: makeEl(), body: makeEl()
};
global.window = {
  matchMedia: () => ({ matches: false }),
  addEventListener() {}, scrollTo() {}, scrollY: 0,
  location: { hash: '#/' }
};
global.matchMedia = global.window.matchMedia;
global.location = global.window.location;
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.setTimeout = (fn) => { fn(); return 0; };
const chartCalls = [];
const fakeChart = () => ({ setOption(o) { chartCalls.push(o); }, dispose() {}, resize() {}, isDisposed() { return false; } });
global.echarts = { init: () => fakeChart() };
global.window.echarts = global.echarts;
global.__elements = elements;
global.__chartCalls = chartCalls;

vm.runInThisContext(scripts[0], { filename: 'loans-data.js' });
vm.runInThisContext(scripts[1], { filename: 'loans-app.js' });
const assertions = fs.readFileSync(path.join(__dirname, 'test_assertions.js'), 'utf8');
vm.runInThisContext(assertions, { filename: 'test_assertions.js' });