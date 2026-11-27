import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const fail = message => { throw new Error(message); };
const read = path => readFileSync(path, 'utf8');
const xhs = JSON.parse(read('public/projects/xhs-data/data.json'));
if (xhs.meta.source !== '评测专用仿真数据') fail('内容看板数据源标识不正确');
if (xhs.allNotes.length !== 48 || xhs.publicNotes.length !== 36) fail('内容看板仿真笔记数量不正确');
if (xhs.allNotes.filter(note => note.private).length !== 12) fail('私密笔记边界数据不正确');
if (!xhs.comments.length || !xhs.backend.length || !xhs.search.length) fail('内容看板缺少必要仿真数据');

const resumes = read('contracts/resumes.ts');
const names = [...resumes.matchAll(/"name": "([^"]+)"/g)].map(match => match[1]);
if (names.length !== 8) fail('仿真简历数量不正确');
if (!names.some(name => name.includes('银行方向') && name.includes('评测仿真'))) fail('银行方向脱敏评测简历缺失');
for (const name of names) {
  if (!existsSync(`public/resumes/${name}`)) fail(`仿真简历原件缺失：${name}`);
}

const content = read('src/data/content.ts');
if (!content.includes('评测专用仿真数据')) fail('职业内容缺少仿真标识');

const directory = read('src/data/companyDirectory.ts');
const directoryCount = (directory.match(/company\(\{/g) || []).length;
if (directoryCount < 30) fail(`本地公司目录少于 30 家：${directoryCount}`);
if (!directory.includes('不构成投资或发展结论')) fail('成长公司收录理由缺少结论边界说明');
for (const direction of ['AI/大模型', '游戏互动娱乐', '智能汽车', '内容平台', '企业服务']) {
  if (!directory.includes(`direction: "${direction}"`)) fail(`公司目录缺少方向：${direction}`);
}
if (!directory.includes('本地评测快照')) fail('公司目录缺少数据来源标识');

const jobFixtures = read('src/data/jobFixtures.ts');
if (!jobFixtures.includes('本地评测岗位样例（非官网实时数据）')) fail('岗位样例缺少本地评测标识');

const resumeProfiles = read('src/data/resumeProfiles.ts');
const profileIds = [...resumeProfiles.matchAll(/resumeId: "(resume-\d+)"/g)].map(match => match[1]);
if (new Set(profileIds).size !== 8) fail(`简历匹配档案数量不正确：${new Set(profileIds).size}`);
if (!profileIds.includes('resume-008')) fail('银行方向简历缺少匹配档案');

const autoLab = read('public/projects/auto-lab/index.html');
if (!autoLab.includes('eval-demo-only') || !autoLab.includes('城市电车观察')) fail('副驾实验室仿真账号配置不正确');
const loans = read('public/projects/loan-statistics/modules/loans-data.js');
if (!loans.includes('DEMO-CONTRACT-001') || !loans.includes('评测专用仿真贷款数据')) fail('贷款仿真数据标识不正确');

execFileSync(process.execPath, ['public/projects/loan-statistics/tests/test_platform.cjs'], { stdio: 'inherit' });
console.log(`Evaluation data checks passed: ${xhs.allNotes.length} notes, ${names.length} resumes.`);
