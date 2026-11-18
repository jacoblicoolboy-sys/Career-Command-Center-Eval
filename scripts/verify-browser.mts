import { renderPageHtml } from "../api/routes/browser";

const source = `<!doctype html><html><body><div id="job">等待加载</div><script>setTimeout(() => { document.querySelector("#job").textContent = "动态岗位已加载"; }, 300);</script></body></html>`;
const result = await renderPageHtml(`data:text/html;charset=utf-8,${encodeURIComponent(source)}`);
if (!result.html.includes("动态岗位已加载")) {
  throw new Error("浏览器未返回动态渲染后的页面内容");
}
console.log("动态渲染验证通过：JavaScript 执行后的岗位内容已读取。");
process.exit(0);
