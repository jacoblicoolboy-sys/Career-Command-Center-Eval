import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "public");
const target = path.join(root, "dist", "public");

function copyDirectory(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const sourcePath = path.join(from, entry.name);
    const targetPath = path.join(to, entry.name);
    if (entry.isDirectory()) {
      copyDirectory(sourcePath, targetPath);
    } else if (entry.isFile()) {
      // FUSE 工作区对递归 cpSync 偶发返回目标目录 ENOENT；逐文件前显式建目录可避开。
      mkdirSync(path.dirname(targetPath), { recursive: true });
      writeFileSync(targetPath, readFileSync(sourcePath));
    }
  }
}

// 不整目录删除后重建：FUSE 的延迟删除可能落到刚写入的新文件上，
// 造成 index.html 或部分静态项目在构建完成后消失。逐文件覆盖即可；
// Vite 配置同样使用 emptyOutDir: false。
mkdirSync(target, { recursive: true });
copyDirectory(source, target);
