# 记事本 FunASR + SenseVoiceSmall 自托管转写部署说明

本期只改变 AI 记事本的“音频转文字”提供方；待办/记录的大语言模型结构化仍使用现有 LLM 配置，AI 语音对话中的腾讯云 ASR（`16k_zh`、`api/routes/voice.ts`）不做修改。

## 1. 提供方与配置

| 配置 | `siliconflow`（默认） | `funasr-local` |
| --- | --- | --- |
| `NOTEPAD_STT_PROVIDER` | `siliconflow` | `funasr-local` |
| Base URL | `NOTEPAD_STT_BASE_URL`，默认 `https://api.siliconflow.cn/v1` | `NOTEPAD_FUNASR_BASE_URL` 或 `NOTEPAD_STT_BASE_URL`，本机默认 `http://127.0.0.1:8000/v1` |
| 模型 | `NOTEPAD_STT_MODEL`，默认 `FunAudioLLM/SenseVoiceSmall` | `NOTEPAD_FUNASR_MODEL`，固定默认 `sensevoice` |
| Key | `NOTEPAD_STT_API_KEY`，缺省回退 `SILICONFLOW_API_KEY`/`AI_API_KEY` | 回环官方服务可留空；鉴权反向代理使用 `NOTEPAD_FUNASR_API_KEY` 或 `NOTEPAD_STT_API_KEY` |

运行时也可在记事本「AI 设置」中切换提供方、Base URL、模型和当前提供方令牌；服务端配置接口只返回 `has_stt_key`/`has_funasr_key`，不返回密钥明文。内部模块 ID、存储键和历史数据不因 R6 更名或 R7 提供方切换而改变。

未设置 `NOTEPAD_STT_PROVIDER` 时保持 `siliconflow` 默认行为，避免升级后改变现有云端链路。

## 2. 本机 CPU 部署参考

以下命令严格采用 FunASR 官方 HTTP 服务和官方 SenseVoiceSmall 权重；第一阶段为 CPU、非实时流式识别，不替换为 Whisper、Paraformer、浏览器 WASM 或 GGUF。

```bash
python3.11 -m venv .venv-funasr-http
. .venv-funasr-http/bin/activate
python -m pip install --upgrade pip
python -m pip install torch torchaudio
python -m pip install funasr fastapi uvicorn python-multipart
python -m pip check
funasr-server --host 127.0.0.1 --port 8000 --model sensevoice --device cpu
```

实际部署时应在发布记录中固定并复核：

- Python、FunASR、PyTorch、torchaudio、FFmpeg 版本与 lock/requirements；
- SenseVoiceSmall 模型版本/模型缓存目录；
- CPU 架构、核数、内存、磁盘和首次模型下载耗时；
- 启动命令、健康检查、日志位置、systemd/容器重启策略和回滚版本。

本机回环调用示例（只使用明确可公开的测试音频，不要使用真实私人录音）：

```bash
curl http://127.0.0.1:8000/v1/audio/transcriptions \
  -F file=@sample.wav \
  -F model=sensevoice \
  -F response_format=verbose_json
```

Node 后端调用地址为：

```text
POST {FUNASR_BASE_URL}/audio/transcriptions
Content-Type: multipart/form-data
```

表单字段包括 `file`、`model=sensevoice`、`response_format=verbose_json` 和 `language=zh`。成功响应至少兼容 `{ "text": "..." }`，同时适配 `result` 或数组形式的 `text`。

## 3. 音频格式、长音频与清理

- 浏览器继续使用“按住录音、松开后上传转写”，不改为实时流式识别。
- 现有 WebM/Opus、M4A/MP4、WAV 等音频经 `file` 字段上传；FunASR 服务无法直接解码时，由部署侧 FFmpeg 转为 16 kHz 单声道 WAV：

```bash
ffmpeg -y -i input.webm -ar 16000 -ac 1 -c:a pcm_s16le output.wav
```

- 长音频由 FunASR/VAD 分段处理，避免无限制一次性送入模型。
- SenseVoice 输出中的语种、情绪、事件等富文本标记（例如 `<|zh|>`、`<|HAPPY|>`、`<|Speech|>`）由 Node 适配层清理，只把干净文本交给后续 AI 结构化流程。
- 空音频、无语音或空文本按“未识别出有效文本”失败处理，不编造转写结果。
- 临时音频由 FunASR/反向代理部署策略及时删除；Node 日志不记录音频二进制、完整转写文本或访问令牌。

## 4. 在线部署边界

