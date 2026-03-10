// Obsidian API Mock for testing
export class Notice {
  containerEl: HTMLElement;
  
  constructor(message: string, timeout?: number) {
    // Mock implementation - just log to console
    console.log(`[Notice] ${message}`);
    // 创建模拟的容器元素
    this.containerEl = document.createElement('div');
    this.containerEl.className = 'mock-notice-container';
  }
  
  hide(): void {
    // Mock hide implementation
    console.log('[Notice] Hidden');
  }
}

export class App {
  vault: any;
  workspace: any;
  
  constructor() {
    this.vault = {
      getAbstractFileByPath: jest.fn(),
      on: jest.fn(),
      offref: jest.fn(),
      recurseChildren: jest.fn()
    };
    this.workspace = {
      getActiveFile: jest.fn()
    };
  }
}

export class TFile {
  path: string;
  name: string;
  extension: string;
  stat: any;
  
  constructor(path: string = '', name: string = '') {
    this.path = path;
    this.name = name;
    this.extension = name.split('.').pop() || '';
    this.stat = { size: 1024, mtime: Date.now(), ctime: Date.now() };
  }
}

export class TFolder {
  path: string;
  name: string;
  children: any[];
  
  constructor(path: string = '', name: string = '') {
    this.path = path;
    this.name = name;
    this.children = [];
  }
}

export class TAbstractFile {
  path: string;
  name: string;
  
  constructor(path: string = '', name: string = '') {
    this.path = path;
    this.name = name;
  }
}

export class Modal {
  app: App;
  isOpen: boolean;
  modalEl: HTMLElement;
  containerEl: HTMLElement;
  contentEl: HTMLElement;
  
  constructor(app: App) {
    this.app = app;
    this.isOpen = false;
    this.modalEl = document.createElement('div');
    this.containerEl = document.createElement('div');
    this.contentEl = document.createElement('div');
  }
  
  open() { this.isOpen = true; }
  close() { this.isOpen = false; }
  onOpen() {}
  onClose() {}
}

export class Plugin {
  app: App;
  manifest: any;
  
  constructor(app: App) {
    this.app = app;
    this.manifest = {};
  }
  
  addRibbonIcon() { return document.createElement('div'); }
  addCommand() {}
  addSettingTab() {}
  registerEvent() {}
  loadData() { return Promise.resolve({}); }
  saveData() { return Promise.resolve(); }
  registerMarkdownCodeBlockProcessor() {}
}

export class PluginSettingTab {
  app: App;
  plugin: any;
  containerEl: HTMLElement;

  constructor(app: App, plugin: any) {
    this.app = app;
    this.plugin = plugin;
    this.containerEl = document.createElement('div');
  }

  display() {}
}

export class Setting {
  constructor(_containerEl: HTMLElement) {}
  setName(_name: string) { return this; }
  setDesc(_desc: string) { return this; }
  addText(callback: (text: any) => void) {
    const textStub = {
      setPlaceholder: () => textStub,
      setInputType: () => textStub,
      setValue: () => textStub,
      onChange: () => textStub
    };
    callback(textStub);
    return this;
  }
  addTextArea(callback: (text: any) => void) {
    const textAreaStub = {
      setPlaceholder: () => textAreaStub,
      setValue: () => textAreaStub,
      onChange: () => textAreaStub
    };
    callback(textAreaStub);
    return this;
  }
  addToggle(callback: (toggle: any) => void) {
    const toggleStub = {
      setValue: () => toggleStub,
      onChange: () => toggleStub
    };
    callback(toggleStub);
    return this;
  }
  addSlider(callback: (slider: any) => void) {
    const sliderStub = {
      setLimits: () => sliderStub,
      setValue: () => sliderStub,
      setDynamicTooltip: () => sliderStub,
      onChange: () => sliderStub
    };
    callback(sliderStub);
    return this;
  }
  addButton(callback: (button: any) => void) {
    const buttonStub = {
      setButtonText: () => buttonStub,
      setCta: () => buttonStub,
      onClick: () => buttonStub
    };
    callback(buttonStub);
    return this;
  }
  addDropdown(callback: (dropdown: any) => void) {
    const dropdownStub = {
      addOption: () => dropdownStub,
      setValue: () => dropdownStub,
      onChange: () => dropdownStub
    };
    callback(dropdownStub);
    return this;
  }
}

export function requestUrl(_options: any): Promise<{ status: number; text: string }> {
  return Promise.resolve({
    status: 200,
    text: ''
  });
}

export function request(_options: any): Promise<string> {
  return Promise.resolve('');
}

export class Vault {
  adapter: any;
  
  static recurseChildren(folder: TFolder, callback: (file: TAbstractFile) => void): void {
    // Mock implementation
    folder.children.forEach(child => callback(child));
  }
  
  getRoot() { return new TFolder('/', 'root'); }
  getAbstractFileByPath() { return null; }
  create() { return Promise.resolve(new TFile('', '')); }
  createBinary() { return Promise.resolve(new TFile('', '')); }
  readBinary() { return Promise.resolve(new ArrayBuffer(0)); }
  read() { return Promise.resolve(''); }
  modify() { return Promise.resolve(); }
  rename() { return Promise.resolve(); }
  delete() { return Promise.resolve(); }
  createFolder() { return Promise.resolve(); }
  on() { return {}; }
  offref() {}
}

// 简化的 HTMLElement 扩展
if (typeof Element !== 'undefined' && typeof document !== 'undefined') {
  (Element.prototype as any).empty = function() {
    while (this.firstChild) {
      this.removeChild(this.firstChild);
    }
  };

  (Element.prototype as any).createDiv = function(cls?: string): HTMLDivElement {
    const div = document.createElement('div');
    if (cls) div.className = cls;
    this.appendChild(div);
    return div;
  };

  (Element.prototype as any).createEl = function(tag: string, options?: any) {
    const element = document.createElement(tag);
    if (options?.text) element.textContent = options.text;
    if (options?.cls) element.className = options.cls;
    if (options?.attr) {
      Object.entries(options.attr).forEach(([key, value]: [string, string]) => {
        element.setAttribute(key, value);
      });
    }
    this.appendChild(element);
    return element;
  };

  (Element.prototype as any).setText = function(text: string) {
    this.textContent = text;
    return this;
  };

  (Element.prototype as any).addClass = function(cls: string) {
    this.classList.add(cls);
  };

  (Element.prototype as any).removeClass = function(cls: string) {
    this.classList.remove(cls);
  };

  Object.defineProperty(Element.prototype, 'className', {
    get() { return this.getAttribute('class') || ''; },
    set(value) { this.setAttribute('class', value); }
  });

  (Element.prototype as any).querySelectorAll = function(selectors: string) {
    return Element.prototype.querySelectorAll.call(this, selectors);
  };
}
