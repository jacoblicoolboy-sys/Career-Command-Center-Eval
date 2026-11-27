# 已停用的 GitHub Actions 配置

此目录仅用于保留源项目的自动化工程参考。

- `pr-check.yml`：源项目的 PR 检查配置。
- `changelog-record.yml`：源项目的版本记录配置。

这些文件不在 `.github/workflows/` 中，因此不会被 GitHub Actions 执行。评测任务应在本地运行 README 中的检查命令；如需恢复自动化，应单独评审配置、权限和触发条件后再迁移，不要直接整目录复制回有效路径。
