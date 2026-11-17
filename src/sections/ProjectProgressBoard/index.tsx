import { useState, useEffect } from "react";
import { Plus, Edit2, Trash2, Target, Flag, ChevronRight, BookOpen } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";

// ========== 类型定义 ==========
type ModuleStatus = "todo" | "developing" | "testing" | "done" | "paused";

interface ProjectModule {
  id: string;
  name: string;
  status: ModuleStatus;
  progress: number;
  currentGoal: string;
  nextGoal: string;
  longTermGoal: string;
  remark: string;
}

interface ProjectItem {
  id: string;
  projectName: string;
  description: string;
  modules: ProjectModule[];
}

// ========== 常量配置 ==========
const STATUS_CONFIG: Record<ModuleStatus, { label: string; className: string }> = {
  todo: { label: "待启动", className: "bg-slate-500 text-white" },
  developing: { label: "开发中", className: "bg-blue-500 text-white" },
  testing: { label: "测试中", className: "bg-amber-500 text-white" },
  done: { label: "已完成", className: "bg-green-500 text-white" },
  paused: { label: "暂停", className: "bg-red-400 text-white" },
};

const STORAGE_KEY = "project_progress_board_v1";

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

// ========== 主组件 ==========
export default function ProjectProgressBoard() {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>("");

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

  // 初始化加载
  useEffect(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        const data = JSON.parse(raw) as ProjectItem[];
        setProjects(data);
        if (data.length > 0) setActiveProjectId(data[0].id);
      } catch {
        setProjects(defaultProjects);
        setActiveProjectId(defaultProjects[0].id);
      }
    } else {
      setProjects(defaultProjects);
      setActiveProjectId(defaultProjects[0].id);
    }
  }, []);

  // 数据持久化
  useEffect(() => {
    if (projects.length > 0) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
    }
  }, [projects]);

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

  const saveProject = () => {
    if (!projectForm.projectName.trim()) return;

    if (editingProject) {
      setProjects((prev) =>
        prev.map((p) =>
          p.id === editingProject.id
            ? { ...p, projectName: projectForm.projectName, description: projectForm.description }
            : p
        )
      );
    } else {
      const newProject: ProjectItem = {
        id: `proj-${Date.now()}`,
        projectName: projectForm.projectName,
        description: projectForm.description,
        modules: [],
      };
      setProjects((prev) => [...prev, newProject]);
      setActiveProjectId(newProject.id);
    }
    setProjectDialogOpen(false);
  };

  const deleteProject = (id: string) => {
    if (!confirm("确定删除该项目及其所有模块？")) return;
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (activeProjectId === id && projects.length > 1) {
      const next = projects.find((p) => p.id !== id);
      if (next) setActiveProjectId(next.id);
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

  const saveModule = () => {
    if (!moduleForm.name.trim() || !activeProjectId) return;

    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeProjectId) return p;
        if (editingModule) {
          return {
            ...p,
            modules: p.modules.map((m) =>
              m.id === editingModule.id ? { ...m, ...moduleForm } : m
            ),
          };
        } else {
          return {
            ...p,
            modules: [...p.modules, { id: `mod-${Date.now()}`, ...moduleForm }],
          };
        }
      })
    );
    setModuleDialogOpen(false);
  };

  const deleteModule = (modId: string) => {
    if (!confirm("确定删除该模块？")) return;
    setProjects((prev) =>
      prev.map((p) =>
        p.id === activeProjectId
          ? { ...p, modules: p.modules.filter((m) => m.id !== modId) }
          : p
      )
    );
  };

  // ========== 渲染 ==========
  return (
    <div className="w-full min-h-screen bg-slate-50 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* 顶部标题栏 */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">项目进度看板</h1>
            <p className="text-sm text-slate-500 mt-1">
              管理所有项目与子模块的迭代进度、阶段目标
            </p>
          </div>
          <Button onClick={openNewProject}>
            <Plus className="w-4 h-4 mr-2" />
            新增项目
          </Button>
        </div>

        {/* 项目 Tab 切换 */}
        {projects.length > 0 && (
          <Tabs value={activeProjectId} onValueChange={setActiveProjectId}>
            <TabsList className="mb-4">
              {projects.map((p) => (
                <TabsTrigger key={p.id} value={p.id}>
                  {p.projectName}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}

        {/* 当前项目概览 */}
        {activeProject && (
          <>
            <Card>
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div>
                    <CardTitle className="text-lg">
                      {activeProject.projectName}
                    </CardTitle>
                    <CardDescription>{activeProject.description}</CardDescription>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => openEditProject(activeProject)}
                  >
                    <Edit2 className="w-4 h-4" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-4 gap-4 text-center">
                  <div>
                    <div className="text-2xl font-bold">
                      {activeProject.modules.length}
                    </div>
                    <div className="text-xs text-slate-500">模块总数</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-blue-600">
                      {
                        activeProject.modules.filter(
                          (m) => m.status === "developing"
                        ).length
                      }
                    </div>
                    <div className="text-xs text-slate-500">开发中</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-green-600">
                      {
                        activeProject.modules.filter((m) => m.status === "done")
                          .length
                      }
                    </div>
                    <div className="text-xs text-slate-500">已完成</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-slate-600">
                      {totalProgress}%
                    </div>
                    <div className="text-xs text-slate-500">整体进度</div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* 模块列表标题 */}
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">模块列表</h2>
              <Button size="sm" onClick={openNewModule}>
                <Plus className="w-4 h-4 mr-2" />
                新增模块
              </Button>
            </div>

            {/* 模块卡片列表 */}
            <div className="space-y-4">
              {activeProject.modules.length === 0 ? (
                <Card>
                  <CardContent className="py-10 text-center text-slate-400">
                    暂无模块，点击右上角新增
                  </CardContent>
                </Card>
              ) : (
                activeProject.modules.map((mod) => (
                  <Card key={mod.id} className="overflow-hidden">
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <CardTitle className="text-base">
                              {mod.name}
                            </CardTitle>
                            <Badge className={STATUS_CONFIG[mod.status].className}>
                              {STATUS_CONFIG[mod.status].label}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span>进度 {mod.progress}%</span>
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEditModule(mod)}
                          >
                            <Edit2 className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => deleteModule(mod.id)}
                          >
                            <Trash2 className="w-4 h-4 text-red-500" />
                          </Button>
                        </div>
                      </div>
                      <Progress value={mod.progress} className="h-2 mt-2" />
                    </CardHeader>
                    <CardContent className="pt-2 space-y-3 text-sm">
                      <div className="flex items-start gap-2">
                        <Target className="w-4 h-4 mt-0.5 text-blue-500 shrink-0" />
                        <div>
                          <div className="font-medium text-slate-700">当前目标</div>
                          <div className="text-slate-600">
                            {mod.currentGoal || "—"}
                          </div>
                        </div>
                      </div>
                      <Separator />
                      <div className="flex items-start gap-2">
                        <ChevronRight className="w-4 h-4 mt-0.5 text-amber-500 shrink-0" />
                        <div>
                          <div className="font-medium text-slate-700">下一阶段</div>
                          <div className="text-slate-600">
                            {mod.nextGoal || "—"}
                          </div>
                        </div>
                      </div>
                      <Separator />
                      <div className="flex items-start gap-2">
                        <Flag className="w-4 h-4 mt-0.5 text-green-500 shrink-0" />
                        <div>
                          <div className="font-medium text-slate-700">长远目标</div>
                          <div className="text-slate-600">
                            {mod.longTermGoal || "—"}
                          </div>
                        </div>
                      </div>
                      {mod.remark && (
                        <>
                          <Separator />
                          <div className="flex items-start gap-2">
                            <BookOpen className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" />
                            <div>
                              <div className="font-medium text-slate-700">备注</div>
                              <div className="text-slate-600">{mod.remark}</div>
                            </div>
                          </div>
                        </>
                      )}
                    </CardContent>
                  </Card>
                ))
              )}
            </div>

            {/* 删除项目 */}
            <div className="pt-4 flex justify-end">
              <Button
                variant="destructive"
                size="sm"
                onClick={() => deleteProject(activeProject.id)}
              >
                <Trash2 className="w-4 h-4 mr-2" />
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
              <label className="text-sm font-medium">项目名称</label>
              <Input
                value={projectForm.projectName}
                onChange={(e) =>
                  setProjectForm((p) => ({ ...p, projectName: e.target.value }))
                }
                placeholder="例如：职业作战指挥台"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">项目描述</label>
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
            <Button onClick={saveProject}>保存</Button>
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
          <div className="space-y-4 py-2 max-h-[70vh] overflow-y-auto pr-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">模块名称</label>
                <Input
                  value={moduleForm.name}
                  onChange={(e) =>
                    setModuleForm((m) => ({ ...m, name: e.target.value }))
                  }
                  placeholder="例如：简历生成"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">状态</label>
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
              <label className="text-sm font-medium">
                进度：{moduleForm.progress}%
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
                className="w-full"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">当前目标</label>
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
              <label className="text-sm font-medium">下一阶段目标</label>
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
              <label className="text-sm font-medium">长远目标</label>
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
              <label className="text-sm font-medium">备注</label>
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
            <Button onClick={saveModule}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
