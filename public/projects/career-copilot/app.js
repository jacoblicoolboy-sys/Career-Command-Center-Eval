(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const AUTH_KEY = "career-copilot-auth";
  const CHECKLIST_KEY = "career-copilot-checklist";
  const MAX_FILE_SIZE = 10 * 1024 * 1024;

  const PAGE_TITLES = {
    dashboard: "仪表盘",
    resume: "简历定制",
    interview: "面试策略",
    pitch: "开场白"
  };

  const profile = {
    name: "陈明远",
    title: "AI 产品经理 · 游戏内容方向",
    phone: "手机号待补充",
    email: "邮箱待补充",
    location: "江州 / 云城",
    school: "示例大学",
    major: "高分子材料与工程",
    educationRange: "本科"
  };

  const DEFAULT_JD = `岗位：AI 产品经理（游戏方向）
公司：云帆科技
地点：北京
薪资：25–40K · 15薪

岗位职责：
1. 负责 AI Agent 在游戏 / 内容场景的产品规划与落地，设计对话、问答、攻略等核心能力；
2. 搭建 LLM 效果评估体系，通过 Badcase 分析、Prompt 调优、RAG 知识库建设持续提升回答质量；
3. 与算法、研发、设计跨团队协作，推动 MVP 快速上线并通过 A/B 实验迭代；
4. 深入玩家场景，结合数据洞察发现增长机会，制定产品路线图。

任职要求：
1. 5 年以上互联网产品经验，2 年以上 AI 产品经验；
2. 熟悉大模型、Prompt Engineering、RAG、Agent 编排及主流评估方法；
3. 有较强的数据分析能力，能独立完成 SQL 取数与实验分析；
4. 有游戏、内容社区或 C 端产品经验优先；
5. 目标感强，能在不确定环境中推进复杂项目。`;

  function buildInitialResumeText() {
    return [
      `姓名：${profile.name}`,
      `求职方向：${profile.title}`,
      `所在地：${profile.location}`,
      `教育背景：${profile.school} · ${profile.major} · ${profile.educationRange}`,
      "",
      "工作经历：",
      "星河互娱 · AI 游戏助手中台 · AI 产品经理 · 2025.07 至今",
      "- 负责星河互娱内部 AI 助手中台，以 SDK / 小程序形态为 8+ 款头部游戏（FPS、沙盒生存、MMORPG 等）提供问答、攻略与百科能力。",
      "- 搭建“评测集标注 → Badcase 归因 → 知识库修正 → Prompt / Agent 编排调优”闭环，推动多款游戏大模型版本上线。",
      "- 负责 5+ 款游戏的 Agent 常规优化，沉淀敏感 Query、MQA 有效性判断、模型提速等可复用能力模块。",
      "",
      "瀚海智能 广东移动通信有限公司 · 商业化能力中心 · 产品经理 · 2023.02 — 2025.03",
      "- 负责国内广告 SDK 产品，完成媒体场景价值评估与需求优先级管理，推动能力按时上线并持续迭代。",
      "- 搭建 A/B 实验 + SQL 数据分析框架验证策略效果，推动全量上线，ARPU 提升 7%，获优秀团队奖。",
      "- 建立体验治理闭环，通过巡检与 Case 归因定位根因，客诉率下降 18%+；对接海外 7 国广告客户。",
      "",
      "云帆科技有限公司 · 内容与搜索 · 产品经理 · 2020.07 — 2022.08",
      "- 负责 UGC 视频合集产品与搜索质量策略，独立输出 PRD，推动投稿审核系统 MVP 上线并完成 3 轮迭代。",
      "- 设计分品类搜索质量评估指标，建立“评测 → 归因 → 策略提案 → 实验验证”方法，实现千万级搜索 PV 覆盖。",
      "",
      "启明内容 · 灵感创作者平台 · 产品运营 · 2018.07 — 2020.09",
      "- 建立内容质量评估与创作者分层体系，从 0 到 1 推动创作者管理后台、数据看板与审核工具建设。",
      "",
      "代表项目：",
      "- 多游戏 AI 助手中台：抽象可复用的问答、攻略、百科与 Agent 能力，覆盖多品类，支撑多款头部游戏快速接入。",
      "- AI 助手效果评测体系：设计“评测集标注 → Case 归因 → 知识库修正”的优化流程，以 Wiki 事实库与实体词构建提升知识召回与回答质量。"
    ].join("\n");
  }

  const DIMENSIONS = [
    {
      key: "ai",
      label: "AI 与大模型",
      terms: ["ai", "人工智能", "大模型", "llm", "生成式", "aigc"],
      points: 5,
      score: 96,
      candidate: true,
      icon: "i-sparkles",
      strengthTitle: "AI 产品化闭环",
      strengthBody: "操盘 8+ 款头部游戏 AI 助手，覆盖问答、知识库与 Agent 全链路。",
      gapTitle: "AI 产品深度待补充",
      gapBody: "建议补充大模型效果评估与成本控制的完整案例。"
    },
    {
      key: "agent",
      label: "Agent / Prompt",
      terms: ["agent", "prompt", "智能体", "编排"],
      points: 5,
      score: 93,
      candidate: true,
      icon: "i-message",
      strengthTitle: "Agent 编排实战",
      strengthBody: "负责 5+ 款游戏 Agent 优化，沉淀敏感 Query、MQA 等复用能力。",
      gapTitle: "Agent 编排经验待补充",
      gapBody: "建议准备一个从工具调用到效果回收的完整案例。"
    },
    {
      key: "rag",
      label: "知识库 / RAG",
      terms: ["rag", "知识库", "检索增强", "知识图谱"],
      points: 3,
      score: 88,
      candidate: true,
      icon: "i-file",
      strengthTitle: "知识库治理经验",
      strengthBody: "搭建 Wiki 事实库与实体词流程，从知识增强层提升回答质量。",
      gapTitle: "RAG 技术细节待补充",
      gapBody: "建议准备召回率、引用准确率等知识库质量指标。"
    },
    {
      key: "game",
      label: "游戏 / 内容场景",
      terms: ["游戏", "玩家", "内容社区", "内容平台", "内容场景", "内容"],
      points: 4,
      score: 91,
      candidate: true,
      icon: "i-play",
      strengthTitle: "游戏场景深度匹配",
      strengthBody: "覆盖 FPS、沙盒生存、MMORPG 等多品类，理解玩家真实使用场景。",
      gapTitle: "目标行业理解待补充",
      gapBody: "建议补充对目标公司产品与用户场景的具体观察。"
    },
    {
      key: "data",
      label: "数据与实验",
      terms: ["数据分析", "sql", "a/b", "ab实验", "实验", "数据", "指标"],
      points: 4,
      score: 86,
      candidate: true,
      icon: "i-trend",
      strengthTitle: "数据驱动迭代",
      strengthBody: "熟练使用 A/B 实验与 SQL 分析，曾推动策略全量并使 ARPU 提升 7%。",
      gapTitle: "结果指标可再具体",
      gapBody: "将首答解决率、追问率、负反馈率等结果补充到项目描述中。"
    },
    {
      key: "collab",
      label: "跨团队协作",
      terms: ["跨团队", "协作", "算法", "研发", "项目管理"],
      points: 3,
      score: 90,
      candidate: true,
      icon: "i-user",
      strengthTitle: "复杂项目推进",
      strengthBody: "并行推进多项目交付，能在算法、研发、业务之间建立清晰机制。",
      gapTitle: "协作影响力待证明",
      gapBody: "建议用项目中的冲突处理与决策记录证明推动力。"
    },
    {
      key: "commerce",
      label: "商业化",
      terms: ["商业化", "广告", "变现", "营收", "gmv"],
      points: 2,
      score: 78,
      candidate: true,
      icon: "i-trend",
      strengthTitle: "商业化产品经验",
      strengthBody: "负责广告 SDK 与多场景变现，具备收入盘点和策略验证经验。",
      gapTitle: "商业化深度待补充",
      gapBody: "建议补充完整的收入模型与增长策略案例。"
    },
    {
      key: "overseas",
      label: "海外业务",
      terms: ["海外", "国际化", "跨区域"],
      points: 2,
      score: 74,
      candidate: true,
      icon: "i-location",
      strengthTitle: "海外客户协作",
      strengthBody: "曾对接海外 7 国广告客户，具备跨区域沟通和运营分析经验。",
      gapTitle: "海外市场经验待补充",
      gapBody: "建议补充跨区域产品本地化的具体案例。"
    },
    {
      key: "management",
      label: "团队管理",
      terms: ["团队管理", "管理团队", "带团队", "管理经验"],
      points: 2,
      score: 56,
      candidate: false,
      icon: "i-user",
      strengthTitle: "团队管理经验",
      strengthBody: "具备跨团队项目推进经验。",
      gapTitle: "团队管理经验待确认",
      gapBody: "JD 提及管理能力，可准备跨团队带项目与人才培养的案例。"
    }
  ];

  const state = {
    job: {
      role: "AI 产品经理（游戏方向）",
      company: "云帆科技",
      text: DEFAULT_JD
    },
    resume: {
      ready: true,
      name: "张明_AI产品经理_简历.pdf",
      size: 286 * 1024,
      words: 1284,
      type: "PDF"
    },
    analysis: null,
    aiResult: null,
    aiModels: [{
      id: "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B",
      name: "DeepSeek R1 8B",
      provider: "SiliconFlow",
      cost: "free",
      costLabel: "免费",
      description: "当前默认模型，适合简历分析与改写。",
      configured: true
    }],
    selectedModel: "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B",
    resumeText: buildInitialResumeText(),
    version: 3.2,
    dirty: false,
    generatedAt: new Date(),
    currentPitch: "30",
    generating: false,
    parseTimer: null
  };

  let loginBusy = false;

  /* =========================================================
     Boot
     ========================================================= */
  function init() {
    state.analysis = analyzeJob(state.job.text, state.job.role, state.job.company);
    updateTodayLabel();
    bindLogin();
    bindNavigation();
    bindUpload();
    bindResumeStudio();
    bindInterviewTabs();
    bindChecklist();
    bindPitch();
    bindGlobalActions();
    applyJobToForm();
    renderResumeFile();
    renderAll();
    renderModelPicker();
    loadAiModels();
    if ("BroadcastChannel" in window) {
        const modelChannel = new BroadcastChannel("career-model-settings");
        modelChannel.addEventListener("message", (event) => {
          if (event.data?.target === "resume-tailor") loadAiModels();
        });
      }
    restoreChecklist();

    // 保留登录页作为产品入口，点击即可进入，无需账号密码。
    showLogin();
  }

  /* =========================================================
     Auth
     ========================================================= */
  function isAuthenticated() {
    return safeStorageGet("local", AUTH_KEY) === "1" || safeStorageGet("session", AUTH_KEY) === "1";
  }

  function safeStorageGet(type, key) {
    try {
      return (type === "local" ? window.localStorage : window.sessionStorage).getItem(key);
    } catch (error) {
      return null;
    }
  }

  function safeStorageSet(type, key, value) {
    try {
      (type === "local" ? window.localStorage : window.sessionStorage).setItem(key, value);
    } catch (error) {
      /* The prototype still works when storage is disabled. */
    }
  }

  function bindLogin() {
    $("#loginForm").addEventListener("submit", (event) => {
      event.preventDefault();
      if (loginBusy) return;

      loginBusy = true;
      const submit = $("#loginSubmit");
      const label = $(".button-label", submit);
      submit.classList.add("is-loading");
      submit.disabled = true;
      label.textContent = "正在进入工作台";

      window.setTimeout(() => {
        safeStorageSet("local", AUTH_KEY, "1");
        loginBusy = false;
        submit.classList.remove("is-loading");
        submit.disabled = false;
        label.textContent = "进入工作台";
        enterApp(true);
      }, 620);
    });
  }

  function showLogin() {
    $("#appShell").classList.add("is-hidden");
    $("#loginScreen").classList.remove("is-hidden");
    document.body.classList.remove("app-mode");
    document.title = "登录 · 求职助手 Career Copilot";
  }

  function enterApp(welcome = false) {
    $("#loginScreen").classList.add("is-hidden");
    $("#appShell").classList.remove("is-hidden");
    document.body.classList.add("app-mode");

    const initialPage = getPageFromHash();
    navigate(initialPage, false);
    renderAll();

    if (welcome) {
      window.setTimeout(() => showToast("欢迎回来，张明。你的面试作战包已准备好。"), 320);
    }
  }

  /* =========================================================
     Navigation
     ========================================================= */
  function bindNavigation() {
    $$("[data-route]").forEach((element) => {
      element.addEventListener("click", (event) => {
        event.preventDefault();
        navigate(element.dataset.route, true);
      });
    });

    window.addEventListener("popstate", () => {
      if (isAuthenticated()) navigate(getPageFromHash(), false);
    });

    window.addEventListener("hashchange", () => {
      if (isAuthenticated()) navigate(getPageFromHash(), false);
    });
  }

  function getPageFromHash() {
    const page = window.location.hash.replace(/^#/, "");
    return PAGE_TITLES[page] ? page : "dashboard";
  }

  function navigate(page, pushHistory = false) {
    const targetPage = PAGE_TITLES[page] ? page : "dashboard";

    $$(".page").forEach((section) => {
      section.classList.toggle("is-active", section.dataset.page === targetPage);
    });

    $$(".nav-item, .mobile-nav-item").forEach((item) => {
      const active = item.dataset.route === targetPage;
      item.classList.toggle("is-active", active);
      if (active) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    });

    $("#topbarTitle").textContent = PAGE_TITLES[targetPage];
    document.title = `${PAGE_TITLES[targetPage]} · 求职助手 Career Copilot`;

    if (pushHistory && window.location.hash !== `#${targetPage}`) {
      window.history.pushState({ page: targetPage }, "", `#${targetPage}`);
    }

    const scrollArea = $("#contentScroll");
    if (scrollArea) scrollArea.scrollTop = 0;
    if (window.innerWidth <= 920) window.scrollTo({ top: 0, behavior: "auto" });
  }

  function bindGlobalActions() {
    $("#notificationBtn").addEventListener("click", () => {
      showToast("暂无新通知，面试作战包已更新至最新版本", "info");
    });

    document.addEventListener("click", (event) => {
      const scrollButton = event.target.closest("[data-scroll-to]");
      if (!scrollButton) return;
      const target = document.getElementById(scrollButton.dataset.scrollTo);
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  /* =========================================================
     Job analysis
     ========================================================= */
  function analyzeJob(jdText, role, company) {
    const corpus = `${role}\n${jdText}`.toLowerCase();
    const active = DIMENSIONS.filter((dimension) => dimension.terms.some((term) => corpus.includes(term.toLowerCase())));
    const matched = active.filter((dimension) => dimension.candidate);
    const missing = active.filter((dimension) => !dimension.candidate);

    let score = 64 + matched.reduce((total, dimension) => total + dimension.points, 0) - missing.length * 3;
    if (active.length === 0) score = 60;
    score = Math.max(48, Math.min(96, Math.round(score)));

    const label = score >= 85 ? "高度匹配" : score >= 75 ? "较为匹配" : "建议校准";
    const rank = score >= 75
      ? `超过 ${Math.max(55, score - 1)}% 的竞争者`
      : `建议再补充 ${Math.max(2, Math.round((82 - score) / 5))} 项能力证据`;
    const headline = score >= 85 ? "建议优先投递" : score >= 75 ? "值得重点争取" : "建议调整匹配方式";
    const description = score >= 85
      ? "核心能力与岗位要求高度重合，重点补强到岗信息与量化案例。"
      : score >= 75
        ? "已具备多项可迁移能力，建议进一步强化岗位关键词与成果数据。"
        : "当前简历与 JD 的关键能力重合度有限，建议先重构摘要与项目重点。";

    const displayOrder = ["ai", "agent", "game", "data", "collab", "rag", "commerce", "overseas", "management"];
    const displayPool = active.filter((dimension) => dimension.candidate);
    const dimensions = displayOrder
      .filter((key) => displayPool.some((dimension) => dimension.key === key))
      .map((key) => displayPool.find((dimension) => dimension.key === key))
      .slice(0, 4);

    const fallbackDimensions = ["ai", "game", "data", "collab"]
      .map((key) => DIMENSIONS.find((dimension) => dimension.key === key))
      .filter((dimension) => !dimensions.some((item) => item.key === dimension.key));

    while (dimensions.length < 4 && fallbackDimensions.length) {
      dimensions.push(fallbackDimensions.shift());
    }

    const strengths = [...matched]
      .sort((a, b) => b.points - a.points)
      .slice(0, 3)
      .map((dimension) => ({
        title: dimension.strengthTitle,
        body: dimension.strengthBody,
        icon: dimension.icon
      }));

    const fallbackStrengths = DIMENSIONS.filter((dimension) => dimension.candidate && !matched.includes(dimension));
    while (strengths.length < 3 && fallbackStrengths.length) {
      const dimension = fallbackStrengths.shift();
      strengths.push({ title: dimension.strengthTitle, body: dimension.strengthBody, icon: dimension.icon });
    }

    const gaps = [];
    missing.forEach((dimension) => gaps.push({ title: dimension.gapTitle, body: dimension.gapBody }));

    const city = getJobCity(jdText);
    if (city.includes("北京")) {
      gaps.push({
        title: "北京到岗时间需说明",
        body: "当前履历常驻云城，建议首轮沟通主动给出到岗计划，降低招聘方顾虑。"
      });
    }

    const dataGap = DIMENSIONS.find((dimension) => dimension.key === "data");
    gaps.push({
      title: dataGap.gapTitle,
      body: dataGap.gapBody
    });

    if (gaps.length < 2) {
      gaps.push({
        title: "岗位关键词可再强化",
        body: "建议把 JD 中最核心的 3 个关键词前置到简历摘要与首段经历。"
      });
    }

    const advice = [];
    if (matched.some((dimension) => dimension.key === "ai") || matched.some((dimension) => dimension.key === "agent")) {
      advice.push({
        title: "把 Badcase 闭环讲成作品",
        body: "准备一个从问题发现、归因、Prompt / RAG 调优到指标改善的完整案例。",
        tag: "面试优先"
      });
    } else {
      advice.push({
        title: "重写最相关的核心案例",
        body: `围绕「${role}」岗位要求，选择一个最能证明迁移能力的项目放到简历首屏。`,
        tag: "简历优先"
      });
    }

    advice.push({
      title: "统一成果的数据口径",
      body: "将覆盖率、ARPU、客诉率等成果写成可复述的业务结果，避免只写动作不写结果。",
      tag: "简历优化"
    });

    advice.push(city.includes("北京")
      ? {
          title: "主动说明北京到岗计划",
          body: "在沟通首轮明确可到岗时间与稳定驻京安排，减少面试官的隐性顾虑。",
          tag: "沟通策略"
        }
      : {
          title: "准备 2 个高质量反问",
          body: "优先询问业务目标、成功标准与团队协作机制，展示你对岗位真实问题的判断。",
          tag: "面试策略"
        });

    return {
      score,
      label,
      rank,
      headline,
      description,
      dimensions,
      strengths: strengths.slice(0, 3),
      gaps: gaps.slice(0, 2),
      advice,
      city,
      company,
      activeKeys: active.map((dimension) => dimension.key),
      matchedKeywords: matched.map((dimension) => dimension.label)
    };
  }

  function getJobCity(text) {
    const cities = ["北京", "上海", "云城", "杭州", "广州", "成都", "武汉", "南京", "苏州", "远程"];
    return cities.find((city) => text.includes(city)) || "城市待确认";
  }

  /* =========================================================
     Rendering
     ========================================================= */
  function renderAll() {
    renderDashboard();
    renderResume();
    renderDiffs();
    renderPitch();
    renderVersion();
  }

  function renderDashboard() {
    const analysis = state.analysis;
    const job = state.job;
    const city = getJobCity(job.text);
    const companyInitial = Array.from(job.company.trim())[0] || "B";

    setText("heroRole", job.role);
    setText("heroCompany", job.company);
    setText("heroCompanyGlyph", companyInitial);
    setText("heroCompanyMeta", `${city} · 互联网`);
    setText("sideRole", job.role);
    setText("sideCompany", `${job.company} · ${city}`);
    setText("sideCompanyGlyph", companyInitial);
    setText("sideScore", String(analysis.score));
    setText("heroMiniScore", String(analysis.score));
    setText("previewRole", job.role);
    setText("interviewRole", job.role);

    $$("[data-score-value]").forEach((element) => {
      element.textContent = String(analysis.score);
    });
    $$("[data-score-ring]").forEach((element) => {
      element.style.setProperty("--value", String(analysis.score));
    });

    const status = $("#matchStatusPill");
    status.innerHTML = `<i></i> ${escapeHTML(analysis.label)}`;
    status.classList.toggle("status-pill--good", analysis.score >= 75);
    status.classList.toggle("status-pill--warn", analysis.score < 75);

    setText(".match-rank", analysis.rank);
    const headline = $(".match-copy h4");
    if (headline) headline.textContent = analysis.headline;
    const description = $(".match-copy p");
    if (description) description.textContent = analysis.description;

    renderDimensionBars(analysis.dimensions);
    renderInsights(analysis);
    renderAdvice(analysis.advice);
  }

  function setText(target, value) {
    const element = typeof target === "string" ? document.getElementById(target) || $(target) : target;
    if (element) element.textContent = value;
  }

  function renderDimensionBars(dimensions) {
    const container = $("#dimensionBars");
    container.innerHTML = dimensions.map((dimension) => `
      <div class="dimension-row">
        <span>${escapeHTML(dimension.label)}</span>
        <div class="dimension-track"><i data-width="${dimension.score}%"></i></div>
        <b>${dimension.score}</b>
      </div>
    `).join("");

    window.requestAnimationFrame(() => {
      $$("[data-width]", container).forEach((bar) => {
        bar.style.width = bar.dataset.width;
      });
    });
  }

  function renderInsights(analysis) {
    const strengths = $("#strengthList");
    const gaps = $("#gapList");

    strengths.innerHTML = analysis.strengths.map((item) => `
      <li class="insight-item insight-item--good">
        <span class="insight-item-icon"><svg class="icon"><use href="#${item.icon}"></use></svg></span>
        <div><strong>${escapeHTML(item.title)}</strong><p>${escapeHTML(item.body)}</p></div>
      </li>
    `).join("");

    gaps.innerHTML = analysis.gaps.map((item) => `
      <li class="insight-item insight-item--warn">
        <span class="insight-item-icon"><svg class="icon"><use href="#i-alert"></use></svg></span>
        <div><strong>${escapeHTML(item.title)}</strong><p>${escapeHTML(item.body)}</p></div>
      </li>
    `).join("");
  }

  function renderAdvice(advice) {
    $("#adviceGrid").innerHTML = advice.map((item, index) => `
      <article class="advice-card">
        <span class="advice-number">${String(index + 1).padStart(2, "0")}</span>
        <h4>${escapeHTML(item.title)}</h4>
        <p>${escapeHTML(item.body)}</p>
        <span class="advice-tag">${escapeHTML(item.tag)}</span>
      </article>
    `).join("");
  }

  function renderResume() {
    $("#resumePaper").innerHTML = buildResumeMarkup();
  }

  function buildResumeMarkup() {
    const job = state.job;
    const analysis = state.analysis;
    const rewrite = state.aiResult && state.aiResult.rewrite ? state.aiResult.rewrite : null;
    const summary = rewrite && rewrite.summary
      ? escapeHTML(rewrite.summary)
      : buildTailoredSummary(analysis, job);
    const skills = rewrite && Array.isArray(rewrite.skills) && rewrite.skills.length
      ? rewrite.skills
      : buildSkillList(analysis);
    const joinedSkills = skills.map((skill) => `<span>${escapeHTML(skill)}</span>`).join("");

    const jobs = getResumeJobs();
    if (rewrite && Array.isArray(rewrite.experienceBullets) && rewrite.experienceBullets.length) {
      const chunks = splitByWeights(rewrite.experienceBullets, [3, 3, 2, 1]);
      jobs.forEach((item, index) => { item.bullets = chunks[index]; });
    }
    const projects = getResumeProjects();
    if (rewrite && Array.isArray(rewrite.projectBullets) && rewrite.projectBullets.length) {
      const chunks = splitByWeights(rewrite.projectBullets, [1, 1]);
      projects.forEach((item, index) => { item.bullets = chunks[index]; });
    }

    const jobsMarkup = jobs.map((item) => `
      <div class="resume-job">
        <h4>${escapeHTML(item.company)}</h4>
        <span class="resume-date">${escapeHTML(item.date)}</span>
        <p class="resume-job-subtitle">${escapeHTML(item.subtitle)}</p>
        <ul class="resume-bullets">
          ${item.bullets.map((bullet) => `<li>${escapeHTML(bullet)}</li>`).join("")}
        </ul>
      </div>
    `).join("");

    const projectsMarkup = projects.map((item) => `
      <div class="resume-job resume-project">
        <h4>${escapeHTML(item.title)}</h4>
        <span class="resume-date">${escapeHTML(item.date)}</span>
        <p class="resume-job-subtitle">${escapeHTML(item.subtitle)}</p>
        <ul class="resume-bullets">
          ${item.bullets.map((bullet) => `<li>${escapeHTML(bullet)}</li>`).join("")}
        </ul>
      </div>
    `).join("");

    return `
      <header class="resume-header">
        <div>
          <h1 class="resume-name">${escapeHTML(profile.name)}</h1>
          <p class="resume-title">${escapeHTML(profile.title)}</p>
        </div>
        <div class="resume-contact">
          <span>${escapeHTML(profile.phone)}</span>
          <span>${escapeHTML(profile.email)}</span>
          <span>${escapeHTML(profile.location)}</span>
        </div>
      </header>

      <div class="resume-target">
        <strong>求职目标</strong>
        <span>${escapeHTML(job.company)} · ${escapeHTML(job.role)}</span>
      </div>

      <section class="resume-section">
        <h2 class="resume-section-title">个人简介</h2>
        <p class="resume-summary">${summary}</p>
      </section>

      <section class="resume-section">
        <h2 class="resume-section-title">核心能力</h2>
        <div class="resume-skills">${joinedSkills}</div>
      </section>

      <section class="resume-section">
        <h2 class="resume-section-title">工作经历</h2>
        ${jobsMarkup}
      </section>

      <section class="resume-section">
        <h2 class="resume-section-title">代表项目</h2>
        ${projectsMarkup}
      </section>

      <section class="resume-section">
        <h2 class="resume-section-title">教育背景</h2>
        <div class="resume-education">
          <span><strong>${escapeHTML(profile.school)}</strong> · ${escapeHTML(profile.major)} · 本科</span>
          <span>${escapeHTML(profile.educationRange)}</span>
        </div>
      </section>

      <footer class="resume-footer-note">
        <span>针对 ${escapeHTML(job.company)}「${escapeHTML(job.role)}」岗位定制</span>
        <span>${escapeHTML(profile.name)} · 求职简历</span>
      </footer>
    `;
  }

  function getResumeJobs() {
    return [
      {
        company: "星河互娱 · AI 游戏助手中台",
        date: "2025.07 — 至今",
        subtitle: "AI 产品经理",
        bullets: [
          "负责星河互娱内部 AI 助手中台，以 SDK / 小程序形态为 8+ 款头部游戏（FPS、沙盒生存、MMORPG 等）提供问答、攻略与百科能力。",
          "搭建“评测集标注 → Badcase 归因 → 知识库修正 → Prompt / Agent 编排调优”闭环，推动多款游戏大模型版本上线。",
          "负责 5+ 款游戏的 Agent 常规优化，沉淀敏感 Query、MQA 有效性判断、模型提速等可复用能力模块。",
        ],
      },
      {
        company: "瀚海智能 广东移动通信有限公司 · 商业化能力中心",
        date: "2023.02 — 2025.03",
        subtitle: "产品经理",
        bullets: [
          "负责国内广告 SDK 产品，完成媒体场景价值评估与需求优先级管理，推动能力按时上线并持续迭代。",
          "搭建 A/B 实验 + SQL 数据分析框架验证策略效果，推动全量上线，ARPU 提升 7%，获优秀团队奖。",
          "建立体验治理闭环，通过巡检与 Case 归因定位根因，客诉率下降 18%+；对接海外 7 国广告客户。",
        ],
      },
      {
        company: "云帆科技有限公司 · 内容与搜索",
        date: "2020.07 — 2022.08",
        subtitle: "产品经理",
        bullets: [
          "负责 UGC 视频合集产品与搜索质量策略，独立输出 PRD，推动投稿审核系统 MVP 上线并完成 3 轮迭代。",
          "设计分品类搜索质量评估指标，建立“评测 → 归因 → 策略提案 → 实验验证”方法，实现千万级搜索 PV 覆盖。",
        ],
      },
      {
        company: "启明内容 · 灵感创作者平台",
        date: "2018.07 — 2020.09",
        subtitle: "产品运营",
        bullets: [
          "建立内容质量评估与创作者分层体系，从 0 到 1 推动创作者管理后台、数据看板与审核工具建设。",
        ],
      },
    ];
  }

  function getResumeProjects() {
    return [
      {
        title: "多游戏 AI 助手中台 · 核心产品负责人",
        date: "2025.07 — 至今",
        subtitle: "面向多品类游戏的 AI 能力平台",
        bullets: [
          "抽象可复用的问答、攻略、百科与 Agent 能力，覆盖 FPS、沙盒生存、MMORPG 等品类，支撑多款头部游戏快速接入。",
          "建立需求评审、测试验收、设计走查与效果复盘机制，让多项目并行交付从“项目制救火”升级为标准化复用。",
        ],
      },
      {
        title: "AI 助手效果评测体系 · 产品负责人",
        date: "2025.07 — 至今",
        subtitle: "评测、知识治理与 Prompt / Agent 优化",
        bullets: [
          "设计“评测集标注 → Case 归因 → 知识库修正”的优化流程，以 Wiki 事实库与实体词构建提升知识召回与回答质量。",
          "基于线上 Badcase 持续调优 System Prompt 与 Agent 编排，形成可复用的效果优化 Playbook。",
        ],
      },
    ];
  }

  function splitByWeights(items, weights) {
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    const chunks = [];
    let index = 0;
    weights.forEach((weight, position) => {
      const remaining = items.length - index;
      const count = position === weights.length - 1
        ? remaining
        : Math.min(remaining, Math.round((items.length * weight) / total));
      chunks.push(items.slice(index, index + Math.max(0, count)));
      index += Math.max(0, count);
    });
    return chunks;
  }

  function buildTailoredSummary(analysis, job) {
    const labels = new Set(analysis.activeKeys);
    const parts = ["8 年互联网产品经验"];

    if (labels.has("ai")) {
      parts.push("深耕 AI 大模型与游戏内容场景");
    } else {
      parts.push("覆盖产品策略、内容平台与商业化场景");
    }

    if (labels.has("game") || labels.has("ai")) {
      parts.push("主导 8+ 款头部游戏 AI 助手从能力接入到正式上线");
    }

    if (labels.has("agent") || labels.has("rag")) {
      parts.push("构建 Badcase 归因、Prompt 调优与 RAG 知识库的完整优化闭环");
    }

    if (labels.has("data")) {
      parts.push("擅长以 A/B 实验和 SQL 分析验证产品价值");
    }

    parts.push(`目标岗位为 ${job.company}「${job.role}」，具备从需求定义到跨团队交付的完整能力`);
    return `<strong>${escapeHTML(parts[0])}</strong>，${escapeHTML(parts.slice(1).join("；"))}。`;
  }

  function buildSkillList(analysis) {
    const keys = new Set(analysis.activeKeys);
    const skills = [];
    if (keys.has("ai")) skills.push("LLM 产品化");
    if (keys.has("agent")) skills.push("Agent 编排 / Prompt Engineering");
    if (keys.has("rag")) skills.push("RAG / 知识库治理");
    if (keys.has("game")) skills.push("游戏 / 内容场景");
    if (keys.has("data")) skills.push("A/B 实验 / SQL");
    if (keys.has("collab")) skills.push("跨团队项目管理");
    if (skills.length < 5) skills.push("AI 产品规划", "用户研究", "数据分析");
    return [...new Set(skills)].slice(0, 6);
  }

  function renderDiffs() {
    const items = getDiffItems();
    $("#diffCount").textContent = String(items.length);
    $("#diffList").innerHTML = items.map((item, index) => `
      <article class="diff-card">
        <div class="diff-head">
          <span class="diff-index">${String(index + 1).padStart(2, "0")}</span>
          <span class="diff-label">${escapeHTML(item.category)}</span>
          <h4>${escapeHTML(item.title)}</h4>
          <span class="diff-priority">${escapeHTML(item.priority)}</span>
        </div>
        <div class="diff-compare">
          <div class="diff-cell diff-cell--before"><span class="diff-cell-label"><i></i>修改前</span><p>${escapeHTML(item.before)}</p></div>
          <div class="diff-cell diff-cell--after"><span class="diff-cell-label"><i></i>修改后</span><p>${escapeHTML(item.after)}</p></div>
        </div>
        <div class="diff-reason"><svg class="icon"><use href="#i-sparkles"></use></svg><p><strong>修改原因：</strong>${escapeHTML(item.reason)}</p></div>
      </article>
    `).join("");
  }

  function getDiffItems() {
    const job = state.job;
    const summaryText = buildTailoredSummary(state.analysis, job).replace(/<[^>]+>/g, "");
    return [
      {
        category: "岗位定位",
        title: "顶部求职目标",
        priority: "高优先级",
        before: "产品经理｜北京｜游戏｜15–25K",
        after: `${job.role}｜${job.company}｜${getJobCity(job.text)}`,
        reason: "让招聘方在第一屏就知道你在争取哪个岗位，减少意向判断成本。"
      },
      {
        category: "个人摘要",
        title: "个人简介前置 AI 与游戏成果",
        priority: "高优先级",
        before: "8 年互联网产品与策略运营相关经验，经历覆盖星河互娱、瀚海智能、云帆科技、启明内容，具备 AI、平台/中后台、SDK、搜索及商业化产品经验。",
        after: summaryText,
        reason: "用岗位最关心的 AI 落地、Agent 闭环与数据能力替代泛化罗列，快速建立匹配感。"
      },
      {
        category: "工作经历",
        title: "星河互娱｜大模型效果优化",
        priority: "高优先级",
        before: "建立“评测集标注→Case 归因→知识库修正→Prompt/编排调优”的效果提升闭环；基于线上 Badcase 持续优化 System Prompt 与 Agent 编排策略。",
        after: "搭建“评测集标注 → Badcase 归因 → 知识库修正 → Prompt / Agent 编排调优”闭环，推动多款游戏大模型版本上线。",
        reason: "保留方法链路，同时把“做过什么”收紧为可验证的交付结果，阅读成本更低。"
      },
      {
        category: "工作经历",
        title: "星河互娱｜Agent 能力模块化",
        priority: "建议",
        before: "负责 5+ 款游戏的 Agent 编排常规优化，迭代通用能力，包括敏感 Query 回复策略、MQA 有效性判断、模型提速等。",
        after: "负责 5+ 款游戏 Agent 优化，将敏感 Query、MQA 判断与模型提速沉淀为可复用模块，支撑后续多项目快速接入。",
        reason: "突出“能力沉淀”和规模化复用，这是 AI 产品经理岗位更稀缺的价值。"
      },
      {
        category: "工作经历",
        title: "瀚海智能｜弱化广告细节，保留方法论",
        priority: "建议",
        before: "负责国内广告 SDK 产品，评估负一屏、日历、语音助手、智能短信等媒体价值；搭建 AB 实验 + SQL 数据分析回收策略效果。",
        after: "负责广告 SDK 产品；搭建 A/B 实验 + SQL 分析框架验证策略，推动全量上线并使 ARPU 提升 7%；沉淀可迁移的数据驱动方法。",
        reason: "降低与目标岗位关联较弱的广告业务权重，把重点转向数据实验与跨团队推进能力。"
      },
      {
        category: "专业技能",
        title: "技能关键词与排序",
        priority: "ATS 优化",
        before: "广告产品 · 商业化 · 搜索产品 · 数据产品 · 策略产品",
        after: "LLM 产品化 · Agent 编排 / Prompt · RAG / 知识库 · 游戏 / 内容场景 · A/B 实验 / SQL",
        reason: "按 JD 关键词优先级重排，提升 ATS 命中率，也更符合面试官快速扫读习惯。"
      }
    ];
  }

  function renderVersion() {
    const versionPill = $("#versionPill");
    const staleBadge = $("#staleBadge");
    const versionText = `V${state.version.toFixed(1)}`;

    if (versionPill) {
      versionPill.classList.toggle("is-stale", state.dirty);
      versionPill.innerHTML = state.dirty
        ? '<i></i> JD 已更新 · 待生成'
        : `<i></i> 已生成 ${versionText}`;
    }

    if (staleBadge) staleBadge.classList.toggle("is-hidden", !state.dirty);
    setText("heroVersionText", versionText);
    setText("previewUpdatedAt", formatTime(state.generatedAt));
  }

  function markStale() {
    if (state.generating) return;
    state.dirty = true;
    renderVersion();
  }

  /* =========================================================
     Resume upload + generation
     ========================================================= */
  async function extractResumeText(file) {
    const extension = file.name.split(".").pop().toLowerCase();
    if (extension === "txt" || extension === "md") {
      return (await file.text()).trim();
    }

    if (extension !== "pdf") throw new Error("请上传 PDF、TXT 或 Markdown 格式的简历。");

    const pdfjs = await import("./vendor/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.min.mjs";
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data }).promise;
    const pageTexts = [];

    for (let pageNumber = 1; pageNumber <= Math.min(pdf.numPages, 24); pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items.map((item) => item.str || "").join(" ").replace(/\s+/g, " ").trim();
      if (text) pageTexts.push(text);
    }

    const text = pageTexts.join("\n").trim();
    if (text.replace(/\s+/g, "").length < 80) {
      throw new Error("没有从这个 PDF 中提取到足够文本，可能是扫描件或图片版简历。");
    }
    return text;
  }

  async function loadAiModels() {
    try {
      const response = await fetch("/api/ai/models", { credentials: "same-origin", headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("模型列表暂时不可用");
      const payload = await response.json();
      if (Array.isArray(payload.models) && payload.models.length) {
        state.aiModels = payload.models;
        const selectedExists = state.aiModels.some((item) => item.id === state.selectedModel && item.configured !== false);
        const serverDefault = state.aiModels.find((item) => item.id === payload.defaultModel && item.configured !== false);
        if (serverDefault) {
          // 「模型与 API」面板保存的是全局默认；页面内仍可在生成前临时切换。
          state.selectedModel = serverDefault.id;
        } else if (!selectedExists) {
          const preferred = state.aiModels.find((item) => item.configured !== false);
          state.selectedModel = preferred ? preferred.id : "";
        }
        renderModelPicker();
      }
    } catch (error) {
      console.warn("[career-copilot] Using fallback model list:", error);
      renderModelPicker();
    }
  }

  function getSelectedModelOption() {
    return state.aiModels.find((item) => item.id === state.selectedModel) || state.aiModels[0];
  }

  function renderModelPicker() {
    const select = $("#aiModelSelect");
    if (!select) return;
    select.innerHTML = state.aiModels.map((item) => `
      <option value="${escapeHTML(item.id)}" ${item.configured === false ? "disabled" : ""}>${escapeHTML(item.name)} · ${escapeHTML(item.costLabel)}${item.configured === false ? "（未配置）" : ""}</option>
    `).join("");
    select.value = state.selectedModel;
    select.disabled = state.generating || !state.selectedModel;
    renderSelectedModelMeta();
  }

  function renderSelectedModelMeta() {
    const option = getSelectedModelOption();
    if (!option) return;
    const cost = $("#aiModelCost");
    cost.textContent = option.costLabel;
    cost.classList.toggle("model-cost--free", option.cost === "free");
    cost.classList.toggle("model-cost--credits", option.cost === "credits");
    const costDetail = option.cost === "free" ? "免费使用，不消耗模型额度" : "按模型服务商规则消耗额度";
    $("#aiModelMeta").textContent = `${option.provider} · ${costDetail}${option.description ? ` · ${option.description}` : ""}`;
  }

  async function requestAiTailoring({ resumeText, jobText, role, company, onStatus }) {
    const response = await fetch("/api/ai/resume", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ resumeText, jobText, role, company, model: state.selectedModel || undefined }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "模型分析暂时失败，请稍后重试。");
    if (payload.analysis && payload.rewrite) return payload;
    if (!payload.jobId) throw new Error("服务端没有返回生成任务，请稍后重试。");

    const startedAt = Date.now();
    onStatus?.("生成任务已提交，正在等待模型返回完整结果");
    while (Date.now() - startedAt < 15 * 60 * 1000) {
      await wait(2000);
      const jobResponse = await fetch(`/api/ai/resume-jobs/${encodeURIComponent(payload.jobId)}`, {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      const job = await jobResponse.json().catch(() => ({}));
      if (!jobResponse.ok) throw new Error(job.error || "生成任务已失效，请重新生成。");
      if (job.status === "failed") throw new Error(job.error || "模型分析暂时失败，请稍后重试。");
      if (job.status === "succeeded" && job.result) return job.result;
      if (job.attempt >= 2) {
        onStatus?.("首次响应未通过校验，正在使用同一模型重试一次；可能产生额外模型费用");
      } else {
        onStatus?.("模型正在分析并生成完整 JSON，长任务不会被页面请求超时截断");
      }
    }
    throw new Error("等待已超过 15 分钟，请稍后使用相同内容重新生成以接回任务。");
  }

  function mapAiAnalysis(analysis) {
    const icons = ["i-sparkles", "i-message", "i-file", "i-play", "i-trend", "i-user"];
    return {
      score: Number(analysis?.score) || 0,
      label: analysis?.label || "待评估",
      rank: analysis?.rank || "建议结合岗位反馈持续校准",
      headline: analysis?.headline || "已完成模型分析",
      description: analysis?.description || "模型已根据简历与 JD 生成岗位匹配判断。",
      dimensions: (Array.isArray(analysis?.dimensions) ? analysis.dimensions : []).map((item, index) => ({
        key: `ai-${index}`,
        label: item.label || `维度 ${index + 1}`,
        score: Math.max(0, Math.min(100, Number(item.score) || 0)),
        icon: icons[index % icons.length],
      })),
      strengths: (Array.isArray(analysis?.strengths) ? analysis.strengths : []).map((item) => ({
        title: item.title || "匹配优势",
        body: item.body || "",
        icon: "i-sparkles",
      })),
      gaps: (Array.isArray(analysis?.gaps) ? analysis.gaps : []).map((item) => ({
        title: item.title || "待补强",
        body: item.body || "",
      })),
      advice: (Array.isArray(analysis?.advice) ? analysis.advice : []).map((item) => ({
        title: item.title || "下一步行动",
        body: item.body || "",
        tag: item.tag || "行动建议",
      })),
      activeKeys: (Array.isArray(analysis?.dimensions) ? analysis.dimensions : []).map((item) => item.label),
      matchedKeywords: [],
    };
  }

  function bindUpload() {
    const zone = $("#uploadZone");
    const input = $("#resumeInput");
    const removeButton = $("#removeResumeBtn");

    zone.addEventListener("click", () => input.click());
    zone.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        input.click();
      }
    });

    input.addEventListener("change", () => {
      if (input.files && input.files[0]) handleResumeFile(input.files[0]);
    });

    ["dragenter", "dragover"].forEach((eventName) => {
      zone.addEventListener(eventName, (event) => {
        event.preventDefault();
        zone.classList.add("is-dragging");
      });
    });

    ["dragleave", "drop"].forEach((eventName) => {
      zone.addEventListener(eventName, (event) => {
        event.preventDefault();
        zone.classList.remove("is-dragging");
      });
    });

    zone.addEventListener("drop", (event) => {
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) handleResumeFile(file);
    });

    removeButton.addEventListener("click", () => {
      window.clearTimeout(state.parseTimer);
      state.resume.ready = false;
      state.resume.name = "";
      state.resume.words = 0;
      input.value = "";
      $("#fileChip").classList.add("is-hidden");
      setGenerateAvailability();
      markStale();
      showToast("已移除简历，请重新上传后再生成", "info");
    });
  }

  async function handleResumeFile(file) {
    const extension = file.name.split(".").pop().toLowerCase();
    if (!["pdf", "txt", "md"].includes(extension)) {
      showToast("请上传 PDF、TXT 或 Markdown 格式的简历", "error");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      showToast("文件超过 10MB，请压缩后重新上传", "error");
      return;
    }

    window.clearTimeout(state.parseTimer);
    const fileChip = $("#fileChip");
    const fileType = $(".file-type", fileChip);
    fileChip.classList.remove("is-hidden", "is-processing");
    fileChip.classList.add("is-processing");
    fileType.textContent = extension.toUpperCase().slice(0, 4);
    $("#fileName").textContent = file.name;
    $("#fileMeta").textContent = `${formatBytes(file.size)} · 正在提取文本…`;
    $("#fileStatus").innerHTML = "<i></i> 解析中";
    setGenerateAvailability(false);

    try {
      const content = await extractResumeText(file);
      if (content.replace(/\s+/g, "").length < 80) {
        throw new Error("没有提取到足够的简历文本，请换一个可复制文字的版本。");
      }

      state.resumeText = content;
      state.resume = {
        ready: true,
        name: file.name,
        size: file.size,
        words: content.replace(/\s+/g, "").length,
        type: extension.toUpperCase().slice(0, 4)
      };
      fileChip.classList.remove("is-processing");
      renderResumeFile();
      setGenerateAvailability();
      markStale();
      showToast("简历文本提取完成，可以开始模型定制");
    } catch (error) {
      state.resume.ready = false;
      state.resumeText = buildInitialResumeText();
      fileChip.classList.add("is-hidden");
      fileChip.classList.remove("is-processing");
      setGenerateAvailability();
      showToast(error instanceof Error ? error.message : "简历解析失败，请稍后重试", "error");
    }
  }

  function renderResumeFile() {
    const fileChip = $("#fileChip");
    if (!state.resume.ready) {
      fileChip.classList.add("is-hidden");
      return;
    }
    fileChip.classList.remove("is-hidden", "is-processing");
    $(".file-type", fileChip).textContent = state.resume.type || "PDF";
    $("#fileName").textContent = state.resume.name;
    $("#fileMeta").textContent = `${formatBytes(state.resume.size)} · 已解析 ${state.resume.words.toLocaleString("zh-CN")} 字`;
    $("#fileStatus").innerHTML = "<i></i> 已读取";
  }

  function setGenerateAvailability(isAvailable = state.resume.ready) {
    const button = $("#generateBtn");
    if (!state.generating) button.disabled = !isAvailable;
  }

  function bindResumeStudio() {
    const roleInput = $("#targetRole");
    const companyInput = $("#targetCompany");
    const jdInput = $("#jdInput");

    [roleInput, companyInput, jdInput].forEach((input) => {
      input.addEventListener("input", () => {
        updateJdCounter();
        markStale();
      });
    });

    $("#restoreJdBtn").addEventListener("click", () => {
      $("#targetRole").value = "AI 产品经理（游戏方向）";
      $("#targetCompany").value = "云帆科技";
      $("#jdInput").value = DEFAULT_JD;
      updateJdCounter();
      markStale();
      showToast("已恢复示例岗位，可点击生成重新定制", "info");
    });

    $("#aiModelSelect").addEventListener("change", (event) => {
      state.selectedModel = event.target.value;
      renderSelectedModelMeta();
      const option = getSelectedModelOption();
      showToast(`已切换为 ${option.name}（${option.costLabel}）`, "info");
    });

    $("#generateBtn").addEventListener("click", handleGenerate);

    $("#refreshPreviewBtn").addEventListener("click", () => {
      if (state.dirty) {
        handleGenerate();
      } else {
        renderResume();
        showToast("当前预览已是最新版本", "info");
      }
    });

    $("#exportPdfBtn").addEventListener("click", exportResumePdf);

    $("#printInterviewBtn").addEventListener("click", printInterviewStrategy);
  }

  function applyJobToForm() {
    $("#targetRole").value = state.job.role;
    $("#targetCompany").value = state.job.company;
    $("#jdInput").value = state.job.text;
    updateJdCounter();
  }

  function updateJdCounter() {
    const length = $("#jdInput").value.trim().length;
    $("#jdCounter").textContent = `${length.toLocaleString("zh-CN")} 字`;
  }

  async function handleGenerate() {
    if (state.generating) return;

    if (!state.resume.ready) {
      showToast("请先上传一份简历", "error");
      $("#uploadZone").focus();
      return;
    }

    const role = $("#targetRole").value.trim() || "目标岗位";
    const company = $("#targetCompany").value.trim() || "目标公司";
    const jdText = $("#jdInput").value.trim();

    if (jdText.length < 40) {
      showToast("JD 内容太短，请至少粘贴 40 个字", "error");
      $("#jdInput").focus();
      return;
    }

    const previousScore = state.analysis.score;
    state.generating = true;
    setGenerateAvailability(false);
    $("#aiModelSelect").disabled = true;
    const generateButton = $("#generateBtn");
    generateButton.classList.add("is-loading");
    generateButton.innerHTML = '<span>模型分析中，请稍候…</span><svg class="icon"><use href="#i-refresh"></use></svg>';

    const overlay = openGenerationOverlay();
    const selectedModel = getSelectedModelOption();
    const startedAt = Date.now();
    let phaseMessage = `使用 ${selectedModel.name}（${selectedModel.costLabel}），正在提交生成任务`;
    const renderGenerationStatus = () => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      updateGenerationStatus(`${phaseMessage}（已等待 ${seconds} 秒；旗舰模型可能需要数分钟）…`);
    };
    renderGenerationStatus();
    const timer = window.setInterval(renderGenerationStatus, 1000);

    try {
      const result = await requestAiTailoring({
        resumeText: state.resumeText,
        jobText: jdText,
        role,
        company,
        onStatus: (message) => {
          phaseMessage = message;
          renderGenerationStatus();
        },
      });
      state.aiResult = result;
      state.job = { role, company, text: jdText };
      state.analysis = mapAiAnalysis(result.analysis);
      state.version = Number((state.version + 0.1).toFixed(1));
      state.dirty = false;
      state.generatedAt = new Date();

      finishGenerationSteps(overlay);
      const delta = state.analysis.score - previousScore;
      const retryNote = result.attempts > 1 ? "，含同一模型重试" : "";
      const tokenNote = result.usage && result.usage.totalTokens ? `，本次消耗 ${result.usage.totalTokens} tokens${retryNote}` : "";
      const cacheNote = result.fromCache ? "（命中缓存，未重复计费）" : "";
      const message = delta > 0
        ? `定制完成，匹配度提升至 ${state.analysis.score} 分${tokenNote}${cacheNote}`
        : `定制完成，当前岗位匹配度为 ${state.analysis.score} 分${tokenNote}${cacheNote}`;
      showToast(message);
    } catch (error) {
      console.error("[career-copilot] AI tailoring failed:", error);
      const message = (error && error.message) || "模型分析失败，请稍后重试";
      showToast(`${message}；未使用其他模型或本地规则兜底`, "error");
    } finally {
      window.clearInterval(timer);
      state.generating = false;
      generateButton.classList.remove("is-loading");
      generateButton.innerHTML = '<span>开始 AI 定制</span><svg class="icon"><use href="#i-arrow-right"></use></svg>';
      setGenerateAvailability();
      renderModelPicker();
      renderAll();
      closeGenerationOverlay();
    }
  }

  function openGenerationOverlay() {
    const overlay = $("#generationOverlay");
    const steps = $$(".generation-step");
    const progress = $("#generationProgressBar");
    steps.forEach((step) => step.classList.remove("is-active", "is-done"));
    progress.style.width = "8%";
    overlay.classList.remove("is-hidden");
    overlay.setAttribute("aria-hidden", "false");
    if (steps[0]) steps[0].classList.add("is-active");
    return { overlay, steps, progress };
  }

  function updateGenerationStatus(text) {
    const status = $("#generationStatus");
    if (status) status.textContent = text;
  }

  function finishGenerationSteps({ steps, progress }) {
    steps.forEach((step) => {
      step.classList.remove("is-active");
      step.classList.add("is-done");
    });
    progress.style.width = "100%";
  }

  function closeGenerationOverlay() {
    const overlay = $("#generationOverlay");
    if (!overlay) return;
    overlay.classList.add("is-hidden");
    overlay.setAttribute("aria-hidden", "true");
  }

  function wait(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  /* =========================================================
     PDF export
     ========================================================= */
  function exportResumePdf() {
    if (!state.resume.ready) {
      showToast("请先上传简历后再导出", "error");
      return;
    }
    if (state.dirty) {
      showToast("JD 有更新，请先生成最新版本再导出", "error");
      return;
    }

    const exportWindow = window.open("", "_blank");
    if (!exportWindow) {
      showToast("浏览器拦截了导出窗口，请允许弹窗后重试", "error");
      return;
    }

    const resumeMarkup = buildResumeMarkup();
    const documentTitle = `${profile.name}_${state.job.role}_定制简历`;
    exportWindow.document.open();
    exportWindow.document.write(`<!doctype html>
      <html lang="zh-CN">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${escapeHTML(documentTitle)}</title>
        <style>${getPrintResumeStyles()}</style>
      </head>
      <body>
        <div class="export-toolbar">
          <div><strong>${escapeHTML(documentTitle)}</strong><span>在打印窗口中选择“另存为 PDF”即可导出</span></div>
          <button type="button" onclick="window.print()">打印 / 保存为 PDF</button>
        </div>
        <main class="print-page">${resumeMarkup}</main>
        <script>
          window.addEventListener('load', function () {
            window.setTimeout(function () { window.print(); }, 350);
          });
        <\/script>
      </body>
      </html>`);
    exportWindow.document.close();
    showToast("已打开打印窗口，请选择“另存为 PDF”");
  }

  function getPrintResumeStyles() {
    return `
      @page { size: A4; margin: 12mm 14mm; }
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; color: #23322b; background: #e9e7df; }
      body { font-family: "Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .export-toolbar { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 14px 24px; color: #fff; background: #0e2c24; }
      .export-toolbar div { display: grid; gap: 2px; }
      .export-toolbar strong { font-size: 13px; }
      .export-toolbar span { color: rgba(255,255,255,.55); font-size: 10px; }
      .export-toolbar button { padding: 9px 16px; border: 0; border-radius: 99px; color: #0e2c24; font-family: inherit; font-size: 11px; font-weight: 600; background: #dcff70; cursor: pointer; }
      .print-page { width: 210mm; min-height: 297mm; margin: 24px auto; padding: 15mm 17mm; background: #fff; box-shadow: 0 20px 60px rgba(0,0,0,.12); }
      .resume-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 25px; padding-bottom: 16px; border-bottom: 2px solid #1d382d; }
      .resume-name { margin: 0; font-family: "Noto Serif CJK SC", "Songti SC", Georgia, serif; font-size: 32px; line-height: 1; letter-spacing: 1px; }
      .resume-title { margin: 9px 0 0; color: #3f554b; font-size: 11.5px; font-weight: 650; }
      .resume-contact { display: grid; gap: 5px; color: #6e7c75; font-size: 9px; text-align: right; }
      .resume-target { display: flex; align-items: center; gap: 9px; margin-top: 13px; padding: 9px 10px; color: #294536; font-size: 9px; background: #f2f6e9; }
      .resume-target strong { font-size: 9px; }
      .resume-section { margin-top: 19px; }
      .resume-section-title { display: flex; align-items: center; gap: 9px; margin: 0 0 10px; color: #1d382d; font-size: 10px; font-weight: 750; letter-spacing: 1.7px; }
      .resume-section-title::after { height: 1px; flex: 1; background: #e4e9e3; content: ""; }
      .resume-summary { margin: 0; color: #4e5e56; font-size: 10px; line-height: 1.85; }
      .resume-summary strong { color: #233c30; }
      .resume-skills { display: flex; flex-wrap: wrap; gap: 5px; }
      .resume-skills span { padding: 3px 7px; border: 1px solid #e2e8df; color: #4c6256; font-size: 8.2px; background: #f9fbf7; }
      .resume-job { display: grid; grid-template-columns: 1fr auto; gap: 3px 15px; margin-top: 14px; break-inside: avoid; }
      .resume-job:first-of-type { margin-top: 0; }
      .resume-job h4 { margin: 0; color: #21352b; font-size: 10.4px; }
      .resume-date { color: #8b9690; font-size: 8px; text-align: right; }
      .resume-job-subtitle { margin: 0; color: #5d6b64; font-size: 8.7px; }
      .resume-bullets { grid-column: 1 / -1; margin: 6px 0 0; padding-left: 12px; color: #4d5d55; font-size: 9px; line-height: 1.76; }
      .resume-bullets li { margin-top: 2px; }
      .resume-bullets li::marker { color: #8db34d; }
      .resume-education { display: flex; justify-content: space-between; gap: 15px; color: #4d5d55; font-size: 9px; }
      .resume-education strong { color: #21352b; font-size: 10px; }
      .resume-footer-note { display: flex; justify-content: space-between; margin-top: 18px; padding-top: 9px; border-top: 1px solid #edf0eb; color: #a1aba5; font-size: 7.2px; }
      @media print {
        html, body { background: #fff; }
        .export-toolbar { display: none !important; }
        .print-page { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none; }
      }
    `;
  }

  /* =========================================================
     Interview
     ========================================================= */
  function bindInterviewTabs() {
    $$(".interview-tab").forEach((button) => {
      button.addEventListener("click", () => activateInterviewTab(button.dataset.interviewTab));
    });
  }

  function activateInterviewTab(name) {
    $$(".interview-tab").forEach((button) => {
      const active = button.dataset.interviewTab === name;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
    });

    $$(".interview-panel").forEach((panel) => {
      panel.classList.toggle("is-active", panel.dataset.interviewPanel === name);
    });
  }

  function printInterviewStrategy() {
    const details = $$("#interviewPage details");
    const openStates = details.map((detail) => detail.open);
    details.forEach((detail) => { detail.open = true; });
    showToast("已展开全部题目，请在打印窗口选择“另存为 PDF”", "info");
    window.setTimeout(() => window.print(), 320);
    window.addEventListener("afterprint", () => {
      details.forEach((detail, index) => { detail.open = openStates[index]; });
    }, { once: true });
  }

  /* =========================================================
     Checklist
     ========================================================= */
  function bindChecklist() {
    $$("[data-check]").forEach((input) => {
      input.addEventListener("change", () => {
        persistChecklist();
        updateChecklistProgress(true);
      });
    });
  }

  function restoreChecklist() {
    let saved = {};
    try {
      saved = JSON.parse(safeStorageGet("local", CHECKLIST_KEY) || "{}");
    } catch (error) {
      saved = {};
    }
    $$("[data-check]").forEach((input) => {
      input.checked = Boolean(saved[input.dataset.check]);
    });
    updateChecklistProgress(false);
  }

  function persistChecklist() {
    const values = {};
    $$("[data-check]").forEach((input) => { values[input.dataset.check] = input.checked; });
    safeStorageSet("local", CHECKLIST_KEY, JSON.stringify(values));
  }

  function updateChecklistProgress(announce = false) {
    const inputs = $$("[data-check]");
    const completed = inputs.filter((input) => input.checked).length;
    const percent = Math.round((completed / inputs.length) * 100);
    $("#checklistProgressText").textContent = `${completed} / ${inputs.length}`;
    $("#checklistProgressBar").style.width = `${percent}%`;
    $("#checklistRingValue").textContent = `${percent}%`;
    $("#checklistTabCount").textContent = `${completed}/${inputs.length}`;
    if (announce && completed === inputs.length) {
      showToast("准备清单全部完成，可以去练一次完整模拟面试了");
    }
  }

  /* =========================================================
     Opening pitch
     ========================================================= */
  function bindPitch() {
    $$(".pitch-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        state.currentPitch = tab.dataset.pitch;
        renderPitch();
      });
    });

    $("#switchPitchBtn").addEventListener("click", () => {
      state.currentPitch = state.currentPitch === "30" ? "60" : "30";
      renderPitch();
      showToast(`已切换到 ${state.currentPitch === "30" ? "30 秒" : "1 分钟"}版开场白`, "info");
    });

    $("#copyPitchBtn").addEventListener("click", async () => {
      const text = getPitchText(state.currentPitch);
      const copied = await copyText(text);
      if (copied) {
        const label = $("#copyPitchBtn span");
        label.textContent = "已复制";
        $("#copyHint").textContent = "已复制到剪贴板，可直接粘贴到提词器";
        showToast(`${state.currentPitch === "30" ? "30 秒" : "1 分钟"}版开场白已复制`);
        window.setTimeout(() => {
          label.textContent = "复制这段开场白";
          $("#copyHint").textContent = "支持一键复制，直接粘贴到面试提词器";
        }, 2500);
      } else {
        showToast("复制失败，请手动选择文本", "error");
      }
    });
  }

  function renderPitch() {
    const isThirty = state.currentPitch === "30";
    const text = getPitchText(state.currentPitch);
    const charCount = text.replace(/\s/g, "").length;

    $$(".pitch-tab").forEach((tab) => {
      const active = tab.dataset.pitch === state.currentPitch;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    });

    $("#pitchText").textContent = text;
    $("#pitchDuration").textContent = isThirty ? "约 30 秒" : "约 1 分钟";
    $("#pitchCharCount").textContent = `${charCount} 字`;
    $("#switchPitchBtn span").textContent = isThirty ? "切换到 1 分钟版" : "切换到 30 秒版";
    const copyLabel = $("#copyPitchBtn span");
    if (copyLabel) copyLabel.textContent = "复制这段开场白";

    const highlights = isThirty
      ? ["8 年产品经验", "8+ 款头部游戏", "Badcase 闭环", "Agent 调优"]
      : ["AI 产品化", "游戏 / 内容场景", "数据驱动", "跨团队交付"];
    $("#pitchHighlights").innerHTML = highlights.map((item) => `
      <span><svg class="icon"><use href="#i-check"></use></svg>${escapeHTML(item)}</span>
    `).join("");
  }

  function getPitchText(version) {
    if (version === "60") {
      return `面试官您好，我是张明，8 年互联网产品经验，先后在星河互娱、瀚海智能、云帆科技负责 AI 产品与内容平台。目前在星河互娱负责 AI 游戏助手中台，为 8 款以上头部游戏提供问答、攻略和百科能力。我主导了从评测集标注、Badcase 归因到 Prompt 与 Agent 调优的闭环，并把关键能力沉淀为可复用模块。在 瀚海智能，我用 A/B 实验与 SQL 推动策略上线，ARPU 提升 7%。我的优势是理解 AI 能力边界，把它转化为用户愿意用的产品，并用数据持续迭代。贵司岗位聚焦 AI Agent 在游戏场景落地，与我的经历高度重合。希望能把验证过的方法带过来，和团队做出有影响力的产品。`;
    }
    return `面试官您好，我是张明，8 年互联网产品经验，目前在星河互娱负责 AI 游戏助手中台。我主导了 8 款头部游戏的 AI 助手落地，并搭建从 Badcase 到 Prompt 与 Agent 调优的闭环。我擅长把大模型能力变成玩家愿意用的产品，也能用数据验证迭代。这与贵司岗位高度契合，期待交流。`;
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) {
      /* Fall back to execCommand below. */
    }

    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.top = "-9999px";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      textarea.setSelectionRange(0, textarea.value.length);
      const result = document.execCommand("copy");
      textarea.remove();
      return result;
    } catch (error) {
      return false;
    }
  }

  /* =========================================================
     Utilities
     ========================================================= */
  function showToast(message, type = "success") {
    const region = $("#toastRegion");
    if (!region) return;
    const toast = document.createElement("div");
    toast.className = `toast${type === "error" ? " toast--error" : ""}`;
    toast.innerHTML = `<span class="toast-icon"><svg class="icon"><use href="#${type === "error" ? "i-alert" : "i-check"}"></use></svg></span><p>${escapeHTML(message)}</p>`;
    region.appendChild(toast);

    window.setTimeout(() => {
      toast.classList.add("is-leaving");
      window.setTimeout(() => toast.remove(), 240);
    }, 3300);
  }

  function updateTodayLabel() {
    const date = new Date();
    const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
    $("#todayLabel").textContent = `${date.getMonth() + 1}月${date.getDate()}日 · 周${weekdays[date.getDay()]}`;
  }

  function formatTime(date) {
    const value = date instanceof Date ? date : new Date();
    return `今天 ${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`;
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>'"]/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;"
    })[character]);
  }

  init();
})();
