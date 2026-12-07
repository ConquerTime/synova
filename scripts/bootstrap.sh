#!/usr/bin/env bash
set -euo pipefail

echo "警告：模型 A / bootstrap 已标记 legacy，下一个版本周期可能移除；新用户请使用 npx synova-cli init <dir>。" >&2

DEFAULT_APP_REPO="https://github.com/ConquerTime/synova.git"
APP_REPO="${APP_REPO:-$DEFAULT_APP_REPO}"

usage() {
  cat <<'EOF'
用法: scripts/bootstrap.sh [--kb <path>]

  --kb <path>   KB 根目录，默认当前目录
  APP_REPO      环境变量；公开 App 仓地址或本地路径，默认官方公开仓

行为:
  - <kb>/app 不存在时 git clone
  - 已存在且是干净 Git 仓时 git pull --ff-only
  - 已存在但 dirty 时拒绝覆盖
EOF
}

kb="."
while [[ $# -gt 0 ]]; do
  case "$1" in
    --kb)
      if [[ $# -lt 2 || -z "$2" ]]; then
        echo "--kb 需要一个路径" >&2
        usage >&2
        exit 1
      fi
      if [[ "$2" == -* ]]; then
        echo "--kb 的值不能以 - 开头: $2" >&2
        exit 1
      fi
      kb="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "未知参数: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if ! command -v git >/dev/null 2>&1; then
  echo "需要 git 才能安装/更新 App" >&2
  exit 1
fi

if [[ ! -d "$kb" ]]; then
  echo "KB 目录不存在: $kb" >&2
  echo "请先运行 scripts/init-kb.sh 创建 KB，或用 --kb 指向已有目录。" >&2
  exit 1
fi

kb_abs="$(cd "$kb" && pwd)"
app_dir="$kb_abs/app"

if [[ -L "$app_dir" ]]; then
  echo "app 路径是符号链接，拒绝覆盖: $app_dir" >&2
  exit 1
fi

if [[ -e "$app_dir" && ! -d "$app_dir" ]]; then
  echo "app 路径已存在但不是目录: $app_dir" >&2
  exit 1
fi

if [[ -d "$app_dir/.git" ]]; then
  if [[ -n "$(git -C "$app_dir" status --porcelain)" ]]; then
    echo "app/ 有未提交改动，拒绝覆盖: $app_dir" >&2
    echo "请先提交、stash 或移走改动后再运行。" >&2
    exit 1
  fi
  echo "更新 App: $app_dir"
  git -C "$app_dir" pull --ff-only
elif [[ -d "$app_dir" ]]; then
  if [[ -z "$(ls -A "$app_dir")" ]]; then
    echo "克隆 App 到空目录: $app_dir"
    git clone "$APP_REPO" "$app_dir"
  else
    echo "app/ 已存在但不是 Git 仓库，且非空，拒绝覆盖: $app_dir" >&2
    echo "请先备份/移走该目录，或手动处理。" >&2
    exit 1
  fi
else
  echo "克隆 App 到: $app_dir"
  git clone "$APP_REPO" "$app_dir"
fi

cat <<EOF

App 根已安装到: $app_dir

下一步:
  cd "$app_dir"
  npm ci
  npm run dev

默认 KB_ROOT 会解析到 "$kb_abs"（即 app 的上一级）。
公开仓创建前，可用 APP_REPO=<本地路径或现有仓> 覆盖默认地址。如果 App 与 KB 分处不同目录，启动时设置 KB_ROOT。
EOF
