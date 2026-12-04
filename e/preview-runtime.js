/* 静态评测预览专用：模型存储隔离、统一模拟接口与明确标识。 */
(function () {
  'use strict';

  var match = window.location.pathname.match(/\/([abcde])(?:\/|$)/);
  var model = match ? match[1] : 'a';
  var prefix = 'career-eval-20261204:' + model + ':';
  var modelNames = { a: 'A · aecium', b: 'B · bolide', c: 'C · kame', d: 'D · labellum', e: 'E · follicle' };

  // 同一 GitHub Pages 源下的五套页面共享 localStorage 对象，这里在每个窗口
  // 执行任何业务代码前统一加模型前缀，避免迭代计划、记事本和设置互相污染。
  try {
    var proto = window.Storage && window.Storage.prototype;
    if (proto && !proto.__careerEvalPatched) {
      var originalGet = proto.getItem;
      var originalSet = proto.setItem;
      var originalRemove = proto.removeItem;
      proto.getItem = function (key) {
        return originalGet.call(this, this === window.localStorage ? prefix + String(key) : key);
      };
      proto.setItem = function (key, value) {
        return originalSet.call(this, this === window.localStorage ? prefix + String(key) : key, value);
      };
      proto.removeItem = function (key) {
        return originalRemove.call(this, this === window.localStorage ? prefix + String(key) : key);
      };
      Object.defineProperty(proto, '__careerEvalPatched', { value: true });
    }
  } catch (_) {
    // 业务自身已有存储不可用降级；这里不阻断页面打开。
  }

  var seedItems = [
    { id: 'seed-todo', title: '整理本周复盘', brief: '周五前完成', detail: '查看本周进展并确定下一步', due: '2026-12-05T09:00', done: false, done_at: '', created: '2026-12-03T09:00', source: 'manual', kind: 'todo', tags: [], bucket: 'now' },
    { id: 'seed-note', title: '近期状态记录', brief: '', detail: '最近睡眠不好，需要调整作息', due: '', done: false, done_at: '', created: '2026-12-03T09:05', source: 'manual', kind: 'note', tags: ['健康'] }
  ];
  var defaultConfig = {
    has_key: true,
    ai_enabled: true,
    stt_auto_send: false,
    stt_provider: 'siliconflow',
    stt_model: 'FunAudioLLM/SenseVoiceSmall',
    stt_base_url: 'https://api.siliconflow.cn/v1',
    base_url: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
    has_stt_key: true
  };
  var sequence = 0;

  function readServer() {
    try {
      var raw = window.localStorage.getItem('mock-server-v1');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.items) && parsed.config) return parsed;
      }
    } catch (_) {}
    return { items: seedItems.map(function (item) { return { ...item }; }), config: { ...defaultConfig } };
  }
  function writeServer(value) {
    try { window.localStorage.setItem('mock-server-v1', JSON.stringify(value)); } catch (_) {}
  }
  function parseBody(init, input) {
    var raw = init && init.body;
    if (!raw && input && typeof input === 'object') {
      try { raw = input.clone().text(); } catch (_) { raw = null; }
    }
    if (raw && typeof raw.then === 'function') return raw.then(function (text) { return parseRaw(text); });
    return Promise.resolve(parseRaw(raw));
  }
  function parseRaw(raw) {
    if (!raw) return {};
    if (typeof raw === 'string') {
      try { return JSON.parse(raw); } catch (_) { return {}; }
    }
    return {};
  }
  function json(body, status) {
    return new Response(JSON.stringify(body), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json', 'X-Career-Eval-Mock': model }
    });
  }
  function makeItem(body, kind) {
    sequence += 1;
    return {
      ...body,
      id: String(body.id || 'preview-' + Date.now().toString(36) + '-' + sequence),
      title: String(body.title || '未命名事项'),
      brief: String(body.brief || ''),
      detail: String(body.detail || ''),
      due: String(body.due || ''),
      done: body.done === true,
      done_at: String(body.done_at || ''),
      created: String(body.created || new Date().toISOString()),
      source: String(body.source || 'ai'),
      kind: kind === 'note' || body.kind === 'note' ? 'note' : 'todo',
      tags: Array.isArray(body.tags) ? body.tags : [],
      bucket: body.kind === 'note' ? undefined : String(body.bucket || 'now')
    };
  }
  function assessment() {
    return {
      summary: '当前有两条示例事项，建议先处理有明确时间的复盘，再调整作息。',
      focus: '先完成本周复盘，再把状态记录转成可执行的小行动。',
      highlights: ['本周复盘已有明确时间', '状态记录包含健康标签'],
      suggestions: ['确认复盘的具体完成时间', '完成后及时更新事项状态', '今晚提前半小时准备休息'],
      advice: ['确认复盘的具体完成时间', '完成后及时更新事项状态', '今晚提前半小时准备休息'],
      generatedAt: new Date().toISOString(),
      generated_at: new Date().toISOString(),
      count: readServer().items.length,
      dataCount: readServer().items.length,
      scopeLabel: '静态预览示例范围',
      rangeLabel: '静态预览示例范围',
      disclaimer: '统一模拟建议，仅用于比较界面与交互',
      readOnly: true,
      read_only: true
    };
  }

  async function mockApi(pathname, method, init, input) {
    var server = readServer();
    var body = await parseBody(init, input);
    var result;

    if (pathname === '/api/platform-auth/session') return json({ authenticated: true, enabled: false });
    if (pathname === '/api/log') return new Response(null, { status: 204 });
    if (pathname.indexOf('/api/trpc') === 0) return json([{ result: { data: { json: null } } }]);
    if (pathname === '/api/state') return json({ items: server.items, config: server.config, server_time: new Date().toISOString() });
    if (pathname === '/api/items/import') return json({ ok: true, imported: 0, skipped: 0 });
    if (pathname === '/api/config/test') return json({ error: '静态预览不连接真实 AI 或语音服务。' }, 503);
    if (pathname === '/api/config' && method === 'POST') {
      server.config = { ...server.config, ...body };
      if (body.stt_provider === 'funasr-local') {
        server.config.stt_model = body.stt_model || 'sensevoice';
        server.config.stt_base_url = body.stt_base_url || 'http://127.0.0.1:8000/v1';
      }
      writeServer(server);
      return json({ config: server.config, ok: true });
    }
    if (pathname === '/api/stt') return json({ text: '明早九点去医院复查血压', model: 'mock-sensevoice', provider: server.config.stt_provider, bytes: 1024 });

    if (pathname === '/api/ai/models') return json({
      models: [{ id: 'career-eval-static-mock', name: '统一模拟模型', provider: 'Static Preview', cost: 'free', costLabel: '模拟', description: '仅用于静态界面预览，不调用真实模型。', configured: true }],
      defaultModel: 'career-eval-static-mock'
    });
    if (pathname === '/api/ai/evaluate' || pathname === '/api/ai/assess') return json(assessment());
    if (pathname === '/api/ai/assessment') {
      result = assessment();
      return json(model === 'd' ? { assessment: result } : result);
    }
    if (pathname === '/api/ai/draft') {
      var draftKind = body.kind === 'note' ? 'note' : 'todo';
      return json({ preview: true, saved: false, kind: draftKind, reply: '已生成统一模拟草稿', items: [{ title: draftKind === 'note' ? '近期状态记录' : '去医院复查血压', brief: draftKind === 'note' ? '' : '明早九点', detail: String(body.text || '明早九点去医院复查血压'), due: '', kind: draftKind, tags: draftKind === 'note' ? [] : ['健康'] }] });
    }
    if (pathname === '/api/ai/structure') {
      var structureKind = (body.kind || body.targetType) === 'note' ? 'note' : 'todo';
      var draft = { clientId: 'preview-draft-' + Date.now(), client_id: 'preview-draft-' + Date.now(), title: structureKind === 'note' ? '近期状态记录' : '去医院复查血压', brief: structureKind === 'note' ? '' : '明早九点', detail: String(body.text || '明早九点去医院复查血压'), due: '', kind: structureKind, tags: structureKind === 'note' ? [] : ['健康'] };
      if (model === 'd') return json({ targetType: structureKind, draft: draft });
      return json({ reply: '已生成统一模拟草稿', kind: structureKind, drafts: [draft], mode: 'mock', notice: '静态预览使用统一模拟结果' });
    }
    if (pathname === '/api/ai/record-title') return json({ title: '近期状态记录' });
    if (pathname === '/api/ai') {
      return json({ reply: '已生成统一模拟结果', mode: 'mock', items: [{ title: '去医院复查血压', brief: '明早九点', detail: String(body.text || '明早九点去医院复查血压'), due: '', kind: 'todo', tags: ['健康'], client_token: 'preview-draft' }] });
    }

    if (pathname === '/api/items/confirm' || pathname === '/api/items/bulk') {
      var incoming = Array.isArray(body.items) ? body.items : [];
      var saved = incoming.map(function (item) { return makeItem(item, item.kind); });
      server.items = saved.concat(server.items);
      writeServer(server);
      return json({ items: saved, duplicated: false, idempotent: true });
    }
    if (pathname === '/api/items' && method === 'POST') {
      var item = makeItem(body, body.kind);
      server.items.unshift(item);
      writeServer(server);
      return json({ item: item, duplicate: false });
    }
    if (pathname === '/api/items/order') return json({ ok: true });
    if (pathname === '/api/items/clear-done') {
      server.items = server.items.filter(function (item) { return !item.done; });
      writeServer(server);
      return json({ ok: true });
    }
    var itemMatch = pathname.match(/^\/api\/items\/([^/]+)$/);
    if (itemMatch) {
      var id = decodeURIComponent(itemMatch[1]);
      var index = server.items.findIndex(function (item) { return item.id === id; });
      if (method === 'DELETE') {
        server.items = server.items.filter(function (item) { return item.id !== id; });
        writeServer(server);
        return json({ ok: true });
      }
      if (method === 'PATCH' && index >= 0) {
        server.items[index] = { ...server.items[index], ...body, id: id };
        writeServer(server);
        return json({ item: server.items[index] });
      }
    }

    return json({ error: '该接口不在静态预览范围内：' + pathname }, 503);
  }

  var nativeFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var rawUrl = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
    var url = new URL(rawUrl, window.location.href);
    var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    if (url.origin === window.location.origin && url.pathname.indexOf('/api/') === 0) {
      return mockApi(url.pathname, method, init || {}, input).catch(function (error) {
        return json({ error: '静态预览接口异常：' + String(error && error.message || error) }, 500);
      });
    }
    return nativeFetch(input, init);
  };

  window.__CAREER_EVAL_PREVIEW__ = { model: model, storagePrefix: prefix, mockedApi: true };

  function mountBadge() {
    if (document.getElementById('career-eval-preview-badge')) return;
    var badge = document.createElement('div');
    badge.id = 'career-eval-preview-badge';
    badge.setAttribute('role', 'status');
    var hub = new URL('../../', window.location.href);
    // 从 /a/ 与 /a/projects/notepad/ 都回到 Pages 根目录。
    var rootIndex = window.location.pathname.indexOf('/' + model + '/');
    if (rootIndex >= 0) hub = new URL(window.location.pathname.slice(0, rootIndex + 1), window.location.origin);
    badge.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:70;display:flex;align-items:center;gap:10px;max-width:calc(100vw - 24px);padding:9px 12px;border:1px solid #d4836f;background:#262626;color:#f2f2f2;font:12px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.18)';
    var text = document.createElement('span');
    text.textContent = modelNames[model] + ' · 静态预览 · AI／STT 为统一模拟';
    var link = document.createElement('a');
    link.textContent = '返回模型导航';
    link.href = hub.pathname;
    link.style.cssText = 'color:#ffd8cc;text-decoration:underline;text-underline-offset:3px;white-space:nowrap';
    badge.appendChild(text);
    badge.appendChild(link);
    document.body.appendChild(badge);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountBadge, { once: true });
  else mountBadge();
})();
