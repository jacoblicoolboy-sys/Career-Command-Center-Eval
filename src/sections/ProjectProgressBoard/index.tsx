import { useState, useEffect, useRef } from "react";
import {
  Plus,
  Edit2,
  Trash2,
  Target,
  Flag,
  ChevronRight,
  BookOpen,
  Cloud,
  LoaderCircle,
  AlertCircle,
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
  type ModuleStatus,
  type ProjectItem,
  type ProjectModule,
} from "@contracts/progressBoard";

// ========== 常量配置 ==========
// 配色沿用站点设计令牌（ink / panel / line / live / safe / warn / crit / dim），
// 状态标识改为描边式色签，进度条按状态取色。
const STATUS_CONFIG: Record<
  ModuleStatus,
  { label: string; chip: string; bar: string }
> = {
  todo: { label: "待启动", chip: "border-dim/30 bg-dim/10 text-dim", bar: "bg-dim" },
  developing: { label: "开发中", chip: "border-live/30 bg-live/10 text-live", bar: "bg-live" },
  testing: { label: "测试中", chip: "border-warn/30 bg-warn/10 text-warn", bar: "bg-warn" },
  done: { label: "已完成", chip: "border-safe/30 bg-safe/10 text-safe", bar: "bg-safe" },
  paused: { label: "暂停", chip: "border-crit/30 bg-crit/10 text-crit", bar: "bg-crit" },
};

const STORAGE_KEY = "project_progress_board_v1";
const CLOUD_MIGRATED_KEY = "project_progress_board_cloud_migrated_v1";

