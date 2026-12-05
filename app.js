const models = [
  { id: 'a', name: 'aecium', tier: 'MAX', tests: '172 项测试', extra: '28 个变更文件', commit: '52c3a138cf1df93d0e5228e80f991cd3b5d4ac63', pr: 11 },
  { id: 'b', name: 'bolide', tier: 'MAX', tests: '162 项测试', extra: '24 个变更文件', commit: '447e5264bef288163e639e1d557d0ed4a9f58b5e', pr: 10 },
  { id: 'c', name: 'kame', tier: 'HIGH', tests: '152 项测试', extra: '24 个变更文件', commit: 'c694be185d703b7039a87a7f4e615ad552b5d2c3', pr: 13 },
  { id: 'd', name: 'labellum', tier: 'HIGH', tests: '153 项测试', extra: '26 个变更文件', commit: 'fbd1f35848310774346fd183d39f6b43026bfade', pr: 12 },
  { id: 'e', name: 'follicle', tier: 'HIGH', tests: '146 项测试', extra: '25 个变更文件', commit: '573595898fff9c80ed12c819ced2bec4a76134b3', pr: 14 },
];

const repoName = 'Career-Command-Center-Eval';
const pathMarker = `/${repoName}/`;
const markerIndex = window.location.pathname.indexOf(pathMarker);
const pagesBase = markerIndex >= 0
  ? `${window.location.origin}${window.location.pathname.slice(0, markerIndex + pathMarker.length)}`
  : `https://jacoblicoolboy-sys.github.io/${repoName}/`;

const list = document.querySelector('#model-list');
list.innerHTML = models.map(model => `
  <article class="model-row" aria-label="模型 ${model.id.toUpperCase()} ${model.name}">
    <div class="model-letter" aria-hidden="true">${model.id.toUpperCase()}</div>
    <div class="model-name">${model.name}<small>${model.tier} · PR #${model.pr}</small></div>
    <div class="model-stat"><strong>${model.tests}</strong>${model.extra}</div>
    <div class="model-commit">
      <code title="${model.commit}">${model.commit.slice(0, 12)}…</code>
      <button class="copy" type="button" data-commit="${model.commit}" aria-label="复制模型 ${model.id.toUpperCase()} 的完整 Commit">复制完整 Commit</button>
    </div>
    <div class="model-actions">
      <a class="pr-link" href="https://github.com/jacoblicoolboy-sys/${repoName}/pull/${model.pr}" target="_blank" rel="noopener noreferrer">PR #${model.pr}</a>
      <a class="open-model" href="${pagesBase}${model.id}/" target="_blank" rel="noopener noreferrer" aria-label="打开模型 ${model.id.toUpperCase()} 的静态预览">打开 ${model.id.toUpperCase()} 版<span aria-hidden="true">↗</span></a>
    </div>
  </article>
`).join('');

let toastTimer;
function showToast(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.add('visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 1800);
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  if (!copied) throw new Error('copy failed');
}

list.addEventListener('click', async event => {
  const button = event.target.closest('button[data-commit]');
  if (!button) return;
  try {
    await copyText(button.dataset.commit);
    showToast('完整 Commit 已复制');
  } catch {
    showToast('复制失败，请手动选择 Commit');
  }
});
