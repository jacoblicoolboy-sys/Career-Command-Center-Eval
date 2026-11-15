import ProjectFrame from "./ProjectFrame";

/**
 * 记事本：原版页面原样嵌入（public/projects/notepad/index.html 一字未改），
 * 与自动化实验室、求职助手同一嫁接方式。数据与配置由服务端
 * /api/state、/api/items、/api/ai、/api/config、/api/stt 兼容接口持久化。
 * allow 里的 microphone 是原版按住说话功能所需。
 */
export default function Notepad() {
  return (
    <ProjectFrame
      title="记事本"
      src="/projects/notepad/index.html"
      allow="clipboard-read; clipboard-write; microphone"
    />
  );
}
