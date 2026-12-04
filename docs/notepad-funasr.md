# 记事本语音转写：SiliconFlow / FunASR 双提供方部署说明

> 本文只覆盖 AI 记事本的“音频转文字”。AI 语音对话的腾讯云 ASR（`16k_zh`）
> 是独立链路，不在本次改造范围内。未提供真实 FunASR 服务时，自动化验证只覆盖
> 接口契约和 mock，不表示真实模型识别已经通过。

## 1. 方案边界

- 云端默认：硅基流动 `FunAudioLLM/SenseVoiceSmall`，请求 `POST /audio/transcriptions`。
- 自托管：FunASR 官方 HTTP 服务 + 官方 SenseVoiceSmall 权重，模型名 `sensevoice`，
  请求 `POST /v1/audio/transcriptions`。
- 不引入 Whisper、Paraformer、浏览器 WASM 或 GGUF 替代方案。
- 保留“按住录音、松开上传转写”的交互，不做实时流式识别。
- 本需求只替换记事本“音频转文字”的提供方；后续待办/记录结构化仍使用现有
  大语言模型配置。

## 2. 环境变量

| 变量 | 默认 / 云端 | 本地 FunASR |
|---|---|---|
| `NOTEPAD_STT_PROVIDER` | `siliconflow` | `funasr-local` |
| `NOTEPAD_STT_BASE_URL` | `https://api.siliconflow.cn/v1` | 本机 `http://127.0.0.1:8000/v1`；在线使用受保护的服务地址 |
| `NOTEPAD_STT_MODEL` | `FunAudioLLM/SenseVoiceSmall` | `sensevoice` |
| `NOTEPAD_STT_API_KEY` | 云端必填 | 不使用（保留兼容，云端专用） |
| `NOTEPAD_STT_LOCAL_TOKEN` | 不使用 | 本机回环可空；鉴权反向代理时填独立令牌 |

兼容说明：

- 未配置新变量时，仍使用原有硅基流动配置和模型，默认行为不回归。
- 本地服务地址不会默认复用大语言模型 Base URL；未填写时使用
  `http://127.0.0.1:8000/v1`。
- 本机回环没有第三方 Key 时不发送空的 `Authorization` 头；本地模式不会把云端
  `NOTEPAD_STT_API_KEY` 当作本地令牌发送。
- FunASR 官方 HTTP 服务本身不带鉴权；公网访问必须由 HTTPS 反向代理或私有网络保护。
- 用户也可以在记事本设置弹层中切换提供方、Base URL、模型和访问令牌；切换只影响
  记事本 STT，不影响腾讯云语音对话。

## 3. 请求与响应契约

请求：

```http
POST /v1/audio/transcriptions
Content-Type: multipart/form-data

file=<webm|m4a|wav|...>
model=sensevoice
response_format=verbose_json
```

应用对本地服务优先使用 `verbose_json`，若服务只接受最小参数会在**同一提供方**内
退回 `json`；不会因此切到云端。成功响应至少兼容：

```json
{ "text": "清理后的转写文本" }
```

也兼容 `segments[].text` / `sentence_info[].text` 拼接。应用会再次清理
`<|zh|>`、`<|NEUTRAL|>`、`<|Speech|>` 等富文本标记，只把干净文本交给后续流程。
空音频、无语音或空结果按信息不足处理，不生成假成功。

## 4. 本机部署参考（CPU）

```bash
python3.11 -m venv .venv-funasr-http
. .venv-funasr-http/bin/activate
python -m pip install torch torchaudio
python -m pip install funasr fastapi uvicorn python-multipart
python -m pip check
funasr-server --host 127.0.0.1 --port 8000 --model sensevoice --device cpu
```

健康检查与样例调用只能使用明确可公开的测试音频：

```bash
curl -fsS http://127.0.0.1:8000/health
curl http://127.0.0.1:8000/v1/audio/transcriptions \
  -F file=@sample.wav \
  -F model=sensevoice \
  -F response_format=verbose_json
```

说明：

- 首次启动会下载模型，耗时取决于机器与网络；不要写死或承诺固定识别速度。
- FunASR 官方 SenseVoice 服务内置 `fsmn-vad`，长音频按服务配置分段处理；可通过
  服务启动参数或反向代理侧限制超长音频。应用保留 25MB/时长/超时边界。
