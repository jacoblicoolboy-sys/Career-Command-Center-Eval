/* 静态评测预览专用：模型存储隔离、统一模拟接口与明确标识。 */
(function () {
  'use strict';

  var match = window.location.pathname.match(/\/([abcde])(?:\/|$)/);
  var model = match ? match[1] : 'a';
  var prefix = 'career-eval-20261205-profile:' + model + ':';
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
    if (raw && typeof raw.then === 'function') return raw.then(function (value) { return parseRaw(value); });
    return Promise.resolve(parseRaw(raw));
  }
  function parseRaw(raw) {
    if (!raw) return {};
    if (raw instanceof FormData) {
      var formValues = {};
      raw.forEach(function (value, key) { formValues[key] = value; });
      return formValues;
    }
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

  /* 个人资料库静态契约适配：仅使用脱敏示例，不连接真实后端。 */
  var PROFILE_KEY = 'profile-mock-v2';
  var RESUME_KEY = 'resume-uploads-v1';
  var fileCache = Object.create(null);
  var profileSequence = 0;
  var resumeNames = {
    'resume-001': '2022-03-15_产品运营_陈明远.docx',
    'resume-002': '2023-02-13_海外内容运营_陈明远.pdf',
    'resume-003': '2023-12-22_产品经理_平台方向.pdf',
    'resume-004': '2024-04-15_产品经理_陈明远.pdf',
    'resume-005': '2025-06-05_通用版_陈明远.pdf',
    'resume-006': '2025-06-16_产品运营_英文版.pdf',
    'resume-007': '2025-07-22_产品经理_陈明远_示例大学.pdf',
    'resume-008': '2023-12-22_产品经理_银行方向_陈明远_评测仿真.pdf'
  };

  function canonicalType(type) {
    return type === 'checkup' ? 'medical' : type;
  }
  function nativeType(type) {
    return (model === 'a' || model === 'd') && type === 'medical' ? 'checkup' : type;
  }
  function seedRecord(id, type, title, fields) {
    return {
      id: id, type: type, title: title, fields: fields, attachments: [],
      createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-01T08:00:00.000Z'
    };
  }
  function seedProfile() {
    return {
      passwordHash: '', unlocked: false, expiresAt: 0, lockedUntil: 0, failures: 0,
      records: [
        seedRecord('seed-education', 'education', '示例大学 · 产品管理', {
          school: '示例大学', major: '产品管理', degree: '学士', educationLevel: '本科',
          startDate: '2018-09-01', endDate: '2022-06-30', note: '脱敏教育经历，仅用于静态预览。'
        }),
        seedRecord('seed-body-1', 'body', '身体记录 2026-11-01', {
          heightCm: '175', weightKg: '70.5', measuredAt: '2026-11-01', note: '模拟测量记录。'
        }),
        seedRecord('seed-body-2', 'body', '身体记录 2026-12-01', {
          heightCm: '175', weightKg: '69.8', measuredAt: '2026-12-01', note: '模拟测量记录。'
        }),
        seedRecord('seed-medical', 'medical', '年度体检（模拟）', {
          reportName: '年度体检（模拟）', examDate: '2026-11-15', organization: '示例体检中心',
          note: '不包含真实指标或诊断信息。', metrics: []
        }),
        seedRecord('seed-vehicle', 'vehicle', '示例品牌 A 型', {
          model: '示例品牌 A 型', purchaseDate: '2025-01-01', insuranceDate: '2027-01-01',
          inspectionDate: '2027-01-01', plateNote: '', note: '脱敏车辆示例。'
        }),
        seedRecord('seed-other', 'other', '示例保修资料', {
          title: '示例保修资料', category: '保修', body: '仅用于界面评测的脱敏示例内容。', note: ''
        })
      ]
    };
  }
  function readProfile() {
    var state;
    try { state = JSON.parse(window.localStorage.getItem(PROFILE_KEY) || 'null'); } catch (_) {}
    if (!state || !Array.isArray(state.records)) state = seedProfile();
    if (state.unlocked && Number(state.expiresAt) <= Date.now()) {
      state.unlocked = false;
      state.expiresAt = 0;
      writeProfile(state);
    }
    return state;
  }
  function writeProfile(value) {
    try { window.localStorage.setItem(PROFILE_KEY, JSON.stringify(value)); } catch (_) {}
  }
  function refreshProfileSession(state) {
    if (state.unlocked && Number(state.expiresAt) <= Date.now()) {
      state.unlocked = false;
      state.expiresAt = 0;
    }
    return state;
  }
  async function passwordDigest(password) {
    var bytes = new TextEncoder().encode(String(password || ''));
    var digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map(function (value) {
      return value.toString(16).padStart(2, '0');
    }).join('');
  }
  function profileLocked(state) {
    refreshProfileSession(state);
    return !state.unlocked;
  }
  function unlockProfile(state) {
    state.unlocked = true;
    state.expiresAt = Date.now() + 15 * 60 * 1000;
    state.lockedUntil = 0;
    state.failures = 0;
    writeProfile(state);
  }
  function lockProfile(state) {
    state.unlocked = false;
    state.expiresAt = 0;
    writeProfile(state);
  }
  function profileAuthOutput(state) {
    return { ok: true, initialized: true, configured: true, hasPassword: true,
      unlocked: state.unlocked, expiresAt: model === 'b' ? state.expiresAt : new Date(state.expiresAt).toISOString() };
  }
  function profileStatusOutput(state) {
    var lockedUntil = Number(state.lockedUntil) > Date.now() ? Number(state.lockedUntil) : 0;
    if (model === 'a') return {
      hasPassword: Boolean(state.passwordHash), unlocked: Boolean(state.unlocked),
      expiresAt: state.unlocked ? new Date(state.expiresAt).toISOString() : null,
      lockedUntil: lockedUntil ? new Date(lockedUntil).toISOString() : null, sessionMinutes: 15
    };
    if (model === 'b') return {
      initialized: Boolean(state.passwordHash), unlocked: Boolean(state.unlocked),
      expiresAt: state.unlocked ? state.expiresAt : null, lockedUntil: lockedUntil || null
    };
    if (model === 'e') return {
      initialized: Boolean(state.passwordHash), unlocked: Boolean(state.unlocked),
      locked: Boolean(lockedUntil), lockedUntil: lockedUntil ? new Date(lockedUntil).toISOString() : null,
      storage: 'static-preview'
    };
    return { configured: Boolean(state.passwordHash), unlocked: Boolean(state.unlocked),
      lockedUntil: lockedUntil ? new Date(lockedUntil).toISOString() : null };
  }
  function recordTitle(type, fields) {
    if (type === 'education') return [fields.school, fields.major].filter(Boolean).join(' · ') || '未命名教育经历';
    if (type === 'body') return '身体记录 ' + (fields.measuredAt || '未填日期');
    if (type === 'medical') return fields.reportName || '未命名体检报告';
    if (type === 'vehicle') return fields.model || '未命名车辆资料';
    return fields.title || fields.category || '未命名资料';
  }
  function inputRecord(body, urlType, existing) {
    body = body || {};
    var type = canonicalType(body.type || body.category || body.kind || urlType || (existing && existing.type));
    var source = body.data || body.payload || body.fields || {};
    var fields = {
      school: String(source.school || ''), major: String(source.major || ''),
      degree: String(source.degree || ''), educationLevel: String(source.educationLevel || ''),
      startDate: String(source.startDate || ''), endDate: String(source.endDate || ''),
      heightCm: String(source.heightCm == null ? '' : source.heightCm),
      weightKg: String(source.weightKg == null ? '' : source.weightKg),
      measuredAt: String(source.measuredAt || ''),
      reportName: String(source.reportName || source.name || ''),
      examDate: String(source.examDate || source.checkDate || source.checkedAt || ''),
      organization: String(source.organization || source.institution || ''),
      metrics: Array.isArray(source.metrics) ? source.metrics : [],
      model: String(source.model || source.vehicleName || (type === 'vehicle' ? source.name : '') || ''),
      purchaseDate: String(source.purchaseDate || source.purchasedAt || ''),
      insuranceDate: String(source.insuranceDate || source.insuredAt || ''),
      inspectionDate: String(source.inspectionDate || source.inspectionAt || ''),
      plateNote: String(source.plateNote || ''),
      title: String(source.title || (type === 'other' ? body.title : '') || ''),
      category: String(source.category || source.customClassification || ''),
      body: String(source.body || source.content || source.detail || (type === 'other' ? source.note : '') || ''),
      note: String(source.note || source.notes || '')
    };
    var now = new Date().toISOString();
    return {
      id: existing ? existing.id : 'profile-' + Date.now().toString(36) + '-' + (++profileSequence),
      type: type, title: String(body.title || recordTitle(type, fields)), fields: fields,
      attachments: existing ? existing.attachments : [],
      createdAt: existing ? existing.createdAt : now, updatedAt: now
    };
  }
  function outputFields(record) {
    var f = record.fields;
    var start = f.startDate || '', end = f.endDate || '';
    if (model === 'd' || model === 'e') { start = start.slice(0, 7); end = end.slice(0, 7); }
    if (model === 'a') {
      if (record.type === 'education') return { school: f.school, major: f.major, degree: f.degree, startDate: start, endDate: end, notes: f.note };
      if (record.type === 'body') return { heightCm: f.heightCm, weightKg: f.weightKg, measuredAt: f.measuredAt, notes: f.note };
      if (record.type === 'medical') return { reportName: f.reportName, checkDate: f.examDate, institution: f.organization, notes: f.note };
      if (record.type === 'vehicle') return { vehicleName: f.model, purchaseDate: f.purchaseDate, insuranceDate: f.insuranceDate, inspectionDate: f.inspectionDate, notes: f.note };
      return { category: f.category, body: f.body };
    }
    if (model === 'b') {
      if (record.type === 'education') return { school: f.school, major: f.major, degree: f.degree, diploma: '', startDate: start, endDate: end, note: f.note };
      if (record.type === 'body') return { heightCm: Number(f.heightCm), weightKg: Number(f.weightKg), measuredAt: f.measuredAt, note: f.note };
      if (record.type === 'medical') return { name: f.reportName, checkedAt: f.examDate, organization: f.organization, metrics: f.metrics, note: f.note };
      if (record.type === 'vehicle') return { name: f.model, purchasedAt: f.purchaseDate, insuredAt: f.insuranceDate, inspectionAt: f.inspectionDate, note: f.note };
      return { title: f.title, category: f.category, detail: f.body };
    }
    if (model === 'c') {
      if (record.type === 'education') return { school: f.school, major: f.major, degree: f.degree, startDate: start, endDate: end, note: f.note };
      if (record.type === 'body') return { measuredAt: f.measuredAt, heightCm: f.heightCm, weightKg: f.weightKg, note: f.note };
      if (record.type === 'medical') return { name: f.reportName, examDate: f.examDate, institution: f.organization, note: f.note };
      if (record.type === 'vehicle') return { name: f.model, purchaseDate: f.purchaseDate, insuranceDate: f.insuranceDate, inspectionDate: f.inspectionDate, note: f.note };
      return { title: f.title, category: f.category, note: f.body };
    }
    if (model === 'd') {
      if (record.type === 'education') return { school: f.school, major: f.major, degree: f.degree, educationLevel: f.educationLevel, startDate: start, endDate: end, note: f.note };
      if (record.type === 'body') return { heightCm: f.heightCm, weightKg: f.weightKg, measuredAt: f.measuredAt, note: f.note };
      if (record.type === 'medical') return { checkDate: f.examDate, institution: f.organization, note: f.note };
      if (record.type === 'vehicle') return { purchaseDate: f.purchaseDate, insuranceDate: f.insuranceDate, inspectionDate: f.inspectionDate, plateNote: f.plateNote, note: f.note };
      return { customClassification: f.category, content: f.body };
    }
    if (record.type === 'education') return { school: f.school, major: f.major, degree: f.degree, educationLevel: f.educationLevel, startDate: start, endDate: end, note: f.note };
    if (record.type === 'body') return { heightCm: f.heightCm, weightKg: f.weightKg, measuredAt: f.measuredAt, note: f.note };
    if (record.type === 'medical') return { reportName: f.reportName, examDate: f.examDate, organization: f.organization, note: f.note };
    if (record.type === 'vehicle') return { model: f.model, purchaseDate: f.purchaseDate, insuranceDate: f.insuranceDate, inspectionDate: f.inspectionDate, note: f.note };
    return { title: f.title, category: f.category, body: f.body, note: f.note };
  }
  function attachmentOutput(attachment, record) {
    var base = { id: attachment.id, createdAt: attachment.createdAt };
    if (model === 'a') return Object.assign(base, { itemId: record.id, fileName: attachment.name,
      contentType: attachment.mimeType, size: attachment.size, kind: attachment.mimeType === 'application/pdf' ? 'pdf' : 'image' });
    if (model === 'b') return Object.assign(base, { itemId: record.id, name: attachment.name, contentType: attachment.mimeType, size: attachment.size });
    if (model === 'c') return { id: attachment.id, name: attachment.name, mimeType: attachment.mimeType, size: attachment.size };
    if (model === 'd') return { id: attachment.id, name: attachment.name, contentType: attachment.mimeType,
      size: attachment.size, storageKey: 'static-preview://' + attachment.id, uploadedAt: attachment.createdAt };
    return Object.assign(base, { recordId: record.id, originalName: attachment.name, mimeType: attachment.mimeType, size: attachment.size });
  }
  function recordOutput(record) {
    var attachments = (record.attachments || []).map(function (item) { return attachmentOutput(item, record); });
    var output = { id: record.id, title: record.title, createdAt: record.createdAt, updatedAt: record.updatedAt, attachments: attachments };
    if (model === 'a') return Object.assign(output, { type: nativeType(record.type), data: outputFields(record) });
    if (model === 'b') return Object.assign(output, { type: record.type, payload: outputFields(record) });
    if (model === 'c') return Object.assign(output, { type: record.type, data: outputFields(record) });
    if (model === 'd') return Object.assign(output, { category: nativeType(record.type), fields: outputFields(record) });
    return Object.assign(output, { kind: record.type, recordDate: record.fields.measuredAt || record.fields.examDate || record.fields.purchaseDate || record.createdAt.slice(0, 10), payload: outputFields(record) });
  }
  function addAttachment(record, file) {
    if (!file || typeof file.name !== 'string') throw new Error('未读取到附件文件');
    var attachment = {
      id: 'attachment-' + Date.now().toString(36) + '-' + (++profileSequence),
      name: file.name, mimeType: file.type || 'application/octet-stream', size: Number(file.size || 0),
      createdAt: new Date().toISOString()
    };
    fileCache[attachment.id] = file;
    record.attachments = (record.attachments || []).concat(attachment);
    record.updatedAt = attachment.createdAt;
    return attachment;
  }
  function findAttachment(state, id) {
    for (var i = 0; i < state.records.length; i += 1) {
      var found = (state.records[i].attachments || []).find(function (item) { return item.id === id; });
      if (found) return { attachment: found, record: state.records[i] };
    }
    return null;
  }
  function attachmentDownload(attachment) {
    var blob = fileCache[attachment.id] || new Blob([
      '静态预览附件占位内容。原始文件对象仅保留到当前页面刷新前；这里不包含任何真实个人资料。'
    ], { type: 'text/plain;charset=utf-8' });
    return new Response(blob, { status: 200, headers: {
      'Content-Type': blob.type || attachment.mimeType || 'application/octet-stream',
      'Content-Disposition': 'attachment; filename*=UTF-8\'\'' + encodeURIComponent(attachment.name),
      'X-Career-Eval-Mock': model
    } });
  }
  function signedAttachmentUrl(attachment) {
    var blob = fileCache[attachment.id] || new Blob(['静态预览附件占位内容。'], { type: 'text/plain;charset=utf-8' });
    return URL.createObjectURL(blob);
  }
  function aiOutput() {
    var summary = '已基于所选脱敏资料生成统一模拟整理：信息结构完整，可按需补充时间与备注。';
    var suggestions = ['核对资料日期与必填字段', '附件只上传必要的脱敏副本', '体检或健康问题请咨询专业医生'];
    var generatedAt = new Date().toISOString();
    if (model === 'a') return { advice: { summary: summary, keyPoints: ['当前内容为静态模拟数据'], suggestions: suggestions,
      disclaimer: '统一模拟建议，不构成医疗或其他专业意见', model: 'career-eval-static-mock', generatedAt: generatedAt } };
    if (model === 'b') return { summary: summary, advice: suggestions, generatedAt: generatedAt };
    if (model === 'c') return { suggestion: summary + '\n' + suggestions.join('；'), disclaimer: '统一模拟建议，仅供参考。' };
    if (model === 'd') return { advice: summary + '\n' + suggestions.join('\n') };
    return { result: { summary: summary, focus: ['仅使用当前选择的模拟记录'], suggestions: suggestions,
      disclaimer: '统一模拟建议，不构成诊断或专业意见。' } };
  }
  function saveNativeRecord(state, body, urlType, id) {
    var index = id ? state.records.findIndex(function (item) { return item.id === id; }) : -1;
    var record = inputRecord(body, urlType, index >= 0 ? state.records[index] : null);
    if (index >= 0) state.records[index] = record;
    else state.records.unshift(record);
    writeProfile(state);
    return record;
  }
  function isProfilePath(pathname) {
    if (model === 'a') return pathname.indexOf('/api/profile-library/') === 0;
    if (model === 'b') return pathname.indexOf('/api/profile/') === 0;
    if (model === 'c' || model === 'd') return pathname.indexOf('/api/library/') === 0;
    return pathname.indexOf('/api/personal-library/') === 0;
  }
  async function mockProfileApi(pathname, method, body, query) {
    if (!isProfilePath(pathname)) return null;
    var state = readProfile();
    var statusPath = model === 'a' ? '/api/profile-library/status' : model === 'b' ? '/api/profile/status' :
      model === 'e' ? '/api/personal-library/access/status' : model === 'd' ? '/api/library/auth/session' : '/api/library/status';
    if (pathname === statusPath && method === 'GET') return json(profileStatusOutput(state));
    var setupPath = model === 'a' ? '/api/profile-library/password' : model === 'b' ? '/api/profile/setup' :
      model === 'e' ? '/api/personal-library/access/setup' : model === 'd' ? '/api/library/auth/setup' : '/api/library/setup';
    var unlockPath = model === 'a' ? '/api/profile-library/unlock' : model === 'b' ? '/api/profile/unlock' :
      model === 'e' ? '/api/personal-library/access/unlock' : model === 'd' ? '/api/library/auth/unlock' : '/api/library/login';
    if ((pathname === setupPath || pathname === unlockPath) && method === 'POST') {
      if (Number(state.lockedUntil) > Date.now()) return json({ error: '错误次数过多，请稍后再试', code: 'PROFILE_RATE_LIMITED' }, 429);
      var password = String(body.password || '');
      if (pathname === setupPath) {
        if (state.passwordHash) return json({ error: '资料库密码已经设置' }, 409);
        if (password.length < 8) return json({ error: '访问密码至少 8 位' }, 400);
        state.passwordHash = await passwordDigest(password);
        unlockProfile(state);
        return json(profileAuthOutput(state), 201);
      }
      var digest = await passwordDigest(password);
      if (!state.passwordHash || digest !== state.passwordHash) {
        state.failures = Number(state.failures || 0) + 1;
        if (state.failures >= 5) state.lockedUntil = Date.now() + 5 * 60 * 1000;
        state.unlocked = false;
        state.expiresAt = 0;
        writeProfile(state);
        return json({ error: '访问密码错误', code: 'PROFILE_UNLOCK_FAILED' }, 401);
      }
      unlockProfile(state);
      return json(profileAuthOutput(state));
    }
    var lockPath = model === 'a' ? '/api/profile-library/lock' : model === 'b' ? '/api/profile/lock' :
      model === 'e' ? '/api/personal-library/access/lock' : model === 'd' ? '/api/library/auth/lock' : '/api/library/lock';
    if (pathname === lockPath && method === 'POST') { lockProfile(state); return json({ ok: true, unlocked: false }); }
    if (profileLocked(state)) { writeProfile(state); return json({ error: '个人资料库尚未解锁', code: 'PROFILE_LOCKED' }, 401); }

    var match, record, records, id, type;
    var listPath = model === 'a' ? '/api/profile-library/items' : model === 'c' || model === 'd' ? '/api/library/records' : '/api/personal-library/records';
    var bList = model === 'b' && pathname.match(/^\/api\/profile\/items\/(education|body|medical|vehicle|other)$/);
    if ((pathname === listPath && method === 'GET') || (bList && method === 'GET')) {
      type = bList ? bList[1] : query.get('type') || query.get('category') || query.get('kind');
      records = state.records.filter(function (item) { return !type || item.type === canonicalType(type); }).map(recordOutput);
      return json(model === 'a' || model === 'b' ? { items: records } : { records: records });
    }
    if ((pathname === listPath && method === 'POST') || (bList && method === 'POST')) {
      record = saveNativeRecord(state, body, bList ? bList[1] : '', '');
      return json({ item: recordOutput(record), record: recordOutput(record) }, 201);
    }
    if (model === 'a') match = pathname.match(/^\/api\/profile-library\/items\/([^/]+)$/);
    else if (model === 'b') match = pathname.match(/^\/api\/profile\/items\/(education|body|medical|vehicle|other)\/([^/]+)$/);
    else if (model === 'c' || model === 'd') match = pathname.match(/^\/api\/library\/records\/([^/]+)$/);
    else match = pathname.match(/^\/api\/personal-library\/records\/([^/]+)$/);
    if (match && (method === 'PATCH' || method === 'PUT')) {
      id = decodeURIComponent(match[model === 'b' ? 2 : 1]);
      record = saveNativeRecord(state, body, model === 'b' ? match[1] : '', id);
      return json({ item: recordOutput(record), record: recordOutput(record) });
    }
    if (match && method === 'DELETE') {
      id = decodeURIComponent(match[model === 'b' ? 2 : 1]);
      state.records = state.records.filter(function (item) { return item.id !== id; });
      writeProfile(state);
      return json({ ok: true });
    }
    var uploadMatch;
    if (model === 'a') uploadMatch = pathname.match(/^\/api\/profile-library\/items\/([^/]+)\/attachments$/);
    else if (model === 'b') uploadMatch = pathname.match(/^\/api\/profile\/items\/(?:education|body|medical|vehicle|other)\/([^/]+)\/attachments$/);
    else uploadMatch = pathname === (model === 'e' ? '/api/personal-library/attachments' : '/api/library/attachments') ? [null, String(body.recordId || '')] : null;
    if (uploadMatch && method === 'POST') {
      record = state.records.find(function (item) { return item.id === decodeURIComponent(uploadMatch[1]); });
      if (!record) return json({ error: '资料记录不存在' }, 404);
      var attachment = addAttachment(record, body.file);
      writeProfile(state);
      return json({ attachment: attachmentOutput(attachment, record), ok: true }, 201);
    }
    var attachmentMatch = pathname.match(/^\/api\/(?:profile-library|profile|library|personal-library)\/attachments\/([^/]+)(\/url|\/download)?$/);
    if (attachmentMatch) {
      var located = findAttachment(state, decodeURIComponent(attachmentMatch[1]));
      if (!located) return json({ error: '附件不存在' }, 404);
      if (attachmentMatch[2] === '/url') return json({ url: signedAttachmentUrl(located.attachment), expiresAt: Date.now() + 300000 });
      if (attachmentMatch[2] === '/download') return attachmentDownload(located.attachment);
      if (model === 'b' && method === 'DELETE') {
        located.record.attachments = located.record.attachments.filter(function (item) { return item.id !== located.attachment.id; });
        writeProfile(state);
        return json({ ok: true });
      }
    }
    var aiPath = model === 'a' ? '/api/profile-library/ai/advice' : model === 'b' ? '/api/profile/ai/advice' :
      model === 'c' ? '/api/library/ai/suggest' : model === 'd' ? '/api/library/ai-advice' : '/api/personal-library/ai-suggest';
    if (pathname === aiPath && method === 'POST') return json(aiOutput());
    return json({ error: '该资料库接口不在静态预览范围内：' + pathname, code: 'NOT_IN_STATIC_PREVIEW' }, 503);
  }
  function modelStaticUrl(relative) {
    var rootIndex = window.location.pathname.indexOf('/' + model + '/');
    var base = rootIndex >= 0 ? window.location.pathname.slice(0, rootIndex + 1) + model + '/' : './';
    return new URL(relative, new URL(base, window.location.origin)).href;
  }
  function readResumes() {
    try { return JSON.parse(window.localStorage.getItem(RESUME_KEY) || '[]'); } catch (_) { return []; }
  }
  async function mockResumeApi(pathname, method, body) {
    if (pathname === '/api/resumes/files' && method === 'GET') return json({ files: readResumes() });
    if (pathname === '/api/resumes/upload' && method === 'POST') {
      var file = body.file;
      if (!file) return json({ error: '未读取到文件' }, 400);
      var id = 'resume-upload-' + Date.now().toString(36);
      var metadata = { id: id, name: file.name, path: '', year: String(new Date().getFullYear()),
        kind: file.name.split('.').pop().toLowerCase(), size: file.size, sha256: '', key: '',
        contentType: file.type || 'application/octet-stream', uploadedAt: new Date().toISOString(), source: 'upload' };
      var uploads = readResumes().filter(function (item) { return item.id !== id; });
      uploads.unshift(metadata);
      fileCache[id] = file;
      try { window.localStorage.setItem(RESUME_KEY, JSON.stringify(uploads)); } catch (_) {}
      return json({ file: metadata }, 201);
    }
    var match = pathname.match(/^\/api\/resumes\/([^/]+)\/(url|download)$/);
    if (!match) return null;
    var resumeId = decodeURIComponent(match[1]);
    var uploaded = readResumes().find(function (item) { return item.id === resumeId; });
    var staticName = resumeNames[resumeId];
    if (!uploaded && !staticName) return json({ error: '简历文件不存在' }, 404);
    if (match[2] === 'url') return json({ url: uploaded ? signedAttachmentUrl({ id: resumeId }) : modelStaticUrl('resumes/' + staticName) });
    if (uploaded) return attachmentDownload({ id: resumeId, name: uploaded.name, mimeType: uploaded.contentType });
    return nativeFetch(modelStaticUrl('resumes/' + staticName));
  }

  async function mockApi(pathname, method, init, input, searchParams) {
    var server = readServer();
    var body = await parseBody(init, input);
    var profileResponse = await mockProfileApi(pathname, method, body, searchParams || new URLSearchParams());
    if (profileResponse) return profileResponse;
    var resumeResponse = await mockResumeApi(pathname, method, body);
    if (resumeResponse) return resumeResponse;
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
      return mockApi(url.pathname, method, init || {}, input, url.searchParams).catch(function (error) {
        return json({ error: '静态预览接口异常：' + String(error && error.message || error) }, 500);
      });
    }
    return nativeFetch(input, init);
  };

  window.__CAREER_EVAL_PREVIEW__ = { model: model, storagePrefix: prefix, mockedApi: true };

  // C/D/E 使用原生附件链接；在 Pages 上转为模拟 Blob 下载，避免请求真实 /api。
  document.addEventListener('click', function (event) {
    var link = event.target && event.target.closest ? event.target.closest('a[href*="/api/"]') : null;
    if (!link || !/\/attachments\/[^/]+\/download/.test(link.getAttribute('href') || '')) return;
    var id = decodeURIComponent(link.getAttribute('href').match(/\/attachments\/([^/]+)\/download/)[1]);
    var located = findAttachment(readProfile(), id);
    if (!located) return;
    event.preventDefault();
    attachmentDownload(located.attachment).blob().then(function (blob) {
      var url = URL.createObjectURL(blob);
      var download = document.createElement('a');
      download.href = url;
      download.download = located.attachment.name;
      document.body.appendChild(download);
      download.click();
      download.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });
  }, true);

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
    text.textContent = modelNames[model] + ' · 静态预览 · 资料库／AI／STT 为统一模拟';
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