// ========== 默认预置数据 ==========
const defaultProjects: ProjectItem[] = [
  {
    id: "proj-default-1",
    projectName: "职业作战指挥台",
    description: "一站式求职与职业成长作战平台",
    modules: [
      {
        id: "mod-default-1",
        name: "简历搜寻模块",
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
    <div className="h-1.5 w-full overflow-hidden rounded-sm bg-panel2">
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
    merged[index] = { ...localProject, modules };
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
  const [editingProject, setEditingProject] = useState<ProjectItem | null>(null);
  const [editingModule, setEditingModule] = useState<ProjectModule | null>(null);

  const [projectForm, setProjectForm] = useState({ projectName: "", description: "" });
  const [moduleForm, setModuleForm] = useState<Omit<ProjectModule, "id">>({
    name: "",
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

  const activeProject = projects.find((p) => p.id === activeProjectId);
  const totalProgress = activeProject?.modules.length
    ? Math.round(
        activeProject.modules.reduce((sum, m) => sum + m.progress, 0) /
          activeProject.modules.length
      )
    : 0;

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
      setActiveProjectId(next[0]?.id ?? "");
    }
  };

  // ========== 模块操作 ==========
  const openNewModule = () => {
    setEditingModule(null);
    setModuleForm({
      name: "",
      status: "todo",
      progress: 0,
      currentGoal: "",
      nextGoal: "",
      longTermGoal: "",
      remark: "",
    });
    setModuleDialogOpen(true);
  };

  const openEditModule = (mod: ProjectModule) => {
    setEditingModule(mod);
    setModuleForm({
      name: mod.name,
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

  // ========== 渲染 ==========
  if (boardQuery.isLoading || (!ready && !syncError && !boardQuery.error)) {
    return (
      <div className="flex min-h-[60vh] w-full items-center justify-center bg-ink p-6 font-mono text-[13px] text-dim">
        <LoaderCircle className="mr-2 size-4 animate-spin text-live" />
        正在读取云端看板…
      </div>
    );
  }

  if (boardQuery.error || (!ready && syncError)) {
    return (
      <div className="flex min-h-[60vh] w-full items-center justify-center bg-ink p-6">
        <Card className="w-full max-w-md gap-0 rounded-md border-line bg-panel py-0 shadow-xs">
          <CardContent className="space-y-4 py-8 text-center">
            <AlertCircle className="mx-auto size-8 text-warn" />
            <div className="font-medium text-slate-100">暂时无法读取云端看板</div>
            <p className="text-sm leading-6 text-dim">
              {syncError || "请检查网络后重试，本地记录没有被删除。"}
            </p>
            <Button variant="outline" className="border-line bg-panel" onClick={() => window.location.reload()}>
              重新加载
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-ink p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* 顶部标题栏 */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
          <div>
            <div className="label-tech">Project Ops · 项目进度</div>
            <h1 className="mt-2 text-[26px] font-semibold leading-tight tracking-tight text-slate-100">
              项目进度看板
            </h1>
            <p className="mt-1 text-sm text-dim">
              管理所有项目与子模块的迭代进度、阶段目标
            </p>
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 py-1 font-mono text-[11px] text-safe">
              <span className="size-1.5 rounded-full bg-safe animate-pulse-dot" />
              <Cloud className="size-3" />
              {saving ? "正在保存到云端…" : "云端同步 · 同一链接跨设备共享"}
            </p>
          </div>
          <Button onClick={openNewProject} disabled={saving} className="font-mono text-[13px]">
            <Plus className="mr-1.5 size-4" />
            新增项目
          </Button>
        </div>

        {syncError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-sm border border-crit/30 bg-crit/5 p-3 text-sm text-crit"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {syncError}
          </div>
        )}

        {/* 项目 Tab 切换 */}
        {projects.length > 0 && (
          <Tabs value={activeProjectId} onValueChange={setActiveProjectId}>
            <TabsList className="mb-4 h-9 border border-line bg-panel p-[3px]">
              {projects.map((p) => (
                <TabsTrigger
                  key={p.id}
                  value={p.id}
                  className="font-mono text-[12px] tracking-wide data-[state=active]:border-live/30 data-[state=active]:bg-live/10 data-[state=active]:text-live"
                >
                  {p.projectName}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}

        {/* 当前项目概览 */}
        {activeProject && (
          <>
            <Card className="gap-0 overflow-hidden rounded-md border-line bg-panel py-0 shadow-xs">
              <CardHeader className="border-b border-line px-6 py-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <CardTitle className="text-lg text-slate-100">
                      {activeProject.projectName}
                    </CardTitle>
                    <CardDescription className="mt-1 text-[13px] text-dim">
                      {activeProject.description}
                    </CardDescription>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="hover:bg-panel2"
                    onClick={() => openEditProject(activeProject)}
                  >
                    <Edit2 className="size-4" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="px-0">
                <div className="grid grid-cols-2 divide-line sm:grid-cols-4 sm:divide-x">
                  <div className="px-6 py-5">
                    <div className="font-mono text-2xl font-semibold tracking-tight text-slate-100">
                      {activeProject.modules.length}
                    </div>
                    <div className="label-tech mt-1">模块总数</div>
                  </div>
                  <div className="px-6 py-5">
                    <div className="font-mono text-2xl font-semibold tracking-tight text-live">
                      {
                        activeProject.modules.filter(
                          (m) => m.status === "developing"
                        ).length
                      }
                    </div>
                    <div className="label-tech mt-1">开发中</div>
                  </div>
                  <div className="px-6 py-5">
                    <div className="font-mono text-2xl font-semibold tracking-tight text-safe">
                      {
                        activeProject.modules.filter((m) => m.status === "done")
                          .length
                      }
                    </div>
                    <div className="label-tech mt-1">已完成</div>
                  </div>
                  <div className="px-6 py-5">
                    <div className="font-mono text-2xl font-semibold tracking-tight text-slate-100">
                      {totalProgress}
                      <span className="ml-0.5 text-sm font-normal text-dim">%</span>
                    </div>
                    <div className="label-tech mt-1">整体进度</div>
                  </div>
                </div>
                <div className="px-6 pb-5">
                  <StatusBar value={totalProgress} tone="bg-live" />
                </div>
              </CardContent>
            </Card>

            {/* 模块列表标题 */}
            <div className="flex items-end justify-between">
              <div>
                <div className="label-tech">Modules</div>
                <h2 className="mt-1 text-lg font-semibold text-slate-100">模块列表</h2>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="border-line bg-panel font-mono text-[12px]"
                onClick={openNewModule}
              >
                <Plus className="mr-1.5 size-3.5" />
                新增模块
              </Button>
            </div>

            {/* 模块卡片列表 */}
            <div className="space-y-4">
              {activeProject.modules.length === 0 ? (
                <Card className="gap-0 rounded-md border-dashed border-line bg-panel py-0 shadow-none">
                  <CardContent className="py-10 text-center font-mono text-[12px] text-dim">
                    暂无模块，点击右上角新增
                  </CardContent>
                </Card>
              ) : (
                activeProject.modules.map((mod) => {
                  const cfg = STATUS_CONFIG[mod.status];
                  return (
                    <Card
                      key={mod.id}
                      className="gap-0 overflow-hidden rounded-md border-line bg-panel py-0 shadow-xs"
                    >
                      <div className={`h-[2px] w-full ${cfg.bar}`} />
                      <CardHeader className="px-6 pb-3 pt-4">
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <CardTitle className="text-base text-slate-100">
                                {mod.name}
                              </CardTitle>
                              <Badge
                                variant="outline"
                                className={`rounded-sm px-1.5 py-0 font-mono text-[11px] tracking-wide ${cfg.chip}`}
                              >
                                {cfg.label}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-2 font-mono text-[11px] text-dim">
                              <span>PROGRESS</span>
                              <span className="text-slate-200">
                                {String(mod.progress).padStart(3, "0")}%
                              </span>
                            </div>
                            <StatusBar value={mod.progress} tone={cfg.bar} />
                          </div>
                          <div className="flex shrink-0 gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8 hover:bg-panel2"
                              onClick={() => openEditModule(mod)}
                            >
                              <Edit2 className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8 hover:bg-crit/10"
                              onClick={() => deleteModule(mod.id)}
                            >
                              <Trash2 className="size-3.5 text-crit" />
                            </Button>
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-3 px-6 pb-5 pt-1">
                        <div className="flex items-start gap-2.5">
                          <Target className="mt-1 size-3.5 shrink-0 text-live" />
                          <div className="min-w-0 flex-1">
                            <div className="label-tech">当前目标</div>
                            <div className="mt-0.5 text-sm leading-6 text-slate-200">
                              {mod.currentGoal || "—"}
                            </div>
                          </div>
                        </div>
                        <Separator className="bg-line" />
                        <div className="flex items-start gap-2.5">
                          <ChevronRight className="mt-1 size-3.5 shrink-0 text-warn" />
                          <div className="min-w-0 flex-1">
                            <div className="label-tech">下一阶段</div>
                            <div className="mt-0.5 text-sm leading-6 text-slate-200">
                              {mod.nextGoal || "—"}
                            </div>
                          </div>
                        </div>
                        <Separator className="bg-line" />
                        <div className="flex items-start gap-2.5">
                          <Flag className="mt-1 size-3.5 shrink-0 text-safe" />
                          <div className="min-w-0 flex-1">
                            <div className="label-tech">长远目标</div>
                            <div className="mt-0.5 text-sm leading-6 text-slate-200">
                              {mod.longTermGoal || "—"}
                            </div>
                          </div>
                        </div>
                        {mod.remark && (
                          <>
                            <Separator className="bg-line" />
                            <div className="flex items-start gap-2.5">
                              <BookOpen className="mt-1 size-3.5 shrink-0 text-dim" />
                              <div className="min-w-0 flex-1">
                                <div className="label-tech">备注</div>
                                <div className="mt-0.5 text-sm leading-6 text-slate-200">
                                  {mod.remark}
                                </div>
                              </div>
                            </div>
                          </>
                        )}
                      </CardContent>
                    </Card>
                  );
                })
              )}
            </div>

            {/* 删除项目 */}
            <div className="flex justify-end border-t border-line pt-4">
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
        <DialogContent>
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
        <DialogContent className="max-w-lg">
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
                className="w-full accent-[#0891b2]"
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
    </div>
  );
}
