import { App, PluginSettingTab, Setting } from 'obsidian';
import { DEFAULT_SETTINGS } from './types';
import { tForLanguage } from './i18n';
import { readCnkiSessionCredentials } from './utils/cnki-session-utils';

export class PdfMetadataSettingsTab extends PluginSettingTab {
  plugin: any; // 这里应该是具体的插件类，暂时用 any
  private cnkiSessionStatus = '';

  constructor(app: App, plugin: any) {
    // 运行时需要传入 app/plugin（与 obsidian-sample-plugin 一致）；
    // 这里用 any spread 兼容当前本地类型定义与运行时签名不一致的问题。
    super(...([app, plugin] as unknown as []));
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const lang = this.plugin.settings.uiLanguage;

    containerEl.createEl('h2', { text: tForLanguage(lang, 'settings_title') });

    containerEl.createEl('h3', { text: tForLanguage(lang, 'settings_general') });
    (new Setting(containerEl) as any)
      .setName(tForLanguage(lang, 'settings_ui_language_name'))
      .setDesc(tForLanguage(lang, 'settings_ui_language_desc'))
      .addDropdown((dropdown: any) => dropdown
        .addOption('zh', tForLanguage(lang, 'settings_ui_language_zh'))
        .addOption('en', tForLanguage(lang, 'settings_ui_language_en'))
        .setValue(this.plugin.settings.uiLanguage)
        .onChange(async (value: 'zh' | 'en') => {
          this.plugin.settings.uiLanguage = value;
          await this.plugin.saveSettings();
          this.display();
        }));

    (new Setting(containerEl) as any)
      .setName(tForLanguage(lang, 'settings_log_level_name'))
      .setDesc(tForLanguage(lang, 'settings_log_level_desc'))
      .addDropdown((dropdown: any) => dropdown
        .addOption('silent', 'silent')
        .addOption('info', 'info')
        .addOption('debug', 'debug')
        .setValue(this.plugin.settings.logLevel)
        .onChange(async (value: 'silent' | 'info' | 'debug') => {
          this.plugin.settings.logLevel = value;
          await this.plugin.saveSettings();
        }));

    containerEl.createEl('h3', { text: tForLanguage(lang, 'settings_ocr_section') });
    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_ocr_endpoint_name'))
      .setDesc(tForLanguage(lang, 'settings_ocr_endpoint_desc'))
      .addText((text) => text
        .setPlaceholder('https://api.siliconflow.cn/v1/chat/completions')
        .setValue(this.plugin.settings.deepseekOcrEndpoint)
        .onChange(async (value) => {
          this.plugin.settings.deepseekOcrEndpoint = value.trim();
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_ocr_model_name'))
      .setDesc(tForLanguage(lang, 'settings_ocr_model_desc'))
      .addText((text) => text
        .setPlaceholder('Qwen/Qwen3-VL-32B-Instruct')
        .setValue(this.plugin.settings.deepseekOcrModel)
        .onChange(async (value) => {
          this.plugin.settings.deepseekOcrModel = value.trim();
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_api_key_name'))
      .setDesc(tForLanguage(lang, 'settings_api_key_desc'))
      .addText((text) => {
        (text as any).setInputType?.('password');
        return text
          .setPlaceholder('sk-...')
          .setValue(this.plugin.settings.deepseekOcrApiKey)
          .onChange(async (value: string) => {
            this.plugin.settings.deepseekOcrApiKey = value.trim();
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_timeout_name'))
      .setDesc(tForLanguage(lang, 'settings_timeout_desc'))
      .addText((text) => text
        .setPlaceholder('45000')
        .setValue(String(this.plugin.settings.deepseekOcrTimeoutMs))
        .onChange(async (value) => {
          const parsed = Number.parseInt(value, 10);
          if (Number.isFinite(parsed) && parsed > 0) {
            this.plugin.settings.deepseekOcrTimeoutMs = parsed;
            await this.plugin.saveSettings();
          }
        }));

    containerEl.createEl('h3', { text: tForLanguage(lang, 'settings_cnki_section') });
    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_cnki_cookie_name'))
      .setDesc(tForLanguage(lang, 'settings_cnki_cookie_desc'))
      .addTextArea((text) => text
        .setPlaceholder('可选，粘贴知网登录 Cookie')
        .setValue(this.plugin.settings.cnkiCookie)
        .onChange(async (value) => {
          this.plugin.settings.cnkiCookie = value.trim();
          await this.plugin.saveSettings();
        }));

    const statusSetting = new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_cnki_session_status_name'))
      .setDesc(this.cnkiSessionStatus || tForLanguage(lang, 'settings_cnki_session_status_idle'));

    statusSetting.addButton((button) => button
      .setButtonText(tForLanguage(lang, 'settings_cnki_session_status_button'))
      .onClick(async () => {
        const credentials = await readCnkiSessionCredentials();
        const hasCookie = !!credentials.cookie;
        this.cnkiSessionStatus = hasCookie
          ? tForLanguage(lang, 'settings_cnki_session_status_detected', {
            count: credentials.cookieCount,
            chars: credentials.cookie.length
          })
          : tForLanguage(lang, 'settings_cnki_session_status_missing');
        (statusSetting as any).setDesc?.(this.cnkiSessionStatus);
      }));

    containerEl.createEl('h3', { text: tForLanguage(lang, 'settings_paths_section') });
    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_references_dir_name'))
      .setDesc('如 references/')
      .addText((text) => text
        .setPlaceholder('references/')
        .setValue(this.plugin.settings.referencesDir)
        .onChange(async (value) => {
          this.plugin.settings.referencesDir = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_attachments_dir_name'))
      .setDesc('如 attachments/')
      .addText((text) => text
        .setPlaceholder('attachments/')
        .setValue(this.plugin.settings.attachmentsDir)
        .onChange(async (value) => {
          this.plugin.settings.attachmentsDir = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_watch_dirs_name'))
      .setDesc(tForLanguage(lang, 'settings_watch_dirs_desc'))
      .addText((text) => text
        .setPlaceholder('(空 = 整个 Vault)')
        .setValue(this.plugin.settings.ingestWatchDirs.join(', '))
        .onChange(async (value) => {
          this.plugin.settings.ingestWatchDirs = value.split(',').map(dir => dir.trim()).filter(Boolean);
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_rename_pdf_name'))
      .setDesc(tForLanguage(lang, 'settings_rename_pdf_desc'))
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.renamePdf)
        .onChange(async (value) => {
          this.plugin.settings.renamePdf = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_move_pdf_name'))
      .setDesc(tForLanguage(lang, 'settings_move_pdf_desc'))
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.movePdf)
        .onChange(async (value) => {
          this.plugin.settings.movePdf = value;
          await this.plugin.saveSettings();
        }));

    containerEl.createEl('h3', { text: tForLanguage(lang, 'settings_naming_section') });
    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_note_template_name'))
      .setDesc('默认 [reference]{{title}}')
      .addText((text) => text
        .setPlaceholder('[reference]{{title}}')
        .setValue(this.plugin.settings.noteFilenameTemplate)
        .onChange(async (value) => {
          this.plugin.settings.noteFilenameTemplate = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_citekey_template_name'))
      .setDesc('默认 {{authors_family.0|lowercase}}{{year}}')
      .addText((text) => text
        .setPlaceholder('{{authors_family.0|lowercase}}{{year}}')
        .setValue(this.plugin.settings.citekeyTemplate)
        .onChange(async (value) => {
          this.plugin.settings.citekeyTemplate = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_max_filename_name'))
      .setDesc('默认 180')
      .addSlider((slider) => slider
        .setLimits(60, 240, 10)
        .setValue(this.plugin.settings.maxFilenameLength)
        .setDynamicTooltip()
        .onChange(async (value) => {
          this.plugin.settings.maxFilenameLength = value;
          await this.plugin.saveSettings();
        }));

    containerEl.createEl('h3', { text: tForLanguage(lang, 'settings_matching_section') });
    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_concurrency_name'))
      .setDesc(tForLanguage(lang, 'settings_concurrency_desc'))
      .addSlider((slider) => slider
        .setLimits(1, 5, 1)
        .setValue(this.plugin.settings.maxConcurrent)
        .setDynamicTooltip()
        .onChange(async (value) => {
          this.plugin.settings.maxConcurrent = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_rate_limit_name'))
      .setDesc(tForLanguage(lang, 'settings_rate_limit_desc'))
      .addSlider((slider) => slider
        .setLimits(1, 5, 0.5)
        .setValue(this.plugin.settings.rateLimit)
        .setDynamicTooltip()
        .onChange(async (value) => {
          this.plugin.settings.rateLimit = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName(tForLanguage(lang, 'settings_reset_name'))
      .setDesc(tForLanguage(lang, 'settings_reset_desc'))
      .addButton((button) => button
        .setButtonText(tForLanguage(lang, 'settings_reset_button'))
        .onClick(async () => {
          this.plugin.settings = { ...DEFAULT_SETTINGS };
          await this.plugin.saveSettings();
          this.display();
        }));
  }
}
