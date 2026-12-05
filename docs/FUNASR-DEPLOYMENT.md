# FunASR + SenseVoiceSmall 自托管转写部署说明

## 适用边界

该方案只用于 AI 记事本的语音转文字（`POST /api/stt` → `/v1/audio/transcriptions`）。AI 语音对话使用的腾讯云 ASR（`api/routes/voice.ts`，`16k_zh`）不在本次改动范围内。

第一阶段固定使用：

- FunASR 官方 HTTP 服务；
- 官方 SenseVoiceSmall 权重（ModelScope `iic/SenseVoiceSmall`，硅基流动托管模型为 `FunAudioLLM/SenseVoiceSmall`）；
- 本地模型参数 `sensevoice`；
- CPU、非实时录音文件转写。

不替换为 Whisper、Paraformer、浏览器 WASM、GGUF 或其他模型。

## 配置

| 变量 | `siliconflow` 默认 | `funasr-local` 示例 | 说明 |
|---|---|---|---|
| `NOTEPAD_STT_PROVIDER` | `siliconflow` | `funasr-local` | 转写提供方，缺省保持云端行为。 |
| `NOTEPAD_STT_BASE_URL` | `https://api.siliconflow.cn/v1` | `http://127.0.0.1:8000/v1` | 当前提供方 Base URL。 |
| `NOTEPAD_STT_MODEL` | `FunAudioLLM/SenseVoiceSmall` | `sensevoice` | 当前提供方模型参数。 |
| `NOTEPAD_STT_API_KEY` | 云端 Key | 回环可空；代理令牌可填 | 兼容旧变量。 |
| `FUNASR_LOCAL_STT_API_KEY` | 不使用 | 反向代理 Bearer Token | 本地提供方优先读取的独立令牌。 |
| `NOTEPAD_STT_TIMEOUT_MS` | `90000` | 按 CPU 性能调整 | 超时返回真实失败。 |

记事本设置弹层也可切换提供方并保存到现有服务端配置；环境变量用于部署默认值。

## 本机 CPU 部署

```bash
python3.11 -m venv .venv-funasr-http
. .venv-funasr-http/bin/activate
python -m pip install --upgrade pip
python -m pip install torch torchaudio
python -m pip install funasr fastapi uvicorn python-multipart
python -m pip check
sudo apt-get update && sudo apt-get install -y ffmpeg
funasr-server --host 127.0.0.1 --port 8000 --model sensevoice --device cpu
```

首次启动会下载模型，下载和识别耗时取决于机器与网络，不应虚构固定数值。部署时记录 Python、FunASR、PyTorch/Torchaudio、FFmpeg、模型 revision、模型缓存目录和回滚方式。

验收只能使用明确可公开的样例音频：

```bash
curl http://127.0.0.1:8000/v1/audio/transcriptions \
  -F file=@sample.wav \
  -F model=sensevoice \
  -F response_format=verbose_json
```

## 音频、VAD 与输出清理

- 浏览器继续使用“按住录音、松开上传”，不改为实时流式识别。
- 支持 WebM、M4A、WAV；无法解码时用 FFmpeg 转成 16 kHz 单声道 WAV。
- 长录音启用 FunASR VAD 分段。
- 服务端会清理 `<|zh|>`、`<|HAPPY|>`、`<|Speech|>` 等语种、情绪和事件标记。
- 空音频、无语音或空文本返回真实错误，不生成假转写。

## 在线部署安全

云端后端不能访问用户笔记本的 `127.0.0.1`。在线部署需要一台持续运行的服务器，并选择：

1. 私有网络/VPN，FunASR 仅监听内网；或
2. HTTPS 反向代理，由网关/TLS 终止层鉴权并注入或校验 Bearer Token。

禁止把无鉴权的 FunASR 端口直接暴露到公网。FunASR 官方 HTTP 服务本身不应被描述为自带鉴权。

## 错误与回退边界

本地模式失败、超时、空结果、非法音频或服务不可用时，`/api/stt` 返回真实错误，不会自动把音频转发到硅基流动。用户可在设置中手动切回 `siliconflow`；云端模式继续使用既有 SiliconFlow 配置和错误处理。

## 隐私与许可证

- 临时音频在成功、失败、取消或超时后及时删除；FFmpeg 转换文件也应清理。
- 日志只记录请求 ID、提供方、模型、耗时、状态码和错误码，不记录音频、完整转写文本或令牌。
- FunASR 工具代码许可证以固定版本仓库 LICENSE 为准（当前官方仓库为 MIT）。
- SenseVoiceSmall 权重许可证以 ModelScope/Hugging Face 模型卡为准（`iic/SenseVoiceSmall` 模型卡标注 Apache-2.0）；分发模型权重或镜像时必须保留归属、模型链接和许可证文本。

## 评测 Mock 边界

仓库测试使用契约 mock 验证 multipart 字段、响应解析、无 Key、代理令牌、超时、非法音频、空结果、服务不可用和禁止静默云端回退。mock 成功不代表真实 FunASR/SenseVoiceSmall 已部署或识别通过；真实部署后必须用公开样例音频和移动端浏览器补做集成验收。