- 整个项目在本机运行时，FunASR 监听 `127.0.0.1`，由本机 Node 后端访问。
- 云端 Node 后端不能访问用户笔记本的 `127.0.0.1`。在线平台需要一台持续运行的电脑、服务器或容器主机运行 FunASR。
- FunASR 官方 HTTP 服务本身不提供鉴权。不得把无鉴权的 8000 端口直接暴露到公网。
- 在线自托管应使用以下任一保护方式：
  - 私有网络/VPC/安全组，仅允许 Node 后端访问；
  - HTTPS 反向代理（Nginx/Caddy/网关）终止 TLS，并校验独立访问令牌；
  - 平台级 mTLS 或服务间身份认证。

反向代理令牌通过 `NOTEPAD_FUNASR_API_KEY` 或记事本设置中的 FunASR Key 注入；回环本机且未配置独立令牌时，Node 不发送空的 `Authorization: Bearer ` 头。

## 5. 错误与手动回退

| 情况 | 行为 |
| --- | --- |
| 未配置本地 Base URL | 使用 `http://127.0.0.1:8000/v1`；若服务不存在则返回真实连接失败 |
| 本地服务超时/不可用 | 返回 502/上游状态与明确错误，保留音频重试和设置入口 |
| 本地返回空文本 | 返回 422，提示未识别出内容，不进入假成功流程 |
| 非法/无法解码音频 | 返回 400/422 音频错误，不静默上传云端 |
| FunASR 401/403 | 提示检查反向代理令牌 |
| FunASR 404 | 提示核对官方 `/v1/audio/transcriptions` 契约和服务版本 |
| 本地失败 | **不自动切换 SiliconFlow**，避免未经同意把音频转发第三方 |
| 用户手动切回 `siliconflow` | 使用既有云端 Key、Base URL、模型和错误处理 |

## 6. 契约测试与真实集成边界

仓库中的 Vitest 契约测试使用 mock `fetch` 覆盖：

- 默认提供方为 `siliconflow`，云端 URL、模型和 Bearer 头不回归；
- `funasr-local` 的 `/v1/audio/transcriptions` 路径、`sensevoice` 表单模型、`verbose_json` 字段；
- 回环无 Key 时不发送 `Authorization`，代理令牌存在时发送 Bearer；
- 超时/服务不可用、非法音频、空结果、上游错误；
- 本地失败只请求 FunASR，不发生静默云端回退；
- AI 语音对话腾讯云 ASR 路由未被替换。

评测环境未提供真实 FunASR 服务和可公开测试音频，因此自动化测试只证明契约适配和错误边界，不代表真实模型下载、GPU/CPU 性能、识别准确率或端到端录音识别已经通过。部署后应使用公开 sample 音频、浏览器麦克风和移动端录音再做一次真实验收。

## 7. 来源与许可证

- FunASR 工具代码：<https://github.com/modelscope/FunASR>
- SenseVoice 模型与权重：<https://github.com/FunAudioLLM/SenseVoice>

FunASR 工具代码许可证与 SenseVoice/SenseVoiceSmall 模型权重许可证分别处理；部署方必须自行核对模型权重的使用条款、署名和分发要求，不能仅以 FunASR 代码仓库的 MIT/Apache 等工具许可证替代模型权重许可。

## 8. 建议的部署验收命令

```bash
npm ci
cp .env.example .env # 仅在本地填写，.env 不得提交
npm run check
npm test
npm run test:eval-data
npm run build

# FunASR 主机上
curl -f http://127.0.0.1:8000/v1/audio/transcriptions \
  -F file=@sample.wav \
  -F model=sensevoice \
  -F response_format=verbose_json

# Node 后端健康/日志检查（日志不得包含令牌、音频或完整转写）
```

## 9. 第二轮补强后的验证边界

- 仓库内 Vitest 与 Puppeteer 验证使用 mock `fetch`、Puppeteer fake media 和请求拦截，只证明契约、状态机、缓存竞态、幂等交互和桌面 Chromium 主链路；不代表真实模型识别成功。
- 已覆盖桌面 Chromium 的短按不上传、长按阈值后录音、上滑取消、重复 `pointerup` 防护、松手转写和原点击录音模式。
- **iOS Safari 与 Android Chrome 的真机麦克风权限、Pointer Events/触控取消、来电/锁屏/切后台中断、蓝牙音频和键盘弹起场景未在本评测环境验证**；部署后需用真机回归，并重点检查 `pagehide`、`pointercancel`、`lostpointercapture` 后麦克风指示灯是否消失。
- 真实 FunASR/SenseVoiceSmall 服务、模型下载、CPU 推理耗时、FFmpeg 解码、HTTPS 反向代理鉴权和公网延迟仍需在提供服务的环境中执行第 8 节命令验收。
- 记事本缓存只加速读取和失败兜底；多设备/云端一致性仍以服务端 MySQL 状态为准，不提供离线新增或离线编辑。
