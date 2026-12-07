#!/usr/bin/env bash
set -euo pipefail

echo "警告：模型 A / bootstrap 已标记 legacy，下一个版本周期可能移除；新用户请使用 npx synova-cli init <dir>。" >&2

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMPLATE_DIR="$SCRIPT_DIR/../kb-template"

usage() {
  cat <<'EOF'
用法: scripts/init-kb.sh <path> [--no-git] [--force]

  <path>      目标 KB 目录（不存在或为空时直接创建）
  --no-git    不执行 git init
  --force     目标非空时仍继续；只补齐缺失/空文件，绝不删除或覆盖非空文件
EOF
}

target=""
no_git=0
force=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-git)
      no_git=1
      shift
      ;;
    --force)
      force=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    --)
      shift
      break
      ;;
    -*)
      echo "未知参数: $1" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [[ -n "$target" ]]; then
        echo "只能指定一个目标目录" >&2
        usage >&2
        exit 1
      fi
      target="$1"
      shift
      ;;
  esac
done

if [[ -z "$target" ]]; then
  usage >&2
  exit 1
fi

if [[ ! -d "$TEMPLATE_DIR" ]]; then
  echo "找不到 KB 模板目录: $TEMPLATE_DIR" >&2
  exit 1
fi

if [[ -e "$target" && ! -d "$target" ]]; then
  echo "目标不是目录: $target" >&2
  exit 1
fi

if [[ -d "$target" ]]; then
  target_abs="$(cd "$target" && pwd -P)"
  if [[ -n "$(ls -A "$target_abs")" && $force -ne 1 ]]; then
    echo "目标目录非空: $target_abs" >&2
    echo "为避免覆盖已有资料，默认拒绝；确认可合并时加 --force（只补齐缺失/空文件）。" >&2
    exit 1
  fi
else
  mkdir -p "$target"
  target_abs="$(cd "$target" && pwd -P)"
fi

copy_template_safely() {
  local copied=0
  local skipped=0
  local real_target
  real_target="$(cd "$target_abs" && pwd -P)"
  while IFS= read -r -d '' file; do
    local rel="${file#./}"
    local src="$TEMPLATE_DIR/$rel"
    local dest="$target_abs/$rel"
    if [[ -L "$dest" ]]; then
      echo "跳过符号链接: $rel" >&2
      skipped=$((skipped + 1))
      continue
    fi
    local parent
    parent="$(dirname "$dest")"
    if [[ -L "$parent" ]]; then
      echo "跳过符号链接目录: ${rel%/*}" >&2
      skipped=$((skipped + 1))
      continue
    fi
    if ! mkdir -p "$parent"; then
      echo "跳过无法创建的父目录: ${rel%/*}" >&2
      skipped=$((skipped + 1))
      continue
    fi
    if [[ ! -d "$parent" ]]; then
      echo "跳过悬空链接目录: ${rel%/*}" >&2
      skipped=$((skipped + 1))
      continue
    fi
    local real_parent
    real_parent="$(cd "$parent" && pwd -P)"
    if [[ "$real_parent" != "$real_target" && "$real_parent" != "$real_target/"* ]]; then
      echo "跳过越界路径: $rel" >&2
      skipped=$((skipped + 1))
      continue
    fi
    if [[ ! -e "$dest" ]]; then
      cp "$src" "$dest"
      copied=$((copied + 1))
    elif [[ -f "$dest" && ! -s "$dest" ]]; then
      cp "$src" "$dest"
      copied=$((copied + 1))
    else
      echo "跳过已存在文件: $rel" >&2
      skipped=$((skipped + 1))
    fi
  done < <(cd "$TEMPLATE_DIR" && find . -type f -print0)
  echo "模板复制完成：新增/填充 $copied 个文件，跳过 $skipped 个已存在文件"
}

if [[ -z "$(ls -A "$target_abs")" ]]; then
  cp -R "$TEMPLATE_DIR/." "$target_abs/"
  echo "已复制 KB 模板到 $target_abs"
else
  copy_template_safely
fi

if [[ $no_git -eq 0 ]]; then
  if command -v git >/dev/null 2>&1; then
    if [[ ! -d "$target_abs/.git" ]]; then
      git -C "$target_abs" init -q
      echo "已初始化 Git 仓库"
    else
      echo "检测到已有 Git 仓库，跳过 git init"
    fi
  else
    echo "警告: 未找到 git，跳过 git init（仍可手动初始化）" >&2
  fi
fi

cat <<EOF

KB 已创建: $target_abs

下一步:
  1. 安装公开 App（在本机公开仓根目录运行）:
       bash <公开仓根目录>/scripts/bootstrap.sh --kb "$target_abs"
     （公开仓创建前，可设置 APP_REPO=<本地路径或现有仓>）
     或手动 clone:
       git clone https://github.com/ConquerTime/synova.git "$target_abs/app"
  2. cd "$target_abs/app" && npm ci
  3. npm run dev
EOF
