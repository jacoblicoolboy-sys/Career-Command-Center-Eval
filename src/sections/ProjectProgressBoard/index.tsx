import { useState, useEffect, useRef } from "react";
import {
  Plus,
  Edit2,
  Trash2,
  Target,
  Flag,
  ChevronRight,
  BookOpen,
  FileText,
  Cloud,
  LoaderCircle,
  AlertCircle,
  Mic,
  CheckCircle2,
  Archive,
  RotateCcw,
  Wand2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { trpc } from "@/providers/trpc";
import {
  projectListSchema,
  isModuleTitleTooLong,
  splitModuleTitleAndDetail,
  type ModuleStatus,
  type ProjectDraft,
  type ProjectItem,
  type ProjectModule,
  type ProjectModuleDraft,
} from "@contracts/progressBoard";
import VoiceProjectDialog from "./VoiceProjectDialog";
import VoiceModuleDialog from "./VoiceModuleDialog";

// ========== 常量配置 ==========
// 配色沿用站点设计令牌（ink / panel / line / live / safe / warn / crit / dim），
// 状态标识改为描边式色签，进度条按状态取色。
const STATUS_CONFIG: Record<
  ModuleStatus,
  { label: string; chip: string; bar: string }
> = {
  todo: { label: "待启动", chip: "border-board-dim/30 bg-board-dim/10 text-board-dim", bar: "bg-board-dim" },
  developing: { label: "开发中", chip: "border-board-live/30 bg-board-live/10 text-board-live", bar: "bg-board-live" },
  testing: { label: "测试中", chip: "border-board-warn/30 bg-board-warn/10 text-board-warn", bar: "bg-board-warn" },
  done: { label: "已完成", chip: "border-board-safe/30 bg-board-safe/10 text-board-safe", bar: "bg-board-safe" },
  paused: { label: "暂停", chip: "border-board-crit/30 bg-board-crit/10 text-board-crit", bar: "bg-board-crit" },
};

const STORAGE_KEY = "project_progress_board_v1";
const CLOUD_MIGRATED_KEY = "project_progress_board_cloud_migrated_v1";

// ========== 默认预置数据 ==========
const defaultProjects: ProjectItem[] = [
  {
    id: "proj-default-1",
    projectName: "职业作战指挥台",
    description: "一站式求职与职业成长作战平台",
    status: "active",
    completedAt: "",
    modules: [
      {
        id: "mod-default-1",
        name: "简历搜寻模块",
        description: "",
        status: "developing",
        progress: 35,
        currentGoal: "完成职位聚合与基础筛选功能",
        nextGoal: "接入多平台数据源，优化匹配算法",
        longTermGoal: "AI智能岗位推荐 + 投递进度全链路追踪",
        remark: "",
      },
      {
        id: "mod-default-2",
        name: "简历生成平台",
        description: "",
        status: "todo",
        progress: 0,
        currentGoal: "搭建简历表单与模板渲染框架",
        nextGoal: "支持多模板切换与 PDF 导出",
        longTermGoal: "AI 一键润色、岗位定向优化简历",
        remark: "",
      },
      {
        id: "mod-default-3",
        name: "小红书媒体平台",
        description: "",
        status: "todo",
        progress: 0,
        currentGoal: "梳理内容创作与发布流程",
        nextGoal: "文案编辑器 + 排版预览",
        longTermGoal: "AI 文案生成、选题库、定时发布",
        remark: "",
      },
      {
        id: "mod-default-4",
        name: "记事本模块",
        description: "",
        status: "todo",
        progress: 0,
        currentGoal: "基础笔记增删改查",
        nextGoal: "标签分类 + 全文检索",
        longTermGoal: "知识库沉淀 + AI 笔记总结",
        remark: "",
      },
    ],
  },
];

// 细线进度条：轨道用 panel2，填充色由调用方按模块状态决定。
function StatusBar({ value, tone }: { value: number; tone: string }) {
  const safeValue = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-sm bg-board-panel2">
      <div
        className={`h-full rounded-sm transition-all duration-500 ${tone}`}
        style={{ width: `${safeValue}%` }}
      />
    </div>
  );
}

function readLocalProjects(): ProjectItem[] | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const result = projectListSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

// 首次迁移时合并手机和电脑各自已有的本地记录；同 ID 冲突以当前设备为准。
function mergeProjects(cloud: ProjectItem[], local: ProjectItem[]): ProjectItem[] {
  const merged = cloud.map((project) => ({ ...project, modules: [...project.modules] }));
  const byId = new Map(merged.map((project, index) => [project.id, index]));

  for (const localProject of local) {
    const index = byId.get(localProject.id);
    if (index === undefined) {
      byId.set(localProject.id, merged.length);
      merged.push(localProject);
      continue;
    }

    const cloudProject = merged[index];
    const modules = cloudProject.modules.map((module) => ({ ...module }));
    const moduleIds = new Map(modules.map((module, moduleIndex) => [module.id, moduleIndex]));
    for (const localModule of localProject.modules) {
      const moduleIndex = moduleIds.get(localModule.id);
      if (moduleIndex === undefined) {
        moduleIds.set(localModule.id, modules.length);
        modules.push(localModule);
      } else {
        modules[moduleIndex] = localModule;
      }
    }
    const mergedProject: ProjectItem = { ...localProject, modules };
    // 旧设备本地副本可能没有项目级归档字段；首次迁移合并时保留云端已完成状态，
    // 避免本地旧 schema 的默认 active 覆盖云端归档结果。
    if (cloudProject.status === "completed" && localProject.status !== "completed") {
      mergedProject.status = cloudProject.status;
      mergedProject.completedAt = cloudProject.completedAt;
    }
    merged[index] = mergedProject;
  }
  return merged;
}

