import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
// Vite 会把 worker 作为静态资源产出，移动端 WebView 同样能加载，不依赖浏览器内置 PDF 查看器。
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type RenderPhase = "loading" | "rendering" | "done";

type PdfPreviewProps = {
  url: string;
  title: string;
};

/**
 * 用 pdfjs 把 PDF 逐页渲染到 canvas：
 * 替代 iframe 方案——移动端 WebView 不支持 iframe 内 PDF，会预览失败并自动下载。
 * 整个过程不发生页面导航，只有用户显式点击「下载原件」才会下载。
 */
export default function PdfPreview({ url, title }: PdfPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  // canvas 挂载点：React 只渲染这个空 div，其内部由本组件手动管理，互不干扰。
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<RenderPhase>("loading");
  const [pageCount, setPageCount] = useState(0);
  const [renderedCount, setRenderedCount] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let pdfDoc: PDFDocumentProxy | null = null;
    let resizeTimer: number | null = null;
    let runToken = 0;
    let fetchedBuffer: ArrayBuffer | undefined;

    const mountCanvas = (canvas: HTMLCanvasElement, height: number) => {
      const wrapper = document.createElement("div");
      wrapper.className = "mx-auto mb-2 bg-white";
      wrapper.style.width = canvas.style.width;
      wrapper.style.height = `${height}px`;
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", title);
      wrapper.appendChild(canvas);
      canvasHostRef.current?.appendChild(wrapper);
    };

    const renderPages = async (doc: PDFDocumentProxy, width: number, token: number) => {
      setPhase("rendering");
      setPageCount(doc.numPages);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
        if (cancelled || token !== runToken) return;
        const page = await doc.getPage(pageNumber);
        if (cancelled || token !== runToken) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = width / baseViewport.width;
        const viewport = page.getViewport({ scale: scale * dpr });

        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(width)}px`;
        canvas.style.height = `${Math.floor(baseViewport.height * scale)}px`;

        const context = canvas.getContext("2d");
        if (!context) throw new Error("当前浏览器不支持 canvas 渲染");
        await page.render({
          canvasContext: context,
          viewport,
        }).promise;
        if (cancelled || token !== runToken) return;
        mountCanvas(canvas, Math.floor(baseViewport.height * scale));
        setRenderedCount(pageNumber);
      }
      if (token === runToken) setPhase("done");
    };

    const run = async (width: number, token: number, buffer: ArrayBuffer) => {
      try {
        setError("");
        setRenderedCount(0);
        if (canvasHostRef.current) canvasHostRef.current.innerHTML = "";
        if (cancelled || token !== runToken) return;
        // pdfjs 会转移（detach）传入的 buffer，重渲染时复制一份，保留原始字节。
        const task = pdfjsLib.getDocument({ data: buffer.slice(0) });
        const doc = await task.promise;
        if (cancelled || token !== runToken) {
          await doc.destroy();
          return;
        }
        pdfDoc = doc;
        await renderPages(doc, width, token);
      } catch (reason) {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : "PDF 渲染失败");
        }
      }
    };

    const start = (buffer?: ArrayBuffer) => {
      const container = containerRef.current;
      const width = container ? container.clientWidth - 16 : 0;
      if (width <= 0 || !buffer) return;
      runToken += 1;
      setPhase("loading");
      void run(width, runToken, buffer);
    };

    // 首次启动先抓字节并缓存，后续容器宽度变化（如旋转屏幕）直接复用，不再发请求。
    (async () => {
      try {
        // 自己抓字节：同源静态件带凭证，跨域 presigned 直链也可直接 GET；不会触发导航或下载。
        const response = await fetch(url, { credentials: "same-origin" });
        if (!response.ok) throw new Error(`读取原件失败（HTTP ${response.status}）`);
        fetchedBuffer = await response.arrayBuffer();
        if (cancelled) return;
        start(fetchedBuffer);
      } catch (reason) {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : "PDF 读取失败");
        }
      }
    })();

    const observer = new ResizeObserver(() => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (!cancelled) start(fetchedBuffer);
      }, 200);
    });
    if (containerRef.current) observer.observe(containerRef.current);

    return () => {
      cancelled = true;
      observer.disconnect();
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      if (pdfDoc) void pdfDoc.destroy();
    };
  }, [url, title]);

  return (
    <div ref={containerRef} className="min-h-80 w-full bg-panel2/60 p-2 sm:p-3">
      <div ref={canvasHostRef} />
      {error ? (
        <div role="alert" className="flex min-h-64 flex-col items-center justify-center gap-2 p-6 text-center">
          <p className="text-sm text-crit">{error}</p>
          <p className="text-xs text-dim">仍可使用下方按钮下载原件后查看。</p>
        </div>
      ) : (
        phase !== "done" && (
          <div className="flex min-h-64 flex-col items-center justify-center gap-2 text-sm text-dim">
            <LoaderCircle className="size-5 animate-spin text-live" />
            {phase === "loading"
              ? "正在读取原件…"
              : `正在渲染第 ${renderedCount || 1} / ${pageCount || "?"} 页`}
          </div>
        )
      )}
    </div>
  );
}
