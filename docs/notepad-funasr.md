# 记事本 FunASR 自托管转写

本文只适用于记事本的“按住录音、松开后上传转写”。AI 语音对话仍使用 `api/routes/voice.ts` 的腾讯云 ASR，本方案不修改该链路，也不让后续待办／记录的大语言模型结构化离线化。

## 提供方与配置

默认配置保持硅基流动：

```bash
NOTEPAD_STT_PROVIDER=siliconflow
NOTEPAD_STT_BASE_URL=https://api.siliconflow.cn/v1
NOTEPAD_STT_MODEL=FunAudioLLM/SenseVoiceSmall
NOTEPAD_STT_API_KEY=<由部署环境提供>
```

自托管模式：

```bash
NOTEPAD_STT_PROVIDER=funasr-local
NOTEPAD_STT_BASE_URL=http://127.0.0.1:8000/v1
NOTEPAD_STT_MODEL=sensevoice
NOTEPAD_STT_API_KEY=
```

`NOTEPAD_STT_MODEL` 和 `NOTEPAD_STT_API_KEY` 继续兼容既有云端配置。本地适配器固定使用 `sensevoice`，请求 `POST /v1/audio/transcriptions`，表单包含 `file`、`model` 和 `response_format=verbose_json`。本机回环调用不发送空 `Authorization`；经过鉴权反向代理时，`NOTEPAD_STT_API_KEY` 只保存该代理的独立访问令牌。FunASR 官方 HTTP 服务本身不等同于鉴权代理。

用户也可在记事本“AI 设置”中手动切换提供方。本地超时、不可用、空文本或非法音频都会返回真实错误，不会自动把音频发送到硅基流动；需要云端时必须由用户手动切回并重新发起转写。

## 本机 CPU 部署

前置条件：Python 3.11、FFmpeg、足够存放官方模型权重的磁盘，以及可持续运行的本机环境。下列命令来自本期固定接入约定，实际使用前应把 FunASR、PyTorch 和模型权重版本固定为部署方验证过的版本并记录到部署日志。

```bash
python3.11 -m venv .venv-funasr-http
. .venv-funasr-http/bin/activate
python -m pip install torch torchaudio
python -m pip install funasr fastapi uvicorn python-multipart
python -m pip check
funasr-server --host 127.0.0.1 --port 8000 --model sensevoice --device cpu
```

长音频应在 FunASR 服务侧启用 VAD 分段，不把无限制长音频一次性送入模型。WebM、M4A、WAV 等浏览器音频由现有接口接受；服务无法直接解码时，由部署侧使用 FFmpeg 转成 16 kHz 单声道 WAV。部署记录需包含 Python、FunASR、PyTorch、FFmpeg、模型权重版本、CPU 设备、模型缓存目录和 VAD 配置。模型首次下载、启动及识别耗时不作虚构保证。

仅使用明确可公开的测试音频验证：

```bash
curl http://127.0.0.1:8000/v1/audio/transcriptions \
  -F file=@sample.wav \
  -F model=sensevoice \
  -F response_format=verbose_json
```

回滚时先把记事本提供方手动切回 `siliconflow`，再停止 FunASR 进程；保留模型缓存可避免下次启动重复下载。Node 适配器在内存中转发音频，不落临时音频文件；若部署侧转换产生临时文件，成功和失败后都必须清理。日志不得记录音频、完整转写文本或访问令牌。

## 在线自托管

云端后端无法访问用户笔记本的 `127.0.0.1`。在线部署需要一台持续运行的电脑或服务器运行 FunASR，并通过私有网络或受保护的 HTTPS 反向代理访问。不得直接公开无鉴权的 FunASR 端口。此时将 `NOTEPAD_STT_BASE_URL` 配置为受保护的 HTTPS 地址，并用独立代理令牌鉴权；不要把令牌写进前端、仓库或远程 URL。

## 输出与错误边界

适配器清理 SenseVoice 输出中的语种、情绪和事件标记，只把非空干净文本交给后续流程。空音频、无语音和空识别结果按信息不足处理。音频大小、类型、超时和限流仍由现有 `/api/stt` 边界控制。本地与云端共用既有前端响应结构，并额外返回提供方用于核验。

## 来源与许可

- FunASR 工具：https://github.com/modelscope/FunASR
- SenseVoice 与官方 SenseVoiceSmall 权重：https://github.com/FunAudioLLM/SenseVoice

FunASR 工具代码许可证与 SenseVoiceSmall 模型权重许可分别适用。部署前必须阅读对应仓库和模型发布页的最新许可条款；不能用工具仓库的 MIT 声明替代或推定模型权重许可。

## 评测验证边界

本仓库的 Vitest 使用契约一致的 mock `fetch` 检查请求路径、表单字段、模型、鉴权头、响应清理、超时、非法音频、空结果、服务不可用和禁止静默云端回退。mock 通过不代表真实 FunASR 服务已部署，也不代表真实 SenseVoiceSmall 识别已经通过。当前评测环境未提供真实服务，真实集成需在部署后按上述公开样例另行验证。