- 浏览器产生的 WebM、M4A、WAV 是 FunASR 官方服务支持的输入格式。若部署版本无法
  解码某种格式，可在服务侧或反向代理前用 FFmpeg 转为 16 kHz 单声道 WAV；
  转换失败时必须返回音频错误，不得上传云端。
- 本机服务保持 `127.0.0.1` 监听。在线部署时云端后端无法访问用户笔记本的
  `127.0.0.1`，需要一台持续运行的服务器，并通过受保护的 HTTPS 反向代理或私有网络
  暴露；不要把无鉴权端口直接开放到公网。

固定部署信息时请记录：Python、FunASR、PyTorch、FFmpeg、模型版本、设备、模型缓存
位置和回滚方式。示例版本由部署方按实际环境固定，本文不虚构。

## 5. 在线部署与回滚

1. 在独立服务器/容器启动 FunASR，监听私有地址。
2. 反向代理终止 HTTPS 并校验独立访问令牌；令牌只放在部署环境，不写入仓库。
3. 平台环境变量设置：
   - `NOTEPAD_STT_PROVIDER=funasr-local`
   - `NOTEPAD_STT_BASE_URL=https://<受保护地址>/v1`
   - `NOTEPAD_STT_MODEL=sensevoice`
   - `NOTEPAD_STT_LOCAL_TOKEN=<反向代理令牌>`（如代理需要）
4. 用公开测试音频验证 `/health`、`/v1/models` 和
   `/v1/audio/transcriptions` 后再切换。
5. 回滚：把 `NOTEPAD_STT_PROVIDER` 改回 `siliconflow`，恢复原
   `NOTEPAD_STT_BASE_URL` / `NOTEPAD_STT_MODEL` / `NOTEPAD_STT_API_KEY`；
   或在记事本设置中手动切回云端。本地失败不会自动上云，因此回滚必须显式操作。

## 6. 错误与禁止静默回退

| 情况 | 行为 |
|---|---|
| 本地服务地址未配置 | 明确提示本地转写未完成配置 |
| 本地超时/不可用 | 返回真实失败状态；保留重试或手动切回云端 |
| 本地 401/403 | 提示反向代理鉴权失败；音频未上传云端 |
| 本地返回空文本 | 提示未识别出内容；不进入假成功 |
| 非法/无法解码音频 | 返回音频错误；不上传云端 |
| 云端失败 | 返回云端失败；不伪报本地成功 |

本地模式失败时**不会**自动把音频转发到硅基流动。用户手动切回 `siliconflow` 后，
才使用原有云端配置和错误处理。

## 7. 安全、日志与临时文件

- 音频在请求体中处理，不写入仓库；不使用真实私人录音作为测试 fixture。
- 日志记录请求路径、状态和耗时，不记录音频、完整转写文本、完整个人事项或访问密钥。
- 若部署侧启用 FFmpeg 转换，临时音频必须在成功/失败后删除。
- API Key/反向代理令牌只由部署环境提供，不进入 `.env.example` 的真实值、源码、
  文档或 Git 历史。

## 8. 来源与许可证

- FunASR：https://github.com/modelscope/FunASR
- SenseVoice：https://github.com/FunAudioLLM/SenseVoice

FunASR 工具代码与 SenseVoiceSmall 模型权重分别遵循各自仓库/模型卡的许可证。
部署时请同时保留工具代码和模型权重的来源、版本与许可证说明；不要只用 FunASR
仓库的 MIT 声明替代模型权重许可。

## 9. 评测边界

评测环境未提供真实 FunASR 服务，因此本轮只验证：

- 双提供方配置和切换；
- `/v1/audio/transcriptions` 请求路径、模型、表单字段和响应解析；
- 无第三方 Key、反向代理令牌、超时、非法音频、空结果、服务不可用；
- 本地失败禁止静默上云、云端失败不伪报本地成功；
- 原有硅基流动与后续 AI 结构化回归。

真实 FunASR 服务部署、真实 SenseVoiceSmall 识别准确率和在线反向代理鉴权需要在
任务方提供环境后单独复核。
