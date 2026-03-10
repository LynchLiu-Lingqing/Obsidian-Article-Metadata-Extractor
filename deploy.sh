#!/bin/bash

set -euo pipefail

PLUGIN_NAME="pdf-metadata-extractor"
VAULT_PATH="${1:-${OBSIDIAN_VAULT_PATH:-}}"

if [ -z "$VAULT_PATH" ]; then
  echo "❌ 请提供 Vault 路径。"
  echo "用法: ./deploy.sh /path/to/your/vault"
  echo "或设置环境变量: export OBSIDIAN_VAULT_PATH=/path/to/your/vault"
  exit 1
fi

# 允许传入 Vault 根目录，或直接传入 .obsidian/plugins 目录
if [[ "$VAULT_PATH" == *"/.obsidian/plugins" ]]; then
  OBSIDIAN_PLUGINS_DIR="$VAULT_PATH"
else
  OBSIDIAN_PLUGINS_DIR="$VAULT_PATH/.obsidian/plugins"
fi

if [ ! -d "$OBSIDIAN_PLUGINS_DIR" ]; then
  echo "❌ 未找到插件目录: $OBSIDIAN_PLUGINS_DIR"
  echo "请确认你传入的是 Vault 根目录，或直接传入 Vault/.obsidian/plugins"
  exit 1
fi

echo "🚀 部署Obsidian插件..."

# 编译项目
echo "📦 编译插件..."
npm run build

# 创建插件目录
echo "📂 创建插件目录..."
mkdir -p "$OBSIDIAN_PLUGINS_DIR/$PLUGIN_NAME"

# 复制文件
echo "📋 复制插件文件..."
cp main.js "$OBSIDIAN_PLUGINS_DIR/$PLUGIN_NAME/"
cp manifest.json "$OBSIDIAN_PLUGINS_DIR/$PLUGIN_NAME/"
cp styles.css "$OBSIDIAN_PLUGINS_DIR/$PLUGIN_NAME/"

echo "✅ 插件部署完成！"
echo "现在请在Obsidian中："
echo "1. 打开/重启该 Vault 的 Obsidian 窗口（如果已打开）"
echo "2. 设置 → 社区插件 → 已禁用插件"
echo "3. 找到 '$PLUGIN_NAME' 并启用"
echo "部署目录: $OBSIDIAN_PLUGINS_DIR/$PLUGIN_NAME"
