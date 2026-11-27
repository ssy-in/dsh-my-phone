#!/bin/sh
# v1.8.64 一键回滚到 v1.8.63 续二（防左滑那两道防线全部撤掉）
set -e
cd "$(dirname "$0")"
git checkout 0e6c52b -- src/widget.js src/mobile.css
echo "已回滚 src/widget.js 与 src/mobile.css 到 0e6c52b（v1.8.63 续二）"
echo "文档（README/CHANGELOG/package.json）留在 v1.8.64，需要一起回就再跑："
echo "  git checkout 0e6c52b -- README.md CHANGELOG.md package.json"
