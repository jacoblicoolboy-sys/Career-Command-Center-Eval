#!/usr/bin/env node
/**
 * 版本记录自动化：把一个已合入 main 的 PR 追加进 src/data/changelog-auto.json
 *
 * 用法：
 *   node scripts/update-changelog.mjs <pr-payload.json>
 * pr-payload.json 为 GitHub pull_request 事件中的 pull_request 对象（至少含
 * number / title / html_url / merged_at / user.login）。
 *
 * 设计：
 *  - 幂等：同一 PR 号已存在则直接跳过，不重复写入
 *  - 归属 AI：标题开头 [xxx] 前缀，缺省回退 PR 作者登录名
 *  - 类型：conventional 前缀 feat/fix/style/chore/docs/refactor，缺省 chore
 *  - 版本：扫描手工 changelog.ts + 自动 JSON 的全部版本号，取最大者，
 *    feat → minor+1（patch 归零），其余 → patch+1
 *  - 时间：merged_at（UTC）同时给出上海时区日期与 +08:00 ISO
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUTO_JSON = path.join(ROOT, 'src/data/changelog-auto.json');
const HAND_TS = path.join(ROOT, 'src/data/changelog.ts');
const KINDS = ['feat', 'fix', 'style', 'chore', 'docs', 'refactor'];

function die(msg) {
  console.error(msg);
  process.exit(1);
}

const payloadFile = process.argv[2];
if (!payloadFile) die('缺少 PR payload 文件参数');
const pr = JSON.parse(fs.readFileSync(payloadFile, 'utf8'));
if (!pr || !pr.number || !pr.title) die('payload 缺少 number/title');

const autoReleases = JSON.parse(fs.readFileSync(AUTO_JSON, 'utf8'));
if (!Array.isArray(autoReleases)) die('changelog-auto.json 必须是数组');

// 幂等检查
const exists = autoReleases.some((r) => r.prs?.some((p) => p.number === pr.number));
if (exists) {
  console.log(`PR #${pr.number} 已存在，跳过`);
  process.exit(0);
}

// 解析归属 AI 与标题
let agent = '';
let title = String(pr.title).trim();
const bracket = title.match(/^\[([^\]]+)\]\s*(.*)$/);
if (bracket) {
  agent = bracket[1].trim();
  title = bracket[2].trim();
}
if (!agent) agent = pr.user?.login || 'unknown';

// 解析 conventional 类型
let kind = 'chore';
const conv = title.match(new RegExp(`^(${KINDS.join('|')})(?:\\([^)]*\\))?\\s*:`));
if (conv) kind = conv[1];

// 收集全部已有版本号（手工 TS + 自动 JSON）
const versions = [];
const handSrc = fs.existsSync(HAND_TS) ? fs.readFileSync(HAND_TS, 'utf8') : '';
for (const m of handSrc.matchAll(/version:\s*"(\d+)\.(\d+)\.(\d+)"/g)) {
  versions.push([Number(m[1]), Number(m[2]), Number(m[3])]);
}
for (const rel of autoReleases) {
  const m = String(rel.version).match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (m) versions.push([Number(m[1]), Number(m[2]), Number(m[3])]);
}
if (!versions.length) versions.push([1, 2, 1]); // 与当前手工基线对齐的兜底
let [maj, min, patch] = versions.reduce((a, b) => (
  a[0] !== b[0] ? (a[0] > b[0] ? a : b)
    : a[1] !== b[1] ? (a[1] > b[1] ? a : b)
      : a[2] > b[2] ? a : b
));
if (kind === 'feat') { min += 1; patch = 0; } else { patch += 1; }
const version = `${maj}.${min}.${patch}`;

// 时间处理（上海时区）
const mergedUtc = new Date(pr.merged_at || new Date().toISOString());
const sh = new Date(mergedUtc.getTime() + 8 * 3600 * 1000);
const date = sh.toISOString().slice(0, 10);
const mergedAt = sh.toISOString().replace('Z', '+08:00');

const record = {
  version,
  date,
  title,
  status: 'on-main',
  prs: [
    {
      number: pr.number,
      url: pr.html_url || '',
      agent,
      kind,
      title,
      mergedAt,
      changes: [{ kind, text: title }],
    },
  ],
};
autoReleases.push(record);
fs.writeFileSync(AUTO_JSON, JSON.stringify(autoReleases, null, 2) + '\n');
console.log(`已写入 PR #${pr.number} → v${version} (${agent}/${kind})`);
