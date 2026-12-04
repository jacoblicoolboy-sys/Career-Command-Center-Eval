# FunASR + SenseVoiceSmall 记事本转写部署说明

本方案只用于 AI 记事本的“按住录音 → 松开转写”链路，不修改 `api/routes/voice.ts` 所代表的 AI 语音对话腾讯云 ASR。

## 1. 提供方边界

| 配置 | `siliconflow`（默认） | `funasr-local` |
|---|---|---|
| `NOTEPAD_STT_PROVIDER` | `siliconflow` | `funasr-local` |
| `NOTEPAD_STT_BASE_URL` | `https://api.siliconflow.cn/v1` | 本机 `http://127.0.0.1:8000/v1`；在线为受保护的 HTTPS 地址 |
| `NOTEPAD_STT_MODEL` | `FunAudioLLM/SenseVoiceSmall` | `sensevoice` |
| `NOTEPAD_STT_API_KEY` | 云端 Key；留空时兼容复用 `SILICONFLOW_API_KEY` | 回环服务可空；鉴权反向代理可配置独立令牌 |

未设置 `NOTEPAD_STT_PROVIDER` 时保持硅基流动默认行为。FunASR 模式不会把本地地址默认成聊天模型 Base URL；回环无 Key 时不发送 `Authorization: Bearer ` 空头。

## 2. 本机 CPU 参考部署

以下命令来自本期接入约定；实际部署时应固定经过验证的 FunASR、PyTorch、torchaudio 和模型 revision，并记录版本与模型缓存位置。

```bash
python3.11 -m venv .venv-funasr-http
. .venv-funasr-http/bin/activate
python -m pip install --upgrade pip
python -m pip install torch torchaudio
python -m pip install funasr fastapi uvicorn python-multipart
python -m pip check

# 安装系统解码依赖；WebM/Opus、M4A/AAC 等格式由 FFmpeg/后端解码链处理。
# Debian/Ubuntu 示例：sudo apt-get install -y ffmpeg

funasr-server \
  --host 127.0.0.1 \
  --port 8000 \
  --model sensevoice \
  --device cpu
```

首次启动会下载官方 SenseVoiceSmall 权重，耗时取决于网络；不要在文档中虚构固定启动时长或识别速度。

健康检查或样例识别只能使用明确可公开的测试音频：

```bash
curl http://127.0.0.1:8000/v1/audio/transcriptions \
  -F file=@sample.wav \
  -F model=sensevoice \
  -F response_format=verbose_json
```

应用侧配置：

```bash
NOTEPAD_STT_PROVIDER=funasr-local
NOTEPAD_STT_BASE_URL=http://127.0.0.1:8000/v1
NOTEPAD_STT_MODEL=sensevoice
NOTEPAD_STT_API_KEY=
```

## 3. 请求与响应契约

应用向后端 `POST /api/stt` 提交浏览器录音的 base64 与 MIME；后端向提供方发送 OpenAI 风格 multipart 请求：

```http
POST /v1/audio/transcriptions
Content-Type: multipart/form-data
```

表单字段：

- `file`：WebM、M4A、WAV 等浏览器音频；
- `model`：FunASR 模式固定为 `sensevoice`；
- `response_format`：`json`，兼容 FunASR 官方 HTTP 服务支持的 `verbose_json`。

成功响应至少兼容：

```json
{ "text": "清理后的转写文本" }
```

SenseVoice/FunASR 输出中的语种、情绪、事件标记（例如 `<|zh|>`、`<|HAPPY|>`、`<|Speech|>`）会在记事本后端清理后再交给后续标题或待办结构化流程。空音频、无语音或清理后为空均按失败处理，不生成假文本。

## 4. 音频格式、VAD 与临时文件

- 浏览器仍使用 MediaRecorder 按住录音、松手上传，不改为实时流式识别。
- FunASR 服务运行环境应安装 FFmpeg，用于解码 WebM/Opus、M4A/AAC 等容器；服务无法直接解码时，应由 FunASR/FFmpeg 解码链或部署侧转码为 16 kHz、单声道 WAV。应用后端在 FunASR 提供方返回解码/格式类 400 或 415 时，也会用本机 FFmpeg 生成临时 16 kHz、单声道 WAV 并重试一次；该兜底仅发生在 `funasr-local`，不会触发云端回退。
- 长音频由 FunASR/SenseVoice 部署中的 VAD/分段能力处理，避免把无限制长音频作为单段输入。
- 普通转发请求不把音频写入仓库或日志；FFmpeg 兜底转码会使用系统临时目录，输入/输出文件在 `finally` 中递归删除。
- 日志不得记录音频二进制、完整转写文本、访问令牌或完整个人事项。

## 5. 在线部署与安全

在线平台的云端后端不能访问用户笔记本的 `127.0.0.1`。在线自托管需要：

1. 一台持续运行 FunASR 的服务器或私有网络服务；
2. 私有网络访问，或受保护的 HTTPS 反向代理；
3. 反向代理负责 TLS、访问控制和独立访问令牌；
4. 不把无鉴权 FunASR 端口直接暴露到公网。

FunASR 官方 HTTP 服务本身不应被描述为自带多用户鉴权。反向代理令牌通过 `NOTEPAD_STT_API_KEY` 注入，只存放在部署环境，不写入源码、前端构建产物、日志或 PR。

## 6. 错误与手动回退

| 场景 | 行为 |
|---|---|
| 本地 Base URL 未配置 | 使用 `http://127.0.0.1:8000/v1` 默认值；非本机部署必须显式配置可达地址 |
| 本地服务超时/拒绝连接 | 返回真实失败，提示检查 FunASR 服务，不自动请求硅基流动 |
| 本地返回空文本 | 提示未识别出有效内容，不进入假成功流程 |
| 非法/无法解码音频 | 返回音频错误，不静默上传云端 |
| 用户手动切回 `siliconflow` | 使用既有云端 Key、模型和错误处理 |

禁止静默云端回退：本地模式代表用户/部署方选择自托管，失败时不得在未经同意的情况下把音频转发给第三方。

## 7. 许可证与来源

- FunASR 工具代码：[modelscope/FunASR](https://github.com/modelscope/FunASR)，遵循其仓库中的开源许可证。
- SenseVoice/SenseVoiceSmall 权重与模型卡：[FunAudioLLM/SenseVoice](https://github.com/FunAudioLLM/SenseVoice)，模型权重许可与工具代码许可证可能不同；商用或再分发前必须单独核对模型卡和权重许可。
- 部署文档应记录实际 FunASR 版本、模型 revision、PyTorch/torchaudio 版本、Python 版本、FFmpeg 版本、CPU 架构、模型缓存目录和回滚方式。

## 8. 评测环境已验证与未验证范围

本轮自动化测试使用契约一致的 mock/fetch 替身验证：

- `siliconflow` 默认 URL、模型、鉴权和表单字段不回归；
- `funasr-local` 的 `/v1/audio/transcriptions` URL、`sensevoice` 模型、无 Key 不发送空 Authorization、代理令牌；
- 富文本标记清理、空结果、服务不可用和禁止静默云端回退；
- 配置切换和默认值。

评测环境未提供真实 FunASR/SenseVoiceSmall 服务、模型权重或 CPU 推理资源，因此未声称完成真实录音识别、识别准确率、首次模型下载耗时、CPU 延迟或在线 HTTPS 代理验证。这些项目需在部署 FunASR 的环境中用可公开测试音频复核。