// ========== 主组件 ==========
export default function ProjectProgressBoard() {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>("");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncError, setSyncError] = useState("");
  const initialized = useRef(false);

  const boardQuery = trpc.progressBoard.get.useQuery(undefined, { retry: false });
  const saveMutation = trpc.progressBoard.save.useMutation();
  const utils = trpc.useUtils();

  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [moduleDialogOpen, setModuleDialogOpen] = useState(false);
  const [voiceDialogOpen, setVoiceDialogOpen] = useState(false);
  const [voiceModuleDialogOpen, setVoiceModuleDialogOpen] = useState(false);
  const [projectView, setProjectView] = useState<"active" | "archived">("active");
  // 模块卡片默认全部收起；展开状态仅保存在当前页面，刷新后恢复收起。
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});
  // 已完成模块归档分组默认收起。
  const [archivedModulesExpanded, setArchivedModulesExpanded] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectItem | null>(null);
  const [editingModule, setEditingModule] = useState<ProjectModule | null>(null);

  const [projectForm, setProjectForm] = useState({ projectName: "", description: "" });
  // 长标题整理提示：检测到标题超过 10 字的模块时展示，可一键整理或忽略（仅本次会话）。
  const [longTitleNoticeDismissed, setLongTitleNoticeDismissed] = useState(false);
  const [moduleForm, setModuleForm] = useState<Omit<ProjectModule, "id">>({
    name: "",
    description: "",
    status: "todo",
    progress: 0,
    currentGoal: "",
    nextGoal: "",
    longTermGoal: "",
    remark: "",
  });

  // 云端初始化 + 各设备旧本地数据迁移。只有写入成功后才标记迁移完成。
  useEffect(() => {
    if (!boardQuery.isSuccess || initialized.current) return;
    initialized.current = true;

    const initialize = async () => {
      const localProjects = readLocalProjects();
      const alreadyMigrated = localStorage.getItem(CLOUD_MIGRATED_KEY) === "1";
      const cloudProjects = boardQuery.data;
      let next = cloudProjects ?? localProjects ?? defaultProjects;
      let shouldUpload = cloudProjects === null;

      if (cloudProjects !== null && localProjects !== null && !alreadyMigrated) {
        next = mergeProjects(cloudProjects, localProjects);
        shouldUpload = true;
      }

      try {
        if (shouldUpload) {
          await saveMutation.mutateAsync({ projects: next });
          utils.progressBoard.get.setData(undefined, next);
        }
        setProjects(next);
        setActiveProjectId(next[0]?.id ?? "");
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        localStorage.setItem(CLOUD_MIGRATED_KEY, "1");
        setSyncError("");
        setReady(true);
      } catch {
        setSyncError("云端初始化失败，本地记录仍保留。请检查网络后重试。");
      }
    };

    void initialize();
  }, [boardQuery.isSuccess, boardQuery.data, saveMutation, utils]);

  const commitProjects = async (next: ProjectItem[]): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    setSyncError("");
    try {
      await saveMutation.mutateAsync({ projects: next });
      setProjects(next);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      utils.progressBoard.get.setData(undefined, next);
      return true;
    } catch {
      setSyncError("保存失败，本次修改尚未写入云端。请检查网络后重试。");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const activeCount = projects.filter((p) => p.status !== "completed").length;
  const archivedCount = projects.filter((p) => p.status === "completed").length;
  const visibleProjects = projects.filter((p) =>
    projectView === "archived" ? p.status === "completed" : p.status !== "completed"
  );

  useEffect(() => {
    if (!visibleProjects.some((project) => project.id === activeProjectId)) {
      setActiveProjectId(visibleProjects[0]?.id ?? "");
    }
    // visibleProjects 由 projects/projectView 派生；只在数据源或视图变化时校正选中项。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectView, projects, activeProjectId]);

  const activeProject = projects.find((p) => p.id === activeProjectId);
  const totalProgress = activeProject?.modules.length
    ? Math.round(
        activeProject.modules.reduce((sum, m) => sum + m.progress, 0) /
          activeProject.modules.length
      )
    : 0;

  // 标题超过 10 字的模块数量；语音录入和手动编辑都建议短标题 + 详情。
  const longTitleModuleCount = projects.reduce(
    (sum, p) => sum + p.modules.filter((m) => isModuleTitleTooLong(m.name)).length,
    0
  );

  // 一键整理长标题：原标题完整收进详情（排在已有详情前面），标题替换为 10 字以内短标题。
  const tidyLongModuleTitles = async () => {
    if (saving || longTitleModuleCount === 0) return;
    const confirmed = confirm(
      `将把 ${longTitleModuleCount} 个超长标题的模块原标题完整移入「详情」，并换成 10 字以内的短标题。确定整理？`
    );
    if (!confirmed) return;
    const next = projects.map((p) => ({
      ...p,
      modules: p.modules.map((m) => {
        const { name, description } = splitModuleTitleAndDetail(m.name, m.description);
        return name === m.name && description === m.description
          ? m
          : { ...m, name, description };
      }),
    }));
    if (await commitProjects(next)) setLongTitleNoticeDismissed(true);
  };

  // ========== 项目操作 ==========
  const openNewProject = () => {
    setEditingProject(null);
    setProjectForm({ projectName: "", description: "" });
    setProjectDialogOpen(true);
  };

  const openEditProject = (project: ProjectItem) => {
    setEditingProject(project);
    setProjectForm({ projectName: project.projectName, description: project.description });
    setProjectDialogOpen(true);
  };

  const saveProject = async () => {
    if (!projectForm.projectName.trim() || saving) return;

    let newProjectId = "";
    let next: ProjectItem[];
    if (editingProject) {
      next = projects.map((p) =>
        p.id === editingProject.id
          ? { ...p, projectName: projectForm.projectName, description: projectForm.description }
          : p
      );
    } else {
      const newProject: ProjectItem = {
        id: `proj-${Date.now()}`,
        projectName: projectForm.projectName,
        description: projectForm.description,
        status: "active",
        completedAt: "",
        modules: [],
      };
      newProjectId = newProject.id;
      next = [...projects, newProject];
    }

    if (await commitProjects(next)) {
      if (newProjectId) setActiveProjectId(newProjectId);
      setProjectDialogOpen(false);
    }
  };

  const deleteProject = async (id: string) => {
    if (!confirm("确定删除该项目及其所有模块？")) return;
    const next = projects.filter((p) => p.id !== id);
    if (await commitProjects(next) && activeProjectId === id) {
      const nextVisible = next.filter((p) =>
        projectView === "archived" ? p.status === "completed" : p.status !== "completed"
      );
      setActiveProjectId(nextVisible[0]?.id ?? next[0]?.id ?? "");
    }
  };

  const setProjectCompleted = async (project: ProjectItem, completed: boolean) => {
    if (saving) return;
    const next = projects.map((item) =>
      item.id === project.id
        ? {
            ...item,
            status: (completed ? "completed" : "active") as ProjectItem["status"],
            completedAt: completed ? new Date().toISOString() : "",
          }
        : item
    );
    const ok = await commitProjects(next);
    if (ok) {
      setActiveProjectId(project.id);
      setProjectView(completed ? "archived" : "active");
    }
  };

  const saveVoiceDraft = async (draft: ProjectDraft): Promise<boolean> => {
    if (saving) return false;
    const stamp = Date.now();
    const newProject: ProjectItem = {
      id: `proj-voice-${stamp}`,
      projectName: draft.projectName.trim(),
      description: draft.description.trim(),
      status: "active",
      completedAt: "",
      modules: draft.modules.map((module, index) => ({
        ...module,
        id: `mod-voice-${stamp}-${index}`,
      })),
    };
    const next = [...projects, newProject];
    const ok = await commitProjects(next);
    if (ok) {
      setProjectView("active");
      setActiveProjectId(newProject.id);
      setVoiceDialogOpen(false);
    }
    return ok;
  };

  // ========== 模块操作 ==========
  const openNewModule = () => {
    setEditingModule(null);
    setModuleForm({
      name: "",
      description: "",
      status: "todo",
      progress: 0,
      currentGoal: "",
      nextGoal: "",
      longTermGoal: "",
      remark: "",
    });
    setModuleDialogOpen(true);
  };

  // 语音录入模块：AI 生成单个模块草稿后，回填到模块表单并打开模块弹窗供确认。
  const applyModuleVoiceDraft = (draft: ProjectModuleDraft) => {
    setEditingModule(null);
    setModuleForm({
      name: draft.name,
      description: draft.description,
      status: draft.status,
      progress: draft.progress,
      currentGoal: draft.currentGoal,
      nextGoal: draft.nextGoal,
      longTermGoal: draft.longTermGoal,
      remark: draft.remark,
    });
    setModuleDialogOpen(true);
  };

  const toggleModuleExpanded = (moduleId: string) => {
    setExpandedModules(prev => ({ ...prev, [moduleId]: !prev[moduleId] }));
  };

  const openEditModule = (mod: ProjectModule) => {
    setEditingModule(mod);
    setModuleForm({
      name: mod.name,
      description: mod.description,
      status: mod.status,
      progress: mod.progress,
      currentGoal: mod.currentGoal,
      nextGoal: mod.nextGoal,
      longTermGoal: mod.longTermGoal,
      remark: mod.remark,
    });
    setModuleDialogOpen(true);
  };

  const saveModule = async () => {
    if (!moduleForm.name.trim() || !activeProjectId || saving) return;

    const next = projects.map((p) => {
      if (p.id !== activeProjectId) return p;
      if (editingModule) {
        return {
          ...p,
          modules: p.modules.map((m) =>
            m.id === editingModule.id ? { ...m, ...moduleForm } : m
          ),
        };
      }
      return {
        ...p,
        modules: [...p.modules, { id: `mod-${Date.now()}`, ...moduleForm }],
      };
    });

    if (await commitProjects(next)) setModuleDialogOpen(false);
  };

  const deleteModule = async (modId: string) => {
    if (!confirm("确定删除该模块？")) return;
    const next = projects.map((p) =>
      p.id === activeProjectId
        ? { ...p, modules: p.modules.filter((m) => m.id !== modId) }
        : p
    );
    await commitProjects(next);
  };

  // 已完成模块恢复到待启动状态，重新回到进行中分组。
  const restoreModule = async (modId: string) => {
    const next = projects.map((p) =>
      p.id === activeProjectId
        ? {
            ...p,
            modules: p.modules.map((m) =>
              m.id === modId ? { ...m, status: "todo" as ModuleStatus } : m
            ),
          }
        : p
    );
    await commitProjects(next);
  };

  // 一键标记模块完成：状态改为 done、进度拉满 100%，模块自动归入底部「已完成模块」归档分组。
  const completeModule = async (modId: string) => {
    const next = projects.map((p) =>
      p.id === activeProjectId
        ? {
            ...p,
            modules: p.modules.map((m) =>
              m.id === modId
                ? { ...m, status: "done" as ModuleStatus, progress: 100 }
                : m
            ),
          }
        : p
    );
    await commitProjects(next);
  };

  // 渲染单个模块卡片；isArchived 决定是否显示「恢复」按钮。
  const renderModuleCard = (mod: ProjectModule, isArchived = false) => {
    const cfg = STATUS_CONFIG[mod.status];
    const isExpanded = Boolean(expandedModules[mod.id]);
    return (
      <Card
        key={mod.id}
        className="gap-0 overflow-hidden rounded-md border-board-line bg-board-panel py-0 shadow-xs"
      >
        <div className={`h-[2px] w-full ${cfg.bar}`} />
        <CardHeader
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          aria-label={`${isExpanded ? "收起" : "展开"}模块 ${mod.name}`}
          className={`cursor-pointer select-none px-6 pt-4 ${isExpanded ? "pb-3" : "pb-4 hover:bg-board-panel2/40"}`}
          onClick={() => toggleModuleExpanded(mod.id)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              toggleModuleExpanded(mod.id);
            }
          }}
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-2">
              <ChevronRight
                className={`size-4 shrink-0 text-board-dim transition-transform duration-200 ${isExpanded ? "rotate-90" : ""}`}
                aria-hidden
              />
              <CardTitle className="line-clamp-2 min-w-0 text-base leading-snug text-board-text">
                {mod.name}
              </CardTitle>
              <Badge
                variant="outline"
                className={`shrink-0 rounded-sm px-1.5 py-0 font-mono text-[11px] tracking-wide ${cfg.chip}`}
              >
                {cfg.label}
              </Badge>
            </div>
            <div
              className="flex shrink-0 gap-1"
              onClick={event => event.stopPropagation()}
            >
              {!isArchived && mod.status !== "done" && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 hover:bg-board-safe/10"
                  onClick={() => completeModule(mod.id)}
                  aria-label={`标记模块 ${mod.name} 为已完成`}
                  title="标记完成"
                >
                  <CheckCircle2 className="size-3.5 text-board-safe" />
                </Button>
              )}
              {isExpanded && (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 hover:bg-board-panel2"
                    onClick={() => openEditModule(mod)}
                    aria-label={`编辑模块 ${mod.name}`}
                  >
                    <Edit2 className="size-3.5" />
                  </Button>
                  {isArchived && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 hover:bg-board-safe/10"
                      onClick={() => restoreModule(mod.id)}
                      aria-label={`恢复模块 ${mod.name}`}
                    >
                      <RotateCcw className="size-3.5 text-board-safe" />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 hover:bg-board-crit/10"
                    onClick={() => deleteModule(mod.id)}
                    aria-label={`删除模块 ${mod.name}`}
                  >
                    <Trash2 className="size-3.5 text-board-crit" />
                  </Button>
                </>
              )}
            </div>
          </div>
          {isExpanded && (
            <div className="space-y-2" onClick={event => event.stopPropagation()}>
              <div className="flex items-center gap-2 font-mono text-[11px] text-board-dim">
                <span>PROGRESS</span>
                <span className="text-board-strong">
                  {String(mod.progress).padStart(3, "0")}%
                </span>
              </div>
              <StatusBar value={mod.progress} tone={cfg.bar} />
            </div>
          )}
        </CardHeader>
        {isExpanded && (
        <CardContent className="space-y-3 px-6 pb-5 pt-1">
          {mod.description && (
            <div className="flex items-start gap-2.5">
              <FileText className="mt-1 size-3.5 shrink-0 text-board-live" />
              <div className="min-w-0 flex-1">
                <div className="label-tech">详情</div>
                <div className="mt-0.5 whitespace-pre-wrap text-sm leading-6 text-board-strong">
                  {mod.description}
                </div>
              </div>
            </div>
          )}
          {mod.description && <Separator className="bg-board-line" />}
          <div className="flex items-start gap-2.5">
            <Target className="mt-1 size-3.5 shrink-0 text-board-live" />
            <div className="min-w-0 flex-1">
              <div className="label-tech">当前目标</div>
              <div className="mt-0.5 text-sm leading-6 text-board-strong">
                {mod.currentGoal || "—"}
              </div>
            </div>
          </div>
          <Separator className="bg-board-line" />
          <div className="flex items-start gap-2.5">
            <ChevronRight className="mt-1 size-3.5 shrink-0 text-board-warn" />
            <div className="min-w-0 flex-1">
              <div className="label-tech">下一阶段</div>
              <div className="mt-0.5 text-sm leading-6 text-board-strong">
                {mod.nextGoal || "—"}
              </div>
            </div>
          </div>
          <Separator className="bg-board-line" />
          <div className="flex items-start gap-2.5">
            <Flag className="mt-1 size-3.5 shrink-0 text-board-safe" />
            <div className="min-w-0 flex-1">
              <div className="label-tech">长远目标</div>
              <div className="mt-0.5 text-sm leading-6 text-board-strong">
                {mod.longTermGoal || "—"}
              </div>
            </div>
          </div>
          {mod.remark && (
            <>
              <Separator className="bg-board-line" />
              <div className="flex items-start gap-2.5">
                <BookOpen className="mt-1 size-3.5 shrink-0 text-board-dim" />
                <div className="min-w-0 flex-1">
                  <div className="label-tech">备注</div>
                  <div className="mt-0.5 text-sm leading-6 text-board-strong">
                    {mod.remark}
                  </div>
                </div>
              </div>
            </>
          )}
        </CardContent>
        )}
      </Card>
    );
  };

  // ========== 渲染 ==========
  if (boardQuery.isLoading || (!ready && !syncError && !boardQuery.error)) {
    return (
      <div className="flex min-h-[60vh] w-full items-center justify-center bg-board-ink p-6 font-mono text-[13px] text-board-dim">
        <LoaderCircle className="mr-2 size-4 animate-spin text-board-live" />
        正在读取云端看板…
      </div>
    );
  }

  if (boardQuery.error || (!ready && syncError)) {
    return (
      <div className="flex min-h-[60vh] w-full items-center justify-center bg-board-ink p-6">
        <Card className="w-full max-w-md gap-0 rounded-md border-board-line bg-board-panel py-0 shadow-xs">
          <CardContent className="space-y-4 py-8 text-center">
            <AlertCircle className="mx-auto size-8 text-board-warn" />
            <div className="font-medium text-board-text">暂时无法读取云端看板</div>
            <p className="text-sm leading-6 text-board-dim">
              {syncError || "请检查网络后重试，本地记录没有被删除。"}
            </p>
            <Button variant="outline" className="border-board-line bg-board-panel" onClick={() => window.location.reload()}>
              重新加载
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="pb-theme min-h-screen w-full bg-board-ink p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* 顶部标题栏 */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-board-line pb-5">
          <div>
            <div className="label-tech">Project Ops · 项目进度</div>
            <h1 className="mt-2 text-[26px] font-semibold leading-tight tracking-tight text-board-text">
              项目进度看板
            </h1>
            <p className="mt-1 text-sm text-board-dim">
              管理所有项目与子模块的迭代进度、阶段目标
            </p>
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-board-line bg-board-panel px-2.5 py-1 font-mono text-[11px] text-board-safe">
              <span className="size-1.5 rounded-full bg-board-safe animate-pulse-dot" />
              <Cloud className="size-3" />
              {saving ? "正在保存到云端…" : "云端同步 · 同一链接跨设备共享"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={() => setVoiceDialogOpen(true)}
              disabled={saving}
              className="border-board-line bg-board-panel font-mono text-[13px]"
            >
              <Mic className="mr-1.5 size-4" />
              语音录入
            </Button>
            <Button onClick={openNewProject} disabled={saving} className="font-mono text-[13px]">
              <Plus className="mr-1.5 size-4" />
              新增项目
            </Button>
          </div>
        </div>

        {syncError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-sm border border-board-crit/30 bg-board-crit/5 p-3 text-sm text-board-crit"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {syncError}
          </div>
        )}

        {/* 长标题整理提示：原标题收进详情，标题换成 10 字以内短标题 */}
        {longTitleModuleCount > 0 && !longTitleNoticeDismissed && !syncError && (
          <div className="flex flex-wrap items-center gap-3 rounded-sm border border-board-warn/30 bg-board-warn/5 p-3 text-sm text-board-warn">
            <Wand2 className="size-4 shrink-0" />
            <span className="min-w-40 flex-1 leading-6">
              检测到 {longTitleModuleCount} 个模块标题超过 10 个字，可一键整理：原标题完整收进「详情」，标题换成短标题。
            </span>
            <div className="flex shrink-0 gap-2">
              <Button
                size="sm"
                variant="outline"
                className="border-board-warn/30 bg-board-panel text-board-warn hover:bg-board-warn/10 hover:text-board-warn"
                onClick={tidyLongModuleTitles}
                disabled={saving}
              >
                一键整理
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setLongTitleNoticeDismissed(true)}>
                忽略
              </Button>
            </div>
          </div>
        )}

        {/* 项目归档筛选 */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex h-9 items-center rounded-md border border-board-line bg-board-panel p-[3px]">
            <button
              type="button"
              onClick={() => setProjectView("active")}
              className={`h-full rounded-sm px-3 font-mono text-[12px] transition-colors ${
                projectView === "active" ? "bg-board-live/15 text-board-live" : "text-board-dim hover:text-board-strong"
              }`}
              aria-pressed={projectView === "active"}
            >
              进行中 · {activeCount}
            </button>
            <button
              type="button"
              onClick={() => setProjectView("archived")}
              className={`h-full rounded-sm px-3 font-mono text-[12px] transition-colors ${
                projectView === "archived" ? "bg-board-safe/15 text-board-safe" : "text-board-dim hover:text-board-strong"
              }`}
              aria-pressed={projectView === "archived"}
            >
              已完成归档 · {archivedCount}
            </button>
          </div>
          {projectView === "archived" && (
            <span className="text-xs text-board-dim">已完成项目保留在此处，可查看或恢复，不会被自动删除。</span>
          )}
        </div>

        {/* 项目 Tab 切换 */}
        {visibleProjects.length > 0 && (
          <Tabs value={activeProjectId} onValueChange={setActiveProjectId}>
            <TabsList className="mb-4 h-9 max-w-full overflow-x-auto border border-board-line bg-board-panel p-[3px] [&>[data-state]]:shrink-0">
              {visibleProjects.map((p) => (
                <TabsTrigger
                  key={p.id}
                  value={p.id}
                  className="max-w-[180px] whitespace-nowrap font-mono text-[12px] tracking-wide data-[state=active]:border-board-live/30 data-[state=active]:bg-board-live/10 data-[state=active]:text-board-live"
                >
                  <span className="flex items-center gap-1.5">
                    {p.status === "completed" && <CheckCircle2 className="size-3 shrink-0 text-board-safe" />}
                    <span className="truncate">{p.projectName}</span>
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}

        {visibleProjects.length === 0 && (
          <Card className="gap-0 rounded-md border-dashed border-board-line bg-board-panel py-0 shadow-none">
            <CardContent className="flex flex-col items-center gap-4 py-14 text-center">
              <Archive className="size-8 text-board-dim" />
              <div>
                <div className="text-sm font-medium text-board-strong">
                  {projectView === "archived" ? "还没有已完成归档的项目" : "当前没有进行中的项目"}
                </div>
                <p className="mt-1 font-mono text-[12px] text-board-dim">
                  {projectView === "archived"
                    ? "在项目详情中点击「完成并归档」后会显示在这里。"
                    : "可以语音口述项目进展，或手动新增项目。"}
                </p>
              </div>
              {projectView === "active" && (
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" className="border-board-line bg-board-panel" onClick={() => setVoiceDialogOpen(true)}>
                    <Mic className="mr-1.5 size-3.5" />
                    语音录入
                  </Button>
                  <Button size="sm" onClick={openNewProject}>
                    <Plus className="mr-1.5 size-3.5" />
                    新增项目
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* 当前项目概览 */}
        {activeProject && (
          <>
            <Card className="gap-0 overflow-hidden rounded-md border-board-line bg-board-panel py-0 shadow-xs">
              <CardHeader className="border-b border-board-line px-6 py-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="break-words text-lg leading-snug text-board-text">
                        {activeProject.projectName}
                      </CardTitle>
                      {activeProject.status === "completed" && (
                        <Badge
                          variant="outline"
                          className="rounded-sm border-board-safe/30 bg-board-safe/10 px-1.5 py-0 font-mono text-[11px] text-board-safe"
                        >
                          <CheckCircle2 className="mr-1 size-3" />
                          已完成归档
                        </Badge>
                      )}
                    </div>
                    <CardDescription className="mt-1 text-[13px] text-board-dim">
                      {activeProject.description || "暂无项目描述"}
                    </CardDescription>
                    {activeProject.status === "completed" && activeProject.completedAt && (
                      <div className="mt-2 font-mono text-[11px] text-board-dim">
                        完成时间：{new Date(activeProject.completedAt).toLocaleString("zh-CN")}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {activeProject.status === "completed" ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 border-board-line bg-board-panel font-mono text-[11px]"
                        onClick={() => setProjectCompleted(activeProject, false)}
                        disabled={saving}
                      >
                        <RotateCcw className="mr-1.5 size-3.5" />
                        恢复进行中
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 border-board-safe/30 bg-board-safe/10 font-mono text-[11px] text-board-safe hover:bg-board-safe/15 hover:text-board-safe"
                        onClick={() => setProjectCompleted(activeProject, true)}
                        disabled={saving}
                      >
                        <CheckCircle2 className="mr-1.5 size-3.5" />
                        完成并归档
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="hover:bg-board-panel2"
                      onClick={() => openEditProject(activeProject)}
                      aria-label="编辑项目"
                    >
                      <Edit2 className="size-4" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="px-0">
                <div className="grid grid-cols-2 divide-board-line sm:grid-cols-4 sm:divide-x">
                  <div className="px-6 py-5">
                    <div className="font-mono text-2xl font-semibold tracking-tight text-board-text">
                      {activeProject.modules.length}
                    </div>
                    <div className="label-tech mt-1">模块总数</div>
                  </div>
                  <div className="px-6 py-5">
                    <div className="font-mono text-2xl font-semibold tracking-tight text-board-live">
                      {
                        activeProject.modules.filter(
                          (m) => m.status === "developing"
                        ).length
                      }
                    </div>
                    <div className="label-tech mt-1">开发中</div>
                  </div>
                  <div className="px-6 py-5">
                    <div className="font-mono text-2xl font-semibold tracking-tight text-board-safe">
                      {
                        activeProject.modules.filter((m) => m.status === "done")
                          .length
                      }
                    </div>
                    <div className="label-tech mt-1">已完成</div>
                  </div>
                  <div className="px-6 py-5">
                    <div className="font-mono text-2xl font-semibold tracking-tight text-board-text">
                      {totalProgress}
                      <span className="ml-0.5 text-sm font-normal text-board-dim">%</span>
                    </div>
                    <div className="label-tech mt-1">整体进度</div>
                  </div>
                </div>
                <div className="px-6 pb-5">
                  <StatusBar value={totalProgress} tone="bg-board-live" />
                </div>
              </CardContent>
            </Card>

            {/* 模块列表标题 */}
            <div className="flex items-end justify-between">
              <div>
                <div className="label-tech">Modules</div>
                <h2 className="mt-1 text-lg font-semibold text-board-text">模块列表</h2>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="border-board-line bg-board-panel font-mono text-[12px]"
                  onClick={() => setVoiceModuleDialogOpen(true)}
                >
                  <Mic className="mr-1.5 size-3.5" />
                  语音录入
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-board-line bg-board-panel font-mono text-[12px]"
                  onClick={openNewModule}
                >
                  <Plus className="mr-1.5 size-3.5" />
                  新增模块
                </Button>
              </div>
            </div>

            {/* 模块卡片列表 */}
            <div className="space-y-4">
              {activeProject.modules.length === 0 ? (
                <Card className="gap-0 rounded-md border-dashed border-board-line bg-board-panel py-0 shadow-none">
                  <CardContent className="py-10 text-center font-mono text-[12px] text-board-dim">
                    暂无模块，点击右上角新增
                  </CardContent>
                </Card>
              ) : (
                <>
                  {(() => {
                    const activeModules = activeProject.modules.filter((m) => m.status !== "done");
                    const doneModules = activeProject.modules.filter((m) => m.status === "done");
                    return (
                      <>
                        {activeModules.map((mod) => renderModuleCard(mod, false))}
                        {doneModules.length > 0 && (
                          <div className="rounded-md border border-board-line bg-board-panel2/30">
                            <button
                              type="button"
                              className="flex w-full items-center justify-between px-6 py-3 text-left"
                              onClick={() => setArchivedModulesExpanded((v) => !v)}
                              aria-expanded={archivedModulesExpanded}
                            >
                              <span className="flex items-center gap-2 font-mono text-[12px] text-board-dim">
                                <ChevronRight
                                  className={`size-4 transition-transform duration-200 ${archivedModulesExpanded ? "rotate-90" : ""}`}
                                  aria-hidden
                                />
                                <CheckCircle2 className="size-3.5 text-board-safe" />
                                已完成模块 · {doneModules.length}
                              </span>
                              <span className="text-xs text-board-dim">
                                {archivedModulesExpanded ? "收起" : "展开"}
                              </span>
                            </button>
                            {archivedModulesExpanded && (
                              <div className="space-y-3 px-4 pb-4">
                                {doneModules.map((mod) => renderModuleCard(mod, true))}
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </>
              )}
            </div>

            {/* 删除项目 */}
            <div className="flex justify-end border-t border-board-line pt-4">
              <Button
                variant="destructive"
                size="sm"
                className="font-mono text-[12px]"
                onClick={() => deleteProject(activeProject.id)}
              >
                <Trash2 className="mr-1.5 size-3.5" />
                删除当前项目
              </Button>
            </div>
          </>
        )}
      </div>

      {/* 项目编辑弹窗 */}
      <Dialog open={projectDialogOpen} onOpenChange={setProjectDialogOpen}>
        <DialogContent className="pb-theme">
          <DialogHeader>
            <DialogTitle>
              {editingProject ? "编辑项目" : "新增项目"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <label className="label-tech">项目名称</label>
              <Input
                value={projectForm.projectName}
                onChange={(e) =>
                  setProjectForm((p) => ({ ...p, projectName: e.target.value }))
                }
                placeholder="例如：职业作战指挥台"
              />
            </div>
            <div className="space-y-2">
              <label className="label-tech">项目描述</label>
              <Textarea
                value={projectForm.description}
                onChange={(e) =>
                  setProjectForm((p) => ({ ...p, description: e.target.value }))
                }
                placeholder="一句话描述这个项目"
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setProjectDialogOpen(false)}>
              取消
            </Button>
            <Button onClick={saveProject} disabled={saving}>
              {saving && <LoaderCircle className="mr-2 size-4 animate-spin" />}
              {saving ? "保存中…" : "保存"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 模块编辑弹窗 */}
      <Dialog open={moduleDialogOpen} onOpenChange={setModuleDialogOpen}>
        <DialogContent className="pb-theme max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingModule ? "编辑模块" : "新增模块"}
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[70vh] space-y-4 overflow-y-auto py-2 pr-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="label-tech">模块名称</label>
                <Input
                  value={moduleForm.name}
                  onChange={(e) =>
                    setModuleForm((m) => ({ ...m, name: e.target.value }))
                  }
                  placeholder="例如：简历生成"
                />
              </div>
              <div className="space-y-2">
                <label className="label-tech">状态</label>
                <Select
                  value={moduleForm.status}
                  onValueChange={(v) =>
                    setModuleForm((m) => ({
                      ...m,
                      status: v as ModuleStatus,
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(STATUS_CONFIG).map(([key, val]) => (
                      <SelectItem key={key} value={key}>
                        {val.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <label className="label-tech">详情</label>
              <Textarea
                value={moduleForm.description}
                onChange={(e) =>
                  setModuleForm((m) => ({ ...m, description: e.target.value }))
                }
                rows={3}
                placeholder="模块的详细说明、背景、做法等；展开模块卡片时展示"
              />
            </div>

            <div className="space-y-2">
              <label className="label-tech">
                进度：{String(moduleForm.progress).padStart(3, "0")}%
              </label>
              <input
                type="range"
                min="0"
                max="100"
                value={moduleForm.progress}
                onChange={(e) =>
                  setModuleForm((m) => ({
                    ...m,
                    progress: Number(e.target.value),
                  }))
                }
                className="w-full accent-[#1b6b5a]"
              />
              {/* 预览条随所选状态换色，与卡片上的进度条同一套取色规则 */}
              <StatusBar value={moduleForm.progress} tone={STATUS_CONFIG[moduleForm.status].bar} />
            </div>

            <div className="space-y-2">
              <label className="label-tech">当前目标</label>
              <Textarea
                value={moduleForm.currentGoal}
                onChange={(e) =>
                  setModuleForm((m) => ({ ...m, currentGoal: e.target.value }))
                }
                rows={2}
                placeholder="现阶段正在做什么"
              />
            </div>
            <div className="space-y-2">
              <label className="label-tech">下一阶段目标</label>
              <Textarea
                value={moduleForm.nextGoal}
                onChange={(e) =>
                  setModuleForm((m) => ({ ...m, nextGoal: e.target.value }))
                }
                rows={2}
                placeholder="完成当前后要做什么"
              />
            </div>
            <div className="space-y-2">
              <label className="label-tech">长远目标</label>
              <Textarea
                value={moduleForm.longTermGoal}
                onChange={(e) =>
                  setModuleForm((m) => ({ ...m, longTermGoal: e.target.value }))
                }
                rows={2}
                placeholder="这个模块最终形态"
              />
            </div>
            <div className="space-y-2">
              <label className="label-tech">备注</label>
              <Textarea
                value={moduleForm.remark}
                onChange={(e) =>
                  setModuleForm((m) => ({ ...m, remark: e.target.value }))
                }
                rows={2}
                placeholder="其他说明、风险、依赖等"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setModuleDialogOpen(false)}>
              取消
            </Button>
            <Button onClick={saveModule} disabled={saving}>
              {saving && <LoaderCircle className="mr-2 size-4 animate-spin" />}
              {saving ? "保存中…" : "保存"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <VoiceProjectDialog
        open={voiceDialogOpen}
        onOpenChange={setVoiceDialogOpen}
        onSaveDraft={saveVoiceDraft}
        saving={saving}
      />

      <VoiceModuleDialog
        open={voiceModuleDialogOpen}
        onOpenChange={setVoiceModuleDialogOpen}
        onApplyDraft={applyModuleVoiceDraft}
        saving={saving}
      />
    </div>
  );
}
