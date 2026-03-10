import { ParseProgressTracker, ParseStatus, ProgressNotifier } from '../ui/progress-notifier';

describe('用户体验改进测试', () => {
  let progressNotifier: ProgressNotifier;
  let parseTracker: ParseProgressTracker;

  beforeEach(() => {
    progressNotifier = new ProgressNotifier();
    parseTracker = new ParseProgressTracker('test-file.pdf');
  });

  afterEach(() => {
    progressNotifier.hideAll();
  });

  describe('进度通知器功能', () => {
    test('显示和更新进度', () => {
      const taskId = 'test-task-1';
      
      // 显示初始进度
      progressNotifier.showProgress(taskId, '正在处理...', 25);
      
      // 更新进度
      progressNotifier.updateProgress(taskId, '处理中...', 50);
      
      // 验证方法不抛出异常
      expect(() => {
        progressNotifier.showProgress(taskId, '处理完成', 100);
      }).not.toThrow();
    });

    test('显示完成状态', () => {
      const taskId = 'test-task-2';
      
      progressNotifier.showProgress(taskId, '处理中...', 75);
      
      // 显示成功完成
      expect(() => {
        progressNotifier.showComplete(taskId, '处理成功', true);
      }).not.toThrow();
      
      // 显示失败完成
      expect(() => {
        progressNotifier.showComplete(taskId, '处理失败', false);
      }).not.toThrow();
    });

    test('显示错误通知', () => {
      const taskId = 'test-task-3';
      
      expect(() => {
        progressNotifier.showError(
          taskId,
          '解析错误',
          new Error('PDF文件损坏'),
          '文件路径: /test/document.pdf'
        );
      }).not.toThrow();
      
      expect(() => {
        progressNotifier.showError(
          taskId,
          '网络错误',
          '无法连接到数据源',
          '服务器地址: api.example.com'
        );
      }).not.toThrow();
    });

    test('隐藏通知功能', () => {
      const taskId = 'test-task-4';
      
      progressNotifier.showProgress(taskId, '处理中...', 30);
      
      expect(() => {
        progressNotifier.hide(taskId);
      }).not.toThrow();
      
      expect(() => {
        progressNotifier.hideAll();
      }).not.toThrow();
    });
  });

  describe('解析进度跟踪器', () => {
    test('状态更新流程', () => {
      // 初始化状态
      expect(parseTracker.getCurrentStatus()).toBe(ParseStatus.INITIALIZING);
      
      // 更新到提取状态
      expect(() => {
        parseTracker.updateStatus(ParseStatus.EXTRACTING, '正在提取PDF内容...');
      }).not.toThrow();
      
      expect(parseTracker.getCurrentStatus()).toBe(ParseStatus.EXTRACTING);
      
      // 更新到获取状态
      expect(() => {
        parseTracker.updateStatus(ParseStatus.FETCHING, '正在查询数据源...');
      }).not.toThrow();
      
      expect(parseTracker.getCurrentStatus()).toBe(ParseStatus.FETCHING);
    });

    test('完成状态显示', () => {
      expect(() => {
        parseTracker.showComplete(true, '解析成功');
      }).not.toThrow();
      
      expect(() => {
        parseTracker.showComplete(false, '解析失败');
      }).not.toThrow();
      
      expect(() => {
        parseTracker.showComplete(true); // 默认消息
      }).not.toThrow();
    });

    test('错误显示功能', () => {
      expect(() => {
        parseTracker.showError(
          '文件错误',
          new Error('文件格式不支持')
        );
      }).not.toThrow();
      
      expect(() => {
        parseTracker.showError(
          '网络错误',
          '连接超时',
          '服务器响应时间超过30秒'
        );
      }).not.toThrow();
    });

    test('任务ID唯一性', () => {
      const tracker1 = new ParseProgressTracker('file1.pdf');
      const tracker2 = new ParseProgressTracker('file2.pdf');
      
      expect(tracker1.getTaskId()).not.toBe(tracker2.getTaskId());
      expect(tracker1.getTaskId()).toMatch(/^parse_\d+_[a-z0-9]+$/);
    });
  });

  describe('边界情况处理', () => {
    test('进度值边界处理', () => {
      const taskId = 'boundary-test';
      
      // 测试负数进度
      expect(() => {
        progressNotifier.updateProgress(taskId, '负进度测试', -10);
      }).not.toThrow();
      
      // 测试超过100的进度
      expect(() => {
        progressNotifier.updateProgress(taskId, '超限进度测试', 150);
      }).not.toThrow();
      
      // 测试边界值
      expect(() => {
        progressNotifier.updateProgress(taskId, '边界测试', 0);
        progressNotifier.updateProgress(taskId, '边界测试', 100);
      }).not.toThrow();
    });

    test('空字符串处理', () => {
      const taskId = 'empty-test';
      
      expect(() => {
        progressNotifier.showProgress(taskId, '', 50);
        progressNotifier.updateProgress(taskId, '', 75);
      }).not.toThrow();
      
      expect(() => {
        parseTracker.updateStatus(ParseStatus.EXTRACTING, '');
      }).not.toThrow();
    });

    test('重复操作处理', () => {
      const taskId = 'duplicate-test';
      
      // 重复显示同一任务
      expect(() => {
        progressNotifier.showProgress(taskId, '首次显示', 25);
        progressNotifier.showProgress(taskId, '重复显示', 50); // 应该更新而不是创建新通知
      }).not.toThrow();
      
      // 重复隐藏
      expect(() => {
        progressNotifier.hide(taskId);
        progressNotifier.hide(taskId); // 应该安全处理
      }).not.toThrow();
    });

    test('未初始化任务处理', () => {
      const nonExistentTaskId = 'non-existent-task';
      
      expect(() => {
        progressNotifier.updateProgress(nonExistentTaskId, '更新不存在的任务', 50);
      }).not.toThrow();
      
      expect(() => {
        progressNotifier.showComplete(nonExistentTaskId, '完成不存在的任务');
      }).not.toThrow();
    });
  });

  describe('用户体验场景测试', () => {
    test('典型PDF处理流程', () => {
      const fileName = '学术论文.pdf';
      const tracker = new ParseProgressTracker(fileName);
      
      // 模拟完整的处理流程
      expect(() => {
        tracker.updateStatus(ParseStatus.INITIALIZING, '正在初始化...');
        tracker.updateStatus(ParseStatus.EXTRACTING, '正在提取PDF内容...');
        tracker.updateStatus(ParseStatus.FETCHING, '正在查询Crossref...');
        tracker.updateStatus(ParseStatus.MATCHING, '正在匹配候选结果...');
        tracker.showComplete(true, '文献信息已成功提取');
      }).not.toThrow();
    });

    test('批量处理场景', () => {
      const files = ['file1.pdf', 'file2.pdf', 'file3.pdf'];
      const trackers = files.map(file => new ParseProgressTracker(file));
      
      // 并行处理多个文件
      trackers.forEach((tracker, index) => {
        expect(() => {
          tracker.updateStatus(ParseStatus.EXTRACTING, `正在处理文件 ${index + 1}/3`);
        }).not.toThrow();
      });
      
      // 逐个完成
      trackers.forEach((tracker, index) => {
        expect(() => {
          tracker.showComplete(true, `文件 ${index + 1} 处理完成`);
        }).not.toThrow();
      });
    });

    test('错误恢复场景', () => {
      const tracker = new ParseProgressTracker('有问题的文件.pdf');
      
      expect(() => {
        tracker.updateStatus(ParseStatus.EXTRACTING, '正在提取内容...');
        tracker.showError(
          '提取失败',
          new Error('密码保护的PDF文件'),
          '请提供正确的密码或使用未加密的PDF文件'
        );
      }).not.toThrow();
    });
  });
});