# Obsidian Article Metadata Extractor

中文 / English

An Obsidian desktop plugin that extracts article metadata from the first page of PDFs, searches CNKI/Crossref/OpenAlex/arXiv, and generates literature notes plus bundled PDF folders in a Zotero-like layout.

一个运行在 Obsidian 桌面端的文献元数据提取插件。它会读取 PDF 首页，调用视觉语言模型提取标题与作者线索，检索 CNKI / Crossref / OpenAlex / arXiv，并生成文献笔记与 Zotero 风格的“笔记 + PDF 同目录”文献文件夹。

## What It Does / 功能概览

- Extracts metadata from the first page of a PDF with a VLM.
- Routes Chinese and English papers into separate search pipelines.
- Creates or updates Markdown literature notes with YAML frontmatter and APA 7 citation blocks.
- Organizes each paper into a bundled folder like `references/2022 Paper Title/`.
- Moves the renamed PDF and the reference note into the same folder.

- 使用视觉语言模型识别 PDF 首页。
- 按中英文分别走不同检索链路。
- 创建或更新带有 YAML frontmatter 与 APA 7 引用块的文献笔记。
- 将每篇文献整理为 `references/年份 标题/` 这种 bundle 文件夹。
- 将重命名后的 PDF 与参考笔记放在同一目录中。

## Requirements / 运行环境

### For End Users / 普通用户

- Obsidian desktop only.
- Internet connection.
- A SiliconFlow-compatible Chat Completions endpoint and API key.
- A VLM model that can read `data:application/pdf;base64,...` input.
- Recommended tested model: `Qwen/Qwen3-VL-32B-Instruct`.

- 仅支持 Obsidian 桌面版。
- 需要联网。
- 需要一个兼容 SiliconFlow Chat Completions 的接口与 API Key。
- 需要能读取 `data:application/pdf;base64,...` 的视觉语言模型。
- 当前实测推荐模型：`Qwen/Qwen3-VL-32B-Instruct`。

### For Development / 开发环境

- Node.js `>= 18`
- npm
- Obsidian desktop vault for manual testing

- Node.js `>= 18`
- npm
- 一个用于手动测试的 Obsidian 桌面端 vault

## Obsidian Plugin Prerequisites / 前置 Obsidian 插件

### Required / 必需

Install the following plugins in Obsidian before using this plugin:

- `WebView Opener`
- `Dataview`
- `PDF++`

使用本插件前，请先在 Obsidian 中安装以下社区插件：

- `WebView Opener`
- `Dataview`
- `PDF++`

These are treated as required in the current workflow:

- `WebView Opener` is used to open and log into CNKI inside Obsidian.
- `Dataview` is used for metadata-driven literature management and table views.
- `PDF++` is used for PDF reading and annotation workflows inside Obsidian.

当前工作流里，这三个插件按“必装”处理：

- `WebView Opener` 用于在 Obsidian 内打开并登录 CNKI。
- `Dataview` 用于基于 frontmatter 管理文献和表格展示。
- `PDF++` 用于在 Obsidian 内进行 PDF 阅读与批注工作流。

## Installation / 安装

### Install from Source / 从源码安装

1. Clone this repository.
2. Run `npm install`.
3. Run `npm run build`.
4. Copy `main.js`, `manifest.json`, and `styles.css` into:

```text
<YourVault>/.obsidian/plugins/pdf-metadata-extractor/
```

1. 克隆本仓库。
2. 运行 `npm install`。
3. 运行 `npm run build`。
4. 将 `main.js`、`manifest.json`、`styles.css` 复制到：

```text
<你的Vault>/.obsidian/plugins/pdf-metadata-extractor/
```

## First-Time Setup / 首次配置

The first item in plugin settings is the UI language switch. If the interface language is not what you expect, change the first dropdown before configuring anything else.

插件设置里的**第一项就是界面语言切换**。如果当前界面语言不是你希望的语言，先切换第一项，再继续配置其他设置。

Recommended setup order:

1. Change UI language.
2. Fill in the OCR endpoint.
3. Fill in the API key.
4. Confirm the OCR model.
5. Check the references directory.
6. Test one English PDF first, then one Chinese PDF.

推荐配置顺序：

1. 先切换界面语言。
2. 填写 OCR endpoint。
3. 填写 API Key。
4. 确认 OCR 模型。
5. 检查 references 目录。
6. 先测一篇英文 PDF，再测一篇中文 PDF。

## CNKI Notes / CNKI 说明

CNKI search works best when Obsidian itself has a valid CNKI web session. The plugin can auto-read CNKI cookies from the current Electron session, but it cannot read cookies from Chrome or Safari directly.

知网检索在 Obsidian 自己持有有效 CNKI Web 会话时效果最好。插件可以自动读取当前 Electron 会话中的 CNKI Cookie，但不能直接读取 Chrome 或 Safari 的 Cookie。

Recommended CNKI setup flow:

1. Install `WebView Opener`.
2. Open `https://www.cnki.net/` inside Obsidian with `WebView Opener`.
3. Log into CNKI in that embedded Obsidian web session.
4. Return to this plugin's settings.
5. Use the CNKI session status check button to capture and confirm the current Electron session cookie.

推荐的知网配置流程：

1. 先安装 `WebView Opener`。
2. 用 `WebView Opener` 在 Obsidian 内打开 `https://www.cnki.net/`。
3. 在这个 Obsidian 内嵌网页会话里完成 CNKI 登录。
4. 回到本插件设置页。
5. 点击 CNKI 会话状态检测按钮，捕捉并确认当前 Electron 会话 Cookie。

If you want to verify whether auto-inheritance works:

- Open plugin settings.
- Find the `CNKI` section.
- Click the session status check button.

如果你想确认自动继承是否生效：

- 打开插件设置。
- 找到 `CNKI` 部分。
- 点击会话状态检测按钮。

## Output Layout / 输出结构

The current default organization is:

```text
references/
  2022 Paper Title/
    [reference]paper-title.md
    author2022 Paper Title.pdf
```

当前默认整理结构为：

```text
references/
  2022 文献标题/
    [reference]文献标题.md
    作者2022 文献标题.pdf
```

This means the note and the PDF live in the same folder, which is closer to a Zotero-style bundled item layout.

这意味着笔记与 PDF 会放在同一个目录里，管理方式更接近 Zotero 的 bundle 形式。

## Development / 开发

```bash
npm install
npm run build
npm test -- --runInBand
```

If you want to deploy into an Obsidian vault:

```bash
bash ./deploy.sh /path/to/your/vault
```

如果你想把构建产物部署到某个 Obsidian vault：

```bash
bash ./deploy.sh /path/to/your/vault
```

## Status / 当前状态

- The OCR contract has been simplified to `title + first_author + language_hint` for better stability.
- The default tested OCR model is `Qwen/Qwen3-VL-32B-Instruct`.
- The plugin is intended for Obsidian desktop, not mobile.

- 当前 OCR 契约已收窄为 `title + first_author + language_hint`，以提高稳定性。
- 当前默认实测模型为 `Qwen/Qwen3-VL-32B-Instruct`。
- 本插件面向 Obsidian 桌面端，不面向移动端。
