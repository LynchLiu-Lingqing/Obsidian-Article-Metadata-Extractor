// 完整的 Obsidian API 类型声明
declare module 'obsidian' {
  export class App {
    vault: Vault;
    workspace: Workspace;
  }
  
  export class Workspace {
    getActiveFile(): TFile | null;
  }
  
  export class Vault {
    adapter: any;
    getRoot(): any;
    getAbstractFileByPath(path: string): TAbstractFile | null;
    create(path: string, data: string): Promise<TFile>;
    createBinary(path: string, data: ArrayBuffer): Promise<TFile>;
    readBinary(file: TFile): Promise<ArrayBuffer>;
    read(file: TFile): Promise<string>;
    modify(file: TFile, data: string): Promise<void>;
    rename(file: TAbstractFile, newPath: string): Promise<void>;
    delete(file: TAbstractFile): Promise<void>;
    createFolder(path: string): Promise<void>;
    
    on(event: string, callback: (...args: any[]) => any): EventRef;
    offref(ref: EventRef): void;
    
    static recurseChildren(folder: TFolder, callback: (file: TAbstractFile) => void): void;
  }
  
  export class TFile extends TAbstractFile {
    path: string;
    name: string;
    extension: string;
    stat: { size: number; mtime: number; ctime: number };
  }
  
  export class TFolder extends TAbstractFile {
    children: TAbstractFile[];
  }
  
  export class TAbstractFile {
    path: string;
    name: string;
  }
  
  export class Notice {
    containerEl: HTMLElement;
    
    constructor(message: string, timeout?: number);
    
    hide(): void;
  }
  
  export class Plugin {
    app: App;
    manifest: any;
    
    addRibbonIcon(icon: string, title: string, callback: (evt: MouseEvent) => any): HTMLElement;
    addCommand(command: Command): void;
    addSettingTab(settingTab: SettingTab): void;
    registerEvent(eventRef: EventRef): void;
    loadData(): Promise<any>;
    saveData(data: any): Promise<void>;
    registerMarkdownCodeBlockProcessor(language: string, handler: (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => void | Promise<void>): void;
  }
  
  export class Modal {
    app: App;
    isOpen: boolean;
    containerEl: HTMLElement;
    
    constructor(app: App);
    open(): void;
    close(): void;
    onOpen(): void;
    onClose(): void;
    
    contentEl: HTMLElement;
  }
  
  export class Command {
    id: string;
    name: string;
    callback: () => void;
  }
  
  export class SettingTab {
    containerEl: HTMLElement;
  }
  
  export class PluginSettingTab extends SettingTab {
    app: App;
    plugin: any;
    
    display(): void;
    hide(): void;
  }
  
  export class Setting {
    constructor(containerEl: HTMLElement);
    
    setName(name: string): this;
    setDesc(desc: string): this;
    setHeading(): this;
    
    addText(callback: (text: TextComponent) => void): this;
    addTextArea(callback: (text: TextAreaComponent) => void): this;
    addToggle(callback: (toggle: ToggleComponent) => void): this;
    addSlider(callback: (slider: SliderComponent) => void): this;
    addButton(callback: (button: ButtonComponent) => void): this;
  }
  
  export class TextComponent {
    setValue(value: string): this;
    setPlaceholder(placeholder: string): this;
    onChange(callback: (value: string) => void): this;
  }
  
  export class TextAreaComponent {
    setValue(value: string): this;
    setPlaceholder(placeholder: string): this;
    onChange(callback: (value: string) => void): this;
  }
  
  export class ToggleComponent {
    setValue(value: boolean): this;
    onChange(callback: (value: boolean) => void): this;
  }
  
  export class SliderComponent {
    setLimits(min: number, max: number, step: number): this;
    setValue(value: number): this;
    setDynamicTooltip(): this;
    onChange(callback: (value: number) => void): this;
  }
  
  export class ButtonComponent {
    setButtonText(text: string): this;
    setClass(className: string): this;
    setCta(): this;
    onClick(callback: () => void): this;
  }
  
  export class EventRef {}
  
  export class MarkdownPostProcessorContext {
    sourcePath: string;
  }
  
  // HTMLElement 扩展方法
  interface HTMLElement {
    empty(): void;
    createDiv(cls?: string): HTMLDivElement;
    createEl<K extends keyof HTMLElementTagNameMap>(tag: K, options?: {
      text?: string;
      cls?: string;
      attr?: Record<string, string>;
    }): HTMLElementTagNameMap[K];
    addClass(cls: string): void;
    removeClass(cls: string): void;
    className: string;
    querySelectorAll(selectors: string): NodeListOf<Element>;
  }
}